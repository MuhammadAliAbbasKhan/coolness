/**
 * Core terminal photo renderer shared by both the CLI (Node.js) and Web UI (Browser ESM).
 *
 * Default mode: Authentic Pure White '-' Terminal Art (NO color, NO gray photo fill!)
 * Uses Local Adaptive Contrast + Dark-Feature Carving (Difference of Gaussians) so eyes,
 * eyebrows, nose, lips, glasses, and outlines stay razor-sharp using ONLY pure white '-'
 * dashes on a black terminal.
 */

export const ASCII_RAMPS = {
  standard: ' .:-=+*#%@',
  detailed: ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$',
  blocks: ' ░▒▓█',
};

export const DASH_MODES = {
  strict: '-',
  heavy: '━',
  strokes: ' ·-=━',
};

const ESC = '\x1b';
const PURE_WHITE = `${ESC}[97m`;
const RESET = `${ESC}[0m`;

function clamp(v, min = 0, max = 255) {
  return v < min ? min : v > max ? max : v;
}

export function adjustPixel(r, g, b, opts) {
  let rr = r;
  let gg = g;
  let bb = b;

  if (opts.invert) {
    rr = 255 - rr;
    gg = 255 - gg;
    bb = 255 - bb;
  }

  const bright = (opts.brightness || 0) * 2.55;
  if (bright !== 0) {
    rr += bright;
    gg += bright;
    bb += bright;
  }

  const contrastVal = opts.contrast || 0;
  if (contrastVal !== 0) {
    const c = contrastVal * 2.55;
    const factor = (259 * (c + 255)) / (255 * (259 - c));
    rr = factor * (rr - 128) + 128;
    gg = factor * (gg - 128) + 128;
    bb = factor * (bb - 128) + 128;
  }

  const satVal = opts.saturation || 0;
  if (satVal !== 0) {
    const s = 1 + satVal / 100;
    const lum = 0.299 * rr + 0.587 * gg + 0.114 * bb;
    rr = lum + (rr - lum) * s;
    gg = lum + (gg - lum) * s;
    bb = lum + (bb - lum) * s;
  }

  return [
    Math.round(clamp(rr)),
    Math.round(clamp(gg)),
    Math.round(clamp(bb)),
  ];
}

export function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function rgbToAnsi256(r, g, b) {
  if (Math.abs(r - g) < 8 && Math.abs(g - b) < 8) {
    const avg = (r + g + b) / 3;
    if (avg < 8) return 16;
    if (avg > 248) return 231;
    return Math.round(((avg - 8) / 247) * 24) + 232;
  }
  const ri = Math.round((r / 255) * 5);
  const gi = Math.round((g / 255) * 5);
  const bi = Math.round((b / 255) * 5);
  return 16 + 36 * ri + 6 * gi + bi;
}

export function ansi256ToRgb(code) {
  if (code === 16) return [0, 0, 0];
  if (code === 231) return [255, 255, 255];
  if (code >= 232) {
    const v = 8 + (code - 232) * 10;
    return [v, v, v];
  }
  const idx = code - 16;
  const ri = Math.floor(idx / 36);
  const gi = Math.floor((idx % 36) / 6);
  const bi = idx % 6;
  const levels = [0, 95, 135, 175, 215, 255];
  return [levels[ri], levels[gi], levels[bi]];
}

function escapeHtml(ch) {
  if (ch === '&') return '&amp;';
  if (ch === '<') return '&lt;';
  if (ch === '>') return '&gt;';
  return ch;
}

function fgAnsi(r, g, b, colorMode) {
  if (colorMode === 'truecolor') return `${ESC}[38;2;${r};${g};${b}m`;
  if (colorMode === '256') return `${ESC}[38;5;${rgbToAnsi256(r, g, b)}m`;
  return '';
}

function bgAnsi(r, g, b, colorMode) {
  if (colorMode === 'truecolor') return `${ESC}[48;2;${r};${g};${b}m`;
  if (colorMode === '256') return `${ESC}[48;5;${rgbToAnsi256(r, g, b)}m`;
  return '';
}

function previewRgb(r, g, b, colorMode) {
  if (colorMode === '256') return ansi256ToRgb(rgbToAnsi256(r, g, b));
  return [r, g, b];
}

export function computeSampleDimensions(imgWidth, imgHeight, options = {}) {
  const style = options.style || 'dashes';
  const charAspect = options.charAspect || 0.48;
  const imgAspect = imgHeight / Math.max(1, imgWidth);

  let cols = Math.max(20, Math.min(260, Math.round(options.width || 156)));
  if (options.maxCols && options.maxCols > 0) {
    cols = Math.min(cols, Math.max(20, Math.floor(options.maxCols)));
  }

  let cellRows = Math.max(6, Math.round(imgAspect * cols * charAspect));
  if (options.maxRows && options.maxRows > 0 && cellRows > options.maxRows) {
    cellRows = Math.max(6, Math.floor(options.maxRows));
    cols = Math.max(20, Math.round(cellRows / Math.max(0.01, imgAspect * charAspect)));
    if (options.maxCols && options.maxCols > 0) {
      cols = Math.min(cols, Math.max(20, Math.floor(options.maxCols)));
    }
  }

  if (style === 'blocks') {
    return { sampleW: cols, sampleH: cellRows * 2, cols, rows: cellRows };
  }

  if (style === 'braille') {
    return { sampleW: cols * 2, sampleH: cellRows * 4, cols, rows: cellRows };
  }

  return { sampleW: cols, sampleH: cellRows, cols, rows: cellRows };
}

/**
 * Fast separable box blur on a 2D Float32Array (O(W*H) regardless of radius).
 */
function boxBlur(src, width, height, radius) {
  if (radius <= 0) return new Float32Array(src);
  const tmp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(radius, width - 1); x++) {
      sum += src[rowOff + x];
      count++;
    }
    for (let x = 0; x < width; x++) {
      tmp[rowOff + x] = sum / count;
      const addX = x + radius + 1;
      const remX = x - radius;
      if (addX < width) { sum += src[rowOff + addX]; count++; }
      if (remX >= 0) { sum -= src[rowOff + remX]; count--; }
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(radius, height - 1); y++) {
      sum += tmp[y * width + x];
      count++;
    }
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = sum / count;
      const addY = y + radius + 1;
      const remY = y - radius;
      if (addY < height) { sum += tmp[addY * width + x]; count++; }
      if (remY >= 0) { sum -= tmp[remY * width + x]; count--; }
    }
  }

  return dst;
}

/**
 * Automatic Far-Photo Detector:
 * Distinguishes wide/far outdoor shots (large empty sky/backdrop above a distant subject)
 * from near/close-up portraits — so far photos get auto-focus + sky cleanup while near
 * photos stay 100% untouched!
 */
export function detectFarPhoto(pixels, width, height, channels = 4) {
  const yEnd = Math.max(4, Math.floor(height * 0.28));
  const xStart = Math.floor(width * 0.18);
  const xEnd = Math.ceil(width * 0.82);

  let flat = 0;
  let total = 0;
  let skyR = 0, skyG = 0, skyB = 0;

  const px = (x, y) => {
    const i = (y * width + x) * channels;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };

  for (let y = 1; y < yEnd; y++) {
    for (let x = Math.max(1, xStart); x < Math.min(width - 1, xEnd); x++) {
      const [r, g, b] = px(x, y);
      const [rl, gl, bl] = px(x - 1, y);
      const [ru, gu, bu] = px(x, y - 1);
      const diff = Math.abs(r - rl) + Math.abs(g - gl) + Math.abs(b - bl)
                 + Math.abs(r - ru) + Math.abs(g - gu) + Math.abs(b - bu);
      if (diff < 24) {
        flat++;
        skyR += r;
        skyG += g;
        skyB += b;
      }
      total++;
    }
  }

  const centerTopFlat = flat / Math.max(1, total);
  const avgSky = flat > 0
    ? [Math.round(skyR / flat), Math.round(skyG / flat), Math.round(skyB / flat)]
    : [200, 200, 200];

  // Measure how far down from the top the uniform sky/backdrop extends across the middle
  let skyRows = 0;
  for (let y = 0; y < Math.floor(height * 0.65); y++) {
    let rowSky = 0;
    const span = Math.max(1, xEnd - xStart);
    for (let x = xStart; x < xEnd; x++) {
      const [r, g, b] = px(x, y);
      const dist = Math.abs(r - avgSky[0]) + Math.abs(g - avgSky[1]) + Math.abs(b - avgSky[2]);
      if (dist < 68) rowSky++;
    }
    if (rowSky / span > 0.72) skyRows = y + 1;
    else break;
  }

  const skyHeightRatio = skyRows / Math.max(1, height);
  const isFar = (centerTopFlat > 0.72 && skyHeightRatio >= 0.18) || skyHeightRatio >= 0.26;

  let crop = { zoom: 1, x: 50, y: 50 };
  if (isFar) {
    // Locate the highest-contrast foreground subject center below the sky band
    const colEnergy = new Float32Array(width);
    const rowEnergy = new Float32Array(height);
    const startY = Math.max(1, skyRows);

    for (let y = startY; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const [r, g, b] = px(x, y);
        const [rl, gl, bl] = px(x - 1, y);
        const [ru, gu, bu] = px(x, y - 1);
        const lum = luminance(r, g, b);
        const edge = Math.abs(r - rl) + Math.abs(g - gl) + Math.abs(b - bl)
                   + Math.abs(r - ru) + Math.abs(g - gu) + Math.abs(b - bu);
        const cxW = 1 - Math.abs((x / width) - 0.5) * 0.85;
        const darkBonus = lum < 85 ? 2.2 : 1.0;
        const e = edge * cxW * darkBonus;
        colEnergy[x] += e;
        rowEnergy[y] += e;
      }
    }

    let sumX = 0, wX = 0, sumY = 0, wY = 0;
    for (let x = 0; x < width; x++) { sumX += x * colEnergy[x]; wX += colEnergy[x]; }
    for (let y = startY; y < height; y++) { sumY += y * rowEnergy[y]; wY += rowEnergy[y]; }

    const cx = wX > 0 ? (sumX / wX) / width : 0.5;
    const cy = wY > 0 ? (sumY / wY) / height : Math.min(0.75, skyHeightRatio + 0.35);
    const zoom = Math.round(Math.min(2.0, Math.max(1.5, 1 / Math.max(0.5, 1 - skyHeightRatio * 1.15))) * 10) / 10;

    crop = {
      zoom,
      x: Math.round(Math.max(15, Math.min(85, cx * 100))),
      y: Math.round(Math.max(25, Math.min(88, cy * 100))),
    };
  }

  return {
    isFar,
    centerTopFlat: Math.round(centerTopFlat * 100) / 100,
    skyHeightRatio: Math.round(skyHeightRatio * 100) / 100,
    avgSky,
    crop,
  };
}

/**
 * Flood-fill uniform sky connected to the top edge (used ONLY when farFix is active)
 * so bright empty sky renders as clean black instead of a giant wall of '-----'.
 */
function buildTopSkyMask(getPixel, width, height, avgSky) {
  const skyMask = new Uint8Array(width * height);
  if (!avgSky) return skyMask;
  const visited = new Uint8Array(width * height);
  const queue = [];

  let sr = 0, sg = 0, sb = 0, sc = 0;
  for (let x = 0; x < width; x++) {
    const [r, g, b] = getPixel(x, 0);
    const d = Math.abs(r - avgSky[0]) + Math.abs(g - avgSky[1]) + Math.abs(b - avgSky[2]);
    if (d < 85) {
      sr += r; sg += g; sb += b; sc++;
      visited[x] = 1;
      queue.push(x);
    }
  }
  if (sc < width * 0.25) return skyMask;

  const refR = sr / sc;
  const refG = sg / sc;
  const refB = sb / sc;

  while (queue.length > 0) {
    const idx = queue.pop();
    skyMask[idx] = 1;
    const x = idx % width;
    const y = (idx / width) | 0;
    const neighbors = [
      [x - 1, y], [x + 1, y], [x, y + 1], [x, y - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const ni = ny * width + nx;
      if (visited[ni]) continue;
      const [r, g, b] = getPixel(nx, ny);
      const d = Math.abs(r - refR) + Math.abs(g - refG) + Math.abs(b - refB);
      if (d < 82) {
        visited[ni] = 1;
        queue.push(ni);
      }
    }
  }

  return skyMask;
}

/**
 * Normalize luminance with 2%..98% percentile stretch so shadows and highlights use full range.
 */
function buildNormalizedGray(getPixel, width, height, skyMask = null) {
  const total = width * height;
  const raw = new Float32Array(total);
  const hist = new Uint32Array(256);
  let activeCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (skyMask && skyMask[idx]) {
        raw[idx] = 0;
        continue;
      }
      const [r, g, b] = getPixel(x, y);
      const l = luminance(r, g, b);
      raw[idx] = l;
      hist[Math.round(clamp(l))]++;
      activeCount++;
    }
  }

  if (activeCount < 10) return raw;
  const lowT = Math.floor(activeCount * 0.02);
  const highT = Math.ceil(activeCount * 0.98);
  let acc = 0, pLow = 0, pHigh = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowT) { pLow = i; break; }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highT) { pHigh = i; break; }
  }

  const norm = new Float32Array(total);
  const span = pHigh - pLow;
  if (span > 16) {
    const scale = 255 / span;
    for (let i = 0; i < total; i++) {
      norm[i] = (skyMask && skyMask[i]) ? 0 : clamp((raw[i] - pLow) * scale, 0, 255);
    }
  } else {
    norm.set(raw);
  }
  return norm;
}

/**
 * 5x5 Edge-Preserving Bilateral Filter:
 * Smooths noisy background grass, pebbles, sky gradients, and compression noise while
 * keeping real structural edges (faces, glasses, clothes, silhouettes, mountains) razor-sharp!
 */
function bilateralFilter(src, width, height, sigmaR = 28) {
  const out = new Float32Array(width * height);
  const inv2R = 1 / (2 * sigmaR * sigmaR);
  const spatial = [
    [0.12, 0.35, 0.48, 0.35, 0.12],
    [0.35, 0.78, 0.92, 0.78, 0.35],
    [0.48, 0.92, 1.00, 0.92, 0.48],
    [0.35, 0.78, 0.92, 0.78, 0.35],
    [0.12, 0.35, 0.48, 0.35, 0.12],
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const center = src[y * width + x];
      let sum = 0;
      let wsum = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = clamp(y + dy, 0, height - 1);
        const rowOff = yy * width;
        const sRow = spatial[dy + 2];
        for (let dx = -2; dx <= 2; dx++) {
          const xx = clamp(x + dx, 0, width - 1);
          const v = src[rowOff + xx];
          const diff = v - center;
          const wt = sRow[dx + 2] * Math.exp(-(diff * diff) * inv2R);
          sum += v * wt;
          wsum += wt;
        }
      }
      out[y * width + x] = sum / wsum;
    }
  }
  return out;
}

/**
 * Compute Sobel edge magnitude (normalized 0..1) for crisp portrait & far-shot contours.
 */
function computeEdges(gray, width, height) {
  const mag = new Float32Array(width * height);
  let maxMag = 1;
  const at = (x, y) => gray[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx =
        -at(x - 1, y - 1) + at(x + 1, y - 1) +
        -2 * at(x - 1, y) + 2 * at(x + 1, y) +
        -at(x - 1, y + 1) + at(x + 1, y + 1);
      const gy =
        -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) +
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      const m = Math.hypot(gx, gy);
      mag[y * width + x] = m;
      if (m > maxMag) maxMag = m;
    }
  }

  const norm = new Float32Array(width * height);
  for (let i = 0; i < mag.length; i++) norm[i] = mag[i] / maxMag;
  return norm;
}

/**
 * FEATURE-PRESERVING PURE WHITE '-' PORTRAIT ENGINE!
 *
 * Why plain dithering loses faces:
 *   Global thresholding or Atkinson dithering turns shadowed eyes solid black and lit eyes solid dashes.
 *
 * How this works instead (pure 1-bit white '-' on black, ZERO gray photo fill):
 *   1. Local neighborhood mean (radius ~6) detects LOCAL facial structures (eyes, eyebrows, nostrils, lips)
 *      regardless of uneven lighting across the face!
 *   2. Dark-feature valley carving: anywhere a pixel is distinctly darker than its immediate surroundings
 *      (pupils, eyelashes, eyebrows, mouth crease, glasses rims, nose shadow), it cleanly carves a SPACE
 *      so facial features NEVER get buried in dashes.
 *   3. Highlight & contour boost: lit cheeks, eye highlights, nose bridge, and bright edges cleanly draw
 *      crisp pure white '-' dashes, using clean ordered halftone in midtones without muddy dot noise.
 */
function buildPureWhiteDashMask(gray, width, height, mode = 'portrait', detail = 78, cutoff = 112, farFix = false, skyMask = null) {
  const total = width * height;
  const mask = new Uint8Array(total);

  // When farFix is active on a far outdoor shot, gently denoise distant background grass/rocks
  // with an edge-preserving bilateral pass so the person & main shapes stay clean and clear!
  const workGray = farFix ? bilateralFilter(gray, width, height, 22) : gray;

  if (mode === 'contour') {
    const sigmaR = clamp(34 - (detail / 100) * 12, 18, 36);
    const smooth = bilateralFilter(gray, width, height, sigmaR);
    const edges = computeEdges(smooth, width, height);
    const micro = boxBlur(gray, width, height, 1);
    const baseCut = clamp(0.145 - ((detail - 72) / 100) * 0.06 + ((cutoff - 112) / 255) * 0.16, 0.055, 0.34);
    const microValleyCut = clamp(18 - (detail / 100) * 7, 9, 22);

    for (let i = 0; i < total; i++) {
      if (skyMask && skyMask[i]) { mask[i] = 0; continue; }
      const strongContour = edges[i] >= baseCut;
      const sharpFacialFeature = (micro[i] - gray[i]) >= microValleyCut && edges[i] >= baseCut * 0.6;
      mask[i] = (strongContour || sharpFacialFeature) ? 1 : 0;
    }
    return mask;
  }

  const microRadius = 1;
  const fineRadius = Math.max(2, Math.round(Math.min(width, height) * 0.04));
  const broadRadius = Math.max(5, Math.round(Math.min(width, height) * 0.10));
  const localMicro = boxBlur(workGray, width, height, microRadius);
  const localFine = boxBlur(workGray, width, height, fineRadius);
  const localBroad = boxBlur(workGray, width, height, broadRadius);
  const edges = farFix ? computeEdges(workGray, width, height) : null;

  if (mode === 'sketch') {
    const skEdges = edges || computeEdges(workGray, width, height);
    const edgeCut = clamp(0.10 + ((cutoff - 112) / 255) * 0.24, 0.045, 0.45);
    const valleyCut = clamp(8 + (100 - detail) * 0.16, 4, 28);

    for (let i = 0; i < total; i++) {
      if (skyMask && skyMask[i]) { mask[i] = 0; continue; }
      const darkCrease = (localFine[i] - workGray[i]) > valleyCut || (localMicro[i] - workGray[i]) > valleyCut * 0.9;
      const strongEdge = skEdges[i] > edgeCut;
      mask[i] = (darkCrease || strongEdge) ? 1 : 0;
    }
    return mask;
  }

  if (mode === 'portrait') {
    const detailWeight = (detail / 100) * (farFix ? 1.45 : 1.75);
    const bayer4 = [
      [0, 8, 2, 10],
      [12, 4, 14, 6],
      [3, 11, 1, 9],
      [15, 7, 13, 5],
    ];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (skyMask && skyMask[i]) {
          mask[i] = 0;
          continue;
        }
        const g = workGray[i];
        const lm = localMicro[i];
        const lf = localFine[i];
        const lb = localBroad[i];

        const microDiff = g - lm;
        const fineDiff = g - lf;
        const broadDiff = g - lb;

        if ((microDiff > 11 || fineDiff > 15) && g > 48) {
          mask[i] = 1;
          continue;
        }

        const valleyThreshold = -(13 - (detail / 100) * 5.5);
        if ((fineDiff < valleyThreshold || microDiff < valleyThreshold * 0.95) && g < 192) {
          mask[i] = 0;
          continue;
        }

        // On far photos ONLY, highlight strong silhouette rims on dark clothes/hair so the person separates cleanly!
        if (farFix && edges && edges[i] > 0.24 && g < 115) {
          mask[i] = 1;
          continue;
        }

        const enhanced = clamp(
          g + microDiff * (detailWeight * 0.75) + fineDiff * (detailWeight * 1.05) + broadDiff * (detailWeight * 0.55),
          0,
          255
        );

        const bayerOffset = ((bayer4[y & 3][x & 3] / 16) - 0.5) * 52;
        mask[i] = (enhanced + bayerOffset) >= cutoff ? 1 : 0;
      }
    }
    return mask;
  }

  // Classic Atkinson / Floyd-Steinberg with local detail boost before dithering
  const boosted = new Float32Array(total);
  const boostAmt = (detail / 100) * 1.1;
  for (let i = 0; i < total; i++) {
    boosted[i] = clamp(gray[i] + (gray[i] - localFine[i]) * boostAmt, 0, 255);
  }

  if (mode === 'threshold') {
    for (let i = 0; i < total; i++) mask[i] = boosted[i] >= cutoff ? 1 : 0;
    return mask;
  }

  const addErr = (x, y, err) => {
    if (x >= 0 && x < width && y >= 0 && y < height) {
      boosted[y * width + x] += err;
    }
  };

  for (let y = 0; y < height; y++) {
    const ltr = (y & 1) === 0;
    const xs = ltr ? 0 : width - 1;
    const xe = ltr ? width : -1;
    const step = ltr ? 1 : -1;
    for (let x = xs; x !== xe; x += step) {
      const i = y * width + x;
      const oldV = boosted[i];
      const newV = oldV >= cutoff ? 255 : 0;
      mask[i] = newV ? 1 : 0;
      const err = oldV - newV;

      if (mode === 'floyd') {
        addErr(x + step, y, err * (7 / 16));
        addErr(x - step, y + 1, err * (3 / 16));
        addErr(x, y + 1, err * (5 / 16));
        addErr(x + step, y + 1, err * (1 / 16));
      } else {
        const q = err / 8;
        addErr(x + step, y, q);
        addErr(x + step * 2, y, q);
        addErr(x - step, y + 1, q);
        addErr(x, y + 1, q);
        addErr(x + step, y + 1, q);
        addErr(x, y + 2, q);
      }
    }
  }

  return mask;
}

/**
 * Main render function.
 */
export function renderPixels(pixels, sampleW, sampleH, options = {}) {
  const style = options.style || 'dashes';
  const colorMode = options.colorMode || 'mono';        // default: pure white, NO color, NO gray photo fill!
  const dashStyle = options.dashStyle || 'strict';      // 'strict' ('-') | 'heavy' ('━') | 'strokes' (' ·-=━')
  const ditherMode = options.ditherMode || 'portrait';  // default: near-photo Portrait White '-' (untouched!)
  const detail = options.detail ?? options.sharpness ?? 78;
  const threshold = options.threshold ?? 112;
  const farFix = Boolean(options.farFix);               // ONLY true when far-photo detector activates!
  const avgSky = options.avgSky || null;
  const asciiRampName = options.asciiRamp || 'standard';
  const channels = options.channels || 4;
  const includeHtml = options.includeHtml !== false;

  const getPixel = (x, y) => {
    const idx = (y * sampleW + x) * channels;
    let r = pixels[idx];
    let g = pixels[idx + 1];
    let b = pixels[idx + 2];
    if (channels === 4) {
      const a = pixels[idx + 3] / 255;
      if (a < 1) {
        r = Math.round(r * a);
        g = Math.round(g * a);
        b = Math.round(b * a);
      }
    }
    return adjustPixel(r, g, b, options);
  };

  if (style === 'blocks') {
    return renderHalfBlocks(getPixel, sampleW, sampleH, colorMode, includeHtml);
  }
  if (style === 'braille') {
    return renderBraille(getPixel, sampleW, sampleH, colorMode, detail, threshold, includeHtml);
  }
  if (style === 'ascii') {
    const ramp = ASCII_RAMPS[asciiRampName] || ASCII_RAMPS.standard;
    return renderAscii(getPixel, sampleW, sampleH, colorMode, ramp, detail, includeHtml);
  }

  return renderDashes(
    getPixel,
    sampleW,
    sampleH,
    colorMode,
    dashStyle,
    ditherMode,
    detail,
    threshold,
    farFix,
    avgSky,
    includeHtml
  );
}

function renderDashes(
  getPixel,
  width,
  height,
  colorMode,
  dashStyle,
  ditherMode,
  detail,
  threshold,
  farFix,
  avgSky,
  includeHtml
) {
  const ansiLines = [];
  const plainLines = [];
  const htmlLines = [];
  const fixedChar = dashStyle === 'heavy' ? '━' : '-';

  // PURE STARK WHITE DASHES (ZERO COLOR, ZERO GRAY PHOTO FILL!)
  if (colorMode === 'mono') {
    const skyMask = (farFix && avgSky) ? buildTopSkyMask(getPixel, width, height, avgSky) : null;
    const gray = buildNormalizedGray(getPixel, width, height, skyMask);

    if (dashStyle === 'strokes') {
      const fineRadius = Math.max(2, Math.round(Math.min(width, height) * 0.045));
      const localFine = boxBlur(gray, width, height, fineRadius);
      const ramp = DASH_MODES.strokes;
      const detailAmt = (detail / 100) * 1.4;
      const shift = 115 - threshold;

      for (let y = 0; y < height; y++) {
        let line = '';
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          if (skyMask && skyMask[i]) { line += ' '; continue; }
          const fineDiff = gray[i] - localFine[i];
          if (fineDiff < -12 && gray[i] < 180) {
            line += ' ';
            continue;
          }
          const v = clamp(gray[i] + fineDiff * detailAmt + shift, 0, 255);
          const idx = Math.min(ramp.length - 1, Math.floor((v / 256) * ramp.length));
          line += ramp[idx];
        }
        plainLines.push(line);
        ansiLines.push(`${PURE_WHITE}${line}${RESET}`);
        if (includeHtml) htmlLines.push(`<span class="w-dash">${escapeHtml(line)}</span>`);
      }
    } else {
      const mask = buildPureWhiteDashMask(gray, width, height, ditherMode, detail, threshold, farFix, skyMask);
      for (let y = 0; y < height; y++) {
        let line = '';
        for (let x = 0; x < width; x++) {
          line += mask[y * width + x] ? fixedChar : ' ';
        }
        plainLines.push(line);
        ansiLines.push(`${PURE_WHITE}${line}${RESET}`);
        if (includeHtml) htmlLines.push(`<span class="w-dash">${escapeHtml(line)}</span>`);
      }
    }

    // On far photos where empty sky rows were cleared, trim excess blank top rows (keep 2 clean rows)
    if (farFix) {
      let firstNonEmpty = 0;
      while (firstNonEmpty < plainLines.length - 8 && plainLines[firstNonEmpty].trim().length === 0) {
        firstNonEmpty++;
      }
      const trim = Math.max(0, firstNonEmpty - 2);
      if (trim > 0) {
        plainLines.splice(0, trim);
        ansiLines.splice(0, trim);
        if (includeHtml) htmlLines.splice(0, trim);
      }
    }

    return {
      ansi: ansiLines.join('\n') + '\n',
      plain: plainLines.join('\n') + '\n',
      lines: plainLines,
      ansiLines,
      htmlLines,
      cols: width,
      rows: plainLines.length,
    };
  }

  // Optional colored dashes mode (only when user explicitly selects TrueColor / 256-Color)
  for (let y = 0; y < height; y++) {
    let ansiLine = '';
    let plainLine = '';
    let htmlLine = '';
    let lastFg = '';
    let spanOpen = false;
    let lastHtmlKey = '';

    for (let x = 0; x < width; x++) {
      const [r, g, b] = getPixel(x, y);
      const ch = fixedChar;
      plainLine += ch;

      const fgCode = fgAnsi(r, g, b, colorMode);
      if (fgCode !== lastFg) { ansiLine += fgCode; lastFg = fgCode; }
      ansiLine += ch;

      if (includeHtml) {
        const [pr, pg, pb] = previewRgb(r, g, b, colorMode);
        const htmlKey = `${pr},${pg},${pb}`;
        if (htmlKey !== lastHtmlKey) {
          if (spanOpen) htmlLine += '</span>';
          htmlLine += `<span style="color:rgb(${pr},${pg},${pb})">`;
          spanOpen = true;
          lastHtmlKey = htmlKey;
        }
        htmlLine += escapeHtml(ch);
      }
    }

    ansiLine += RESET;
    if (includeHtml && spanOpen) htmlLine += '</span>';

    ansiLines.push(ansiLine);
    plainLines.push(plainLine);
    if (includeHtml) htmlLines.push(htmlLine);
  }

  return {
    ansi: ansiLines.join('\n') + '\n',
    plain: plainLines.join('\n') + '\n',
    lines: plainLines,
    ansiLines,
    htmlLines,
    cols: width,
    rows: height,
  };
}

function renderAscii(getPixel, width, height, colorMode, ramp, detail, includeHtml) {
  const ansiLines = [];
  const plainLines = [];
  const htmlLines = [];
  const rampLen = ramp.length;
  const gray = buildNormalizedGray(getPixel, width, height);
  const localFine = boxBlur(gray, width, height, Math.max(2, Math.round(Math.min(width, height) * 0.045)));
  const detailAmt = (detail / 100) * 1.1;

  for (let y = 0; y < height; y++) {
    let ansiLine = '';
    let plainLine = '';
    let htmlLine = '';
    let lastFg = '';
    let spanOpen = false;
    let lastHtmlKey = '';

    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const lum = clamp(gray[i] + (gray[i] - localFine[i]) * detailAmt, 0, 255);
      const idx = Math.min(rampLen - 1, Math.floor((lum / 256) * rampLen));
      const ch = ramp[idx];
      plainLine += ch;

      if (colorMode === 'mono') {
        ansiLine += ch;
        if (includeHtml) htmlLine += escapeHtml(ch);
      } else {
        const [r, g, b] = getPixel(x, y);
        const fgCode = fgAnsi(r, g, b, colorMode);
        if (fgCode !== lastFg) { ansiLine += fgCode; lastFg = fgCode; }
        ansiLine += ch;
        if (includeHtml) {
          const [pr, pg, pb] = previewRgb(r, g, b, colorMode);
          const htmlKey = `${pr},${pg},${pb}`;
          if (htmlKey !== lastHtmlKey) {
            if (spanOpen) htmlLine += '</span>';
            htmlLine += `<span style="color:rgb(${pr},${pg},${pb})">`;
            spanOpen = true;
            lastHtmlKey = htmlKey;
          }
          htmlLine += escapeHtml(ch);
        }
      }
    }

    if (colorMode === 'mono') {
      ansiLine = `${PURE_WHITE}${ansiLine}${RESET}`;
      if (includeHtml) htmlLine = `<span class="w-dash">${htmlLine}</span>`;
    } else {
      ansiLine += RESET;
      if (includeHtml && spanOpen) htmlLine += '</span>';
    }

    ansiLines.push(ansiLine);
    plainLines.push(plainLine);
    if (includeHtml) htmlLines.push(htmlLine);
  }

  return {
    ansi: ansiLines.join('\n') + '\n',
    plain: plainLines.join('\n') + '\n',
    lines: plainLines,
    ansiLines,
    htmlLines,
    cols: width,
    rows: height,
  };
}

function renderHalfBlocks(getPixel, width, height, colorMode, includeHtml) {
  const ansiLines = [];
  const plainLines = [];
  const htmlLines = [];
  const rows = Math.floor(height / 2);

  for (let row = 0; row < rows; row++) {
    const yTop = row * 2;
    const yBot = Math.min(height - 1, yTop + 1);
    let ansiLine = '';
    let plainLine = '';
    let htmlLine = '';
    let lastFg = '';
    let lastBg = '';
    let spanOpen = false;
    let lastHtmlKey = '';

    for (let x = 0; x < width; x++) {
      const [tr, tg, tb] = getPixel(x, yTop);
      const [br, bg, bb] = getPixel(x, yBot);

      if (colorMode === 'mono') {
        const topOn = luminance(tr, tg, tb) >= 120;
        const botOn = luminance(br, bg, bb) >= 120;
        const ch = topOn && botOn ? '█' : topOn ? '▀' : botOn ? '▄' : ' ';
        ansiLine += ch;
        plainLine += ch;
        if (includeHtml) htmlLine += ch;
      } else {
        const ch = '▀';
        plainLine += ch;
        const fgCode = fgAnsi(tr, tg, tb, colorMode);
        const bgCode = bgAnsi(br, bg, bb, colorMode);
        if (fgCode !== lastFg) { ansiLine += fgCode; lastFg = fgCode; }
        if (bgCode !== lastBg) { ansiLine += bgCode; lastBg = bgCode; }
        ansiLine += ch;
        if (includeHtml) {
          const [ptr, ptg, ptb] = previewRgb(tr, tg, tb, colorMode);
          const [pbr, pbg, pbb] = previewRgb(br, bg, bb, colorMode);
          const htmlKey = `${ptr},${ptg},${ptb}|${pbr},${pbg},${pbb}`;
          if (htmlKey !== lastHtmlKey) {
            if (spanOpen) htmlLine += '</span>';
            htmlLine += `<span style="color:rgb(${ptr},${ptg},${ptb});background:rgb(${pbr},${pbg},${pbb})">`;
            spanOpen = true;
            lastHtmlKey = htmlKey;
          }
          htmlLine += ch;
        }
      }
    }

    if (colorMode === 'mono') {
      ansiLine = `${PURE_WHITE}${ansiLine}${RESET}`;
      if (includeHtml) htmlLine = `<span class="w-dash">${htmlLine}</span>`;
    } else {
      ansiLine += RESET;
      if (includeHtml && spanOpen) htmlLine += '</span>';
    }

    ansiLines.push(ansiLine);
    plainLines.push(plainLine);
    if (includeHtml) htmlLines.push(htmlLine);
  }

  return {
    ansi: ansiLines.join('\n') + '\n',
    plain: plainLines.join('\n') + '\n',
    lines: plainLines,
    ansiLines,
    htmlLines,
    cols: width,
    rows,
  };
}

const BRAILLE_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

function renderBraille(getPixel, width, height, colorMode, detail, threshold, includeHtml) {
  const cols = Math.floor(width / 2);
  const rows = Math.floor(height / 4);
  const ansiLines = [];
  const plainLines = [];
  const htmlLines = [];
  const gray = buildNormalizedGray(getPixel, width, height);
  const mask = buildPureWhiteDashMask(gray, width, height, 'portrait', detail, threshold);

  for (let row = 0; row < rows; row++) {
    let ansiLine = '';
    let plainLine = '';
    let htmlLine = '';
    let lastFg = '';
    let spanOpen = false;
    let lastHtmlKey = '';

    for (let col = 0; col < cols; col++) {
      let bits = 0;
      let sumR = 0, sumG = 0, sumB = 0, active = 0;

      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const px = col * 2 + dx;
          const py = row * 4 + dy;
          if (mask[py * width + px]) {
            bits |= BRAILLE_BITS[dy][dx];
            if (colorMode !== 'mono') {
              const [r, g, b] = getPixel(px, py);
              sumR += r; sumG += g; sumB += b;
            }
            active++;
          }
        }
      }

      const ch = String.fromCharCode(0x2800 + bits);
      plainLine += ch;

      if (colorMode === 'mono') {
        ansiLine += ch;
        if (includeHtml) htmlLine += ch;
      } else {
        const r = active > 0 ? Math.round(sumR / active) : 0;
        const g = active > 0 ? Math.round(sumG / active) : 0;
        const b = active > 0 ? Math.round(sumB / active) : 0;
        const fgCode = fgAnsi(r, g, b, colorMode);
        if (fgCode !== lastFg) { ansiLine += fgCode; lastFg = fgCode; }
        ansiLine += ch;
        if (includeHtml) {
          const [pr, pg, pb] = previewRgb(r, g, b, colorMode);
          const htmlKey = `${pr},${pg},${pb}`;
          if (htmlKey !== lastHtmlKey) {
            if (spanOpen) htmlLine += '</span>';
            htmlLine += `<span style="color:rgb(${pr},${pg},${pb})">`;
            spanOpen = true;
            lastHtmlKey = htmlKey;
          }
          htmlLine += ch;
        }
      }
    }

    if (colorMode === 'mono') {
      ansiLine = `${PURE_WHITE}${ansiLine}${RESET}`;
      if (includeHtml) htmlLine = `<span class="w-dash">${htmlLine}</span>`;
    } else {
      ansiLine += RESET;
      if (includeHtml && spanOpen) htmlLine += '</span>';
    }

    ansiLines.push(ansiLine);
    plainLines.push(plainLine);
    if (includeHtml) htmlLines.push(htmlLine);
  }

  return {
    ansi: ansiLines.join('\n') + '\n',
    plain: plainLines.join('\n') + '\n',
    lines: plainLines,
    ansiLines,
    htmlLines,
    cols,
    rows,
  };
}
