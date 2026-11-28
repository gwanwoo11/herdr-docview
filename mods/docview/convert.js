// Documents to PDF on this computer: Office files through LibreOffice, Hancom
// files through rhwp. One conversion at a time, cached by the file's key.
import { mkdir, writeFile } from "fs/promises";
import { home } from "herdr";
import { dataDir, removeLocal, statFile } from "./files.js";
import { localOS, run, why } from "./sys.js";

export const OFFICE = new Set(["doc", "docx", "docm", "dot", "dotx", "rtf", "odt", "xls", "xlsx", "xlsm", "xlsb", "ods", "ppt", "pptx", "pptm", "pps", "ppsx", "odp"]);
export const HANCOM = new Set(["hwp", "hwpx", "hml"]);
const SHEETS = new Set(["xls", "xlsx", "xlsm", "xlsb", "ods"]);

let queue = Promise.resolve();
const jobs = new Map();

function once(out, work) {
  if (!jobs.has(out)) {
    const job = (queue = queue.catch(() => {}).then(async () => {
      const have = await statFile(null, out);
      return have?.size > 0 ? out : work();
    }));
    jobs.set(out, job);
    job.then(() => jobs.delete(out), () => jobs.delete(out));
  }
  return jobs.get(out);
}

// ---- LibreOffice ----

async function findSoffice() {
  const r = await run(null, {
    unix: 'for p in "/Applications/LibreOffice.app/Contents/MacOS/soffice" "$1/Applications/LibreOffice.app/Contents/MacOS/soffice"; do [ -x "$p" ] && { printf %s "$p"; exit 0; }; done; command -v soffice || command -v libreoffice',
    win: "$c = @(\"$env:ProgramFiles\\LibreOffice\\program\\soffice.com\", \"${env:ProgramFiles(x86)}\\LibreOffice\\program\\soffice.com\") + @((Get-Command soffice.com, soffice -ErrorAction SilentlyContinue).Source); $p = $c | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1; if ($p) { [Console]::Out.Write($p) } else { exit 1 }",
  }, [home()]).catch(() => null);
  return r?.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

function xml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Headless soffice on macOS finds fonts through its bundled fontconfig, which
// knows no macOS font folders: without this file, CJK text disappears.
function macFonts(dir, soffice) {
  const own = soffice.replace(/\/MacOS\/soffice$/, "/Resources/fonts/truetype");
  const sans = "Apple SD Gothic Neo", serif = "AppleMyungjo";
  const aliases = {
    "Malgun Gothic": sans, "맑은 고딕": sans, Gulim: sans, "굴림": sans, Dotum: sans, "돋움": sans,
    NanumGothic: sans, "나눔고딕": sans, "함초롬돋움": sans, Batang: serif, "바탕": serif,
    Gungsuh: serif, "궁서": serif, NanumMyeongjo: serif, "나눔명조": serif, "함초롬바탕": serif,
  };
  return `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>/System/Library/Fonts</dir>
  <dir>/System/Library/Fonts/Supplemental</dir>
  <dir>/Library/Fonts</dir>
  <dir>~/Library/Fonts</dir>
  <dir>${xml(own)}</dir>
  <cachedir>${xml(dir)}/fontcache</cachedir>
  <include ignore_missing="yes">${xml(own)}/fc_local.conf</include>
${Object.entries(aliases).map(([from, to]) => `  <alias binding="same"><family>${xml(from)}</family><prefer><family>${to}</family></prefer></alias>`).join("\n")}
  <alias><family>sans-serif</family><prefer><family>Helvetica Neue</family><family>${sans}</family></prefer></alias>
  <alias><family>serif</family><prefer><family>Times New Roman</family><family>${serif}</family></prefer></alias>
  <alias><family>monospace</family><prefer><family>Menlo</family><family>${sans}</family></prefer></alias>
  <match target="pattern"><test name="lang" compare="contains"><string>ko</string></test><edit name="family" mode="append"><string>${sans}</string></edit></match>
</fontconfig>
`;
}

// Korean as LibreOffice's CJK default, so unmarked CJK text uses Korean forms.
const CJK_LOCALE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Linguistic/General"><prop oor:name="DefaultLocale_CJK" oor:op="fuse"><value>ko-KR</value></prop></item>
</oor:items>
`;

function fileUrl(path) {
  const p = path.replace(/\\/g, "/");
  return /^[A-Za-z]:/.test(p) ? `file:///${p}` : `file://${p}`;
}

export function officeToPdf(input, ext, key) {
  return officeTo(input, ext, key, "pdf");
}

// Spreadsheets as HTML: every sheet in order, with names, shown values, alignment and formulas.
export function sheetToHtml(input, ext, key) {
  return officeTo(input, ext, key, "html");
}

function officeTo(input, ext, key, target) {
  const out = `${dataDir("cache")}/${key}.office.${target}`;
  return once(out, async () => {
    const soffice = await findSoffice();
    if (!soffice) {
      const error = new Error("Office previews need LibreOffice (libreoffice.org), which isn't installed.");
      error.code = "need-libreoffice";
      throw error;
    }
    const lo = dataDir("libreoffice");
    const profile = `${lo}/profile`;
    await mkdir(`${profile}/user`, { recursive: true });
    const registry = `${profile}/user/registrymodifications.xcu`;
    if (!(await statFile(null, registry))) await writeFile(registry, CJK_LOCALE);
    const fonts = localOS() === "macos" ? `${lo}/fonts.conf` : "";
    if (fonts) await writeFile(fonts, macFonts(lo, soffice));
    const work = `${dataDir("cache")}/${key}.work`;
    await removeLocal(work);
    await mkdir(work, { recursive: true });
    try {
      const filter = target === "html" ? "html" : SHEETS.has(ext) ? 'pdf:calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}' : "pdf";
      const r = await run(null, {
        unix: 'cp -f "$1" "$6/document.$2" || exit 1; [ -n "$5" ] && export FONTCONFIG_FILE="$5"; "$3" -env:UserInstallation="$4" --headless --norestore --nologo --convert-to "$7" --outdir "$6" "$6/document.$2" >/dev/null 2>&1; [ -s "$6/document.$8" ] || { echo "LibreOffice could not convert this file" >&2; exit 1; }',
        win: "param($src, $ext, $soffice, $profileUrl, $fonts, $work, $filter, $target) Copy-Item -Force -LiteralPath $src -Destination \"$work/document.$ext\"; & $soffice \"-env:UserInstallation=$profileUrl\" --headless --norestore --nologo --convert-to $filter --outdir $work \"$work/document.$ext\" | Out-Null; if (-not (Test-Path -LiteralPath \"$work/document.$target\")) { throw 'LibreOffice could not convert this file' }",
      }, [input, ext, soffice, fileUrl(profile), fonts, work, filter, target], { timeout: 180000 });
      if (r.code !== 0) throw new Error(why(r, "LibreOffice could not convert this file"));
      const moved = await run(null, {
        unix: 'mv -f "$1" "$2"',
        win: "param($a, $b) Move-Item -Force -LiteralPath $a -Destination $b",
      }, [`${work}/document.${target}`, out]);
      if (moved.code !== 0) throw new Error(why(moved, "Could not store the converted file"));
      return out;
    } finally {
      await removeLocal(work);
    }
  });
}

// ---- rhwp ----

export const RHWP_URL = "https://github.com/edwardkim/rhwp/releases";

async function findRhwp() {
  const own = `${dataDir("bin")}/${localOS() === "windows" ? "rhwp.exe" : "rhwp"}`;
  const r = await run(null, {
    unix: 'for p in "$1" "$2/.cargo/bin/rhwp" /opt/homebrew/bin/rhwp /usr/local/bin/rhwp; do [ -x "$p" ] && { printf %s "$p"; exit 0; }; done; command -v rhwp',
    win: "param($own) $p = @($own) + @((Get-Command rhwp -ErrorAction SilentlyContinue).Source) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1; if ($p) { [Console]::Out.Write($p) } else { exit 1 }",
  }, [own, home()]).catch(() => null);
  return r?.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

// rhwp's direct PDF backend: the default SVG one draws equations as boxes.
export function hancomToPdf(input, key) {
  const out = `${dataDir("cache")}/${key}.hwp.pdf`;
  return once(out, async () => {
    const rhwp = await findRhwp();
    if (!rhwp) {
      const error = new Error("HWP previews use rhwp (MIT), which isn't installed. Put the rhwp binary on PATH or in ~/.config/herdr-app/data/docview/bin, then try again.");
      error.code = "need-rhwp";
      throw error;
    }
    const r = await run(null, {
      unix: 'part="$3.part.pdf"; rm -f "$part"; "$1" export-pdf "$2" -o "$part" --backend direct >/dev/null || exit 1; [ -s "$part" ] && mv -f "$part" "$3"',
      win: "param($rhwp, $src, $out) $part = \"$out.part.pdf\"; & $rhwp export-pdf $src -o $part --backend direct | Out-Null; if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $part)) { throw 'rhwp could not convert this file' }; Move-Item -Force -LiteralPath $part -Destination $out",
    }, [rhwp, input, out], { timeout: 180000 });
    if (r.code !== 0) throw new Error(why(r, "rhwp could not convert this file"));
    return out;
  });
}
