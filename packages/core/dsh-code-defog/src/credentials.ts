/**
 * 凭据解析缝隙（ctx.credentials，@deepseek-ai/dsh-credentials）。
 *
 * 硬性规则：
 *  1) service token 只在 DaemonClient 构造时解析一次；
 *  2) 审批密钥只在 approve 工具 execute 内解析，用完即弃；
 *  3) 两者的值绝不进入工具输出、render 文案、卡片或日志。
 *
 * 对齐依据：packages/credentials/credentials/src/index.ts —
 *   resolve(ref: CredentialRef): Promise<ResolvedCredential | undefined>
 *   CredentialRef 为环境变量风格名称（REF_PATTERN: POSIX 标识符）。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CredentialRef } from '@deepseek-ai/dsh-credentials'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { Config } from './config.ts'

/**
 * 解析一个凭据引用。优先走 ctx.credentials（凭据缝隙：环境/文件提供者），
 * ref 缺省时回退到同名环境变量（与本地提供者的 env 层一致）。
 */
export async function resolveSecret(
  ctx: Context, ref: string | undefined,
): Promise<string> {
  if (ref) {
    let parsed: CredentialRef
    try {
      parsed = credentialRef(ref)
    } catch {
      return ''
    }
    const resolved = await ctx.credentials.resolve(parsed)
    if (resolved) return resolved.value
  }
  return ''
}

export async function resolveServiceToken(ctx: Context, config: Config): Promise<string> {
  return resolveSecret(ctx, config.serviceTokenRef ?? 'CODE_DEFOG_SERVICE_TOKEN')
}

/** 仅 approve 工具调用。调用方必须在 finally 中置空局部引用。 */
export async function resolveApprovalKey(ctx: Context, config: Config): Promise<string> {
  return resolveSecret(ctx, config.approvalKeyRef ?? 'CODE_DEFOG_APPROVAL_KEY')
}
