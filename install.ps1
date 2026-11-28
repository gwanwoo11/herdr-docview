# Copy docview into Herdr's mods folder on Windows, then check it.
#   -Skill   also install the docview-render agent skill into ~/.agents/skills
param([switch]$Skill)
$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
$app = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config\herdr-app' }
foreach ($mod in 'docview', 'docview-slots') {
  $src = Join-Path $repo "mods\$mod"
  $dst = Join-Path $app "mods\$mod"
  New-Item -ItemType Directory -Force -Path $dst | Out-Null
  Get-ChildItem -LiteralPath $src -File -Recurse | Where-Object { $_.Name -notin 'gpui-kit.d.ts', 'jsconfig.json' -and $_.Name -notmatch '^v[0-9]' } | ForEach-Object {
    $target = Join-Path $dst $_.FullName.Substring($src.Length + 1)
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    if (-not (Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $_.FullName).Hash -ne (Get-FileHash -LiteralPath $target).Hash) {
      Copy-Item -Force -LiteralPath $_.FullName -Destination $target
      "updated mods\$mod\$($_.FullName.Substring($src.Length + 1))"
    }
  }
  # Drop files removed from the repo; keep what Herdr and the panel write.
  Get-ChildItem -LiteralPath $dst -File -Recurse | Where-Object { $_.Name -notin 'gpui-kit.d.ts', 'jsconfig.json' -and $_.Name -notmatch '^v[0-9]' } | ForEach-Object {
    $rel = $_.FullName.Substring($dst.Length + 1)
    if (-not (Test-Path -LiteralPath (Join-Path $src $rel))) { Remove-Item -Force -LiteralPath $_.FullName; "removed mods\$mod\$rel" }
  }
}
if ($Skill) {
  $skills = Join-Path $HOME '.agents\skills'
  New-Item -ItemType Directory -Force -Path $skills | Out-Null
  Remove-Item -Recurse -Force -LiteralPath (Join-Path $skills 'docview-render') -ErrorAction SilentlyContinue
  Copy-Item -Recurse -LiteralPath (Join-Path $repo 'skills\docview-render') -Destination (Join-Path $skills 'docview-render')
  "skill installed: $(Join-Path $skills 'docview-render')"
}
if (Get-Command herdr-app -ErrorAction SilentlyContinue) { herdr-app check (Join-Path $app 'mods\docview') }
else { "Installed into $app\mods. Run: herdr-app check $app\mods\docview" }
