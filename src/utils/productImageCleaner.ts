/**
 * Client-side product photo cleaner & HD enhancer.
 * Works everywhere (server mode & static GitHub Pages) with zero API keys.
 *
 * 1. Auto-detects & cleanly removes bottom-left supplier serial stamps (e.g. "s-596765423").
 * 2. Applies crisp HD upscaling + gentle luminance sharpening + subtle contrast/vibrancy polish.
 */

export interface ProcessProductImageOptions {
  removeSerial?: boolean;
  enhanceHd?: boolean;
  maxSide?: number;
  minLongSide?: number;
  quality?: number;
}

export interface ProcessProductImageResult {
  dataUrl: string;
  serialRemoved: boolean;
  enhanced: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image.'));
    img.src = src;
  });
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function median(values: number[]): number {
  if (values.length === 0) return 245;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Detects & cleanly erases bottom-left supplier serial codes (e.g. "s-596765423").
 * Targets compact horizontal text bands in the bottom-left corner without disturbing the product.
 */
function removeBottomLeftSerialWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  if (width < 120 || height < 120) return false;

  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  const scanX0 = Math.max(0, Math.floor(width * 0.005));
  const scanX1 = Math.min(width - 1, Math.floor(width * 0.50));
  const scanY0 = Math.max(0, Math.floor(height * 0.87));
  const scanY1 = Math.min(height - 1, Math.floor(height * 0.995));

  // Sample bright clean background reference pixels from bottom-right & row just above scan area
  const bgR: number[] = [];
  const bgG: number[] = [];
  const bgB: number[] = [];

  const refBandY0 = Math.max(0, Math.floor(height * 0.88));
  const refBandY1 = Math.min(height - 1, Math.floor(height * 0.985));
  const refBandX0 = Math.floor(width * 0.56);
  const refBandX1 = Math.min(width - 1, Math.floor(width * 0.85));

  for (let y = refBandY0; y <= refBandY1; y += 2) {
    for (let x = refBandX0; x <= refBandX1; x += 3) {
      const i = (y * width + x) * 4;
      const lum = luma(d[i], d[i + 1], d[i + 2]);
      if (lum >= 165) {
        bgR.push(d[i]);
        bgG.push(d[i + 1]);
        bgB.push(d[i + 2]);
      }
    }
  }

  // Fallback to thin top/left edge strip inside bottom-left region if right side was dark
  if (bgR.length < 25) {
    const edgeY = Math.min(height - 1, Math.floor(height * 0.99));
    for (let x = scanX0; x <= Math.floor(width * 0.45); x += 2) {
      const i = (edgeY * width + x) * 4;
      bgR.push(d[i]);
      bgG.push(d[i + 1]);
      bgB.push(d[i + 2]);
    }
  }

  // Also sample row right above bottom-left stamp (e.g. y=85%..89%)
  const aboveR: number[] = [];
  const aboveG: number[] = [];
  const aboveB: number[] = [];
  const aboveY0 = Math.max(0, Math.floor(height * 0.84));
  const aboveY1 = Math.max(aboveY0, Math.floor(height * 0.89));
  for (let y = aboveY0; y <= aboveY1; y += 2) {
    for (let x = scanX0; x <= Math.floor(width * 0.46); x += 3) {
      const i = (y * width + x) * 4;
      const lum = luma(d[i], d[i + 1], d[i + 2]);
      if (lum >= 160) {
        aboveR.push(d[i]);
        aboveG.push(d[i + 1]);
        aboveB.push(d[i + 2]);
      }
    }
  }

  const refR = aboveR.length >= 20 ? median(aboveR) : median(bgR);
  const refG = aboveG.length >= 20 ? median(aboveG) : median(bgG);
  const refB = aboveB.length >= 20 ? median(aboveB) : median(bgB);
  const refLuma = luma(refR, refG, refB);

  // Only erase on light/neutral studio backgrounds (like Meesho white/off-white/light-grey)
  // OR if a clear bright translucent white pill exists in the bottom-left corner.
  let minY = height;
  let maxY = -1;
  let minX = width;
  let maxX = -1;
  let textRowCount = 0;

  // Track horizontal transitions per row to distinguish text glyphs from solid garment edges
  const scanW = scanX1 - scanX0 + 1;
  for (let y = scanY0; y <= scanY1; y++) {
    let transitions = 0;
    let prevDark = false;
    let rowMinX = width;
    let rowMaxX = -1;
    let darkPixels = 0;
    let brightPixels = 0;

    for (let x = scanX0; x <= scanX1; x++) {
      const i = (y * width + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = luma(r, g, b);
      const isDark =
        refLuma >= 155
          ? lum < refLuma - 28 &&
            Math.abs(r - g) < 55 &&
            Math.abs(g - b) < 55
          : lum < 110;
      const isBright = lum > 185;
      if (isBright) brightPixels++;

      if (isDark) {
        darkPixels++;
        if (x < rowMinX) rowMinX = x;
        if (x > rowMaxX) rowMaxX = x;
      }
      if (x > scanX0 && isDark !== prevDark) {
        transitions++;
      }
      prevDark = isDark;
    }

    const darkRatio = darkPixels / Math.max(1, scanW);
    const hasLightBase = refLuma >= 155 || brightPixels / Math.max(1, scanW) >= 0.45;
    // Supplier serial text row signature: multiple glyph stroke edges, sparse dark coverage
    if (
      hasLightBase &&
      transitions >= 8 &&
      darkRatio >= 0.015 &&
      darkRatio <= 0.42 &&
      rowMaxX > rowMinX
    ) {
      textRowCount++;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (rowMinX < minX) minX = rowMinX;
      if (rowMaxX > maxX) maxX = rowMaxX;
    }
  }

  const bandHeight = maxY - minY + 1;
  const bandWidth = maxX - minX + 1;

  // Guard against touching actual garments or non-watermark images
  if (
    textRowCount < Math.max(4, Math.floor(height * 0.008)) ||
    bandHeight > Math.floor(height * 0.105) ||
    bandWidth < Math.floor(width * 0.07) ||
    bandWidth > Math.floor(width * 0.49) ||
    minY < Math.floor(height * 0.875)
  ) {
    return false;
  }

  // Softly expand bounding box to catch faint shadow / pill / anti-aliased glyph halo
  const padX = Math.max(6, Math.round(width * 0.018));
  const padY = Math.max(4, Math.round(height * 0.012));
  const fillX0 = Math.max(0, minX - padX);
  const fillX1 = Math.min(width - 1, maxX + padX);
  const fillY0 = Math.max(Math.floor(height * 0.855), minY - padY);
  const fillY1 = Math.min(height - 1, maxY + padY);
  const feather = 4;

  // Blend each column smoothly between the clean row right above and below (or fallback median)
  for (let x = fillX0; x <= fillX1; x++) {
    const topY = Math.max(0, fillY0 - 3);
    const botY = Math.min(height - 1, fillY1 + 2);
    const topI = (topY * width + x) * 4;
    const botI = (botY * width + x) * 4;

    const topIsClean = luma(d[topI], d[topI + 1], d[topI + 2]) >= refLuma - 24;
    const botIsClean = botY < height - 1 && luma(d[botI], d[botI + 1], d[botI + 2]) >= refLuma - 24;

    const startR = topIsClean ? d[topI] : refR;
    const startG = topIsClean ? d[topI + 1] : refG;
    const startB = topIsClean ? d[topI + 2] : refB;

    const endR = botIsClean ? d[botI] : startR;
    const endG = botIsClean ? d[botI + 1] : startG;
    const endB = botIsClean ? d[botI + 2] : startB;

    const spanY = Math.max(1, fillY1 - fillY0);
    for (let y = fillY0; y <= fillY1; y++) {
      const i = (y * width + x) * 4;
      const t = (y - fillY0) / spanY;
      const targetR = startR + (endR - startR) * t;
      const targetG = startG + (endG - startG) * t;
      const targetB = startB + (endB - startB) * t;

      // Soft edge feathering so the cleaned area blends seamlessly
      const edgeDist = Math.min(
        x - fillX0,
        fillX1 - x,
        y - fillY0,
        fillY1 >= height - 2 ? feather : fillY1 - y
      );
      const alpha = edgeDist >= feather ? 1 : Math.max(0, edgeDist / feather);

      d[i] = Math.round(d[i] * (1 - alpha) + targetR * alpha);
      d[i + 1] = Math.round(d[i + 1] * (1 - alpha) + targetG * alpha);
      d[i + 2] = Math.round(d[i + 2] * (1 - alpha) + targetB * alpha);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return true;
}

/**
 * Applies a subtle studio HD enhancement pass: gentle unsharp-mask clarity + slight contrast/vibrancy lift.
 */
function applyHdEnhancement(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const srcData = ctx.getImageData(0, 0, width, height);
  const src = srcData.data;
  const out = new Uint8ClampedArray(src.length);

  // Subtle 3x3 sharpening kernel (natural studio crispness, no halos)
  const strength = 0.24;
  const center = 1 + 4 * strength;
  const side = -strength;
  const contrast = 1.035;
  const saturation = 1.045;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let r: number;
      let g: number;
      let b: number;

      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        r = src[i];
        g = src[i + 1];
        b = src[i + 2];
      } else {
        const up = ((y - 1) * width + x) * 4;
        const dn = ((y + 1) * width + x) * 4;
        const lf = (y * width + (x - 1)) * 4;
        const rt = (y * width + (x + 1)) * 4;
        r = src[i] * center + (src[up] + src[dn] + src[lf] + src[rt]) * side;
        g = src[i + 1] * center + (src[up + 1] + src[dn + 1] + src[lf + 1] + src[rt + 1]) * side;
        b = src[i + 2] * center + (src[up + 2] + src[dn + 2] + src[lf + 2] + src[rt + 2]) * side;
      }

      // Mild studio contrast around mid-gray
      r = (r - 128) * contrast + 128;
      g = (g - 128) * contrast + 128;
      b = (b - 128) * contrast + 128;

      // Mild saturation lift preserving whites/blacks
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * saturation;
      g = lum + (g - lum) * saturation;
      b = lum + (b - lum) * saturation;

      out[i] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
      out[i + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
      out[i + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
      out[i + 3] = src[i + 3];
    }
  }

  ctx.putImageData(new ImageData(out, width, height), 0, 0);
}

/**
 * Processes an uploaded File or existing image URL/dataUrl:
 * - Resizes/upscales cleanly to HD resolution
 * - Optionally removes bottom-left supplier serial codes (e.g. "s-596765423")
 * - Optionally applies subtle studio HD sharpening & clarity
 */
export async function processProductImage(
  source: File | string,
  options: ProcessProductImageOptions = {}
): Promise<ProcessProductImageResult> {
  const {
    removeSerial = true,
    enhanceHd = true,
    maxSide = 1440,
    minLongSide = 1080,
    quality = 0.88,
  } = options;

  const rawUrl = typeof source === 'string' ? source : await readFileAsDataUrl(source);
  if (!removeSerial && !enhanceHd && typeof source === 'string') {
    return { dataUrl: rawUrl, serialRemoved: false, enhanced: false };
  }

  try {
    const img = await loadImage(rawUrl);
    const naturalW = Math.max(1, img.naturalWidth || img.width);
    const naturalH = Math.max(1, img.naturalHeight || img.height);
    const longSide = Math.max(naturalW, naturalH);

    // Upscale tiny blurry images up to minLongSide; keep huge images capped at maxSide
    let scale = 1;
    if (longSide > maxSide) {
      scale = maxSide / longSide;
    } else if (enhanceHd && longSide < minLongSide) {
      scale = Math.min(2, minLongSide / longSide);
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(naturalW * scale));
    canvas.height = Math.max(1, Math.round(naturalH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl: rawUrl, serialRemoved: false, enhanced: false };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let serialRemoved = false;
    if (removeSerial) {
      try {
        serialRemoved = removeBottomLeftSerialWatermark(ctx, canvas.width, canvas.height);
      } catch {
        serialRemoved = false;
      }
    }

    let enhanced = false;
    if (enhanceHd) {
      try {
        applyHdEnhancement(ctx, canvas.width, canvas.height);
        enhanced = true;
      } catch {
        enhanced = false;
      }
    }

    // Export as crisp WebP when supported, else JPEG
    let outUrl = canvas.toDataURL('image/webp', quality);
    if (!outUrl.startsWith('data:image/webp')) {
      outUrl = canvas.toDataURL('image/jpeg', quality);
    }
    return { dataUrl: outUrl, serialRemoved, enhanced };
  } catch {
    // CORS-tainted external image URLs or decode errors safely fall back to original
    return { dataUrl: rawUrl, serialRemoved: false, enhanced: false };
  }
}
