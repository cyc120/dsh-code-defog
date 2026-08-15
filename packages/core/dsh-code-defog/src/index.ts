import type { Context } from '@deepseek-ai/cordis'
import { DaemonClient, discoverDaemon } from './client.ts'
import { Config as ConfigSchema } from './config.ts'
import type { Config } from './config.ts'
import { resolveServiceToken } from './credentials.ts'
import { registerTools } from './tools.ts'

export const name = 'dsh-code-defog'
export const inject = ['tools', 'credentials', 'approval', 'jobs']

export { Config } from './config.ts'

export function apply(ctx: Context, config: Config = {}) {
  const resolved: Config = { requestTimeoutMs: 30_000, ...config }
  let client: DaemonClient | null = null
  let disposed = false

  async function ensureClient(): Promise<DaemonClient | null> {
    if (client || disposed) return client
    const baseUrl = resolved.baseUrl ?? (await discoverDaemon(fsImpl, osImpl))?.baseUrl ?? ''
    if (!baseUrl) return null
    const serviceToken = await resolveServiceToken(ctx, resolved)
    if (!serviceToken) return null
    client = new DaemonClient({ baseUrl, serviceToken, timeoutMs: resolved.requestTimeoutMs })
    return client
  }

  registerTools(
    ctx,
    // 工具面通过惰性代理访问 client，daemon 未运行时返回结构化 unavailable
    lazyClient(ensureClient),
    resolved,
    (event) => emitSessionEvent(ctx, event),
  )
}

// ── 缝隙适配（M0 与 DSH 发行版对齐签名） ───────────────────────────────

const fsImpl = {
  readFile: (path: string) => import('node:fs/promises').then((fs) => fs.readFile(path, 'utf8')),
}
const osImpl = {
  homedir: () => import('node:os').then((os) => os.homedir()),
  platform: () => import('node:os').then((os) => os.platform()),
  env: (key: string) => process.env[key],
}

function lazyClient(ensure: () => Promise<DaemonClient | null>): DaemonClient {
  // 惰性代理：工具 execute 时确保客户端可用
  return new Proxy({} as DaemonClient, {
    get(_target, prop) {
      return async (...args: unknown[]) => {
        const real = await ensure()
        if (!real) return { ok: false, code: 'unavailable', message: 'code-defog daemon 未运行或未配置 service token' }
        const fn = (real as never)[prop] as (...a: unknown[]) => unknown
        return fn.apply(real, args)
      }
    },
  })
}

function emitSessionEvent(
  ctx: Context,
  event: { type: string; reviewId: string; data: Record<string, unknown> },
) {
  // 会话事件发布（UI ConversationNode 的数据源）：
  // 以 agent 的会话事件 API 写入 SessionEventMap 声明的事件族。
  // 具体 API（agent.emit / ctx.sessions.emit）以 DSH 发行版为准（M0 对齐）。
  ctx.emit?.(`code-defog/review/${event.type}` as never, event.data as never)
}
