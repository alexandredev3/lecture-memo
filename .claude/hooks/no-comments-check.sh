#!/bin/bash

set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"
git rev-parse --git-dir >/dev/null 2>&1 || exit 0

input=$(cat)
seen_file="$(git rev-parse --git-dir)/no-comments-seen"

base=$(git merge-base HEAD main 2>/dev/null || git rev-parse HEAD)
paths=('*.js' '*.ts' '*.css' '*.html' '*.sh' ':!extension/vendor/**' ':!server/data/**' ':!server/models/**')
comment='^[[:space:]]*(//|/\*|\*([[:space:]]|/|$)|#([[:space:]]|$)|<!--)'

added=$(
  {
    git diff --no-color --no-ext-diff -U0 "$base" -- "${paths[@]}" | grep -E '^\+' | grep -vE '^\+\+\+' | sed 's/^+//' | grep -E "$comment" || true
    git ls-files -z --others --exclude-standard -- "${paths[@]}" | xargs -0 grep -hE "$comment" 2>/dev/null || true
  }
)
[ -z "$added" ] && exit 0

fingerprint=$(printf '%s' "$added" | git hash-object --stdin)

if printf '%s' "$input" | grep -qE '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  printf '%s\n' "$fingerprint" >"$seen_file"
  exit 0
fi

[ -f "$seen_file" ] && [ "$(cat "$seen_file")" = "$fingerprint" ] && exit 0
printf '%s\n' "$fingerprint" >"$seen_file"

count=$(printf '%s\n' "$added" | wc -l | tr -d ' ')
printf '{"decision":"block","reason":"The diff against main adds %s comment lines that have not been reviewed. Run /vibestack:no-comments on it before finishing. If the vibestack plugin is not installed, say so and stop."}\n' "$count"
