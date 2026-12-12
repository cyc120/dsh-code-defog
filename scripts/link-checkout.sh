#!/usr/bin/env bash
# 把本仓库 link 到本地 DSH checkout，用于 typecheck 与联调。
# 用法: ./scripts/link-checkout.sh /path/to/deepseek-harness
set -euo pipefail
DH=$(cd "${1:?用法: link-checkout.sh /path/to/deepseek-harness [--types-only]}" && pwd)
if [[ ! -x "$DH/node_modules/.bin/tsc" || ! -d "$DH/packages/core/tools" ]]; then
  echo "请先在 deepseek-harness 仓库安装依赖并完成构建" >&2
  exit 1
fi
REPO=$(cd "$(dirname "$0")/.." && pwd)

HOST=$REPO/packages/core/dsh-code-defog/node_modules/@deepseek-ai
UI=$REPO/packages/client/dsh-code-defog-ui/node_modules
mkdir -p "$HOST" "$UI/@deepseek-ai" "$UI/@types"

# Host 包依赖
ln -sfn "$DH/vendor/cordis" "$HOST/cordis"
ln -sfn "$DH/vendor/schemastery" "$HOST/schemastery"
ln -sfn "$DH/packages/core/tools" "$HOST/dsh-tools"
ln -sfn "$DH/packages/credentials/credentials" "$HOST/dsh-credentials"
ln -sfn "$DH/packages/interaction/user-approval" "$HOST/dsh-user-approval"
ln -sfn "$DH/packages/jobs/jobs" "$HOST/dsh-jobs"
ln -sfn "$DH/packages/core/session" "$HOST/dsh-session"
ln -sfn "$DH/packages/util/brand" "$HOST/dsh-brand"
ln -sfn "$DH/packages/util/values" "$HOST/dsh-util-values"
mkdir -p "$REPO/packages/core/dsh-code-defog/node_modules/@types"
ln -sfn "$DH/node_modules/@types/node" "$REPO/packages/core/dsh-code-defog/node_modules/@types/node"

# UI 包依赖
ln -sfn "$DH/vendor/cordis" "$UI/@deepseek-ai/cordis"
ln -sfn "$DH/packages/core/session" "$UI/@deepseek-ai/dsh-session"
ln -sfn "$DH/packages/client/ui-chat" "$UI/@deepseek-ai/dsh-client-ui-chat"
ln -sfn "$DH/packages/client/ui-renderer" "$UI/@deepseek-ai/dsh-client-ui-renderer"
ln -sfn "$DH/packages/client/ui-conversation" "$UI/@deepseek-ai/dsh-client-ui-conversation"
ln -sfn "$DH/packages/client/ui-slots" "$UI/@deepseek-ai/dsh-client-ui-slots"
ln -sfn "$DH/packages/client/locale" "$UI/@deepseek-ai/dsh-client-locale"
ln -sfn "$DH/packages/client/ui-theme/node_modules/react" "$UI/react"
ln -sfn "$DH/node_modules/@types/node" "$UI/@types/node"
ln -sfn "$DH/packages/client/ui-theme/node_modules/@types/react" "$UI/@types/react"

# workspace 装配 symlink（供 cordis.yml 以 workspace 包名装配时使用）
if [[ ${2:-} != --types-only ]]; then
  mkdir -p "$DH/packages/support"
  ln -sfn "$REPO/packages/core/dsh-code-defog" "$DH/packages/support/dsh-code-defog"
  ln -sfn "$REPO/packages/client/dsh-code-defog-ui" "$DH/packages/client/dsh-code-defog-ui"
fi

echo "链接完成。typecheck:"
echo "  $DH/node_modules/.bin/tsc -p $REPO/packages/core/dsh-code-defog/tsconfig.json"
echo "  $DH/node_modules/.bin/tsc -p $REPO/packages/client/dsh-code-defog-ui/tsconfig.json"