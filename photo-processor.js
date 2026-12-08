/**
 * photo-processor.js
 * Local-only browser image processing:
 * - Preserves pre-segmented RGBA alpha channel when provided
 * - ~440px aspect-preserving processing copy
 * - RGB + YCbCr skin & facial feature localization
 * - Eye region & hair mask detection for subtle animation
 */
window.PhotoProcessor = (function () {
  "use strict";

  const PROC_WIDTH = 440;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function loadImageFromUrl(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Failed to load portrait image"));
      img.src = url;
    });
  }

  function analyzePixels(canvas) {
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const n = w * h;

    const lum = new Float32Array(n);
    const skin = new Float32Array(n);
    const edge = new Float32Array(n);
    const edgeAngle = new Float32Array(n);
    const alphaCh = new Float32Array(n);

    let hasAlphaTransparency = false;

    for (let i = 0; i < n; i++) {
      const idx = i * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3] / 255;
      alphaCh[i] = a;
      if (a < 0.92) hasAlphaTransparency = true;

      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      lum[i] = y;

      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

      const ycbcrSkin = cb >= 74 && cb <= 130 && cr >= 132 && cr <= 182 && y > 28;
      const rgbSkin = r > 45 && g > 25 && b > 15 && r > b && r - g >= -6 && (Math.max(r, g, b) - Math.min(r, g, b)) > 10;

      if (ycbcrSkin && rgbSkin && a > 0.2) {
        const cbDist = Math.abs(cb - 105) / 28;
        const crDist = Math.abs(cr - 152) / 26;
        skin[i] = clamp(1.0 - 0.35 * (cbDist + crDist), 0.25, 1.0);
      }
    }

    // Sobel Edge & Orientation
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const tl = lum[(y - 1) * w + (x - 1)];
        const t = lum[(y - 1) * w + x];
        const tr = lum[(y - 1) * w + (x + 1)];
        const l = lum[y * w + (x - 1)];
        const r = lum[y * w + (x + 1)];
        const bl = lum[(y + 1) * w + (x - 1)];
        const b = lum[(y + 1) * w + x];
        const br = lum[(y + 1) * w + (x + 1)];

        const gx = -tl - 2 * l - bl + tr + 2 * r + br;
        const gy = -tl - 2 * t - tr + bl + 2 * b + br;
        const mag = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.35);
        edge[i] = mag / 255;
        edgeAngle[i] = Math.atan2(gy, gx);
      }
    }

    // Face localization in upper portrait half
    const cell = 12;
    const gw = Math.max(4, Math.floor(w / cell));
    const gh = Math.max(4, Math.floor(h / cell));
    const gridScore = new Float32Array(gw * gh);

    for (let gyIdx = 0; gyIdx < gh; gyIdx++) {
      for (let gxIdx = 0; gxIdx < gw; gxIdx++) {
        let sSum = 0;
        let eSum = 0;
        let count = 0;
        const y0 = gyIdx * cell;
        const x0 = gxIdx * cell;
        for (let yy = y0; yy < Math.min(h, y0 + cell); yy++) {
          for (let xx = x0; xx < Math.min(w, x0 + cell); xx++) {
            const p = yy * w + xx;
            sSum += skin[p];
            eSum += edge[p];
            count++;
          }
        }
        const sAvg = sSum / Math.max(1, count);
        const eAvg = eSum / Math.max(1, count);
        const ny = (gyIdx + 0.5) / gh - 0.32;
        const upperBias = Math.exp(-(ny * ny * 3.2));
        gridScore[gyIdx * gw + gxIdx] = (sAvg * 1.5 + eAvg * 0.35) * (0.4 + 0.6 * upperBias);
      }
    }

    let bestGx = Math.floor(gw * 0.55);
    let bestGy = Math.floor(gh * 0.32);
    let bestScore = -1;
    for (let gyIdx = 0; gyIdx < Math.floor(gh * 0.65); gyIdx++) {
      for (let gxIdx = 0; gxIdx < gw; gxIdx++) {
        let win = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = clamp(gxIdx + dx, 0, gw - 1);
            const yy = clamp(gyIdx + dy, 0, gh - 1);
            win += gridScore[yy * gw + xx];
          }
        }
        if (win > bestScore) {
          bestScore = win;
          bestGx = gxIdx;
          bestGy = gyIdx;
        }
      }
    }

    const faceBox = {
      x: clamp((bestGx - 2) * cell, 0, w * 0.65),
      y: clamp((bestGy - 2) * cell, 0, h * 0.5),
      w: w * 0.36,
      h: h * 0.34,
      cx: (bestGx + 0.5) * cell,
      cy: (bestGy + 0.5) * cell,
      detected: true
    };

    return { w, h, data, lum, skin, edge, edgeAngle, alphaCh, hasAlphaTransparency, faceBox };
  }

  function segmentAndNormalize(analysis) {
    const { w, h, data, lum, skin, edge, edgeAngle, alphaCh, hasAlphaTransparency, faceBox } = analysis;
    const n = w * h;

    const fgMask = new Float32Array(n);
    const hairMask = new Float32Array(n);
    const correctedRgb = new Uint8ClampedArray(n * 3);

    const headCx = faceBox.cx;
    const headCy = faceBox.cy;
    const headRx = Math.max(w * 0.24, faceBox.w * 0.78);
    const headRy = Math.max(h * 0.25, faceBox.h * 0.85);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const idx = i * 4;
        correctedRgb[i * 3] = data[idx];
        correctedRgb[i * 3 + 1] = data[idx + 1];
        correctedRgb[i * 3 + 2] = data[idx + 2];

        fgMask[i] = hasAlphaTransparency ? alphaCh[i] : 1.0;

        const dhx = (x - headCx) / headRx;
        const dhy = (y - headCy) / headRy;
        const headDist = Math.sqrt(dhx * dhx + dhy * dhy);
        if (fgMask[i] > 0.25 && headDist > 0.38 && headDist < 1.45 && lum[i] < 105 && skin[i] < 0.25) {
          hairMask[i] = clamp((1.0 - lum[i] / 115) * (0.5 + edge[i] * 0.8), 0, 1);
        }
      }
    }

    const eyeY = faceBox.y + faceBox.h * 0.38;
    const eyeRx = Math.max(6, faceBox.w * 0.13);
    const eyeRy = Math.max(4, faceBox.h * 0.07);
    const eyeRegions = [
      { cx: faceBox.cx - faceBox.w * 0.2, cy: eyeY, rx: eyeRx, ry: eyeRy },
      { cx: faceBox.cx + faceBox.w * 0.2, cy: eyeY, rx: eyeRx, ry: eyeRy }
    ];

    return {
      width: w,
      height: h,
      rgb: correctedRgb,
      lum,
      edge,
      edgeAngle,
      fgMask,
      hairMask,
      faceBox,
      eyeRegions
    };
  }

  function processImage(img) {
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const procH = Math.max(200, Math.round((srcH / srcW) * PROC_WIDTH));

    const c = document.createElement("canvas");
    c.width = PROC_WIDTH;
    c.height = procH;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, PROC_WIDTH, procH);

    const analysis = analyzePixels(c);
    return segmentAndNormalize(analysis);
  }

  return {
    loadImageFromUrl,
    processImage
  };
})();
