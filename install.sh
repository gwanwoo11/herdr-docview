#!/bin/sh
# Copy docview into Herdr's mods folder, then check it. Run it again after
# editing: only changed files are copied, and Herdr reloads the mod on save.
#   --skill   also install the docview-render agent skill into ~/.agents/skills
set -e
repo=$(cd "$(dirname "$0")" && pwd)
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}

for mod in docview docview-slots; do
  src="$repo/mods/$mod"
  dst="$app/mods/$mod"
  mkdir -p "$dst"
  (cd "$src" && find . -type f ! -name gpui-kit.d.ts ! -name jsconfig.json ! -name 'v[0-9]*') | while IFS= read -r f; do
    mkdir -p "$(dirname "$dst/$f")"
    cmp -s "$src/$f" "$dst/$f" || { cp "$src/$f" "$dst/$f"; echo "updated mods/$mod/${f#./}"; }
  done
  # Drop files removed from the repo; keep what Herdr and the panel write.
  (cd "$dst" && find . -type f ! -name gpui-kit.d.ts ! -name jsconfig.json ! -name 'v[0-9]*') | while IFS= read -r f; do
    [ -e "$src/$f" ] || { rm "$dst/$f"; echo "removed mods/$mod/${f#./}"; }
  done
done

if [ "${1:-}" = "--skill" ]; then
  skills=${AGENTS_SKILLS_DIR:-$HOME/.agents/skills}
  mkdir -p "$skills"
  rm -rf "$skills/docview-render"
  cp -R "$repo/skills/docview-render" "$skills/docview-render"
  echo "skill installed: $skills/docview-render"
fi

if command -v herdr-app >/dev/null 2>&1; then
  herdr-app check "$app/mods/docview"
else
  echo "Installed into $app/mods. Run: herdr-app check $app/mods/docview"
fi
