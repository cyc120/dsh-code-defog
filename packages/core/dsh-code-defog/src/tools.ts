import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-jobs'
import type {} from '@deepseek-ai/dsh-user-approval'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { DaemonClient } from './client.ts'
import type { Config } from './config.ts'
import { resolveApprovalKey } from './credentials.ts'
import { verifyToolChain } from './chain.ts'
import type { JsonValue } from '@deepseek-ai/dsh-session'
import type { ReviewId } from './events.ts'

const CASE_STATES = [
  'RECEIVED', 'TRIAGED', 'DIAGNOSED', 'PLAN_APPROVAL', 'REPAIRING', 'VERIFYING',
  'PATCH_REJECTED', 'RELEASE_APPROVAL', 'RELEASED', 'ROLLED_BACK', 'ESCALATED', 'CLOSED',
] as const

const APPROVAL_ACTIONS = ['approve_plan', 'approve_release', 'reject_plan', 'reject_release'] as const

function caseText(c: { case_id?: string; status?: string; title?: string }): string {
  return `- ${c.case_id ?? '?'} [${c.status ?? '?'}] ${c.title ?? ''}`
}

/** 注册全部 7 个模型面工具。client 由 apply() 闭包注入。 */
export function registerTools(ctx: Context, client: DaemonClient, config: Config): void {

  // ── 1. 只读：Case 队列 ─────────────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_list_cases',
    description: '列出 code-defog 本机 Case 队列（状态、优先级、更新时间），用于了解被监控项目的事件闭环进度。',
    parameters: {
      status: { type: 'string', enum: [...CASE_STATES] },
      limit: { type: 'integer', default: 20 },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        cases: { type: 'array', items: {
          type: 'object', additionalProperties: false, properties: {
            case_id: { type: 'string' }, status: { type: 'string' },
            priority: { type: 'string' }, risk_level: { type: 'string' },
            title: { type: 'string' }, updated_at: { type: 'string' },
            source_count: { type: 'integer' },
          } } },
      } },
      render: (_a, v) => [{ type: 'text', text: (v.cases ?? []).map(caseText).join('\n') || '（无 Case）' }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: '列出 code-defog Case', kind: 'search' as const, rawInput: args.status ?? undefined }),
    async execute(args) {
      const limit = args.limit ?? 20
      if (limit < 1 || limit > 100) throw new Error('limit 需在 1-100')
      const result = await client.listCases(limit, args.status)
      if (!result.ok) throw new Error(result.message)
      return { cases: result.value.cases ?? [] }
    },
  }))

  // ── 2. 只读：Case 证据（含工具链） ─────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_case_evidence',
    description: '读取一个 Case 的完整证据：来源、Agent 运行、工具调用链、审批、制品、知识记录与复盘。用于诊断、复盘叙述与审计。',
    parameters: {
      case_id: { type: 'string', required: true },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: {
        evidence: { type: 'json' },
      } },
      render: (args) => [{ type: 'text', text: `Case ${args.case_id} 证据已读取` }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: `读取 Case 证据`, kind: 'read' as const, rawInput: args.case_id }),
    async execute(args) {
      const result = await client.getCaseEvidence(args.case_id)
      if (!result.ok) throw new Error(result.message)
      return { evidence: result.value.evidence as unknown as JsonValue }
    },
  }))

  // ── 3. 只读：代码地图 ──────────────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_code_graph',
    description: '查询已监控项目的确定性代码地图（目录/文件/符号/导入关系）。默认不返回源码内容。',
    parameters: {
      workspace: { type: 'string', required: true },
      node_id: { type: 'string', description: '可选：聚焦的节点 id' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { graph: { type: 'json' } } },
      render: () => [{ type: 'text', text: '代码地图已读取' }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: '查询代码地图', kind: 'read' as const, rawInput: args.node_id ?? args.workspace }),
    async execute(args) {
      const result = await client.getCodeGraph(args.workspace)
      if (!result.ok) throw new Error(result.message)
      return { graph: result.value.graph as unknown as JsonValue }
    },
  }))

  // ── 4. 全项目审查（ctx.jobs 后台任务；run() 同步返回 hooks） ───────
  ctx.tools.register(defineTool({
    name: 'code_defog_review_run',
    description: '对已监控项目启动全项目审查（结构 + 测试探测 + 静态扫描 + LLM 总结）。审查由 code-defog daemon 进程执行，与 DSH 自身的 bash 沙箱无关；仅测试超时或非零退出会生成 Case。',
    parameters: {
      workspace: { type: 'string', required: true },
      scope: { type: 'string', enum: ['full', 'fast'], default: 'fast' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        kind: { type: 'string', const: 'background' },
        jobId: { type: 'string' },
      } },
      render: (_a, v) => [{ type: 'text', text: `审查已启动（job ${v.jobId}）` }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: `审查 ${args.workspace}`, kind: 'search' as const, rawInput: args.scope ?? 'fast' }),
    presentResult: (_args, result) => ({ card: 'generic' as const, title: '审查任务已启动', content: result.content }),
    async execute(args, exec) {
      if (config.allowedProjects?.length && !config.allowedProjects.includes(args.workspace)) {
        throw new Error('workspace 不在插件白名单内')
      }
      const scope = args.scope ?? 'fast'
      // run() 只会在预检成功后调用一次：daemon 侧 drive 从这里才启动，
      // 预检失败不会留下孤儿审查。
      const jobId = ctx.jobs.start({
        kind: 'code-defog-review',
        label: `审查 ${args.workspace}`,
        owner: exec.agent,
        outputLimitBytes: 20000,
        run() {
          let cancelled = false
          let runId = ''
          let latestStatus = 'running'
          const session = exec.agent?.session
          const done = (async () => {
            const started = await client.startReview(args.workspace, scope)
            if (!started.ok) return { status: 'failed' as const, detail: started.message }
            runId = started.value.run?.run_id ?? ''
            const reviewId = runId as ReviewId
            session?.append('code-defog/review/start', {
              reviewId, workspace: args.workspace, title: `审查 ${args.workspace}`,
            })
            for (;;) {
              if (cancelled) return { status: 'killed' as const }
              const poll = await client.getLatestReview(args.workspace)
              if (!poll.ok) return { status: 'failed' as const, detail: poll.message }
              const run = poll.value.run
              if (run?.status === 'running') {
                session?.append('code-defog/review/progress', {
                  reviewId, taskKey: 'overall', taskTitle: '审查进行中', status: 'running',
                })
                await new Promise((resolve) => setTimeout(resolve, 2000))
              } else {
                latestStatus = run?.status ?? 'complete'
                session?.append('code-defog/review/end', {
                  reviewId, status: latestStatus === 'error' ? 'error' : 'complete',
                })
                return { status: 'completed' as const, detail: latestStatus }
              }
            }
          })()
          return {
            cancel: () => { cancelled = true },
            done,
            readOutput: () => `审查 ${args.workspace}：${latestStatus}（run ${runId || '…'}）`,
          }
        },
      })
      return { kind: 'background' as const, jobId }
    },
  }))

  // ── 5. 只读：最近审查状态 ──────────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_review_status',
    description: '读取指定项目最近一次全项目审查的任务图与确定性发现（文件数、测试结果、静态扫描、总结）。',
    parameters: { workspace: { type: 'string', required: true } },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: { run: { type: 'json' } } },
      render: (_a, v) => [{ type: 'text', text: `审查状态：${(v.run as { status?: string } | undefined)?.status ?? '无记录'}` }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: '查询最近审查', kind: 'read' as const, rawInput: args.workspace }),
    async execute(args) {
      const result = await client.getLatestReview(args.workspace)
      if (!result.ok) throw new Error(result.message)
      return { run: result.value.run as unknown as JsonValue }
    },
  }))

  // ── 6. 证据链校验（纯本地计算） ────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_verify_chain',
    description: '重算指定 Case 的工具调用哈希链，检查审计记录是否被篡改。结果必须与证据字段一一对应。',
    parameters: { case_id: { type: 'string', required: true } },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: {
        valid: { type: 'boolean' }, checked: { type: 'integer' },
        first_bad_sequence: { type: 'integer' }, detail: { type: 'string' },
      } },
      render: (_a, v) => [{ type: 'text', text: v.valid ? `链校验通过（${v.checked} 条）` : `链校验失败：${v.detail}` }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: '校验证据链', kind: 'read' as const, rawInput: args.case_id }),
    presentResult: (_args, result) => ({ card: 'generic' as const, title: result.content?.length ? '证据链校验完成' : '证据链校验完成' }),
    async execute(args) {
      const result = await client.getCaseEvidence(args.case_id)
      if (!result.ok) throw new Error(result.message)
      const evidence = result.value.evidence as Record<string, unknown>
      const runs = (evidence.tool_runs ?? []) as Record<string, unknown>[]
      const anchor = (evidence.case as Record<string, unknown>)?.chain_anchor as string | undefined
      const verdict = verifyToolChain(args.case_id, runs as never, anchor)
      return {
        valid: verdict.ok, checked: verdict.checked,
        first_bad_sequence: verdict.firstBadSequence,
        detail: verdict.detail,
      }
    },
  }))

  // ── 7. 审批（双层门：DSH ctx.approval + daemon approval-grant） ───
  ctx.tools.register(defineTool({
    name: 'code_defog_approve',
    description: '对 Case 发起计划审批或放行审批（或拒绝）。必须经用户在 DSH 审批面板人工确认；模型永远接触不到审批密钥。',
    parameters: {
      case_id: { type: 'string', required: true },
      action: { type: 'string', enum: [...APPROVAL_ACTIONS] },
      reason: { type: 'string', description: '给人工审批者的理由' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: {
        status: { type: 'string', enum: ['ok', 'denied', 'error'] },
        outcome: { type: 'string' },
        message: { type: 'string' },
        case: { type: 'json' },
      } },
      render: (_a, v) => [{ type: 'text', text: v.status === 'ok' ? `审批完成：Case 现为 ${(v.case as { status?: string } | undefined)?.status ?? '?'}` : `审批未执行：${v.message}` }],
    },
    presentCall: (args) => ({ card: 'generic' as const, title: `审批 ${args.action}：${args.case_id}`, kind: 'other' as const, rawInput: args.reason }),
    async execute(args, exec) {
      if (!exec.agent) throw new Error('审批必须由 Agent 上下文发起')
      const evidence = await client.getCaseEvidence(args.case_id)
      if (!evidence.ok) throw new Error(evidence.message)
      const caseRow = (evidence.value.evidence as Record<string, unknown>).case as Record<string, unknown>
      const isPlan = caseRow?.status === 'PLAN_APPROVAL'
      const targetRef = String(isPlan ? caseRow?.base_commit ?? '' : caseRow?.patch_ref ?? '')
      if (!targetRef) throw new Error('缺少审批所需的 target_ref')

      // 门 1：DSH 用户审批（fail-closed：allowed-once 之外一律拒绝）
      const outcome = await ctx.approval.request({
        agent: exec.agent,
        toolName: 'code_defog_approve',
        callId: exec.callId,
        reason: `审批 ${args.action}：Case ${args.case_id}（${caseRow?.title ?? ''}）`,
        signal: exec.signal,
      })
      if (outcome !== 'allowed-once') return { status: 'denied' as const, outcome, message: `审批结果：${outcome}`, case: null }

      // 门 2：daemon 签发并消费一次性授权（密钥只存在于本闭包）
      let approvalKey = ''
      try {
        approvalKey = await resolveApprovalKey(ctx, config)
        if (!approvalKey) return { status: 'error' as const, outcome: '', message: '未配置人工审批密钥', case: null }
        const action = args.action ?? 'approve_plan'
        const grant = await client.issueApprovalGrant(args.case_id, action, targetRef, String(exec.agent.session.id), approvalKey)
        if (!grant.ok) throw new Error(grant.message)
        const done = await client.consumeApproval(
          args.case_id, action, grant.value.grant.approval_token, targetRef, args.reason ?? '',
        )
        if (!done.ok) throw new Error(done.message)
        return { status: 'ok' as const, outcome, message: '审批完成', case: done.value.case as unknown as JsonValue }
      } finally {
        approvalKey = '' // 引用置空：密钥永不逃逸本闭包
      }
    },
  }))
}
