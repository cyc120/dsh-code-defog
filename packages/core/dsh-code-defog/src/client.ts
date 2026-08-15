/**
 * DaemonClient：code-defog 本机 daemon 的薄 HTTP 客户端。
 * 纯标准库实现（fetch + AbortSignal），不依赖 DSH，可独立单测。
 *
 * 错误一律结构化返回 { ok:false, code, message }，绝不抛出密钥相关内容。
 */

export interface DaemonConfig {
  baseUrl: string
  serviceToken: string
  timeoutMs: number
}

export interface CodeDefogError {
  ok: false
  code: string
  message: string
}

export type Result<T> = { ok: true; value: T } | CodeDefogError

export interface CaseRow {
  case_id: string
  status: string
  priority: string
  risk_level: string
  repository_ref: string
  base_commit: string | null
  patch_ref: string | null
  sandbox_ref: string | null
  pending_action: string | null
  title: string
  created_at: string
  updated_at: string
  closed_at: string | null
  source_count: number
}

export interface ReviewRun {
  run_id: string
  workspace: string
  status: string
  started_at: string
  finished_at: string | null
  duration_s: number | null
  tasks: { task_key: string; title: string; status: string; output_data?: unknown }[]
  browse: unknown
  llm: unknown
  linked_case_ids: string[]
  error: string | null
}

export class DaemonClient {
  private base: string
  private token: string
  private timeoutMs: number

  constructor(config: DaemonConfig) {
    this.base = config.baseUrl.replace(/\/$/, '')
    this.token = config.serviceToken
    this.timeoutMs = config.timeoutMs
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs?: number,
  ): Promise<Result<T>> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? this.timeoutMs)
    try {
      const response = await fetch(`${this.base}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'X-Code-Defog-Token': this.token,
          ...(init.headers ?? {}),
        },
      })
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
      if (!response.ok) {
        return { ok: false, code: String(response.status), message: String(body.error ?? response.statusText) }
      }
      return { ok: true, value: body as T }
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        return { ok: false, code: 'timeout', message: `请求超时: ${path}` }
      }
      return { ok: false, code: 'unavailable', message: 'code-defog daemon 未运行或不可达' }
    } finally {
      clearTimeout(timer)
    }
  }

  // ── 只读 ───────────────────────────────────────────────────────────
  listCases(limit = 20, status?: string): Promise<Result<{ cases: CaseRow[] }>> {
    const query = new URLSearchParams({ limit: String(limit) })
    if (status) query.set('status', status)
    return this.request(`/api/cases?${query}`)
  }

  getCaseEvidence(caseId: string): Promise<Result<{ evidence: Record<string, unknown> }>> {
    return this.request(`/api/cases/${encodeURIComponent(caseId)}/evidence`)
  }

  getCodeGraph(workspace: string): Promise<Result<{ graph: Record<string, unknown> }>> {
    return this.request(`/api/projects/${encodeURIComponent(workspace)}/code-graph`)
  }

  getLatestReview(workspace: string): Promise<Result<{ run: ReviewRun }>> {
    return this.request(`/api/projects/${encodeURIComponent(workspace)}/drive`)
  }

  // ── 审查（长任务由 ctx.jobs 包装） ─────────────────────────────────
  startReview(workspace: string, scope: 'full' | 'fast'): Promise<Result<{ run: ReviewRun }>> {
    return this.request(`/api/projects/${encodeURIComponent(workspace)}/drive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope }),
    })
  }

  // ── 审批（approvalKey 由调用点注入，绝不缓存） ────────────────────
  async issueApprovalGrant(
    caseId: string, action: string, targetRef: string, approver: string,
    approvalKey: string,
  ): Promise<Result<{ grant: { approval_token: string; expires_at: string } }>> {
    return this.request(`/api/cases/${encodeURIComponent(caseId)}/approval-grant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Code-Defog-Approval-Key': approvalKey,
      },
      body: JSON.stringify({ action, target_ref: targetRef, approver }),
    })
  }

  async consumeApproval(
    caseId: string, action: string, approvalToken: string, targetRef: string,
    reason: string,
  ): Promise<Result<{ case: CaseRow }>> {
    return this.request(`/api/cases/${encodeURIComponent(caseId)}/actions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Code-Defog-Token': approvalToken,
        'X-Code-Defog-Token-Type': 'approval',
      },
      body: JSON.stringify({ action, approval_token: approvalToken, target_ref: targetRef, reason }),
    })
  }
}

/**
 * 从 code-defog service.json 发现 daemon 地址与 service token
 * （路径与 daemon.paths.config_path() 一致；各平台数据目录）。
 */
export async function discoverDaemon(
  fsImpl: { readFile(path: string): Promise<string> },
  osImpl: { homedir(): string; platform(): string; env(key: string): string | undefined },
): Promise<{ baseUrl: string; serviceToken: string } | null> {
  const override = osImpl.env('CODE_DEFOG_CONFIG') ?? osImpl.env('CODE_CCTV_CONFIG')
  const home = osImpl.homedir()
  const platform = osImpl.platform()
  let configPath = override
  if (!configPath) {
    if (platform === 'darwin') configPath = `${home}/Library/Application Support/CodeDefog/service.json`
    else if (platform === 'win32') configPath = `${osImpl.env('APPDATA') ?? `${home}/AppData/Roaming`}/CodeDefog/service.json`
    else configPath = `${osImpl.env('XDG_DATA_HOME') ?? `${home}/.local/share`}/code-defog/service.json`
  }
  try {
    const payload = JSON.parse(await fsImpl.readFile(configPath)) as {
      host?: string; port?: number; token?: string
    }
    if (!payload.host || !payload.port || !payload.token) return null
    return { baseUrl: `http://${payload.host}:${payload.port}`, serviceToken: payload.token }
  } catch {
    return null
  }
}
