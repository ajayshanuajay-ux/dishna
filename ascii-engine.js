/**
 * ascii-engine.js
 * Pure Code / Colorful ASCII Portrait Engine (zero photo underlay):
 * - Dense, sharp monospace ASCII character grid
 * - Directional edge glyphs (/, \, |, -) for eyes, nose, lips, and hairline
 * - Preserves full RGB color with crisp contrast on dark night sky
 */
window.AsciiEngine = (function () {
  "use strict";

  const FULL_RAMP = ["@", "#", "%", "&", "8", "B", "M", "*", "+", "=", "$", "0", "A", "H", "-", ":", ";", ".", "'"];

  const DENSITY_PRESETS = {
    low: { targetCells: 4500, minFont: 6.5, maxFont: 13 },
    medium: { targetCells: 7200, minFont: 6.0, maxFont: 12 },
    high: { targetCells: 11500, minFont: 5.8, maxFont: 11 },
    ultra: { targetCells: 15500, minFont: 5.5, maxFont: 10.5 }
  };

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function pickChar(lumNorm, edgeVal, edgeAngle, hash) {
    if (edgeVal > 0.22) {
      const deg = ((edgeAngle * 180) / Math.PI + 180) % 180;
      if (deg < 22 || deg >= 158) return "|";
      if (deg >= 22 && deg < 68) return "/";
      if (deg >= 68 && deg < 112) return "-";
      return "\\";
    }

    const idxFloat = clamp(1.0 - lumNorm, 0, 0.999) * (FULL_RAMP.length - 1);
    const idx = Math.floor(idxFloat);
    const altIdx = clamp(idx + (hash > 0.5 ? 1 : -1), 0, FULL_RAMP.length - 1);
    return { primary: FULL_RAMP[idx], alt: FULL_RAMP[altIdx] };
  }

  function buildPortraitField(processed, options) {
    const {
      density = "ultra",
      brightness = 14,
      contrast = 1.18,
      colorIntensity = 1.2,
      droneDensity = 1.0,
      portraitBox
    } = options;

    const preset = DENSITY_PRESETS[density] || DENSITY_PRESETS.ultra;
    const pW = portraitBox.w;
    const pH = portraitBox.h;
    const aspect = pW / Math.max(1, pH);

    const charAspect = 0.66;
    let rows = Math.max(44, Math.round(Math.sqrt(preset.targetCells / (aspect / charAspect))));
    let cols = Math.max(40, Math.round(rows * (aspect / charAspect)));

    const maxColsForMinFont = Math.max(54, Math.floor(pW / (preset.minFont * 0.62)));
    if (cols > maxColsForMinFont) {
      cols = maxColsForMinFont;
      rows = Math.max(44, Math.round(cols / (aspect / charAspect)));
    }

    const cellW = pW / cols;
    const cellH = pH / rows;
    const fontSize = clamp(Math.min(cellH * 1.16, cellW * 1.62), preset.minFont, preset.maxFont);

    const srcW = processed.width;
    const srcH = processed.height;
    const cells = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = (c + 0.5) / cols;
        const v = (r + 0.5) / rows;
        const sx = clamp(Math.floor(u * srcW), 0, srcW - 1);
        const sy = clamp(Math.floor(v * srcH), 0, srcH - 1);
        const pIdx = sy * srcW + sx;

        const fgAlpha = processed.fgMask[pIdx];
        if (fgAlpha < 0.14) continue;

        let rr = processed.rgb[pIdx * 3];
        let gg = processed.rgb[pIdx * 3 + 1];
        let bb = processed.rgb[pIdx * 3 + 2];

        rr = clamp((rr - 128) * contrast + 128 + brightness, 0, 255);
        gg = clamp((gg - 128) * contrast + 128 + brightness, 0, 255);
        bb = clamp((bb - 128) * contrast + 128 + brightness, 0, 255);

        const l = 0.299 * rr + 0.587 * gg + 0.114 * bb;
        const lumNorm = clamp(l / 255, 0, 1);

        rr = clamp(l + (rr - l) * colorIntensity, 0, 255);
        gg = clamp(l + (gg - l) * colorIntensity, 0, 255);
        bb = clamp(l + (bb - l) * colorIntensity, 0, 255);

        const edgeVal = processed.edge[pIdx];
        const edgeAngle = processed.edgeAngle[pIdx];
        const hairFactor = processed.hairMask[pIdx];

        let eyeFactor = 0;
        for (let e = 0; e < processed.eyeRegions.length; e++) {
          const er = processed.eyeRegions[e];
          const dx = (sx - er.cx) / er.rx;
          const dy = (sy - er.cy) / er.ry;
          const d = dx * dx + dy * dy;
          if (d < 1.15) {
            eyeFactor = Math.max(eyeFactor, clamp(1.0 - d * 0.75, 0, 1));
          }
        }

        const hash = Math.abs(Math.sin(c * 12.9898 + r * 78.233) * 43758.5453) % 1;
        const picked = pickChar(lumNorm, edgeVal, edgeAngle, hash);
        const charPrimary = typeof picked === "string" ? picked : picked.primary;
        const charAlt = typeof picked === "string" ? picked : picked.alt;

        const isSilhouette = fgAlpha > 0.18 && fgAlpha < 0.48;
        const featureScore = edgeVal * 1.3 + eyeFactor * 0.7 + (isSilhouette ? 0.65 : 0) + lumNorm * 0.25;
        const droneThreshold = clamp(1.0 - 0.36 * droneDensity, 0.25, 0.92);
        const isDrone = featureScore > droneThreshold || hash < 0.16 * droneDensity;

        cells.push({
          u,
          v,
          tx: portraitBox.x + u * pW,
          ty: portraitBox.y + v * pH,
          r: Math.round(rr),
          g: Math.round(gg),
          b: Math.round(bb),
          lum: lumNorm,
          edge: edgeVal,
          fgAlpha,
          hairFactor,
          eyeFactor,
          isSilhouette,
          isDrone,
          charPrimary,
          charAlt,
          hash,
          shimmerPhase: hash * Math.PI * 2,
          ox: 0,
          oy: 0
        });
      }
    }

    return {
      cells,
      cols,
      rows,
      fontSize
    };
  }

  return {
    buildPortraitField
  };
})();
