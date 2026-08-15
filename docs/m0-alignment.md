# M0 对齐清单

本插件为独立仓库开发，以下 DSH 缝隙的**确切签名**需在首次对 DSH checkout
编译时对齐（源码中均已标注 `M0 对齐` 注释）。依据文档：

| # | 缝隙 | 当前用法 | 对齐来源 | 备注 |
|---|---|---|---|---|
| 1 | 凭据解析 | `ctx.credentials.resolve(ref)` | docs/subsystems/credentials.md | 若为异步且 ref 需 `CredentialRef` 品牌类型，调整 credentials.ts |
| 2 | 审批请求 | `ctx.approval.request({agent,toolName,callId,reason,signal})` → `allowed-once` | docs/subsystems/approval.md | 结果闭集已确认：allowed-once/rejected/cancelled/unavailable |
| 3 | 后台任务 | `ctx.jobs.start({kind,label,owner,run})`，run 收 task 控制器（done/cancel） | docs/cookbook/adding-a-tool.md | 对齐 task 控制器的可用方法 |
| 4 | 会话事件发布 | `ctx.emit?.(event, data)` 占位 | docs/cookbook/adding-a-conversation-node.md | 改为 agent 的会话事件 API（SessionEventMap 声明已就位） |
| 5 | ConversationNode 宿主注册 | `ctx.conversationNodes?.register?.(def)` 占位 | 同上 | Definition 字段（match/fold）以 cookbook 为准 |
| 6 | locale 命名空间 | `locale.namespace` 槽 + zhCN/en | packages/client/locale | 对齐 locale 系统的注册形态 |

## M0 验收

1. `pnpm --filter dsh-code-defog typecheck`（link 进 checkout 后）零错误
2. `node --experimental-strip-types --test packages/core/dsh-code-defog/tests/chain.test.ts` 全过
3. cordis.yml 装配后，DSH 会话可见 7 个工具（Code Mode 可用 `tools.code_defog_*`）
4. UI：启动 `code_defog_review_run` 出现审查节点；`code_defog_approve` 触发 DSH 审批面板
