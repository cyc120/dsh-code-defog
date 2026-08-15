import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { DaemonClient } from './client.ts'
import type { Config } from './config.ts'
import { resolveApprovalKey } from './credentials.ts'
import { verifyToolChain } from './chain.ts'
import type { ReviewId } from './events.ts'

const CASE_STATES = [
  'RECEIVED', 'TRIAGED', 'DIAGNOSED', 'PLAN_APPROVAL', 'REPAIRING', 'VERIFYING',
  'PATCH_REJECTED', 'RELEASE_APPROVAL', 'RELEASED', 'ROLLED_BACK', 'ESCALATED', 'CLOSED',
] as const

const APPROVAL_ACTIONS = ['approve_plan', 'approve_release', 'reject_plan', 'reject_release'] as const

function caseText(c: { case_id: string; status: string; title: string }): string {
  return `- ${c.case_id} [${c.status}] ${c.title ?? ''}`
}

/** 注册全部 7 个模型面工具。client 由 apply() 闭包注入。 */
export function registerTools(
  ctx: Context, client: DaemonClient, config: Config,
  emitReviewEvent: (event: { type: 'progress' | 'end'; reviewId: ReviewId; data: Record<string, unknown> }) => void,
): void {

  // ── 1. 只读：Case 队列 ─────────────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_list_cases',
    description: '列出 code-defog 本机 Case 队列（状态、优先级、更新时间），用于了解被监控项目的事件闭环进度。',
    parameters: {
      status: { type: 'string', enum: [...CASE_STATES] },
      limit: { type: 'number', default: 20 },
    },
    output: {
      schema: { type: 'object', properties: {
        cases: { type: 'array', items: { type: 'object', properties: {
          case_id: { type: 'string' }, status: { type: 'string' },
          priority: { type: 'string' }, risk_level: { type: 'string' },
          title: { type: 'string' }, updated_at: { type: 'string' },
          source_count: { type: 'number' } } } },
      } },
      render: (_a, v) => [{ type: 'text', text: v.cases.length ? v.cases.map(caseText).join('\n') : '（无 Case）' }],
    },
    async execute(args) {
      if (args.limit < 1 || args.limit > 100) return { ok: false, code: 'invalid', message: 'limit 需在 1-100' }
      const result = await client.listCases(args.limit, args.status)
      return result.ok ? { ok: true, cases: result.value.cases ?? [] } : result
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
      schema: { type: 'object', properties: {
        evidence: { type: 'object', additionalProperties: true },
      } },
      render: (args, v) => [{ type: 'text', text: `Case ${args.case_id} 证据` }],
    },
    async execute(args) {
      const result = await client.getCaseEvidence(args.case_id)
      return result.ok ? { ok: true, evidence: result.value.evidence } : result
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
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_a, v) => [{ type: 'text', text: `代码地图（${v.graph?.counts?.nodes ?? 0} 节点 / ${v.graph?.counts?.edges ?? 0} 关系）` }] },
    async execute(args) {
      const result = await client.getCodeGraph(args.workspace)
      return result.ok ? { ok: true, ...result.value } : result
    },
  }))

  // ── 4. 全项目审查（后台任务） ──────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_review_run',
    description: '对已监控项目启动全项目审查（结构 + 测试探测 + 静态扫描 + LLM 总结）。审查由 code-defog daemon 进程执行，与 DSH 自身的 bash 沙箱无关；仅测试超时或非零退出会生成 Case。',
    parameters: {
      workspace: { type: 'string', required: true },
      scope: { type: 'string', enum: ['full', 'fast'], default: 'fast' },
    },
    output: { schema: { type: 'object', properties: {
      kind: { type: 'string', const: 'background' },
      jobId: { type: 'string' }, run_id: { type: 'string' } } },
      render: (_a, v) => [{ type: 'text', text: `审查已启动（run ${v.run_id}）` }] },
    run_in_background: true,
    async execute(args, exec) {
      if (config.allowedProjects?.length && !config.allowedProjects.includes(args.workspace)) {
        return { ok: false, code: 'forbidden', message: 'workspace 不在插件白名单内' }
      }
      const started = await client.startReview(args.workspace, args.scope)
      if (!started.ok) return started
      const runId = started.value.run?.run_id ?? ''
      const reviewId = runId as ReviewId
      // ctx.jobs：所有权/取消/观察由 DSH 任务运行时管理
      const jobId = await ctx.jobs.start({
        kind: 'code-defog-review',
        label: `审查 ${args.workspace}`,
        owner: exec.agent,
        run: async (task) => {
          for (;;) {
            const poll = await client.getLatestReview(args.workspace)
            if (!poll.ok) break
            const run = poll.value.run
            if (run?.status === 'running') {
              emitReviewEvent({ type: 'progress', reviewId, data: { run } })
              await new Promise((resolve) => setTimeout(resolve, 2000))
            } else {
              emitReviewEvent({ type: 'end', reviewId, data: { run } })
              break
            }
          }
          task.done()
        },
      })
      return { kind: 'background' as const, jobId, run_id: runId }
    },
  }))

  // ── 5. 只读：最近审查状态 ──────────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_review_status',
    description: '读取指定项目最近一次全项目审查的任务图与确定性发现（文件数、测试结果、静态扫描、总结）。',
    parameters: { workspace: { type: 'string', required: true } },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_a, v) => [{ type: 'text', text: `审查状态：${v.run?.status ?? '无记录'}` }] },
    async execute(args) {
      const result = await client.getLatestReview(args.workspace)
      return result.ok ? { ok: true, ...result.value } : result
    },
  }))

  // ── 6. 证据链校验（纯本地计算） ────────────────────────────────────
  ctx.tools.register(defineTool({
    name: 'code_defog_verify_chain',
    description: '重算指定 Case 的工具调用哈希链，检查审计记录是否被篡改。结果必须与证据字段一一对应。',
    parameters: { case_id: { type: 'string', required: true } },
    output: { schema: { type: 'object', properties: {
      ok: { type: 'boolean' }, checked: { type: 'number' },
      first_bad_sequence: { type: 'number' }, detail: { type: 'string' } } },
      render: (_a, v) => [{ type: 'text', text: v.ok ? `链校验通过（${v.checked} 条）` : `链校验失败：${v.detail}` }] },
    async execute(args) {
      const result = await client.getCaseEvidence(args.case_id)
      if (!result.ok) return result
      const evidence = result.value.evidence as Record<string, unknown>
      const runs = (evidence.tool_runs ?? []) as Record<string, unknown>[]
      const anchor = (evidence.case as Record<string, unknown>)?.chain_anchor as string | undefined
      const verdict = verifyToolChain(args.case_id, runs as never, anchor)
      return { ok: true, ...verdict }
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
    output: { schema: { type: 'object', properties: {
      status: { type: 'string', enum: ['ok', 'denied', 'error'] },
      outcome: { type: 'string' },
      case: { type: 'object', properties: { case_id: { type: 'string' }, status: { type: 'string' } } },
      message: { type: 'string' } } },
      render: (_a, v) => [{ type: 'text', text: v.status === 'ok' ? `审批完成：Case 现为 ${v.case?.status}` : `审批未执行：${v.message}` }] },
    async execute(args, exec) {
      const evidence = await client.getCaseEvidence(args.case_id)
      if (!evidence.ok) return { status: 'error' as const, message: evidence.message }
      const caseRow = (evidence.value.evidence as Record<string, unknown>).case as Record<string, unknown>
      const isPlan = caseRow?.status === 'PLAN_APPROVAL'
      const targetRef = String(isPlan ? caseRow?.base_commit ?? '' : caseRow?.patch_ref ?? '')
      if (!targetRef) return { status: 'error' as const, message: '缺少审批所需的 target_ref' }

      // 门 1：DSH 用户审批（fail-closed）
      const outcome = await ctx.approval.request({
        agent: exec.agent,
        toolName: 'code_defog_approve',
        callId: exec.callId,
        reason: `审批 ${args.action}：Case ${args.case_id}（${caseRow?.title ?? ''}）`,
        signal: exec.signal,
      })
      if (outcome !== 'allowed-once') return { status: 'denied' as const, outcome, message: `审批结果：${outcome}` }

      // 门 2：daemon 签发并消费一次性授权（密钥只存在于本闭包）
      let approvalKey = ''
      try {
        approvalKey = await resolveApprovalKey(ctx, config)
        if (!approvalKey) return { status: 'error' as const, message: '未配置人工审批密钥' }
        const grant = await client.issueApprovalGrant(args.case_id, args.action, targetRef, exec.agent, approvalKey)
        if (!grant.ok) return { status: 'error' as const, message: grant.message }
        const done = await client.consumeApproval(
          args.case_id, args.action, grant.value.grant.approval_token, targetRef, args.reason ?? '',
        )
        if (!done.ok) return { status: 'error' as const, message: done.message }
        return { status: 'ok' as const, outcome, case: done.value.case }
      } finally {
        approvalKey = '' // 引用置空：密钥永不逃逸本闭包
      }
    },
  }))
}
