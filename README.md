# herdr-docview

A [Herdr](https://herdr.dev) mod: a files panel that shows documents as pages. PDF, Word, Excel, PowerPoint and Hancom (HWP/HWPX) files open as sharp, zoomable pages with a page strip — for files on this computer and on your other machines.

![docview](preview.png)

- **Documents as pages**: PDFs directly; Office files (docx, xlsx, pptx, odt, …) through [LibreOffice](https://www.libreoffice.org); Hancom files (hwp, hwpx, hml) through [rhwp](https://github.com/edwardkim/rhwp). Every page, drawn at 2400 px.
- **Page strip**: thumbnails of every page, below the page or on its left — wherever the page stays bigger.
- **Turning and zooming**: scroll past the page edge, or ← → ↑ ↓ / PageUp / PageDown / Space / Home / End after clicking the panel; trackpad pinch or cmd/ctrl + scroll to zoom, drag to pan, double-click for fit / 100%.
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
herdr-docview/install.sh
# Windows: powershell -ExecutionPolicy Bypass -File herdr-docview\install.ps1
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
- **rhwp** for Hancom files. When it's missing, the panel shows an **Install rhwp** button: it downloads the pinned release (v0.9.1) from GitHub, checks it against the release's `SHA256SUMS.txt`, and keeps it in `~/.config/herdr-app/data/docview/bin`. Or put `rhwp` on `PATH`.

## What it runs and writes

On this computer: `sh` (macOS/Linux) or `powershell` (Windows) for small scripts, `osascript` (macOS) / `pdftoppm` (Linux) for pages, LibreOffice, rhwp, and `curl`/`tar` or `Invoke-WebRequest` only when you click Install rhwp. On other machines, through herdr-core: folder listings, `stat`, and chunked reads.

It writes only under `~/.config/herdr-app/`: `data/docview/` (cache of fetched files, converted PDFs and pages — 200 files / 1 GB; thumbnails of the last 40 documents; a private LibreOffice profile; rhwp) and `mods/docview-slots/` (the two picture files each panel draws through). Download saves to `~/Downloads`.

The only network access beyond herdr-core is the rhwp download, when you ask for it.

## Limits

- Fidelity is LibreOffice's and rhwp's: Office layouts can differ slightly from Microsoft Office, missing fonts are substituted, and a few effects differ (LibreOffice draws text with a semi-transparent outline faded; rhwp's PDF can make bold text look slightly doubled).
- The first view of a document converts it (seconds); after that it is cached by path, size and modification time. Remote files over 300 MB aren't previewed (Download still works).
- Text previews stop at 1 MiB; images at 16 MiB or 16384 px a side (Herdr's limits).
- Images inside Markdown don't show (Herdr gives mods no network grant for them).

## Thanks

Ideas and lessons from [focus000/herdr-files-preview](https://github.com/focus000/herdr-files-preview) and Herdr's own `files` mod; Hancom support by [rhwp](https://github.com/edwardkim/rhwp). See [RECIPE.md](RECIPE.md) to rebuild it from scratch.

## License

MIT
