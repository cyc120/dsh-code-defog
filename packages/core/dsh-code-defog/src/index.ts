import { readFile } from 'node:fs/promises'
import { homedir, platform } from 'node:os'
import type { Context } from '@deepseek-ai/cordis'
import { DaemonClient, discoverDaemon } from './client.ts'
import type { Config } from './config.ts'
import { resolveServiceToken } from './credentials.ts'
import { registerTools } from './tools.ts'

export const name = 'dsh-code-defog'
export const inject = ['tools', 'credentials', 'approval', 'jobs']

export { Config } from './config.ts'

export function apply(ctx: Context, config: Partial<Config> = {}) {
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

  registerTools(ctx, lazyClient(ensureClient), resolved)

  // Fiber 销毁时 cordis 自动注销已注册工具；客户端引用随之失效（lazyClient 保底）。
  void disposed
}

// node 内置适配器（同步面，与 client.discoverDaemon 的注入契约一致）
const fsImpl = { readFile: (path: string) => readFile(path, 'utf8') }
const osImpl = { homedir, platform, env: (key: string) => process.env[key] }

function lazyClient(ensure: () => Promise<DaemonClient | null>): DaemonClient {
  return new Proxy({} as DaemonClient, {
    get(_target, prop) {
      return async (...args: unknown[]) => {
        const real = await ensure()
        if (!real) {
          return { ok: false, code: 'unavailable', message: 'code-defog daemon 未运行或未配置 service token' }
        }
        const fn = (real as never)[prop] as (...a: unknown[]) => unknown
        return fn.apply(real, args)
      }
    },
  })
}
