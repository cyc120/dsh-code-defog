# M0 对齐清单（历史记录）

> 本文记录旧版 DSH 的接口形态。新版类型依赖、注册方式和验证命令见 [README](../README.md#状态)。

> 2026-08-15：两个包均已在本地 DSH checkout（deepseek-harness）上
> **typecheck 零错误**。缝隙对齐依据全部来自 checkout 源码，而非文档转述。

## 已对齐（可直接编译）

| 缝隙 | 实际 API（checkout 源码） | 本仓库实现 |
|---|---|---|
| 工具注册 | `defineTool`（dsh-tools/src/schema.ts）：parameters 逐属性 spec；output.schema 对象必须 `additionalProperties`；`run_in_background` 已不存在 | tools.ts 七个工具，输出用信封 + `{type:'json'}` 字段 |
| 后台任务 | `ctx.jobs.start({kind,label,outputLimitBytes,owner,run()→JobHooks})`，`run` 同步返回 `{cancel,done,readOutput}`；`JobKind` 经 `JobKindMap` 增强 | review_run 在 run() 内启动 drive；events.ts 增强 `JobKindMap` |
| 审批 | `ctx.approval.request({agent,toolName,callId?,reason?,signal?}) → ApprovalOutcome`（fail-closed） | approve 工具双层门；`outcome !== 'allowed-once'` 一律 denied |
| 凭据 | `ctx.credentials.resolve(ref: CredentialRef): Promise<ResolvedCredential\|undefined>`；ref 为环境变量风格名（POSIX 标识符，无 env: 前缀） | credentials.ts 按引用解析，缺省回退同名环境变量 |
| 会话事件 | `agent.session.append(type, data)`（Session 类，append-only log） | review/start|progress|end 三事件 + `@deepseek-ai/dsh-session/types` SessionEventMap 增强 |
| 会话节点 | `ctx.conversationEvents.register(def)`；Definition = `{kind,target,match,start,update,publication,buildViewNode}` | UI 包定义 `code-defog-review` 节点（match/start/update/buildViewNode 全部实现） |
| 数据映射 | `ChatNodeDataMap`（ui-conversation/client）增强 + `buildViewNode` 返回 `ChatConversationViewNode` | ReviewChatData 类型闭环 |
| locale | `ctx.locale.register(NS,{zh,en})` + `LocaleNamespaceMap` 增强 + side-effect 类型导入 | zh/en 双语命名空间 |
| 工具卡片 | 宿主工具 `presentCall/presentResult` 声明纯数据意图（generic/kind/rawInput/content） | 七个工具全部带卡片意图 |

## 遗留（M4，均已标注）

| 项 | 说明 |
|---|---|
| 键控 `conversation.chat.node` 渲染器 | 需要 `inject` 工厂装配 `ChatNodeOwnerProps`（openFile/inspectCall/forkAt/loadImage/fileMentions，来自 workspaces/connection 服务）。v1 走通用节点回退，ReviewNode/CaseCard 组件已备好 |
| `conversation.details.tool` 详情面板 | 单槽位全局唯一，需承担所有工具输出的渲染；v1 用 presenters 卡片即可 |

## 验收命令

```sh
./scripts/link-checkout.sh /path/to/deepseek-harness
DH=/path/to/deepseek-harness
$DH/node_modules/.bin/tsc -p packages/core/dsh-code-defog/tsconfig.json      # EXIT=0 ✓
$DH/node_modules/.bin/tsc -p packages/client/dsh-code-defog-ui/tsconfig.json # EXIT=0 ✓
node --experimental-strip-types --test packages/core/dsh-code-defog/tests/chain.test.ts # 5/5 ✓
```
