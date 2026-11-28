// What a file looks like in the panel. One value per preview:
//   { state: "loading", label?, got?, total? }
//   { state: "ready", kind: "pages", pdf, key, page, pages, path, width, height, size }
//   { state: "ready", kind: "image", path, ext, width, height, size }
//   { state: "ready", kind: "sheet", sheets, sheet, source, local, key, ext, size }
//   { state: "ready", kind: "markdown" | "text", text }
//   { state: "error", message, action?: "get-rhwp" }
import { readFile } from "fs/promises";
import { appHome, readTextFile } from "herdr";
import { HANCOM, OFFICE, hancomToPdf, officeToPdf, sheetToHtml } from "./convert.js";
import { baseName, copyLocal, dataDir, extension, keyOf, localCopy, removeLocal, statFile } from "./files.js";
import { pictureSize, renderPage, renderThumbs, sizeFromBytes } from "./render.js";
import { run } from "./sys.js";
import { sheetFromDelimited, sheetsFromHtml } from "./sheet.js";

const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"]);
const MARKDOWN = new Set(["md", "markdown", "mdx"]);
export const SHEETS = new Set(["xls", "xlsx", "xlsm", "xlsb", "ods", "csv", "tsv"]);
const SHEET_LIMIT = 60 * 1000 * 1000; // HTML or CSV bigger than this is shown as pages
const TEXT_LIMIT = 1024 * 1024;       // readTextFile reads 1 MiB at most
const IMAGE_LIMIT = 16 * 1024 * 1024; // image() draws nothing past 16 MiB
const IMAGE_SIDE = 16384;             // or past 16384 px a side
const PAGE_SIDE = 2400;
const THUMB_SIDE = 200, THUMB_PAGES = 500, THUMB_DOCS = 40;

export function kindOf(path) {
  const ext = extension(path);
  if (ext === "pdf") return "pdf";
  if (SHEETS.has(ext)) return "sheet";
  if (OFFICE.has(ext)) return "office";
  if (HANCOM.has(ext)) return "hancom";
  if (IMAGES.has(ext)) return "image";
  if (MARKDOWN.has(ext)) return "markdown";
  return "text"; // decided by the bytes: text if it reads as text
}

function failure(error) {
  return { state: "error", message: error?.message || String(error), action: error?.code === "need-rhwp" ? "get-rhwp" : undefined };
}

// Page n of a PDF on this computer, cached by the document's key.
export async function pageOf(pdf, key, page, pages) {
  const n = Math.max(1, Math.min(page, pages ?? page));
  const path = `${dataDir("cache")}/${key}.p${n}.png`;
  const have = pages ? await statFile(null, path) : null;
  if (have?.size > 0) {
    const size = await pictureSize(path, "png");
    if (size) return { pdf, key, page: n, pages, path, ...size };
  }
  const drawn = await renderPage(pdf, n, path, PAGE_SIDE);
  return { pdf, key, path, ...drawn };
}

export async function loadPreview(source, { alive, update }) {
  try {
    const stat = await statFile(source.on, source.path);
    if (!alive()) return;
    if (!stat || stat.dir) return await update({ state: "error", message: "This file is no longer there" });
    const kind = kindOf(source.path);
    const ext = extension(source.path);

    if (kind === "markdown" || kind === "text") {
      if (stat.size > TEXT_LIMIT) return await update({ state: "error", message: "Too large to preview" });
      const text = await readTextFile(source.path, { on: source.on }).catch(() => undefined);
      if (!alive()) return;
      if (text == null) return await update({ state: "error", message: "This file is no longer there" });
      if (text.includes("\0")) return await update({ state: "error", message: "No preview for this kind of file" });
      return await update({ state: "ready", kind, text });
    }

    const local = await localCopy(source, stat, (got, total) => {
      if (alive()) update({ state: "loading", label: "Fetching", got, total });
    });
    if (!alive()) return;
    const key = keyOf(source, stat);

    if (kind === "image") {
      if (stat.size > IMAGE_LIMIT) return await update({ state: "error", message: "Too large to preview" });
      const size = await pictureSize(local, ext);
      if (!alive()) return;
      if (!size?.width || !size?.height) return await update({ state: "error", message: "Cannot read this picture" });
      if (Math.max(size.width, size.height) > IMAGE_SIDE) return await update({ state: "error", message: "Too large to preview" });
      return await update({ state: "ready", kind: "image", path: local, ext, size: stat.size, ...size });
    }

    if (kind === "sheet") {
      let sheets;
      if (ext === "csv" || ext === "tsv") {
        if (stat.size > SHEET_LIMIT) return await update({ state: "error", message: "Too large to show as a table" });
        update({ state: "loading", label: "Reading" });
        const copy = `${dataDir("cache")}/${key}.${ext}`;
        if (local !== copy) await copyLocal(local, copy);
        sheets = [sheetFromDelimited(await readFile(copy, "utf8"), baseName(source.path), ext === "tsv" ? "\t" : ",")];
      } else {
        update({ state: "loading", label: "Converting with LibreOffice" });
        const html = await sheetToHtml(local, ext, key);
        const st = await statFile(null, html);
        if (st?.size > SHEET_LIMIT) return await update(await pagesOf(local, ext, key, stat, "office"));
        sheets = sheetsFromHtml(await readFile(html, "utf8"));
      }
      if (!alive()) return;
      if (!sheets.length) return await update({ state: "error", message: "No sheets in this file" });
      return await update({ state: "ready", kind: "sheet", sheets, sheet: 0, source, local, key, ext, size: stat.size });
    }

    let pdf = local;
    if (kind === "office") {
      update({ state: "loading", label: "Converting with LibreOffice" });
      pdf = await officeToPdf(local, ext, key);
    } else if (kind === "hancom") {
      update({ state: "loading", label: "Converting with rhwp" });
      pdf = await hancomToPdf(local, key);
    }
    if (!alive()) return;
    update({ state: "loading", label: "Drawing" });
    const page = await pageOf(pdf, key, 1);
    if (!alive()) return;
    await update({ state: "ready", kind: "pages", size: stat.size, ...page });
  } catch (error) {
    if (alive()) await update(failure(error));
  }
}

// A spreadsheet's pages (one per sheet), for the Pages view.
export async function pagesOf(local, ext, key, stat) {
  const pdf = await officeToPdf(local, ext, key);
  const page = await pageOf(pdf, key, 1);
  return { state: "ready", kind: "pages", size: stat.size, ...page };
}

const thumbJobs = new Map();

// [{ page, rel, width, height }] for a document, drawn once per key.
export function thumbsOf(preview) {
  const { key, pdf } = preview;
  if (!thumbJobs.has(key)) {
    const job = (async () => {
      const rel = `data/docview/thumbs/${key}`;
      const dir = `${appHome()}/${rel}`;
      let count = Number(await readFile(`${dir}/count`, "utf8").catch(() => ""));
      if (!(count > 0)) {
        await removeLocal(dir);
        await run(null, { unix: 'mkdir -p "$1"', win: "param($d) New-Item -ItemType Directory -Force -Path $d | Out-Null" }, [dir]);
        count = Math.min(await renderThumbs(pdf, dir, THUMB_SIDE, THUMB_PAGES), THUMB_PAGES);
        await run(null, {
          unix: 'printf %s "$2" > "$1/count"; cd "$1/.." && ls -t | tail -n +"$3" | while IFS= read -r d; do rm -rf -- "$d"; done',
          win: "param($d, $n, $keep) Set-Content -NoNewline -LiteralPath \"$d/count\" -Value $n; Get-ChildItem -LiteralPath (Split-Path $d) | Sort-Object LastWriteTime -Descending | Select-Object -Skip ([int]$keep - 1) | Remove-Item -Recurse -Force",
        }, [dir, count, THUMB_DOCS + 1]);
      }
      const list = [];
      for (let n = 1; n <= count; n++) {
        const bytes = await readFile(`${dir}/p${n}.png`).catch(() => null);
        const size = bytes ? sizeFromBytes(bytes, "png") : null;
        list.push({ page: n, rel: size ? `${rel}/p${n}.png` : null, width: size?.width, height: size?.height });
      }
      return list;
    })();
    thumbJobs.set(key, job);
    job.catch(() => thumbJobs.delete(key));
  }
  return thumbJobs.get(key);
}
