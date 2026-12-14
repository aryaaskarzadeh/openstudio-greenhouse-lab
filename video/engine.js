// Draws a tutorial film on a 1280 x 720 canvas, frame by frame, from the
// scene lists in films.js. Every frame is a pure function of the time, so the
// recorder (render.py) and the poster use the same drawing.

const W = 1280;
const H = 720;
const ACCENT = "#4ade80";
const ACCENT_DIM = "rgba(74, 222, 128, 0.22)";
const TEXT = "#f4f4f5";
const MUTED = "#a1a1aa";
const PANEL = "rgba(16, 20, 18, 0.92)";
const FADE = 0.45;

// Timings of the cursor, in seconds.
const T = { intro: 1.1, move: 0.9, click: 0.55, drag: 1.5, hold: 1.05, outro: 1.3 };

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

let lang = "en";
const font = (size, weight = 500, mono = false) =>
  `${weight} ${size}px ${mono ? '"Geist Mono", monospace' : lang === "fa" ? '"Vazirmatn", "Geist", sans-serif' : '"Geist", "Vazirmatn", sans-serif'}`;
const rtl = () => lang === "fa";
const digits = (s) => (rtl() ? String(s).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]) : String(s));

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx, text, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Text that starts at the reading edge: left in English, right in Persian. */
function sideText(ctx, text, xStart, y, width) {
  ctx.direction = rtl() ? "rtl" : "ltr";
  ctx.textAlign = rtl() ? "right" : "left";
  ctx.fillText(text, rtl() ? xStart + width : xStart, y);
}

function centerText(ctx, text, x, y) {
  ctx.direction = rtl() ? "rtl" : "ltr";
  ctx.textAlign = "center";
  ctx.fillText(text, x, y);
}

// ---------- background ----------

function background(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#07100b");
  g.addColorStop(1, "#0d1712");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Two slow, soft green glows.
  for (const [cx, cy, r, a, speed] of [[260, 160, 420, 0.13, 0.11], [1040, 600, 460, 0.1, 0.08]]) {
    const x = cx + Math.sin(t * speed) * 60;
    const y = cy + Math.cos(t * speed * 1.3) * 40;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, `rgba(74, 222, 128, ${a})`);
    glow.addColorStop(1, "rgba(74, 222, 128, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------- cursor ----------

function drawCursor(ctx, x, y, pressed) {
  ctx.save();
  ctx.translate(x, y);
  const s = pressed ? 0.86 : 1;
  ctx.scale(s * 1.25, s * 1.25);
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 22.2);
  ctx.lineTo(5.4, 17);
  ctx.lineTo(9, 25.4);
  ctx.lineTo(12.9, 23.7);
  ctx.lineTo(9.3, 15.4);
  ctx.lineTo(16.9, 15.4);
  ctx.closePath();
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#111";
  ctx.stroke();
  ctx.restore();
}

function drawRipple(ctx, x, y, p) {
  ctx.save();
  ctx.globalAlpha = 0.9 * (1 - p);
  ctx.beginPath();
  ctx.arc(x, y, 10 + p * 34, 0, Math.PI * 2);
  ctx.fillStyle = ACCENT_DIM;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = ACCENT;
  ctx.stroke();
  ctx.restore();
}

function pill(ctx, text, x, y, { size = 17, bg = "rgba(0,0,0,0.82)", fg = TEXT, border = null, number = null } = {}) {
  ctx.save();
  ctx.font = font(size, 600);
  const pad = 12;
  const numW = number ? size + 10 : 0;
  const w = ctx.measureText(text).width + pad * 2 + numW;
  const h = size + 16;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.shadowColor = "rgba(0,0,0,0.4)";
  ctx.shadowBlur = 12;
  ctx.fill();
  ctx.shadowColor = "transparent";
  if (border) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = border;
    ctx.stroke();
  }
  let tx = x + pad;
  if (number) {
    const cx = rtl() ? x + w - pad - size / 2 : x + pad + size / 2;
    ctx.beginPath();
    ctx.arc(cx, y + h / 2, size / 2 + 2, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.fillStyle = "#052e16";
    ctx.font = font(size - 3, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(digits(number), cx, y + h / 2 + 1);
    ctx.font = font(size, 600);
    if (!rtl()) tx += numW;
  }
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.direction = rtl() ? "rtl" : "ltr";
  ctx.textAlign = rtl() ? "right" : "left";
  ctx.fillText(text, rtl() ? x + w - pad - numW : tx, y + h / 2 + 1);
  ctx.restore();
  return { w, h };
}

function measurePill(ctx, text, size = 17, number = false) {
  ctx.save();
  ctx.font = font(size, 600);
  const w = ctx.measureText(text).width + 24 + (number ? size + 10 : 0);
  ctx.restore();
  return { w, h: size + 16 };
}

// ---------- caption bar ----------

function caption(ctx, scene, alpha) {
  if (!scene.caption) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const x = 40;
  const w = W - 80;
  const y = H - 96;
  const h = 72;
  roundRect(ctx, x, y, w, h, 18);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.stroke();
  let textX = x + 26;
  let textW = w - 52;
  if (scene.step) {
    const cx = rtl() ? x + w - 46 : x + 46;
    ctx.beginPath();
    ctx.arc(cx, y + h / 2, 22, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.fillStyle = "#052e16";
    ctx.font = font(22, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(digits(scene.step), cx, y + h / 2 + 1);
    textW -= 64;
    if (!rtl()) textX += 64;
  }
  ctx.fillStyle = TEXT;
  let size = 26;
  ctx.font = font(size, 600);
  let lines = wrap(ctx, scene.caption, textW);
  if (lines.length > 1) {
    size = 21;
    ctx.font = font(size, 600);
    lines = wrap(ctx, scene.caption, textW).slice(0, 2);
  }
  ctx.textBaseline = "middle";
  const lineH = size * 1.35;
  const top = y + h / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => sideText(ctx, line, textX, top + i * lineH, textW));
  ctx.restore();
}

// ---------- scenes ----------

function titleScene(ctx, s, t, assets) {
  const p = ease(clamp(t / 1.1, 0, 1));
  ctx.save();
  ctx.globalAlpha = p;
  const logo = assets.logo;
  if (logo) ctx.drawImage(logo, W / 2 - 36, 150 - 20 * (1 - p), 72, 72);
  ctx.fillStyle = MUTED;
  ctx.font = font(24, 600);
  ctx.textBaseline = "alphabetic";
  centerText(ctx, "Greenhouse Lab", W / 2, 268 - 14 * (1 - p));
  ctx.fillStyle = TEXT;
  ctx.font = font(rtl() ? 58 : 62, 700);
  const lines = wrap(ctx, s.title, 1050);
  lines.forEach((l, i) => centerText(ctx, l, W / 2, 360 + i * 74 - 18 * (1 - p)));
  const q = ease(clamp((t - 0.6) / 1, 0, 1));
  ctx.globalAlpha = q;
  ctx.fillStyle = MUTED;
  ctx.font = font(26, 500);
  centerText(ctx, s.subtitle, W / 2, 360 + lines.length * 74 + 10);
  ctx.restore();
}

function listScene(ctx, s, t) {
  ctx.save();
  ctx.fillStyle = TEXT;
  ctx.font = font(44, 700);
  ctx.textBaseline = "alphabetic";
  const a = ease(clamp(t / 0.7, 0, 1));
  ctx.globalAlpha = a;
  sideText(ctx, s.title, 150, 150, W - 300);
  s.items.forEach((item, i) => {
    const q = ease(clamp((t - 0.6 - i * 0.55) / 0.6, 0, 1));
    if (q <= 0) return;
    ctx.globalAlpha = q;
    const y = 230 + i * 78;
    const shift = (1 - q) * 30 * (rtl() ? -1 : 1);
    const cx = (rtl() ? W - 150 - 24 : 150 + 24) + shift;
    ctx.beginPath();
    ctx.arc(cx, y, 24, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.fillStyle = "#052e16";
    ctx.font = font(24, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(digits(i + 1), cx, y + 1);
    ctx.fillStyle = TEXT;
    ctx.font = font(30, 500);
    // The text starts after the number: to its right in English, its left in Persian.
    sideText(ctx, item, (rtl() ? 150 : 150 + 72) + shift, y + 1, W - 300 - 72);
  });
  ctx.restore();
}

function cardsScene(ctx, s, t) {
  ctx.save();
  ctx.fillStyle = TEXT;
  ctx.font = font(42, 700);
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = ease(clamp(t / 0.7, 0, 1));
  centerText(ctx, s.title, W / 2, 112);
  const cols = 3;
  const cw = 360;
  const ch = 220;
  const gap = 26;
  const left = (W - cols * cw - (cols - 1) * gap) / 2;
  s.cards.forEach((card, i) => {
    const q = ease(clamp((t - 0.7 - i * 0.45) / 0.6, 0, 1));
    if (q <= 0) return;
    let col = i % cols;
    if (rtl()) col = cols - 1 - col;
    const row = Math.floor(i / cols);
    const x = left + col * (cw + gap);
    const y = 160 + row * (ch + gap) + (1 - q) * 24;
    ctx.globalAlpha = q;
    roundRect(ctx, x, y, cw, ch, 20);
    ctx.fillStyle = "rgba(20, 28, 24, 0.95)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(74, 222, 128, 0.35)";
    ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.font = font(25, 700);
    ctx.textBaseline = "alphabetic";
    sideText(ctx, card.t, x + 26, y + 52, cw - 52);
    ctx.fillStyle = "#d4d4d8";
    ctx.font = font(20, 500);
    wrap(ctx, card.d, cw - 52).slice(0, 4).forEach((l, j) => sideText(ctx, l, x + 26, y + 94 + j * 32, cw - 52));
  });
  ctx.restore();
}

function flowScene(ctx, s, t) {
  ctx.save();
  ctx.fillStyle = TEXT;
  ctx.font = font(42, 700);
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = ease(clamp(t / 0.7, 0, 1));
  centerText(ctx, s.title, W / 2, 170);
  const n = s.items.length;
  const bw = 236;
  const gap = 60;
  const left = (W - n * bw - (n - 1) * gap) / 2;
  s.items.forEach((item, i) => {
    const q = ease(clamp((t - 0.7 - i * 0.7) / 0.6, 0, 1));
    if (q <= 0) return;
    const col = rtl() ? n - 1 - i : i;
    const x = left + col * (bw + gap);
    const y = 270;
    ctx.globalAlpha = q;
    roundRect(ctx, x, y, bw, 190, 22);
    ctx.fillStyle = "rgba(20, 28, 24, 0.95)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + bw / 2, y + 56, 26, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.fillStyle = "#052e16";
    ctx.font = font(26, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(digits(i + 1), x + bw / 2, y + 57);
    ctx.fillStyle = TEXT;
    ctx.font = font(24, 600);
    wrap(ctx, item, bw - 30).slice(0, 2).forEach((l, j) => centerText(ctx, l, x + bw / 2, y + 120 + j * 32));
    if (i < n - 1) {
      // Arrow toward the next box, in reading order.
      const ax = rtl() ? x - gap + 14 : x + bw + 14;
      const dir = rtl() ? -1 : 1;
      const sx = rtl() ? x - 14 : ax;
      ctx.strokeStyle = MUTED;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx, y + 95);
      ctx.lineTo(sx + dir * (gap - 28), y + 95);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx + dir * (gap - 28), y + 95);
      ctx.lineTo(sx + dir * (gap - 40), y + 87);
      ctx.lineTo(sx + dir * (gap - 40), y + 103);
      ctx.closePath();
      ctx.fillStyle = MUTED;
      ctx.fill();
    }
  });
  ctx.restore();
}

function terminalScene(ctx, s, t) {
  const x = 150;
  const y = 92;
  const w = W - 300;
  const h = 460;
  ctx.save();
  const a = ease(clamp(t / 0.6, 0, 1));
  ctx.globalAlpha = a;
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 40;
  roundRect(ctx, x, y + (1 - a) * 20, w, h, 16);
  ctx.fillStyle = "#0c0c0c";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.stroke();
  // Title bar.
  ctx.fillStyle = "#1f1f1f";
  roundRect(ctx, x, y, w, 44, 16);
  ctx.fill();
  ctx.fillRect(x, y + 28, w, 16);
  ctx.fillStyle = MUTED;
  ctx.font = font(16, 500, true);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.direction = "ltr";
  ctx.fillText("Windows PowerShell", x + 20, y + 22);
  // Prompt and typed command.
  const typeStart = 0.9;
  const typeDur = 2.2;
  const chars = Math.floor(clamp((t - typeStart) / typeDur, 0, 1) * s.command.length);
  ctx.font = font(21, 500, true);
  ctx.textBaseline = "alphabetic";
  const prompt = "PS C:\\Users\\you> ";
  ctx.fillStyle = "#a5b4fc";
  ctx.fillText(prompt, x + 28, y + 96);
  const pw = ctx.measureText(prompt).width;
  ctx.fillStyle = TEXT;
  const typed = s.command.slice(0, chars);
  ctx.fillText(typed, x + 28 + pw, y + 96);
  const tw = ctx.measureText(typed).width;
  if (chars < s.command.length || Math.floor(t * 2) % 2 === 0) {
    ctx.fillStyle = ACCENT;
    ctx.fillRect(x + 30 + pw + tw, y + 76, 11, 24);
  }
  const outStart = typeStart + typeDur + 0.6;
  s.output.forEach((line, i) => {
    if (t < outStart + i * 0.55) return;
    ctx.fillStyle = line.ok ? ACCENT : "#d4d4d8";
    ctx.font = font(21, line.ok ? 700 : 500, true);
    ctx.fillText(line.text, x + 28, y + 150 + i * 40);
  });
  ctx.restore();
}

function endScene(ctx, s, t, assets) {
  const p = ease(clamp(t / 1, 0, 1));
  ctx.save();
  ctx.globalAlpha = p;
  if (assets.logo) ctx.drawImage(assets.logo, W / 2 - 32, 150, 64, 64);
  ctx.fillStyle = TEXT;
  ctx.font = font(56, 700);
  ctx.textBaseline = "alphabetic";
  centerText(ctx, s.title, W / 2, 300);
  ctx.fillStyle = MUTED;
  ctx.font = font(26, 500);
  centerText(ctx, s.subtitle, W / 2, 360);
  ctx.font = font(30, 600, true);
  const w = ctx.measureText(s.url).width + 60;
  roundRect(ctx, W / 2 - w / 2, 400, w, 64, 32);
  ctx.fillStyle = "rgba(74, 222, 128, 0.14)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = ACCENT;
  ctx.stroke();
  ctx.fillStyle = ACCENT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = "ltr";
  ctx.fillText(s.url, W / 2, 433);
  ctx.restore();
}

// ---------- screenshots with a camera and a cursor ----------

/** The cursor's actions as timed segments, and the camera's keyframes. */
function plan(s) {
  const segs = [];
  const cams = [];
  const img = s.size;
  const over = { z: 1, x: img.w / 2, y: s.pan ? 0 : img.h / 2 };
  let t = T.intro;
  cams.push({ t: 0, c: over }, { t: T.intro * 0.8, c: over });
  const acts = s.actions || [];
  let at = acts.length ? { x: Math.min(img.w * 0.9, acts[0].x + img.w * 0.18), y: Math.min(img.h * 0.9, acts[0].y + img.h * 0.2) } : null;
  let last = over;
  acts.forEach((a, i) => {
    const target = a.drag
      ? { z: a.zoom ?? 1.15, x: (a.x + a.drag.x) / 2, y: (a.y + a.drag.y) / 2 }
      : { z: a.zoom ?? 1.75, x: a.x, y: a.y };
    cams.push({ t, c: last }, { t: t + 0.8, c: target });
    last = target;
    segs.push({ k: "move", from: at, to: a, t0: t, t1: t + T.move, i });
    t += T.move;
    at = { x: a.x, y: a.y };
    if (a.drag) {
      segs.push({ k: "drag", from: at, to: a.drag, t0: t, t1: t + T.drag, i });
      t += T.drag;
      at = a.drag;
      segs.push({ k: "click", at, t0: t, t1: t + T.click, i });
      t += T.click;
    } else if (a.click !== false) {
      segs.push({ k: "click", at, t0: t, t1: t + T.click, i });
      t += T.click;
    }
    segs.push({ k: "hold", at, t0: t, t1: t + T.hold + (a.hold || 0), i });
    t += T.hold + (a.hold || 0);
  });
  if (!acts.length) t += s.still || 5;
  t += s.pad || 0; // extra time so the narration fits
  const end = t + T.outro;
  if (s.pan) cams.push({ t: end - 0.3, c: { z: 1, x: img.w / 2, y: img.h } });
  else if (!acts.length) cams.push({ t: end - 0.3, c: { z: 1.12, x: img.w / 2, y: img.h / 2 } });
  else cams.push({ t: end - T.outro, c: last }, { t: end - 0.2, c: over });
  return { segs, cams, dur: end };
}

function camAt(cams, t) {
  if (t <= cams[0].t) return cams[0].c;
  for (let i = 0; i < cams.length - 1; i++) {
    const a = cams[i];
    const b = cams[i + 1];
    if (t <= b.t) {
      const p = b.t > a.t ? ease((t - a.t) / (b.t - a.t)) : 1;
      return { z: lerp(a.c.z, b.c.z, p), x: lerp(a.c.x, b.c.x, p), y: lerp(a.c.y, b.c.y, p) };
    }
  }
  return cams[cams.length - 1].c;
}

function shotScene(ctx, s, t, assets) {
  const img = assets[s.image];
  if (!img) return;
  const { segs, cams } = s._plan;
  const browser = s.frame === "browser";
  const area = { x: 60, y: 28, w: W - 120, h: H - 28 - 112 };
  const bar = browser ? 40 : 0;
  const iw = s.size.w;
  const ih = s.size.h;
  const fit = s.pan ? area.w / iw : Math.min(area.w / iw, (area.h - bar) / ih);
  const dw = Math.min(iw * fit, area.w);
  const dh = Math.min(ih * fit, area.h - bar);
  const D = { x: W / 2 - dw / 2, y: area.y + bar + (area.h - bar - dh) / 2, w: dw, h: dh };
  const cam = camAt(cams, t);
  const z = cam.z;
  const hw = dw / (2 * fit * z);
  const hh = dh / (2 * fit * z);
  const fx = clamp(cam.x, hw, iw - hw);
  const fy = clamp(cam.y, hh, ih - hh);
  const cx = D.x + dw / 2;
  const cy = D.y + dh / 2;
  const toScreen = (p) => ({ x: cx + (p.x - fx) * fit * z, y: cy + (p.y - fy) * fit * z });

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, D.x, D.y - bar, dw, dh + bar, 14);
  ctx.fillStyle = "#111";
  ctx.fill();
  ctx.restore();

  if (browser) {
    ctx.save();
    roundRect(ctx, D.x, D.y - bar, dw, bar + 14, 14);
    ctx.fillStyle = "#26262a";
    ctx.fill();
    ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => {
      ctx.beginPath();
      ctx.arc(D.x + 22 + i * 20, D.y - bar / 2, 6, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    });
    roundRect(ctx, D.x + 90, D.y - bar + 8, dw - 180, 24, 12);
    ctx.fillStyle = "#3a3a40";
    ctx.fill();
    ctx.fillStyle = "#d4d4d8";
    ctx.font = font(14, 500, true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = "ltr";
    ctx.fillText(s.url, D.x + dw / 2, D.y - bar / 2 + 1);
    ctx.restore();
  }

  ctx.save();
  roundRect(ctx, D.x, D.y, dw, dh, browser ? 0 : 14);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, cx - fx * fit * z, cy - fy * fit * z, iw * fit * z, ih * fit * z);
  ctx.restore();

  // Cursor, click ripple, dragged item and the action's label.
  const seg = segs.find((g) => t >= g.t0 && t < g.t1) || (t >= (segs.at(-1)?.t1 ?? Infinity) ? segs.at(-1) : null);
  if (!seg) {
    const first = segs[0];
    if (first && first.from) {
      const p = toScreen(first.from);
      ctx.save();
      ctx.globalAlpha = clamp((t - 0.3) / 0.5, 0, 1);
      drawCursor(ctx, p.x, p.y, false);
      ctx.restore();
    }
    return;
  }
  const local = clamp((t - seg.t0) / (seg.t1 - seg.t0), 0, 1);
  let pos;
  let pressed = false;
  if (seg.k === "move") pos = { x: lerp(seg.from.x, seg.to.x, ease(local)), y: lerp(seg.from.y, seg.to.y, ease(local)) };
  else if (seg.k === "drag") {
    const c = ease(clamp((local - 0.1) / 0.8, 0, 1));
    pos = { x: lerp(seg.from.x, seg.to.x, c), y: lerp(seg.from.y, seg.to.y, c) };
    pressed = true;
  } else pos = seg.at;
  const sp = toScreen(pos);
  if (seg.k === "click") {
    pressed = local < 0.3;
    drawRipple(ctx, sp.x, sp.y, local);
  }
  const action = s.actions[seg.i];
  if (seg.k === "drag" && action.item) {
    pill(ctx, action.item, sp.x + 22, sp.y + 10, { size: 16, bg: "rgba(10,10,10,0.92)", border: ACCENT });
  }
  const fade = t > s._plan.dur - T.outro ? clamp(1 - (t - (s._plan.dur - T.outro)) / 0.6, 0, 1) : 1;
  ctx.save();
  ctx.globalAlpha = fade;
  drawCursor(ctx, sp.x, sp.y, pressed);
  if (action.label && seg.k !== "drag") {
    const m = measurePill(ctx, action.label, 18, true);
    let lx = sp.x + 28;
    let ly = sp.y + 30;
    if (lx + m.w > W - 30) lx = sp.x - m.w - 14;
    if (ly + m.h > H - 120) ly = sp.y - m.h - 12;
    pill(ctx, action.label, clamp(lx, 20, W - m.w - 20), ly, { size: 18, number: seg.i + 1 });
  }
  ctx.restore();
}

// ---------- the film ----------

const DRAW = { title: titleScene, list: listScene, cards: cardsScene, flow: flowScene, terminal: terminalScene, end: endScene, shot: shotScene };

export function prepare(scenes) {
  let start = 0;
  for (const s of scenes) {
    if (s.type === "shot") {
      s._plan = plan(s);
      s.dur = s._plan.dur;
    }
    s.start = start;
    start += s.dur;
  }
  return start;
}

function drawScene(ctx, s, local, assets, alpha) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  DRAW[s.type](ctx, s, local, assets);
  ctx.restore();
  caption(ctx, s, alpha);
}

export function render(ctx, scenes, total, t, assets, language) {
  lang = language;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  background(ctx, t);
  const i = Math.max(0, scenes.findIndex((s) => t < s.start + s.dur));
  const s = scenes[i === -1 ? scenes.length - 1 : i];
  const local = t - s.start;
  const next = scenes[i + 1];
  // Cross-fade into the next scene over the last FADE seconds.
  const out = next && local > s.dur - FADE ? (local - (s.dur - FADE)) / FADE : 0;
  const first = i === 0 ? clamp(t / 0.6, 0, 1) : 1;
  const last = !next ? clamp((s.dur - local) / 0.9, 0, 1) : 1;
  drawScene(ctx, s, local, assets, (1 - out) * first * last);
  if (out > 0) drawScene(ctx, next, 0, assets, out);
  // Progress along the bottom edge.
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(0, H - 4, W, 4);
  ctx.fillStyle = ACCENT;
  const prog = clamp(t / total, 0, 1) * W;
  if (rtl()) ctx.fillRect(W - prog, H - 4, prog, 4);
  else ctx.fillRect(0, H - 4, prog, 4);
  ctx.restore();
}

export { W, H };
