// The picture area: one image or one rendered page, fitted, zoomable and
// pannable. Herdr's image() keeps every path it has drawn decoded until the
// app quits, and redraws a rewritten file only under mods/, so each copy of
// the panel draws through two fixed files in mods/docview-slots/: the next
// picture is written to the hidden one, which reloads behind the shown one,
// and they swap once the reload's blank moment has passed.
import { div, image } from "gpui-kit";
import { appHome } from "herdr";
import { copyLocal } from "./files.js";

const SWAP_MS = 300;
const MAX_ZOOM = 32;
const FLIP_DISTANCE = 60;
const GESTURE_GAP_MS = 250;

export class Viewer {
  constructor(slot) {
    this.slot = slot;
    this.layers = { a: null, b: null };
    this.front = "a";
    this.view = null;   // { s, x, y } once zoomed or panned
    this.box = null;    // the area's size
    this.drag = null;
    this.onFlip = null; // (direction, cx) => void, for pages
  }

  shown() {
    return this.layers[this.front];
  }

  // Show a picture: { path, ext, width, height }. Resolves false if superseded.
  async show(picture, cx, alive) {
    const back = this.front === "a" ? "b" : "a";
    const rel = `mods/docview-slots/v${this.slot}${back}.${picture.ext}`;
    await copyLocal(picture.path, `${appHome()}/${rel}`);
    if (!alive()) return false;
    this.layers[back] = { rel, width: picture.width, height: picture.height };
    cx.notify();
    await cx.sleep(SWAP_MS);
    if (!alive()) return false;
    this.front = back;
    this.view = null;
    this.drag = null;
    return true;
  }

  fit(layer) {
    if (!this.box || !layer?.width || !layer?.height) return 1;
    return Math.min(this.box.width / layer.width, this.box.height / layer.height, 1);
  }

  // Keep a bigger picture covering the area and a smaller one centered.
  clamp(v, layer) {
    const w = layer.width * v.s, h = layer.height * v.s;
    return {
      s: v.s,
      x: w <= this.box.width ? (this.box.width - w) / 2 : Math.min(0, Math.max(this.box.width - w, v.x)),
      y: h <= this.box.height ? (this.box.height - h) / 2 : Math.min(0, Math.max(this.box.height - h, v.y)),
    };
  }

  place(layer) {
    if (!this.box || !layer?.width || !layer?.height) return null;
    if (layer === this.shown() && this.view) return this.clamp(this.view, layer);
    return this.clamp({ s: this.fit(layer), x: 0, y: 0 }, layer);
  }

  scale() {
    return this.place(this.shown())?.s ?? null;
  }

  zoomTo(s, at, cx) {
    const layer = this.shown(), p = this.place(layer);
    if (!p) return;
    const next = Math.max(Math.min(this.fit(layer), 1), Math.min(MAX_ZOOM, s));
    const c = at ?? { x: this.box.width / 2, y: this.box.height / 2 };
    const k = next / p.s;
    this.view = this.clamp({ s: next, x: c.x - (c.x - p.x) * k, y: c.y - (c.y - p.y) * k }, layer);
    cx.notify();
  }

  toggleFit(at, cx) {
    const layer = this.shown(), p = this.place(layer);
    if (!p) return;
    const fit = this.fit(layer);
    this.zoomTo(Math.abs(p.s - fit) < 1e-3 ? 1 : fit, at, cx);
  }

  wheel(e, cx) {
    const layer = this.shown(), p = this.place(layer);
    if (!p) return;
    if (e.modifiers?.platform || e.modifiers?.control) {
      this.zoomTo(p.s * Math.exp(e.delta.y * 0.01), e.local_position ?? null, cx);
      return;
    }
    const next = this.clamp({ s: p.s, x: p.x + e.delta.x, y: p.y + e.delta.y }, layer);
    if (Math.abs(next.x - p.x) < 0.5 && Math.abs(next.y - p.y) < 0.5) {
      this.flip(e, cx);
      return;
    }
    this.flipped = 0;
    this.view = next;
    cx.notify();
  }

  // Scrolling at an edge turns the page: one turn per gesture, so momentum
  // events after a turn wait for a new touch or a pause.
  flip(e, cx) {
    if (!this.onFlip) return;
    const now = Date.now();
    if (e.touch_phase === "started" || now - (this.lastWheel ?? 0) > GESTURE_GAP_MS) this.armed = true;
    this.lastWheel = now;
    if (!this.armed) return;
    const d = Math.abs(e.delta.y) >= Math.abs(e.delta.x) ? e.delta.y : e.delta.x;
    if (Math.sign(d) !== Math.sign(this.flipped ?? 0)) this.flipped = 0;
    this.flipped = (this.flipped ?? 0) + d;
    if (Math.abs(this.flipped) < FLIP_DISTANCE) return;
    const direction = this.flipped < 0 ? 1 : -1;
    this.flipped = 0;
    this.armed = false;
    this.onFlip(direction, cx);
  }

  pinch(e, cx) {
    const p = this.place(this.shown());
    if (!p || !Number.isFinite(e.delta)) return;
    this.zoomTo(p.s * Math.max(0.5, 1 + e.delta), e.local_position ?? null, cx);
  }

  press(e, cx) {
    const p = this.place(this.shown());
    if (!p) return;
    if (e.click_count === 2) {
      this.drag = null;
      this.toggleFit(e.local_position ?? null, cx);
      return;
    }
    this.drag = { x: e.position.x, y: e.position.y, ox: p.x, oy: p.y };
  }

  move(e, cx) {
    const layer = this.shown(), p = this.place(layer);
    if (!this.drag || !p) return;
    this.view = this.clamp({ s: p.s, x: this.drag.ox + e.position.x - this.drag.x, y: this.drag.oy + e.position.y - this.drag.y }, layer);
    cx.notify();
  }

  layer(key, visible) {
    const layer = this.layers[key];
    if (!layer) return null;
    const p = visible ? this.place(layer) : null;
    const el = image(layer.rel).absolute();
    return p ? el.left(p.x).top(p.y).w(layer.width * p.s).h(layer.height * p.s) : el.left(0).top(0).w(1).h(1).opacity(0);
  }

  // Both files stay drawn so a rewrite reloads at once; visible = false keeps
  // them as 1 px transparent squares while something else is shown.
  render(visible) {
    const back = this.front === "a" ? "b" : "a";
    const layers = [this.layer(back, false), this.layer(this.front, visible)].filter(Boolean);
    if (!visible) return div().absolute().left(0).top(0).w(1).h(1).overflow_hidden().children(layers);
    return div().id("docview-picture").flex_1().min_w(0).min_h(0).relative().overflow_hidden()
      .on_size_change((size, cx) => {
        const width = Math.round(size.width), height = Math.round(size.height);
        if (width < 2 || height < 2 || (this.box?.width === width && this.box?.height === height)) return;
        this.box = { width, height };
        cx.spawn(async (cx) => { cx.notify(); });
      })
      .on_scroll_wheel((e, cx) => this.wheel(e, cx))
      .on_pinch((e, cx) => this.pinch(e, cx))
      .on_mouse_down("left", (e, cx) => this.press(e, cx))
      .on_mouse_up("left", () => { this.drag = null; })
      .on_mouse_move((e, cx) => this.move(e, cx))
      .on_hover((over) => { if (!over) this.drag = null; })
      .children(layers);
  }
}
