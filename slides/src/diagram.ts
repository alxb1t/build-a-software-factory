// Turns an Excalidraw SVG export into an inline SVG reveal.js can step through.
//
// Every box, label and arrow is tagged from the drawing itself, so a fresh export needs no hand edits:
// a box takes its label's settings; an arrow takes the later step of the two boxes it joins, or its own
// label's settings when it has one (the "Loop" arrow).

// "build" steps through the drawing, "whole" shows it at once, any other mode is a role mode from the config.
export type Mode = "build" | "whole" | string;

export interface DiagramConfig {
  /** The step each label appears on, by the label's first line. Step 1 is shown when the slide opens. */
  steps: Record<string, number>;
  /** For each mode other than "build": the role each label plays; anything without a role is dimmed. */
  roles: Record<string, Record<string, string>>;
  /** Instead of steps by label: horizontal bands, each from a y in the drawing down to the next band. */
  bands?: { fromY: number; step: number }[];
  /** The step of one line inside a multi-line label, by the line's text: the factory's lines in one text. */
  lines?: Record<string, number>;
  /** Texts that sit loose inside a box without naming it ("HALT" inside the frame): each is a box of its own. */
  standalone?: string[];
}

interface Box {
  el: Element;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

interface Point {
  x: number;
  y: number;
}

let instances = 0;

export function renderDiagram(svgSource: string, config: DiagramConfig, mode: Mode): string {
  const doc = new DOMParser().parseFromString(svgSource, "image/svg+xml");
  const svg = doc.documentElement;
  svg.removeAttribute("width");
  svg.removeAttribute("height");

  const elements = Array.from(svg.children).filter((el) => el.tagName === "g");

  if (config.bands && mode === "build") {
    const bands = [...config.bands].sort((a, b) => b.fromY - a.fromY);
    for (const el of elements) {
      const placed = el.hasAttribute("transform") ? el : el.querySelector("[transform]");
      if (!placed) continue;
      const { ty, cy } = placement(placed.getAttribute("transform") ?? "");
      const step = bands.find((b) => ty + cy >= b.fromY)?.step ?? 1;
      if (step > 1) {
        el.classList.add("fragment");
        el.setAttribute("data-fragment-index", String(step - 1));
      }
    }
    uniqueIds(svg, `d${++instances}-`);
    return new XMLSerializer().serializeToString(svg);
  }
  const boxes: Box[] = [];
  const texts: { el: Element; label: string; center: Point; box: Box }[] = [];
  const arrows: { el: Element; start: Point; end: Point; mid: Point; labelled: boolean }[] = [];

  for (const el of elements) {
    const placed = el.hasAttribute("transform") ? el : el.querySelector("[transform]");
    if (!placed) continue;
    const { tx, ty, cx, cy } = placement(placed.getAttribute("transform") ?? "");
    const lines = Array.from(el.querySelectorAll("text"));
    const paths = el.querySelectorAll("path");
    if (lines.length > 0) {
      const label = lines[0].textContent?.trim() ?? "";
      const box = { el, x: tx, y: ty, w: 2 * cx, h: 2 * cy, label };
      texts.push({ el, label, center: { x: tx + cx, y: ty + cy }, box });
      if (config.standalone?.includes(label)) boxes.push(box);
    } else if (paths.length === 1) {
      boxes.push({ el, x: tx, y: ty, w: 2 * cx, h: 2 * cy });
    } else if (paths.length > 1) {
      const points = pathPoints(paths[0].getAttribute("d") ?? "").map((p) => ({ x: p.x + tx, y: p.y + ty }));
      if (points.length < 2) continue;
      const mask = maskOf(el, svg);
      arrows.push({
        el,
        start: points[0],
        end: points[points.length - 1],
        mid: points[Math.floor(points.length / 2)],
        labelled: !!mask && mask.children.length > 0,
      });
    }
  }

  // A label belongs to the smallest box around it, and a box keeps its first label: a caption inside a box does
  // not rename it.
  const freeTexts: typeof texts = [];
  for (const text of texts) {
    if (config.standalone?.includes(text.label)) continue;
    const box = boxes.filter((b) => inside(text.center, b)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (box) box.label ??= text.label;
    else freeTexts.push(text);
  }
  // A box with no label inside, a frame, takes its title: the loose text right above it.
  for (const box of boxes.filter((b) => b.label === undefined)) {
    const title = freeTexts
      .filter((t) => t.center.x >= box.x && t.center.x <= box.x + box.w && t.box.y + t.box.h <= box.y + 10)
      .sort((a, b) => b.center.y - a.center.y)[0];
    if (title && box.y - (title.box.y + title.box.h) < 60) box.label = title.label;
  }

  const tag = (el: Element, label: string | undefined, step: number | undefined) => {
    if (label === undefined) return;
    el.setAttribute("data-label", label);
    if (mode === "build") {
      if (step !== undefined && step > 1) {
        el.classList.add("fragment");
        el.setAttribute("data-fragment-index", String(step - 1));
      }
    } else if (mode !== "whole") {
      const role = config.roles[mode]?.[label];
      el.classList.add(role ? `role-${role}` : "role-none");
    }
  };

  for (const box of boxes) tag(box.el, box.label, box.label ? config.steps[box.label] : undefined);
  for (const text of texts) tag(text.el, text.label, config.steps[text.label]);
  if (config.lines && mode === "build") {
    for (const line of Array.from(svg.querySelectorAll("text"))) {
      const step = config.lines[line.textContent?.trim() ?? ""];
      if (step === undefined || step <= 1) continue;
      line.classList.add("fragment");
      line.setAttribute("data-fragment-index", String(step - 1));
    }
  }

  for (const arrow of arrows) {
    if (arrow.labelled && freeTexts.length > 0) {
      const label = nearest(arrow.mid, freeTexts.map((t) => ({ item: t, at: t.center }))).label;
      tag(arrow.el, label, config.steps[label]);
      continue;
    }
    const from = nearestBox(arrow.start, boxes);
    const to = nearestBox(arrow.end, boxes);
    const step = Math.max(config.steps[from?.label ?? ""] ?? 0, config.steps[to?.label ?? ""] ?? 0);
    // In a role mode an arrow keeps a role only when both its ends share it.
    const fromRole = config.roles[mode]?.[from?.label ?? ""];
    const toRole = config.roles[mode]?.[to?.label ?? ""];
    const label = fromRole && fromRole === toRole ? (from?.label ?? "") : `${from?.label} → ${to?.label}`;
    tag(arrow.el, label, step || undefined);
  }

  uniqueIds(svg, `d${++instances}-`);
  return new XMLSerializer().serializeToString(svg);
}

function placement(transform: string) {
  const translate = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)\s*\)/.exec(transform);
  const rotate = /rotate\(\s*[-\d.e]+[ ,]+([-\d.e]+)[ ,]+([-\d.e]+)\s*\)/.exec(transform);
  return {
    tx: translate ? Number(translate[1]) : 0,
    ty: translate ? Number(translate[2]) : 0,
    cx: rotate ? Number(rotate[1]) : 0,
    cy: rotate ? Number(rotate[2]) : 0,
  };
}

function pathPoints(d: string): Point[] {
  const numbers = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
  const points: Point[] = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
  return points;
}

function maskOf(el: Element, svg: Element): Element | null {
  const ref = /url\(#([^)]+)\)/.exec(el.getAttribute("mask") ?? "");
  return ref ? svg.querySelector(`mask[id="${ref[1]}"]`) : null;
}

function inside(p: Point, b: Box): boolean {
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
}

// From a point to a box's border: an arrow inside a big box (the factory) ends near a small box in it, not at the
// big box.
function distanceToBox(p: Point, b: Box): number {
  if (inside(p, b)) return Math.min(p.x - b.x, b.x + b.w - p.x, p.y - b.y, b.y + b.h - p.y);
  const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.w));
  const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.h));
  return Math.hypot(dx, dy);
}

function nearestBox(p: Point, boxes: Box[]): Box | undefined {
  return boxes.filter((b) => b.label).sort((a, b) => distanceToBox(p, a) - distanceToBox(p, b))[0];
}

function nearest<T>(p: Point, candidates: { item: T; at: Point }[]): T {
  return candidates.sort((a, b) => Math.hypot(a.at.x - p.x, a.at.y - p.y) - Math.hypot(b.at.x - p.x, b.at.y - p.y))[0]
    .item;
}

// The same drawing is shown on several slides: each copy needs its own mask ids.
function uniqueIds(svg: Element, prefix: string) {
  for (const el of Array.from(svg.querySelectorAll("[id]"))) el.id = prefix + el.id;
  for (const el of Array.from(svg.querySelectorAll("[mask]"))) {
    el.setAttribute("mask", (el.getAttribute("mask") ?? "").replace("url(#", `url(#${prefix}`));
  }
}
