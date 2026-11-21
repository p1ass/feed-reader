#!/bin/bash
# Stop: 停止の前に pnpm lint を実行し、失敗したら停止を差し戻して作業を継続する。
set -u

input="$(cat)"
session="$(jq -r '.session_id // "unknown"' <<<"$input")"
continuing="$(jq -r '.stop_hook_active // false' <<<"$input")"
max_blocks=3
counter="${TMPDIR:-/tmp}/claude-lint-before-stop-${session}"

cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" || exit 0

if [ -z "$(git status --porcelain 2>/dev/null)" ]; then
  exit 0
fi

if out="$(pnpm lint 2>&1)"; then
  /bin/rm -f "$counter"
  exit 0
fi

# stop_hook_active が false なら人間の入力の後の最初の停止のため、差し戻しの回数をリセットする。
if [ "$continuing" = "true" ] && [ -f "$counter" ]; then
  count=$(($(cat "$counter") + 1))
else
  count=1
fi
echo "$count" >"$counter"

if [ "$count" -gt "$max_blocks" ]; then
  /bin/rm -f "$counter"
  jq -n --arg msg "停止を ${max_blocks} 回差し戻した後も pnpm lint が失敗したため、停止を許可しました。残った違反を確認してください。" '{systemMessage: $msg}'
  exit 0
fi

{
  echo "$out" | tail -n 60
  echo "pnpm lint が失敗しました（停止の差し戻し ${count}/${max_blocks} 回目）。違反を修正してから作業を終えてください。ツールや依存パッケージが未導入なら pnpm install を実行してください。修正できない違反は、理由を添えて人間に報告してください。"
} >&2
exit 2
