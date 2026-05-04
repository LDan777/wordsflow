/** Wordsflow — 书页 · 珠帘 · 水池 · 点散 */

const input = document.getElementById("input");
const canvas = document.getElementById("stage");
const hint = document.getElementById("hint");
const modeButtons = document.querySelectorAll(".mode-btn");
const scatterResetBtn = document.getElementById("scatter-reset");

const ctx = canvas.getContext("2d", { alpha: false });
const textCanvas = document.createElement("canvas");
const tctx = textCanvas.getContext("2d", { alpha: true });

const defaultText =
  "把文字放在这里。\n\n它可以是诗、便签、一段对话，或一句随手记下的念头。";
input.value = defaultText;

const HINTS = {
  book: "在画面上按住拖动，像在扯动一张纸。",
  beads: "文章竖排分列：一栏一根坠线，自上而下连成一体轻摆（转动而非平移）；鼠标掠过可带微风。",
  water: "在画面上点击，像水滴落进池里，文字在水下轻轻变形。",
  scatter:
    "画面上的字一开始是整齐的；在哪点击，附近的字就会被冲散。点多、点散会越来越乱。可按「复位整齐」。",
};

/** @type {"book"|"beads"|"water"|"scatter"} */
let mode = "book";
let dpr = 1;
let texDirty = true;
let texLeft = 0;
let texTop = 0;
let texScrW = 1;
let texScrH = 1;

/** 点散 */
/** @type {{ ch: string; rx: number; ry: number; x: number; y: number; vx: number; vy: number; rot: number; vr: number }[]} */
let scatterGlyphs = [];
let scatterDisorder = 0;
let scatterFontPx = 22;

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

function rebuildScatterFromLines(lines, fontPx, lh) {
  scatterGlyphs.length = 0;
  scatterDisorder = 0;
  scatterFontPx = fontPx;
  const blockTop = texTop + 8;
  for (let li = 0; li < lines.length; li++) {
    const ln = lines[li];
    let x = texLeft + 20;
    const rowY = blockTop + li * lh;
    for (const ch of ln) {
      const w = tctx.measureText(ch).width;
      const cx = x + w / 2;
      const cy = rowY + fontPx * 0.78;
      scatterGlyphs.push({
        ch,
        rx: cx,
        ry: cy,
        x: cx,
        y: cy,
        vx: 0,
        vy: 0,
        rot: 0,
        vr: 0,
      });
      x += w;
    }
  }
}

function resetScatterLay() {
  scatterDisorder = 0;
  for (const g of scatterGlyphs) {
    g.x = g.rx;
    g.y = g.ry;
    g.vx = g.vy = 0;
    g.rot = g.vr = 0;
  }
}

function scatterImpulse(px, py) {
  scatterDisorder += 1;
  const mult = 1 + scatterDisorder * 0.35;
  const R = canvas.width * 0.42;
  const RSq = R * R + 1;
  const base = 3.2 * mult;
  for (const g of scatterGlyphs) {
    const dx = g.x - px;
    const dy = g.y - py;
    const d2 = dx * dx + dy * dy + 180;
    const falloff = Math.exp(-d2 / RSq);
    if (falloff < 0.02) continue;
    const inv = Math.sqrt(d2);
    const ux = dx / inv;
    const uy = dy / inv;
    const bump = base * falloff * (0.75 + Math.random() * 0.55);
    g.vx += ux * bump + (Math.random() - 0.5) * 2.2 * falloff * mult;
    g.vy += uy * bump + (Math.random() - 0.5) * 2.2 * falloff * mult;
    g.vr += (Math.random() - 0.5) * 0.11 * falloff * mult;
  }
}

function stepScatter() {
  const drag = 0.984;
  const rdrag = 0.965;
  for (const g of scatterGlyphs) {
    g.vx *= drag;
    g.vy *= drag;
    g.vr *= rdrag;
    g.x += g.vx;
    g.y += g.vy;
    g.rot += g.vr;
  }
}

function drawScatter() {
  if (!scatterGlyphs.length) return;
  ctx.save();
  ctx.fillStyle = "#2c2824";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${scatterFontPx}px "Noto Serif SC","ZCOOL XiaoWei","Songti SC",serif`;
  for (const g of scatterGlyphs) {
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.rot);
    ctx.fillText(g.ch, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** 书页 */
let fldCols = 28;
let fldRows = 20;
/** @type {Float32Array} */
let dxField;
/** @type {Float32Array} */
let dyField;
/** @type {Float32Array} */
let vxField;
/** @type {Float32Array} */
let vyField;

function fldI(c, r) {
  return r * fldCols + c;
}
function ensureFld() {
  const n = fldCols * fldRows;
  if (!dxField || dxField.length !== n) {
    dxField = new Float32Array(n);
    dyField = new Float32Array(n);
    vxField = new Float32Array(n);
    vyField = new Float32Array(n);
  }
}
function resetFld() {
  ensureFld();
  dxField.fill(0);
  dyField.fill(0);
  vxField.fill(0);
  vyField.fill(0);
}
const fOut = { dx: 0, dy: 0 };
function sampF(px, py) {
  if (canvas.width < 8 || canvas.height < 8) {
    fOut.dx = fOut.dy = 0;
    return fOut;
  }
  const fx = (px / canvas.width) * (fldCols - 1);
  const fy = (py / canvas.height) * (fldRows - 1);
  const c0 = Math.max(0, Math.min(fldCols - 2, fx | 0));
  const r0 = Math.max(0, Math.min(fldRows - 2, fy | 0));
  const tx = fx - c0;
  const ty = fy - r0;
  const i00 = fldI(c0, r0);
  const i10 = fldI(c0 + 1, r0);
  const i01 = fldI(c0, r0 + 1);
  const i11 = fldI(c0 + 1, r0 + 1);
  fOut.dx =
    (dxField[i00] * (1 - tx) + dxField[i10] * tx) * (1 - ty) +
    (dxField[i01] * (1 - tx) + dxField[i11] * tx) * ty;
  fOut.dy =
    (dyField[i00] * (1 - tx) + dyField[i10] * tx) * (1 - ty) +
    (dyField[i01] * (1 - tx) + dyField[i11] * tx) * ty;
  return fOut;
}
function pokeFld(px, py, fdx, fdy, rad, scale) {
  ensureFld();
  const rSq = rad * rad;
  const fy = fldRows > 1 ? 1 / (fldRows - 1) : 1;
  const fx = fldCols > 1 ? 1 / (fldCols - 1) : 1;
  for (let r = 0; r < fldRows; r++) {
    const gy = r * fy * canvas.height;
    for (let c = 0; c < fldCols; c++) {
      const gx = c * fx * canvas.width;
      const lx = gx - px;
      const ly = gy - py;
      const d2 = lx * lx + ly * ly;
      if (d2 > rSq) continue;
      const w = scale * (1 - d2 / rSq);
      const i = fldI(c, r);
      vxField[i] += fdx * w * 0.04;
      vyField[i] += fdy * w * 0.04;
    }
  }
}
function stepFld() {
  ensureFld();
  const n = fldCols * fldRows;
  const damp = 0.88;
  const spr = 0.012;
  const cap = 72;
  const capSq = cap * cap;
  for (let i = 0; i < n; i++) {
    vxField[i] *= damp;
    vyField[i] *= damp;
    vxField[i] -= dxField[i] * spr;
    vyField[i] -= dyField[i] * spr;
    dxField[i] += vxField[i];
    dyField[i] += vyField[i];
    const m2 = dxField[i] * dxField[i] + dyField[i] * dyField[i];
    if (m2 > capSq) {
      const k = Math.sqrt(capSq / m2);
      dxField[i] *= k;
      dyField[i] *= k;
      vxField[i] *= k;
      vyField[i] *= k;
    }
  }
  for (let r = 1; r < fldRows - 1; r++) {
    for (let c = 1; c < fldCols - 1; c++) {
      const i = fldI(c, r);
      const sx =
        (dxField[fldI(c - 1, r)] +
          dxField[fldI(c + 1, r)] +
          dxField[fldI(c, r - 1)] +
          dxField[fldI(c, r + 1)]) *
        0.25;
      const sy =
        (dyField[fldI(c - 1, r)] +
          dyField[fldI(c + 1, r)] +
          dyField[fldI(c, r - 1)] +
          dyField[fldI(c, r + 1)]) *
        0.25;
      dxField[i] += (sx - dxField[i]) * 0.18;
      dyField[i] += (sy - dyField[i]) * 0.18;
    }
  }
}

/** 珠帘 */
/** @type {{ anchorX: number; theta: number; omega: number; phase: number; text: string }[]} */
let beadColumns = [];
let beadPivotY = 0;
let beadLineGap = 14;

/** 涟漪 */
/** @type {Float32Array} */
let rippleCur;
/** @type {Float32Array} */
let ripplePrev;
/** @type {Float32Array} */
let rippleNext;
let rw = 0;
let rh = 0;
const RIPPLE_DAMP = 0.992;
const RIPPLE_SUBSTEPS = 2;

/** @type {ImageData|null} */
let texPix = null;

/** @type {ImageData|null} */
let warpImageData = null;
function warpCache() {
  if (
    warpImageData &&
    warpImageData.width === canvas.width &&
    warpImageData.height === canvas.height
  )
    return warpImageData;
  warpImageData = ctx.createImageData(canvas.width, canvas.height);
  return warpImageData;
}

function wrapLine(text, maxW) {
  const out = [];
  let line = "";
  for (const ch of text) {
    const test = line + ch;
    if (tctx.measureText(test).width > maxW && line) {
      out.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}

function layText() {
  const raw = input.value.trim() ? input.value : defaultText;
  const pad = Math.max(28, canvas.width * 0.06);
  const measureW = clamp(canvas.width - pad * 2, 200, 820);
  const fontPx = clamp(Math.round(canvas.width / 32), 18, 30);
  tctx.font = `${fontPx}px "Noto Serif SC","ZCOOL XiaoWei","Songti SC",serif`;

  const lines = [];
  for (const block of raw.split(/\n/)) {
    if (block) wrapLine(block, measureW).forEach((l) => lines.push(l));
    else lines.push("");
  }

  textCanvas.width = Math.ceil(measureW + 40);
  const lh = Math.round(fontPx * 1.65);
  textCanvas.height = Math.max(lh * 2, lines.length * lh + fontPx * 2);
  tctx.font = `${fontPx}px "Noto Serif SC","ZCOOL XiaoWei","Songti SC",serif`;
  tctx.fillStyle = "#2c2824";
  tctx.textBaseline = "top";
  lines.forEach((ln, i) => {
    tctx.fillText(ln, 20, 8 + i * lh);
  });

  texScrW = textCanvas.width;
  texScrH = textCanvas.height;
  texLeft = (canvas.width - texScrW) / 2;
  texTop = (canvas.height - texScrH) / 2;
  texPix = tctx.getImageData(0, 0, textCanvas.width, textCanvas.height);

  tctx.font = `${fontPx}px "Noto Serif SC","ZCOOL XiaoWei","Songti SC",serif`;
  const rawBeads = raw.replace(/\r/g, "");
  const paras = rawBeads
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const article = paras.length ? paras.join("") : defaultText.replace(/\n/g, "");
  const glyphs = Array.from(article);
  beadColumns.length = 0;
  if (glyphs.length) {
    beadPivotY = canvas.height * 0.1;
    beadLineGap = fontPx * 1.08;
    const bottomPad = canvas.height * 0.1;
    const maxDrop = canvas.height - beadPivotY - bottomPad;
    const charsPerCol = Math.max(3, Math.floor(maxDrop / beadLineGap));
    let colStep = fontPx * 1.25;
    for (const g of glyphs) colStep = Math.max(colStep, tctx.measureText(g).width * 1.45);
    for (let i = 0; i < glyphs.length; i += charsPerCol) {
      beadColumns.push({
        anchorX: 0,
        theta: 0,
        omega: 0,
        phase: Math.random() * Math.PI * 2,
        text: glyphs.slice(i, i + charsPerCol).join(""),
      });
    }
    const span = beadColumns.length * colStep;
    const x0 = (canvas.width - span) / 2 + colStep * 0.5;
    beadColumns.forEach((c, j) => {
      c.anchorX = x0 + j * colStep;
    });
  }

  rebuildScatterFromLines(lines, fontPx, lh);

  ensureRipple();
  texDirty = false;
}

function ensureRipple() {
  const nrw = Math.max(48, Math.floor(canvas.width * 0.35));
  const nrh = Math.max(36, Math.floor(canvas.height * 0.35));
  if (nrw === rw && nrh === rh && rippleCur) return;
  rw = nrw;
  rh = nrh;
  const n = rw * rh;
  rippleCur = new Float32Array(n);
  ripplePrev = new Float32Array(n);
  rippleNext = new Float32Array(n);
}

function rippleImpulse(cx, cy, mag) {
  ensureRipple();
  const x = clamp(Math.floor((cx / canvas.width) * (rw - 2)), 1, rw - 2);
  const y = clamp(Math.floor((cy / canvas.height) * (rh - 2)), 1, rh - 2);
  const r = 4;
  for (let j = -r; j <= r; j++) {
    for (let i = -r; i <= r; i++) {
      const xx = x + i;
      const yy = y + j;
      if (xx < 1 || yy < 1 || xx >= rw - 1 || yy >= rh - 1) continue;
      const d = (i * i + j * j) / (r * r);
      if (d > 1) continue;
      const k = xx + yy * rw;
      rippleCur[k] += mag * (1 - d);
    }
  }
}

function rippleStep() {
  if (!rippleCur || rw < 3 || rh < 3) return;
  for (let y = 1; y < rh - 1; y++) {
    const row = y * rw;
    for (let x = 1; x < rw - 1; x++) {
      const i = row + x;
      const v =
        (rippleCur[i - 1] +
          rippleCur[i + 1] +
          rippleCur[i - rw] +
          rippleCur[i + rw]) *
          0.5 -
        ripplePrev[i];
      rippleNext[i] = v * RIPPLE_DAMP;
    }
  }
  const t = ripplePrev;
  ripplePrev = rippleCur;
  rippleCur = rippleNext;
  rippleNext = t;
}

function sampRippleGrad(px, py) {
  if (!rippleCur || rw < 3) return { gx: 0, gy: 0 };
  const fx = (px / canvas.width) * (rw - 1);
  const fy = (py / canvas.height) * (rh - 1);
  const x0 = clamp(fx | 0, 0, rw - 2);
  const y0 = clamp(fy | 0, 0, rh - 2);
  const i = x0 + y0 * rw;
  const gx = rippleCur[i + 1] - rippleCur[i - 1];
  const gy = rippleCur[i + rw] - rippleCur[i - rw];
  return { gx, gy };
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, "#fffcf6");
  g.addColorStop(0.5, "#faf5eb");
  g.addColorStop(1, "#f1e9dc");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawBook() {
  if (!texPix || texScrW < 1 || texScrH < 1) return;
  const tw = textCanvas.width;
  const th = textCanvas.height;
  const id = warpCache();
  const dst = id.data;
  const src = texPix.data;
  const stride = canvas.width > 900 ? 2 : 1;
  const scaleX = tw / texScrW;
  const scaleY = th / texScrH;
  for (let py = 0; py < canvas.height; py += stride) {
    for (let px = 0; px < canvas.width; px += stride) {
      const f = sampF(px + stride * 0.5, py + stride * 0.5);
      const sx = (px - texLeft - f.dx) * scaleX;
      const sy = (py - texTop - f.dy) * scaleY;
      const ix = sx | 0;
      const iy = sy | 0;
      if (ix < 0 || iy < 0 || ix >= tw || iy >= th) {
        for (let dy = 0; dy < stride && py + dy < canvas.height; dy++) {
          for (let dx = 0; dx < stride && px + dx < canvas.width; dx++) {
            const j = ((py + dy) * canvas.width + (px + dx)) * 4;
            dst[j] = 250;
            dst[j + 1] = 246;
            dst[j + 2] = 238;
            dst[j + 3] = 255;
          }
        }
        continue;
      }
      const si = (iy * tw + ix) * 4;
      const a = src[si + 3];
      for (let dy = 0; dy < stride && py + dy < canvas.height; dy++) {
        for (let dx = 0; dx < stride && px + dx < canvas.width; dx++) {
          const j = ((py + dy) * canvas.width + (px + dx)) * 4;
          if (a < 8) {
            dst[j] = 250;
            dst[j + 1] = 246;
            dst[j + 2] = 238;
            dst[j + 3] = 255;
          } else {
            dst[j] = src[si];
            dst[j + 1] = src[si + 1];
            dst[j + 2] = src[si + 2];
            dst[j + 3] = 255;
          }
        }
      }
    }
  }
  ctx.putImageData(id, 0, 0);
}

function stepBeads(t) {
  const wAmbient =
    Math.sin(t * 0.00082) * 0.055 + Math.sin(t * 0.00048 + 0.7) * 0.038;
  for (const col of beadColumns) {
    const gust =
      wAmbient +
      Math.sin(t * 0.00063 + col.phase * 2.17) * 0.032 +
      Math.sin(t * 0.00105 + col.phase * 0.41) * 0.024;
    const drive = gust * 0.00011;
    let mousePush = 0;
    if (lastPointerCanvas) {
      const d = Math.abs(lastPointerCanvas.x - col.anchorX);
      mousePush =
        beadMouseVx *
        Math.exp(-d / Math.max(canvas.width * 0.11, 1)) *
        0.00048;
    }
    const restore = col.theta * 0.1;
    const damp = col.omega * 0.034;
    col.omega += drive + mousePush - restore - damp;
    col.theta += col.omega;
    col.theta = clamp(col.theta, -0.26, 0.26);
  }
}

function drawBeads() {
  ctx.save();
  ctx.strokeStyle = "rgba(90,80,70,0.32)";
  ctx.lineWidth = 1 * dpr;
  ctx.fillStyle = "#2c2824";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fontPx = clamp(Math.round(canvas.width / 32), 18, 30);
  ctx.font = `${fontPx}px "Noto Serif SC","ZCOOL XiaoWei","Songti SC",serif`;
  const jitterT = performance.now();
  for (const col of beadColumns) {
    const jitter = Math.sin(jitterT * 0.0009 + col.phase) * 1.35;
    const cx = col.anchorX + jitter;
    const theta = col.theta;
    const pivotY = beadPivotY;
    const gap = beadLineGap;
    const chars = [...col.text];
    if (!chars.length) continue;
    ctx.beginPath();
    ctx.moveTo(cx, pivotY);
    for (let i = 0; i < chars.length; i++) {
      const L = gap * (i + 0.48);
      const px = cx + L * Math.sin(theta);
      const py = pivotY + L * Math.cos(theta);
      ctx.lineTo(px, py);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(theta);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawWater() {
  if (!texPix) return;
  const tw = textCanvas.width;
  const th = textCanvas.height;
  const id = warpCache();
  const dst = id.data;
  const src = texPix.data;
  const scaleX = tw / texScrW;
  const scaleY = th / texScrH;
  const amp = 0.22;
  for (let py = 0; py < canvas.height; py++) {
    for (let px = 0; px < canvas.width; px++) {
      const g = sampRippleGrad(px, py);
      const sx = (px - texLeft - g.gx * amp) * scaleX;
      const sy = (py - texTop - g.gy * amp) * scaleY;
      const ix = clamp(sx | 0, 0, tw - 1);
      const iy = clamp(sy | 0, 0, th - 1);
      const si = (iy * tw + ix) * 4;
      const j = (py * canvas.width + px) * 4;
      const a = src[si + 3];
      const rxi = clamp((px / canvas.width) * (rw - 1) | 0, 0, rw - 1);
      const ryj = clamp((py / canvas.height) * (rh - 1) | 0, 0, rh - 1);
      const rippleVal = rippleCur[rxi + ryj * rw] || 0;
      if (a < 12) {
        const blu =
          0.12 +
          Math.min(0.08, Math.abs(rippleVal) * 0.00015);
        dst[j] = 235 + blu * 40;
        dst[j + 1] = 244 + blu * 20;
        dst[j + 2] = 252;
        dst[j + 3] = 255;
      } else {
        const cool = clamp(rippleVal * 0.0008, -0.12, 0.12);
        dst[j] = clamp(src[si] + cool * 30, 0, 255);
        dst[j + 1] = clamp(src[si + 1] + cool * 44, 0, 255);
        dst[j + 2] = clamp(src[si + 2] + cool * 70, 0, 255);
        dst[j + 3] = 255;
      }
    }
  }
  ctx.putImageData(id, 0, 0);
}

let beadMouseVx = 0;
let dragging = false;
let lastMx = 0;
let lastMy = 0;

/** @type {{ x: number; y: number } | null} */
let lastPointerCanvas = null;

function canvasCoords(ev) {
  const r = canvas.getBoundingClientRect();
  const x = ((ev.clientX - r.left) / r.width) * canvas.width;
  const y = ((ev.clientY - r.top) / r.height) * canvas.height;
  return { x, y };
}

function onPointerDown(ev) {
  const { x, y } = canvasCoords(ev);
  dragging = true;
  canvas.classList.add("dragging");
  lastMx = x;
  lastMy = y;
  lastPointerCanvas = { x, y };
  if (mode === "water") rippleImpulse(x, y, 480);
  if (mode === "scatter") scatterImpulse(x, y);
}

function onPointerMove(ev) {
  const { x, y } = canvasCoords(ev);
  if (mode === "book") {
    const vx = x - lastMx;
    const vy = y - lastMy;
    if (dragging) pokeFld(lastMx, lastMy, vx, vy, Math.max(canvas.width, canvas.height) * 0.16, 1.35);
    lastMx = x;
    lastMy = y;
  }
  if (mode === "beads") {
    const dx = lastPointerCanvas ? x - lastPointerCanvas.x : 0;
    beadMouseVx = beadMouseVx * 0.84 + dx * 0.45;
  }
  lastPointerCanvas = { x, y };
}

function onPointerUp() {
  dragging = false;
  canvas.classList.remove("dragging");
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(rect.width * dpr);
  const h = Math.floor(Math.max(320, rect.width * 0.52) * dpr);
  canvas.width = w;
  canvas.height = h;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  warpImageData = null;
  texDirty = true;
  resetFld();
  ensureRipple();
  rippleCur?.fill(0);
  ripplePrev?.fill(0);
  rippleNext?.fill(0);
}

function updateScatterResetUI() {
  if (!scatterResetBtn) return;
  scatterResetBtn.hidden = mode !== "scatter";
}

function setMode(next) {
  mode = next;
  for (const b of modeButtons) {
    const on = b.dataset.mode === next;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  }
  hint.textContent = HINTS[next] ?? "";
  texDirty = true;
  resetFld();
  rippleCur?.fill(0);
  ripplePrev?.fill(0);
  rippleNext?.fill(0);
  beadMouseVx = 0;
  updateScatterResetUI();
}

modeButtons.forEach((b) => {
  b.addEventListener("click", () => {
    const m = b.dataset.mode;
    if (m === "book" || m === "beads" || m === "water" || m === "scatter") setMode(m);
  });
});

input.addEventListener("input", () => {
  texDirty = true;
});

if (scatterResetBtn) {
  scatterResetBtn.addEventListener("click", () => {
    resetScatterLay();
  });
}

canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointerleave", onPointerUp);

window.addEventListener("resize", resize);

function tick(now) {
  if (texDirty || !texPix) layText();

  drawBackground();

  if (mode === "book") {
    stepFld();
    drawBook();
  } else if (mode === "beads") {
    stepBeads(now);
    beadMouseVx *= 0.96;
    drawBeads();
  } else if (mode === "scatter") {
    stepScatter();
    drawScatter();
  } else {
    for (let s = 0; s < RIPPLE_SUBSTEPS; s++) rippleStep();
    drawWater();
  }

  requestAnimationFrame(tick);
}

hint.textContent = HINTS.book;
resize();
updateScatterResetUI();

requestAnimationFrame(tick);

