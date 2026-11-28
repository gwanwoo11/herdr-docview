# docview

A files panel that shows documents as pages. Click a PDF, Word, Excel, PowerPoint or Hancom (HWP/HWPX) file in the tree and it opens as sharp, zoomable pages with a strip of page thumbnails; images, Markdown and text preview too. It follows the focused terminal's folder and machine (Linux, macOS or Windows), so a space on another machine shows that machine's files.

## What you see

- One panel, 10px corners, `background` fill, 1px `border`. A 42px header: `←` (only with a file open, 22px, `muted`), the file or folder name (semibold, truncated), then text buttons on the right (12px, `muted`, `hover` background): with a file open **Open**, **Copy path** and, for a file on another machine, **Download**; with the tree shown **↻** (refresh).
- Tree: 26px rows, 16px indent per level, a 12px chevron (`chevron-right` / `chevron-down`, `dim`) for folders, a 14px folder (`muted`) or file (`dim`) icon, the name. The open file's row is `selected`. Folders first, natural sort. `Loading…` and errors as `dim` 12px rows.
- Pages (PDF, Office, Hancom): the page fitted in the area (never upscaled); a 32px footer with `‹ p / N ›`, the zoom (`78%`, click toggles fit / 100%), a `dim` status while something loads behind the shown page (`Fetching 12.0 / 34.5 MB`, `Converting with LibreOffice…`), and the file size on the right in `dim` 11px.
- With more than one page, a thumbnail strip: below (104px tall, thumbnails 60px high, horizontal scroll, `border` top) or on the left (132px wide, thumbnails 96px wide, vertical scroll, `border` right). Each thumbnail sits in a 1px border (`accent` for the current page, which also gets a `selected` cell) with its page number underneath (10px).
- Images: the same viewer and footer, with `W × H` beside the size. Markdown: `TextView.markdown`, scrollable, selectable. Text/code: a read-only `Editor` with syntax colors (`ansi1`–`ansi6`, `dim` comments), 12px, the app's terminal font.
- Loading without a shown picture: `Fetching x / y MB`, `Converting with LibreOffice…`, `Converting with rhwp…`, `Drawing…`, `dim`, top left.
- Errors replace the preview in `dim` with an **Open in default app** button. For a Hancom file without rhwp: `HWP previews use rhwp (github.com/edwardkim/rhwp, MIT), which isn't installed.`, an `accent` **Install rhwp v0.9.1** button and an 11px note that it downloads from GitHub and checks SHA-256.

## How it behaves

- Without props the panel follows the focused terminal: its folder (`panes()` cwd, else the space's folder) and the space's machine. While a mod pane (such as this panel opened as a pane) has focus, it keeps what it had. With `props.file`, `props.folder` or `props.on` it stays put; `file` is relative to the focused terminal's folder or absolute, and an absolute file on another machine makes its own folder the tree's root.
- A preview belongs to its file: focus moving elsewhere changes the tree, never a loading preview. Back (`←`, or Escape) returns to the tree.
- The previous picture stays up while the next one loads (no blank frame).
- Click a folder to expand it (lazily listed). Local folders refresh on file-system changes; remote ones with ↻.
- Pages: scroll at the page's edge (or on a fitted page) turns the page — 60px of scroll in one direction turns one page, then nothing more until a new touch or a 250ms pause, so trackpad momentum never skips pages. After a click in the panel: ← ↑ PageUp back, → ↓ PageDown Space forward, Home/End first/last. Clicking a thumbnail jumps there; turning scrolls the strip to keep the page in view. Pinch or cmd/ctrl + scroll zooms around the pointer (down to fit or 100%, up to 3200%), drag or scroll pans a zoomed page, double-click toggles fit / 100%.
- The strip goes where the fitted page is bigger: below when the page leaves height to spare, beside when it leaves width.
- Open: the file (fetched first if remote) in this computer's default app. Copy path: the path on its own machine, to the clipboard. Download: the remote file into `~/Downloads`, never overwriting (`name (1).ext`), with a toast.
- Install rhwp: downloads, verifies, installs, then opens the file again.

## Built from

- `mods/docview/` (`mod.json`: place `none`, focusable) and `mods/docview-slots/` (an empty view that only holds picture files). Use it by pointing a layout block at `docview` (e.g. a clone of `main` with the Files block's mod changed), or `pane.split {mod:"docview", props:{file}}`.
- `sys.js`: `osOf(machine)` — `uname -s` there (Darwin → macos, MINGW/MSYS/CYGWIN or no uname → windows, else linux), cached; `run(machine, {unix, win}, args)` — `sh -c unix docview args…`, or `powershell -NoProfile -NonInteractive -EncodedCommand` with `& { win } 'arg' …` (single quotes doubled) as UTF-16LE base64, after `$ProgressPreference='SilentlyContinue'`, `$ErrorActionPreference='Stop'` and UTF-8 console output; `why(result)` takes the first error line, unwrapping PowerShell's CLIXML.
- `files.js`: `listFolder` (`d<TAB>name` lines, 1000 entries, `.git` and `.DS_Store` skipped), `statFile` (`stat -c`/`stat -f`, or `Get-Item`), `localCopy` (remote files in 5,000,000-byte chunks: `dd … | base64` or a PowerShell `FileStream` read, each chunk's base64 written to `data/docview/cache/<key>.<ext>.parts/<i>`, then decoded and joined locally; key = sha256 of machine, path, size, mtime; concurrent requests share one fetch; 300 MB preview cap), cache pruning (200 entries / 1 GB), `openLocal` (`open`, `setsid xdg-open`, `Start-Process`), `saveToDownloads`.
- `render.js`: one page or all pages of a PDF to PNG — macOS: a JXA script drawing `PDFPage` into a `CGBitmapContext` (white background) and writing PNG; Linux: `pdfinfo` for the count, `pdftoppm -png -f n -l n -scale-to N -singlefile`; Windows: `Windows.Data.Pdf.PdfDocument` through `System.Runtime.WindowsRuntime`'s `AsTask`, `RenderToStreamAsync` with `DestinationWidth/Height`. Pages at 2400px, thumbnails at 200px into `data/docview/thumbs/<key>/p<n>.png` with a `count` file (last 40 documents). Sizes come from file headers (PNG, JPEG, GIF, WebP, BMP, ICO, SVG width/height/viewBox), read with `fs/promises` under the app folder or `head -c 65536 | base64` elsewhere.
- `convert.js`: one conversion at a time. LibreOffice (`/Applications/LibreOffice.app/…/soffice`, `soffice`/`libreoffice` on PATH, or `soffice.com` in Program Files): the input copied to `document.<ext>` in a work folder, `--headless --norestore --nologo --convert-to pdf` (spreadsheets `pdf:calc_pdf_Export:{"SinglePageSheets":…}`), `-env:UserInstallation` pointing at `data/docview/libreoffice/profile` whose `registrymodifications.xcu` sets `DefaultLocale_CJK` to `ko-KR`; on macOS also `FONTCONFIG_FILE` → a generated `fonts.conf` listing the system font folders and LibreOffice's own (including its `fc_local.conf`), aliasing Korean Windows fonts to Apple SD Gothic Neo / AppleMyungjo and appending Apple SD Gothic Neo for `lang=ko`. rhwp: `rhwp export-pdf <file> -o <part> --backend direct`; `installRhwp` fetches `rhwp-v0.9.1-<os>-<arch>` and `SHA256SUMS.txt`, compares, unpacks to `data/docview/bin`.
- `preview.js`: the kind by extension (pdf, office, hancom, image, markdown, else text by content), and the preview value `{state: loading | ready | error}`; `pageOf` caches pages as `<key>.p<n>.png`; `thumbsOf`.
- `viewer.js`: two picture files per panel, `mods/docview-slots/v<copy><a|b>.<ext>`, stacked absolutely in an `overflow_hidden` box; the next picture is copied into the hidden one (drawn 1×1, transparent), and after 300ms it becomes the front. View state `{s, x, y}`, clamped so a bigger picture covers the area and a smaller one is centered. `on_scroll_wheel`, `on_pinch`, mouse drag, double-click.
- `strip.js`: placement and the strip; a `ScrollHandle` keeps the current page in view.
- `main.js`: the panel, the tree, header actions, keys (`track_focus`, `on_key_down`, `nextCommand()` "focus").
- Herdr API: `focused`, `panes`, `spaces`, `props`, `exec` (with `on`), `readTextFile`, `watchFolder`, `notify`, `nextCommand`, `theme`, `settings`, `appHome`, `home`, `window`, `checking`; `cx.write_to_clipboard`.

## Watch out

- `image()` draws only paths under the app folder, keeps every path it ever drew decoded until the app quits, and redraws a rewritten file only under `mods/` — hence two fixed slot files per panel, outside `mods/docview` (writing there reloads the mod). A reload shows blank briefly; swap after 300ms.
- `cx.notify()` from a task spawned inside another task that has already finished does not redraw the view. Do the picture swap inside the loading task (the loader awaits `update`), and start work that must redraw from an event or from `render` (a file to open from `init` is opened by the first render).
- `exec` output is a UTF-8 string cut at 8 MiB: move binary as base64, 5 MB raw per chunk (6.7 MB encoded).
- `powershell -Command script a b` does not pass `a b` as `$args`; quote them into the script and use `-EncodedCommand`. PowerShell variables ignore case (`$opT` is `$opt`), and `$home` is read-only — don't use it as a parameter name.
- PowerShell writes errors as CLIXML when its output is redirected.
- `fs/promises` reads only inside home and writes only under the app folder: find programs in `/Applications` with the shell.
- Headless LibreOffice on macOS finds fonts through its bundled fontconfig, which knows no macOS font folders: without the generated `fonts.conf` Korean text silently disappears. A running LibreOffice window holds the default profile and makes headless runs exit without output; use a private profile. On Windows run `soffice.com`, which waits; `soffice.exe` returns at once.
- rhwp's default SVG PDF backend draws equations as boxes; use `--backend direct`.
- Windows' PDF renderer honors display scaling (2400px asked, 3000px written at 125%): read the size from the PNG.
- Inside an `h_flex`, a `flex_1` viewer gets no height unless the row is `items_stretch()`.
- A horizontal `overflow_x_scrollbar` draws over its last row; pad the strip.
- Focusing the panel on mouse down must skip the text preview, or the editor loses selection and copy.

## Done when

- `herdr-app check mods/docview` passes.
- Local folder: the tree lists it; a Korean .docx shows Korean text; a multi-page PDF shows `1 / N` with thumbnails below in a narrow panel and on the left in a wide one; scrolling a fitted page turns exactly one page per gesture; → and ← turn pages after a click; pinch zooms; a .md shows a rendered table; a .txt shows in the editor; an .svg shows.
- A Windows machine's space: the tree lists its folder; an .hwp fetches, shows the install button without rhwp, and after installing shows its pages.
- A Linux machine: listing, `stat` and a chunked fetch whose copy's md5 matches the original.
- On Linux and Windows hosts, each script works: list, stat, copy, chunk read and join (identical bytes), save to Downloads (`(1)` on repeat), LibreOffice DOCX → PDF with Korean text (Linux), rhwp install with checksum and HWP → PDF, page and thumbnail rendering.
- `herdr-app status` shows no docview error.
