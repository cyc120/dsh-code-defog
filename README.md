# dsh-code-defog

**code-defog × DeepSeek Harness 原生插件（路径 C）**：把 [code-defog](https://github.com/cyc120/code-defog)
本机审查 daemon 的能力以 Cordis 插件形式接入 DSH，包含模型面工具与 Web UI 节点，
并完整保留「Agent 不能自己批准自己」的双层审批。

> 详细设计见 code-defog 仓库 `docs/dsh-path-c-integration.md`；
> 本仓库另附 `docs/`（M0 对齐清单 + UI 设计说明）。

## 包结构

| 包 | 职责 | 入口 |
|---|---|---|
| `packages/core/dsh-code-defog` | 7 个模型面工具 + DaemonClient + 跨语言哈希链校验 | Host 插件（cordis.yml 装配） |
| `packages/client/dsh-code-defog-ui` | 审查进度节点、Case 卡片、DSW 设计令牌样式 | Web 客户端插件（`dsh.client` 声明） |

## 七个工具

| 工具 | 类型 | 说明 |
|---|---|---|
| `code_defog_list_cases` | 只读 | Case 队列 |
| `code_defog_case_evidence` | 只读 | 完整证据（来源/运行/工具链/审批/制品/复盘） |
| `code_defog_code_graph` | 只读 | 确定性代码地图（默认不含源码） |
| `code_defog_review_run` | 后台任务 | 全项目审查（ctx.jobs，SSE/轮询驱动进度节点） |
| `code_defog_review_status` | 只读 | 最近审查的任务图与发现 |
| `code_defog_verify_chain` | 纯本地 | 哈希链篡改校验（与 Python daemon 逐字节对齐，金样本锁定） |
| `code_defog_approve` | 双层审批 | DSH `ctx.approval`（fail-closed）+ daemon 一次性授权 |

## 安全性质

- 配置只写**引用**：`serviceTokenRef` / `approvalKeyRef` 经 `ctx.credentials` 在操作边界解析
- 审批密钥只在 approve 工具 execute 内解析一次，`finally` 置空引用，绝不进入输出/卡片/日志
- 一次性 approval_token 只在同一闭包内流转，消费即失效
- 双层门任一拒绝即 fail-closed：DSH 会话策略 `never` → `rejected`；daemon 状态机/target_ref 绑定再次把关

## 装配

```yaml
# 并入你的 cordis.yml
- id: code-defog
  name: 'dsh-code-defog'
  config:
    serviceTokenRef: 'env:CODE_DEFOG_SERVICE_TOKEN'
    approvalKeyRef: 'env:CODE_DEFOG_APPROVAL_KEY'
```

前置：`python -m daemon.serve`（code-defog）已运行；未运行时工具返回结构化 `unavailable`。

## 开发工作流（对本地 DSH checkout）

```sh
# 1. 安装依赖并把本仓库 link 进 DSH checkout
cd /path/to/deepseek-harness && pnpm install
cd /path/to/dsh-code-defog && pnpm install
pnpm link --dir /path/to/deepseek-harness packages/core/dsh-code-defog

# 2. 编译与测试（纯模块可脱离 DSH 直接验证）
pnpm --filter dsh-code-defog build
node --experimental-strip-types --test packages/core/dsh-code-defog/tests/chain.test.ts

# 3. DSH Web 端联调（UI 包 HMR：dev:web 重建客户端插件包）
cd /path/to/deepseek-harness && pnpm run dev:web
```

## 状态

- ✅ `chain.ts` 跨语言金样本测试通过（与真实 daemon 逐字节一致）
- ✅ M0 对齐完成：两包在本地 DSH checkout（deepseek-harness）上 typecheck 零错误；
  `ctx.credentials.resolve` / `ctx.jobs.start` / `ctx.approval.request` /
  会话事件发布与 ConversationNodeDefinition 宿主注册均按 checkout 源码对齐
  （详见 `docs/m0-alignment.md`）
- ⏳ M4 遗留：键控 `conversation.chat.node` 渲染器与 `conversation.details.tool` 详情面板
  （组件已备好，v1 走通用节点回退，见 `docs/m0-alignment.md`）

## License

MIT
