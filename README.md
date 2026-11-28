# herdr-docview

A [Herdr](https://herdr.dev) mod: a files panel that shows documents as pages and spreadsheets as tables, and hands what you're looking at to your coding agent. PDF, Word, PowerPoint and Hancom (HWP/HWPX) files open as sharp, zoomable pages with a page strip; Excel, OpenDocument and CSV files as a grid with sheet tabs — for files on this computer and on your other machines.

![docview](preview.png)

- **Documents as pages**: PDFs directly; Office files (docx, xlsx, pptx, odt, …) through [LibreOffice](https://www.libreoffice.org); Hancom files (hwp, hwpx, hml) through [rhwp](https://github.com/edwardkim/rhwp). Every page, drawn at 2400 px.
- **Page strip**: thumbnails of every page, below the page or on its left — wherever the page stays bigger.
- **Turning and zooming**: scroll past the page edge, or ← → ↑ ↓ / PageUp / PageDown / Space / Home / End after clicking the panel; trackpad pinch or cmd/ctrl + scroll to zoom, drag to pan, double-click for fit / 100%.
- **Spreadsheets as tables** (xlsx, xls, ods, csv, tsv): column letters, row numbers, shown values, merged cells, sheet tabs; click a cell (or use the arrow keys) to see its value and formula. **Pages** shows the sheets as pages instead.
- **Ask agent**: one click pastes what you're looking at into the terminal you last used — the file, the slide/page or cell, a picture of that page and its text — as plain text an agent reads as context, so it doesn't need to render the document again. Nothing is submitted: type your request after it. A terminal on another machine gets the page picture there first.
- **Agent skill** (`skills/docview-render`): lets coding agents render .pptx/.docx/.xlsx/.hwp/.pdf to page images and text themselves, to check documents they create — overflowing text, missing Korean glyphs, substituted fonts.
- **Korean text that shows up**: LibreOffice gets a CJK-aware setup (Korean as its CJK default; on macOS a font configuration that maps Malgun Gothic, Gulim, Batang, … to the system's Korean fonts).
- **Other machines**: in a space on a machine added with `hc machine add` — Linux, macOS or Windows — the panel lists that machine's folders and brings files over through herdr-core. Conversion happens on your computer.
- Also: images (png, jpg, gif, webp, bmp, svg, ico), rendered Markdown, text and code (read-only editor). Header buttons: **Open** in the default app, **Copy path**, **Download** (remote files).

## Platforms

| | macOS | Linux (experimental) | Windows (experimental) |
|---|---|---|---|
| Pages | PDFKit (built in) | `pdftoppm` + `pdfinfo` (poppler-utils) | Windows.Data.Pdf (built in) |
| Office | LibreOffice | LibreOffice | LibreOffice (`soffice.com`) |
| Hancom | rhwp | rhwp | rhwp |
| Open | `open` | `xdg-open` | `Start-Process` |

macOS is used daily. Linux and Windows are **experimental**: every script the mod runs there was tested on real machines (folder listing, transfers, LibreOffice and rhwp conversion, page and thumbnail rendering, rhwp install), but the panel itself has not been run inside the Herdr app on those systems yet. Reports welcome.

Remote machines (any of the three) need nothing extra: `sh`, `dd` and `base64` on Linux/macOS, PowerShell on Windows.

## Install

```sh
git clone https://github.com/gwanwoo11/herdr-docview
herdr-docview/install.sh            # add --skill to install the agent skill too
# Windows: powershell -ExecutionPolicy Bypass -File herdr-docview\install.ps1 [-Skill]
```

It copies `mods/docview` and `mods/docview-slots` into Herdr's mods folder (`$HERDR_APP_HOME`, default `~/.config/herdr-app`) and runs `herdr-app check`. Run it again after `git pull` or after editing: only changed files are copied, and Herdr reloads the mod. (A symlink instead of a copy doesn't work: Herdr doesn't notice changes behind it.)

Use it as the Files panel of a copy of Herdr's default layout:

```sh
herdr-app do layout.clone '{"name":"main","as":"main-docview"}'
sed -i '' 's/"mod": "files"$/"mod": "docview"/' ~/.config/herdr-app/layouts/main-docview.json   # GNU sed: sed -i
```

The tab bar's Files button now opens docview; `ctrl-shift-l` switches layouts back. Or open it beside a terminal:

```sh
herdr-app do pane.split '{"direction":"right","mod":"docview","props":{"file":"report.hwp"}}'
```

`props`: `file` (relative to the focused terminal's folder, or absolute), `folder`, and `on` (a machine name) pin the panel; without them it follows the focused terminal.

### Optional tools

- **LibreOffice** for Office files. macOS: `/Applications` or `~/Applications`; Linux: `soffice`/`libreoffice` on `PATH`; Windows: Program Files.
- **rhwp** for Hancom files: download a release from [github.com/edwardkim/rhwp/releases](https://github.com/edwardkim/rhwp/releases) and put `rhwp` on `PATH` (or in `~/.config/herdr-app/data/docview/bin`). When it's missing, the panel links there and offers **Try again**.

## Agent skill

`./install.sh --skill` copies `skills/docview-render` to `~/.agents/skills/` (read by pi and other Agent Skills tools; or `npx skills add gwanwoo11/herdr-docview`). An agent can then run

```sh
~/.agents/skills/docview-render/scripts/render.sh deck.pptx --out /tmp/deck-pages
```

and get `page-001.png`, `page-001.txt`, … plus the fonts actually used, look at each page and fix what's wrong. The skill also explains the `[docview] …` context the **Ask agent** button pastes. macOS and Linux render pages and text; Windows (`render.ps1`) renders pages.

## What it runs and writes

On this computer: `sh` (macOS/Linux) or `powershell` (Windows) for small scripts, `osascript` (macOS) / `pdftoppm` (Linux) for pages, LibreOffice, rhwp, and `hc exec` / `hc put` to reach other machines (folder listings, `stat`, chunked reads, page pictures for Ask agent). Ask agent also writes to the clipboard, focuses the terminal and pastes.

It writes only under `~/.config/herdr-app/`: `data/docview/` (cache of fetched files, converted PDFs, HTML and pages — 200 files / 1 GB; thumbnails of the last 40 documents; a private LibreOffice profile) and `mods/docview-slots/` (the two picture files each panel draws through). Download saves to `~/Downloads`.

It makes no network requests of its own; **rhwp on GitHub** opens the releases page in your browser.

## Limits

- Fidelity is LibreOffice's and rhwp's: Office layouts can differ slightly from Microsoft Office, missing fonts are substituted, and a few effects differ (LibreOffice draws text with a semi-transparent outline faded; rhwp's PDF can make bold text look slightly doubled).
- The first view of a document converts it (seconds); after that it is cached by path, size and modification time. Remote files over 300 MB aren't previewed (Download still works).
- Text previews stop at 1 MiB; images at 16 MiB or 16384 px a side (Herdr's limits). Tables show up to 50,000 rows × 200 columns; bigger spreadsheets open as pages.
- Images inside Markdown don't show (Herdr gives mods no network grant for them).

## Thanks

Ideas and lessons from [focus000/herdr-files-preview](https://github.com/focus000/herdr-files-preview) and Herdr's own `files` mod; Hancom support by [rhwp](https://github.com/edwardkim/rhwp). See [RECIPE.md](RECIPE.md) to rebuild it from scratch.

## License

MIT
