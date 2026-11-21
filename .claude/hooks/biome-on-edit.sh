#!/bin/bash
# PostToolUse: 編集した TypeScript、JavaScript、JSON のファイルを Biome で整形し、自動修正できない違反をコーディングエージェントに返す。
set -u

file="$(jq -r '.tool_input.file_path // empty')"
project="${CLAUDE_PROJECT_DIR:-$(pwd)}"

case "$file" in
  "$project"/*.ts | "$project"/*.tsx | "$project"/*.js | "$project"/*.mjs | "$project"/*.json) ;;
  *) exit 0 ;;
esac
[ -f "$file" ] || exit 0

cd "$project" || exit 0

if ! out="$(pnpm exec biome check --write --no-errors-on-unmatched --reporter=concise "$file" 2>&1)"; then
  {
    echo "$out" | tail -n 40
    echo "Biome の違反が残っています。docs/guidelines.md の原則 1 に従い、biome-ignore を追加せず、コードの構造を修正して解消してください。"
  } >&2
  exit 2
fi
exit 0
