// Files on any machine: list a folder, stat a file, bring a remote file into
// the local cache, open a file in its default app, save a copy to Downloads.
// Remote bytes travel as base64 text (herdr-core's exec output is a UTF-8
// string, cut at 8 MiB), one chunk per call, and are decoded on this computer.
import { createHash } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { appHome, home } from "herdr";
import { localOS, osOf, run, why } from "./sys.js";

export const PREVIEW_LIMIT = 300 * 1000 * 1000;
const CHUNK = 5000000; // base64 of 5 MB is 6.7 MB, under exec's 8 MiB
const MAX_ENTRIES = 1000;

export function dataDir(name) {
  return `${appHome()}/data/docview/${name}`;
}

export function baseName(path) {
  return String(path).split(/[\\/]/).filter(Boolean).pop() ?? String(path);
}

export function extension(path) {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function join(dir, name) {
  if (!dir) return name;
  return /[\\/]$/.test(dir) ? dir + name : `${dir}/${name}`;
}

export function isAbsolute(path) {
  return /^([\\/]|[A-Za-z]:[\\/]|~)/.test(path);
}

export function keyOf(source, stat) {
  return createHash("sha256").update(`${source.on ?? ""}\0${source.path}\0${stat.size}\0${stat.mtime}`).digest("hex").slice(0, 32);
}

// [{ name, dir }], folders first, at most 1000.
export async function listFolder(on, path) {
  const r = await run(on, {
    unix: 'cd "$1" 2>/dev/null || { echo "Cannot open this folder" >&2; exit 1; }; n=0; for p in * .[!.]* ..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; case "$p" in .git|.DS_Store) continue;; esac; if [ -d "$p" ]; then printf "d\\t%s\\n" "$p"; else printf "f\\t%s\\n" "$p"; fi; n=$((n+1)); [ "$n" -ge "$2" ] && break; done; exit 0',
    win: "param($p, $max) Get-ChildItem -LiteralPath $p -Force | Where-Object { $_.Name -ne '.git' } | Select-Object -First ([int]$max) | ForEach-Object { if ($_.PSIsContainer) { \"d`t$($_.Name)\" } else { \"f`t$($_.Name)\" } }",
  }, [path, MAX_ENTRIES], { timeout: 30000 });
  if (r.code !== 0) throw new Error(why(r, "Cannot open this folder"));
  const out = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab < 1) continue;
    out.push({ name: line.slice(tab + 1), dir: line[0] === "d" });
  }
  return out.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) : a.dir ? -1 : 1));
}

// { size, mtime, dir } or null when it isn't there.
export async function statFile(on, path) {
  const r = await run(on, {
    unix: '[ -e "$1" ] || exit 1; if [ -d "$1" ]; then echo "d 0 0"; else s=$(stat -c "%s %Y" "$1" 2>/dev/null || stat -f "%z %m" "$1") || exit 1; echo "f $s"; fi',
    win: "param($p) if (-not (Test-Path -LiteralPath $p)) { exit 1 }; $i = Get-Item -LiteralPath $p -Force; if ($i.PSIsContainer) { 'd 0 0' } else { \"f $($i.Length) $([DateTimeOffset]::new($i.LastWriteTimeUtc).ToUnixTimeSeconds())\" }",
  }, [path]).catch(() => null);
  if (!r || r.code !== 0) return null;
  const [kind, size, mtime] = r.stdout.trim().split(/\s+/);
  if (!Number.isFinite(Number(size))) return null;
  return { dir: kind === "d", size: Number(size), mtime: Number(mtime) };
}

export async function copyLocal(from, to) {
  const r = await run(null, {
    unix: 'cp -f "$1" "$2.tmp" && mv -f "$2.tmp" "$2"',
    win: "param($from, $to) Copy-Item -Force -LiteralPath $from -Destination \"$to.tmp\"; Move-Item -Force -LiteralPath \"$to.tmp\" -Destination $to",
  }, [from, to]);
  if (r.code !== 0) throw new Error(why(r, "Could not copy the file"));
}

export async function removeLocal(path) {
  await run(null, {
    unix: 'rm -rf -- "$1"',
    win: "param($p) Remove-Item -Recurse -Force -LiteralPath $p -ErrorAction SilentlyContinue",
  }, [path]).catch(() => {});
}

const fetching = new Map();

// A local path for the file: its own path here, or a cached copy of a remote one.
// onProgress(got, total) follows the transfer. limit refuses bigger files.
export async function localCopy(source, stat, onProgress, limit = PREVIEW_LIMIT) {
  if (!source.on) return source.path;
  if (limit && stat.size > limit) {
    const error = new Error("Too large to preview");
    error.code = "too-large";
    throw error;
  }
  const ext = extension(source.path);
  const key = keyOf(source, stat);
  const cache = dataDir("cache");
  const out = `${cache}/${key}${ext ? "." + ext : ""}`;
  const have = await statFile(null, out);
  if (have && have.size === stat.size) return out;
  if (!fetching.has(out)) {
    const job = (async () => {
      const parts = `${out}.parts`;
      await removeLocal(parts);
      await mkdir(parts, { recursive: true });
      const remoteOS = await osOf(source.on);
      const count = Math.ceil(stat.size / CHUNK);
      for (let i = 0; i < count; i++) {
        const r = await run(source.on, {
          unix: 'dd if="$1" bs="$2" skip="$3" count=1 2>/dev/null | base64',
          win: "param($p, $n, $i) $f = [IO.File]::Open($p, 'Open', 'Read', 'ReadWrite'); try { [void]$f.Seek([long]$n * [long]$i, 0); $b = New-Object byte[] ([int]$n); $t = 0; while ($t -lt $b.Length) { $k = $f.Read($b, $t, $b.Length - $t); if ($k -le 0) { break }; $t += $k }; [Console]::Out.Write([Convert]::ToBase64String($b, 0, $t)) } finally { $f.Close() }",
        }, [source.path, CHUNK, i], { timeout: 180000 });
        if (r.code !== 0 || !r.stdout) throw new Error(why(r, remoteOS === "windows" ? "Could not read the file" : "Could not read the file (needs sh, dd and base64 there)"));
        await writeFile(`${parts}/${i}`, r.stdout);
        onProgress?.(Math.min(stat.size, (i + 1) * CHUNK), stat.size);
      }
      const r = await run(null, {
        unix: 'out="$1"; dir="$2"; : > "$out.tmp" || exit 1; i=0; while [ -f "$dir/$i" ]; do base64 --decode < "$dir/$i" >> "$out.tmp" || base64 -d < "$dir/$i" >> "$out.tmp" || exit 1; i=$((i+1)); done; mv -f "$out.tmp" "$out" && rm -rf "$dir"',
        win: "param($out, $dir) $fs = [IO.File]::Create(\"$out.tmp\"); try { $i = 0; while (Test-Path -LiteralPath \"$dir/$i\") { $b = [Convert]::FromBase64String([IO.File]::ReadAllText(\"$dir/$i\")); $fs.Write($b, 0, $b.Length); $i++ } } finally { $fs.Close() }; Move-Item -Force -LiteralPath \"$out.tmp\" -Destination $out; Remove-Item -Recurse -Force -LiteralPath $dir",
      }, [out, parts], { timeout: 180000 });
      if (r.code !== 0) throw new Error(why(r, "Could not store the file"));
      const got = await statFile(null, out);
      if (!got || got.size !== stat.size) throw new Error("The copy doesn't match the file's size");
      pruneCache();
      return out;
    })();
    fetching.set(out, job);
    job.then(() => fetching.delete(out), () => fetching.delete(out));
  }
  return fetching.get(out);
}

let prunedAt = 0;
// Keep the cache under 200 files and 1 GB, newest first.
export function pruneCache() {
  if (Date.now() - prunedAt < 60000) return;
  prunedAt = Date.now();
  run(null, {
    unix: 'cd "$1" 2>/dev/null || exit 0; n=0; total=0; ls -t | while IFS= read -r f; do n=$((n+1)); s=$(du -sk -- "$f" | cut -f1); total=$((total+s)); if [ "$n" -gt 200 ] || [ "$total" -gt 1000000 ]; then rm -rf -- "$f"; fi; done',
    win: "param($dir) if (-not (Test-Path -LiteralPath $dir)) { return }; $total = 0; $n = 0; Get-ChildItem -LiteralPath $dir | Sort-Object LastWriteTime -Descending | ForEach-Object { $n++; $total += $_.Length; if ($n -gt 200 -or $total -gt 1GB) { Remove-Item -Recurse -Force -LiteralPath $_.FullName } }",
  }, [dataDir("cache")]).catch(() => {});
}

// Open in the default app of this computer.
export async function openLocal(path) {
  const os = localOS();
  const r = await run(null, {
    unix: os === "macos" ? 'open "$1"' : 'command -v xdg-open >/dev/null || { echo "xdg-open is not installed" >&2; exit 1; }; (setsid xdg-open "$1" >/dev/null 2>&1 &) ; exit 0',
    win: "param($p) Start-Process -FilePath $p",
  }, [path]);
  if (r.code !== 0) throw new Error(why(r, "Could not open the file"));
}

// Copy into ~/Downloads without overwriting; returns where it went.
export async function saveToDownloads(path, name) {
  const r = await run(null, {
    unix: 'dir="$3/Downloads"; mkdir -p "$dir"; base="${2%.*}"; ext="${2##*.}"; [ "$base" = "$2" ] && ext="" || ext=".$ext"; dest="$dir/$2"; n=1; while [ -e "$dest" ]; do dest="$dir/$base ($n)$ext"; n=$((n+1)); done; cp "$1" "$dest" && printf %s "$dest"',
    win: "param($src, $name, $userHome) $dir = Join-Path $userHome 'Downloads'; New-Item -ItemType Directory -Force -Path $dir | Out-Null; $base = [IO.Path]::GetFileNameWithoutExtension($name); $ext = [IO.Path]::GetExtension($name); $dest = Join-Path $dir $name; $n = 1; while (Test-Path -LiteralPath $dest) { $dest = Join-Path $dir \"$base ($n)$ext\"; $n++ }; Copy-Item -LiteralPath $src -Destination $dest; [Console]::Out.Write($dest)",
  }, [path, name, home()]);
  if (r.code !== 0) throw new Error(why(r, "Could not save the file"));
  return r.stdout.trim();
}
