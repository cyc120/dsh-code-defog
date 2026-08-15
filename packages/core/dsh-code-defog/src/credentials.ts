/**
 * 凭据解析缝隙（ctx.credentials）。
 *
 * 硬性规则：
 *  1) service token 只在 DaemonClient 构造时解析一次；
 *  2) 审批密钥只在 approve 工具 execute 内解析，用完即弃；
 *  3) 两者的值绝不进入工具输出、render 文案、卡片或日志。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'

/**
 * 解析一个凭据引用。优先走 ctx.credentials（DSH 凭据缝隙：
 * 环境/文件提供者），ref 缺省时回退到环境变量。
 */
export async function resolveSecret(
  ctx: Context, ref: string | undefined, envName: string,
): Promise<string> {
  // ctx.credentials.resolve(ref) 的调用形态以 DSH 发行版为准（M0 对齐）
  if (ctx.credentials && ref) {
    const resolved = await ctx.credentials.resolve(ref)
    if (resolved) return resolved
  }
  return process.env[envName] ?? ''
}

export async function resolveServiceToken(ctx: Context, config: Config): Promise<string> {
  return resolveSecret(ctx, config.serviceTokenRef, 'CODE_DEFOG_SERVICE_TOKEN')
}

/** 仅 approve 工具调用。调用方必须在 try/finally 中置空局部引用。 */
export async function resolveApprovalKey(ctx: Context, config: Config): Promise<string> {
  return resolveSecret(ctx, config.approvalKeyRef, 'CODE_DEFOG_APPROVAL_KEY')
}
