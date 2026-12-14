"use client";

import { useEffect, useRef, useState } from "react";

/** A point on the screenshot, in the image's own pixels. */
type Point = { x: number; y: number };

/**
 * One action of the animated cursor:
 * - `x`, `y`: where the cursor goes, in image pixels
 * - `label`: what the reader should do there, shown beside the cursor
 * - `drag`: drag from `x`, `y` to this point instead of clicking
 * - `item`: the name of what is dragged, carried beside the cursor
 * - `click`: set to `false` to point without clicking
 */
export type CursorStep = Point & { label?: string; drag?: Point; item?: string; click?: boolean };

type Segment =
  | { kind: "move"; from: Point; to: Point; start: number; end: number; step: number }
  | { kind: "click"; at: Point; start: number; end: number; step: number }
  | { kind: "drag"; from: Point; to: Point; start: number; end: number; step: number }
  | { kind: "hold"; at: Point; start: number; end: number; step: number };

const MOVE_MIN = 650;
const MOVE_MAX = 1150;
const CLICK = 650;
const DRAG = 1500;
const HOLD = 900;
const END_HOLD = 1400;
const FADE = 450;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The cursor's path as timed segments, and the length of one loop. */
function timeline(steps: CursorStep[], width: number, height: number) {
  const segments: Segment[] = [];
  const first = steps[0]!;
  let at: Point = {
    x: Math.min(width * 0.92, first.x + width * 0.12),
    y: Math.min(height * 0.92, first.y + height * 0.14),
  };
  let t = 0;
  steps.forEach((step, i) => {
    const dist = Math.hypot(step.x - at.x, step.y - at.y) / Math.max(width, height);
    const move = Math.round(Math.min(MOVE_MAX, Math.max(MOVE_MIN, dist * 1800)));
    segments.push({ kind: "move", from: at, to: step, start: t, end: t + move, step: i });
    t += move;
    at = { x: step.x, y: step.y };
    if (step.drag) {
      segments.push({ kind: "drag", from: at, to: step.drag, start: t, end: t + DRAG, step: i });
      t += DRAG;
      at = step.drag;
      segments.push({ kind: "click", at, start: t, end: t + CLICK, step: i });
      t += CLICK;
    } else if (step.click !== false) {
      segments.push({ kind: "click", at, start: t, end: t + CLICK, step: i });
      t += CLICK;
    }
    segments.push({ kind: "hold", at, start: t, end: t + HOLD, step: i });
    t += HOLD;
  });
  segments.push({ kind: "hold", at, start: t, end: t + END_HOLD, step: steps.length - 1 });
  t += END_HOLD;
  return { segments, total: t + FADE };
}

type Frame = {
  cursor: Point;
  opacity: number;
  pressed: boolean;
  ripple: { at: Point; progress: number } | null;
  ghost: Point | null;
  step: number;
};

function frameAt(time: number, segments: Segment[]): Frame {
  const last = segments[segments.length - 1]!;
  if (time >= last.end) {
    const fade = Math.min(1, (time - last.end) / FADE);
    return { cursor: (last as { at: Point }).at, opacity: 1 - fade, pressed: false, ripple: null, ghost: null, step: last.step };
  }
  const seg = segments.find((s) => time < s.end) ?? last;
  const p = Math.min(1, Math.max(0, (time - seg.start) / (seg.end - seg.start)));
  const fadeIn = Math.min(1, time / 300);
  switch (seg.kind) {
    case "move":
      return { cursor: lerp(seg.from, seg.to, ease(p)), opacity: fadeIn, pressed: false, ripple: null, ghost: null, step: seg.step };
    case "drag": {
      // Press, carry the measure across, then let go.
      const carry = ease(Math.min(1, Math.max(0, (p - 0.12) / 0.8)));
      const pos = lerp(seg.from, seg.to, carry);
      return { cursor: pos, opacity: 1, pressed: true, ripple: null, ghost: pos, step: seg.step };
    }
    case "click":
      return { cursor: seg.at, opacity: 1, pressed: p < 0.25, ripple: { at: seg.at, progress: p }, ghost: null, step: seg.step };
    default:
      return { cursor: seg.at, opacity: 1, pressed: false, ripple: null, ghost: null, step: seg.step };
  }
}

/** A pointer drawn like the system arrow: white with a dark edge. */
function Arrow({ size }: { size: number }) {
  return (
    <svg width={size} height={size * 1.45} viewBox="0 0 20 29" aria-hidden className="block drop-shadow-[0_2px_3px_rgb(0_0_0/0.45)]">
      <path d="M1.5 1.5v22.2l5.4-5.2 3.6 8.4 3.9-1.7-3.6-8.3h7.6z" fill="#fff" stroke="#111" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * An animated cursor over a tutorial screenshot: it moves to each control,
 * clicks or drags, and names the action beside it. It loops while the image is
 * on screen. With reduced motion it shows numbered markers instead.
 */
export function CursorOverlay({ steps, width, height }: { steps: CursorStep[]; width: number; height: number }) {
  const box = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(false);
  const [size, setSize] = useState(20);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  // The cursor scales with the picture: smaller on a phone, never tiny.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? 800;
      setSize(Math.round(Math.min(24, Math.max(13, w * 0.026))));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || steps.length === 0) return;
    const el = box.current;
    if (!el) return;
    const { segments, total } = timeline(steps, width, height);
    const pct = (p: Point) => ({ left: `${(p.x / width) * 100}%`, top: `${(p.y / height) * 100}%` });
    let raf = 0;
    let started = 0;
    let lastStep = -1;
    // Labels follow the page's direction, with Persian digits on Persian pages.
    const rtl = getComputedStyle(el).direction === "rtl";
    const num = (n: number) => (rtl ? n.toLocaleString("fa-IR") : String(n));
    if (label.current) label.current.dir = rtl ? "rtl" : "ltr";

    const draw = (now: number) => {
      if (!started) started = now;
      const f = frameAt((now - started) % total, segments);
      const c = cursor.current;
      if (c) {
        Object.assign(c.style, pct(f.cursor));
        c.style.opacity = String(f.opacity);
        c.style.transform = f.pressed ? "scale(0.88)" : "scale(1)";
      }
      const r = ripple.current;
      if (r) {
        if (f.ripple) {
          Object.assign(r.style, pct(f.ripple.at));
          r.style.opacity = String(0.85 * (1 - f.ripple.progress));
          r.style.transform = `translate(-50%, -50%) scale(${0.3 + f.ripple.progress * 1.4})`;
        } else r.style.opacity = "0";
      }
      const g = ghost.current;
      if (g) {
        if (f.ghost && steps[f.step]?.item) {
          Object.assign(g.style, pct(f.ghost));
          g.style.opacity = "1";
        } else g.style.opacity = "0";
      }
      const l = label.current;
      if (l) {
        const text = steps[f.step]?.label;
        if (f.step !== lastStep) {
          lastStep = f.step;
          (l.firstElementChild as HTMLElement).textContent = num(f.step + 1);
          (l.lastElementChild as HTMLElement).textContent = text ?? "";
          if (g) g.textContent = steps[f.step]?.item ?? "";
        }
        const right = f.cursor.x / width > 0.6;
        const low = f.cursor.y / height > 0.78;
        Object.assign(l.style, pct(f.cursor));
        l.style.transform = `translate(${right ? "calc(-100% - 10px)" : "18px"}, ${low ? "calc(-100% - 6px)" : "22px"})`;
        l.style.opacity = text ? String(f.opacity) : "0";
      }
      raf = requestAnimationFrame(draw);
    };

    // Run only while the picture is on screen.
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (entry?.isIntersecting) {
        started = 0;
        raf = requestAnimationFrame(draw);
      }
    }, { threshold: 0.35 });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [reduced, steps, width, height]);

  if (reduced) {
    return (
      <div ref={box} aria-hidden className="pointer-events-none absolute inset-0">
        {steps.map((s, i) => (
          <span
            key={i}
            className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-fd-primary text-xs font-semibold text-fd-primary-foreground ring-2 ring-white"
            style={{ left: `${(s.x / width) * 100}%`, top: `${(s.y / height) * 100}%` }}
          >
            {i + 1}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div ref={box} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        ref={ripple}
        className="absolute size-12 rounded-full border-[3px] border-fd-primary bg-fd-primary/25 opacity-0"
      />
      <div
        ref={ghost}
        dir="ltr"
        className="absolute -translate-y-1/2 translate-x-3 rounded-md border border-fd-primary bg-fd-background/90 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-fd-foreground opacity-0 shadow-lg"
      />
      <div ref={cursor} className="absolute origin-top-left opacity-0 transition-transform duration-100" style={{ marginLeft: -2, marginTop: -2 }}>
        <Arrow size={size} />
      </div>
      <div
        ref={label}
        className="absolute flex w-max max-w-[60%] items-start gap-1.5 rounded-lg bg-black/80 px-2 py-1 text-[11px] leading-snug font-medium text-white opacity-0 shadow-lg sm:text-[13px]"
      >
        <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-full bg-fd-primary text-[10px] font-semibold text-fd-primary-foreground sm:size-[18px] sm:text-[11px]" />
        <span />
      </div>
    </div>
  );
}
