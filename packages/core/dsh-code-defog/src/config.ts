import { Schema } from '@deepseek-ai/schemastery'

/**
 * 插件配置。秘密一律用「引用」（CredentialRef / env: 前缀）表达，
 * 由 ctx.credentials 在操作边界解析——配置文件中永不出现秘密值。
 */
export interface Config {
  /** 显式 daemon 地址（http://127.0.0.1:port）；空 = 从 code-defog service.json 发现 */
  baseUrl?: string
  /** service token 凭据引用，如 'env:CODE_DEFOG_SERVICE_TOKEN' */
  serviceTokenRef?: string
  /** 人工审批密钥凭据引用——仅在 approve 工具 execute 内解析一次 */
  approvalKeyRef?: string
  /** 允许审查的 workspace 白名单；空 = 跟随 daemon 已注册监控项目 */
  allowedProjects?: string[]
  requestTimeoutMs: number
}

export const Config: Schema<Config> = Schema.object({
  baseUrl: Schema.string().role('secret').description('空 = 从 service.json 发现'),
  serviceTokenRef: Schema.string().description("凭据引用，如 'env:CODE_DEFOG_SERVICE_TOKEN'"),
  approvalKeyRef: Schema.string().role('secret').description("审批密钥引用，如 'env:CODE_DEFOG_APPROVAL_KEY'"),
  allowedProjects: Schema.array(Schema.string()).description('workspace 白名单；空 = 跟随 daemon 注册表'),
  requestTimeoutMs: Schema.number().min(1000).max(300000).default(30000),
})
