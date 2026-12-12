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
# 1. 使用已经安装依赖且已构建的 DSH checkout。只在本项目内建立类型依赖链接。
DH=/path/to/deepseek-harness
./scripts/link-checkout.sh "$DH" --types-only
"$DH/node_modules/.bin/tsc" -p packages/core/dsh-code-defog/tsconfig.json
"$DH/node_modules/.bin/tsc" -p packages/client/dsh-code-defog-ui/tsconfig.json

# 2. 纯模块回归测试无需安装 DSH，使用 Node.js 22.6+。
node --experimental-strip-types --test packages/*/*/tests/*.test.*

# 3. 需要联调时，额外在 DSH 的 packages/support 下建立插件链接。
./scripts/link-checkout.sh "$DH"
cd "$DH" && pnpm run dev:web
```

## 状态

- ✅ `chain.ts` 跨语言金样本测试通过（与真实 daemon 逐字节一致）
- 核心和 UI 包按 DeepSeek Harness `fb2c4b9e69` 的 API 进行类型检查。旧版
  `dsh-client-runtime` 由 `ui-conversation`、`ui-chat` 和 `ui-renderer` 接替。
- 审查节点通过 `ctx.uiConversation.events` 注册，`conversation.chat.node` 按
  `code-defog-review` 渲染。工具详情仍由宿主显示。
- 证据链校验要求 Case 与请求匹配、序号从 1 连续递增。存在末端锚点且记录为空时校验失败。
  旧版无锚点记录仍校验逐行哈希，但无法据此判断是否丢失了末尾的记录。

## License

MIT
