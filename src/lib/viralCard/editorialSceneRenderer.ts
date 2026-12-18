import {
  VIRAL_CARD_IMAGE_SIZE,
  KOMANAVI_BRAND_FONT_STACK,
  getLiveUiFontFamily,
  getMinchoFontFamily,
  measureEditorialText,
  measureEditorialTextWidth,
  fillEditorialText,
  cachedTemplateEl,
  EDITORIAL_ISLAND_WIDTH_RATIO,
  EDITORIAL_FRAME_SCALE,
  EDITORIAL_FRAME_TOP,
  EDITORIAL_TPL_FRAME_TOP,
  drawTopRoundedRectPath,
  drawEditorialPaperGrain,
  getCleanCrayonLayerCanvas,
  drawBrandLogoTile,
  drawSketchyRoundedRect,
  drawRoundedRect,
  type EditorialPhoneScreenGeometry,
  drawEditorialScreenGrain,
  drawColoredPencilText,
  drawCrayonSketchyRoundedRect,
  type HeaderSafeZone,
  resolveViralCardScale,
  releaseCanvasBuffer,
  computeHeaderSafeZone,
  isInHeaderSafeZone,
  drawSpacedCenteredText
} from './shared';

export function drawHandDoodleSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color = '#191F28'
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx + 2, cy - 2, cx + size, cy);
  ctx.quadraticCurveTo(cx + 2, cy + 2, cx, cy + size);
  ctx.quadraticCurveTo(cx - 2, cy + 2, cx - size, cy);
  ctx.quadraticCurveTo(cx - 2, cy - 2, cx, cy - size);
  ctx.fill();
  ctx.restore();
}


export function drawOuterSketchbookDoodles(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  safeZone?: HeaderSafeZone
): void {
  const zone = safeZone ?? computeHeaderSafeZone({ canvasW: W, canvasH: H });
  const canPlace = (x: number, y: number, w: number, h: number, pad = 6): boolean =>
    !isInHeaderSafeZone(
      { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 },
      zone
    );

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawFivePointStar = (cx: number, cy: number, outerR: number, color: string, fillAlpha = 0.22) => {
    if (!canPlace(cx - outerR, cy - outerR, outerR * 2, outerR * 2)) return;
    const innerR = outerR * 0.46;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? outerR : innerR;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = fillAlpha;
    ctx.fill();
    ctx.globalAlpha = 0.88;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
  };

  // Left side margin doodles (strictly below Header Safe Exclusion Zone)
  drawFivePointStar(W * 0.056, H * 0.205, 20, '#FE9800', 0.26);
  if (canPlace(W * 0.045 - 16, H * 0.285 - 16, 32, 32)) {
    drawHandDoodleSparkle(ctx, W * 0.045, H * 0.285, 14, '#3182F6');
  }
  // Coral curly loop
  if (canPlace(W * 0.035, H * 0.35, W * 0.06, H * 0.08)) {
    ctx.strokeStyle = '#FB8890';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.048, H * 0.37);
    ctx.bezierCurveTo(W * 0.088, H * 0.355, W * 0.085, H * 0.405, W * 0.052, H * 0.395);
    ctx.quadraticCurveTo(W * 0.036, H * 0.39, W * 0.068, H * 0.422);
    ctx.stroke();
  }
  if (canPlace(W * 0.055 - 18, H * 0.475 - 18, 36, 36)) {
    drawHandDoodleSparkle(ctx, W * 0.055, H * 0.475, 16, '#3182F6');
  }
  drawFivePointStar(W * 0.068, H * 0.59, 22, '#FFC342', 0.24);
  // Subtle green swirl
  if (canPlace(W * 0.04, H * 0.65, W * 0.05, H * 0.06)) {
    ctx.strokeStyle = '#3FD599';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.042, H * 0.67);
    ctx.quadraticCurveTo(W * 0.082, H * 0.655, W * 0.072, H * 0.705);
    ctx.stroke();
  }
  if (canPlace(W * 0.072 - 15, H * 0.765 - 15, 30, 30)) {
    drawHandDoodleSparkle(ctx, W * 0.072, H * 0.765, 13, '#FB8890');
  }

  // Right side margin doodles (strictly below Header Safe Exclusion Zone)
  drawFivePointStar(W * 0.944, H * 0.215, 18, '#3182F6', 0.22);
  if (canPlace(W * 0.935 - 18, H * 0.305 - 18, 36, 36)) {
    drawHandDoodleSparkle(ctx, W * 0.935, H * 0.305, 16, '#FFC342');
  }
  // Diagonal crayon hatch marks
  if (canPlace(W * 0.92, H * 0.41, W * 0.07, H * 0.05)) {
    ctx.strokeStyle = '#3182F6';
    ctx.lineWidth = 2.8;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(W * 0.928 + i * 7, H * 0.432 + i * 10);
      ctx.lineTo(W * 0.962 + i * 5, H * 0.415 + i * 10);
      ctx.stroke();
    }
  }
  // Tiny pink heart doodle
  const hx = W * 0.938;
  const hy = H * 0.562;
  if (canPlace(hx - 22, hy - 20, 44, 38)) {
    ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.strokeStyle = '#FB8890';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hx, hy + 14);
    ctx.bezierCurveTo(hx - 20, hy - 2, hx - 14, hy - 18, hx, hy - 6);
    ctx.bezierCurveTo(hx + 14, hy - 18, hx + 20, hy - 2, hx, hy + 14);
    ctx.fill();
    ctx.stroke();
  }
  // Cute flower doodle
  const fx = W * 0.935;
  const fy = H * 0.642;
  if (canPlace(fx - 20, fy - 20, 40, 40)) {
    ctx.strokeStyle = '#3182F6';
    ctx.lineWidth = 2.6;
    for (let p = 0; p < 5; p++) {
      const a = (p * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * 11, fy + Math.sin(a) * 11, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#FFC342';
    ctx.beginPath();
    ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Yellow loop bottom-right
  if (canPlace(W * 0.92, H * 0.70, W * 0.05, H * 0.06)) {
    ctx.strokeStyle = '#FFC342';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.928, H * 0.72);
    ctx.bezierCurveTo(W * 0.962, H * 0.71, W * 0.958, H * 0.755, W * 0.925, H * 0.75);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawEditorialHeader(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  planBadge: string,
  logoImg: HTMLImageElement | null,
  uiFont: string
): void {
  const hdrPadX = Math.round(W * 0.055);
  const hdrTop = Math.round(H * 0.03);
  const hdrH = Math.round(H * 0.06);
  const hdrMidY = hdrTop + hdrH / 2;

  drawBrandLogoTile(ctx, hdrPadX, hdrTop, hdrH, logoImg);
  ctx.fillStyle = '#191F28';
  ctx.font = `700 40px ${KOMANAVI_BRAND_FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('コマナビ', hdrPadX + hdrH + 18, hdrMidY + 1);

  const badgeStr = (planBadge || 'PLAN A').trim();
  ctx.font = `700 20px ${uiFont}`;
  const pbW = Math.max(106, measureEditorialTextWidth(ctx, badgeStr, true) + 44);
  const pbH = 44;
  const pbX = W - hdrPadX - pbW;
  const pbY = hdrMidY - pbH / 2;
  ctx.fillStyle = 'rgba(25, 31, 40, 0.07)';
  drawRoundedRect(ctx, pbX + 3, pbY + 3, pbW, pbH, pbH / 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, pbX, pbY, pbW, pbH, pbH / 2);
  ctx.fill();
  ctx.strokeStyle = '#191F28';
  ctx.lineWidth = 2.4;
  drawRoundedRect(ctx, pbX, pbY, pbW, pbH, pbH / 2);
  ctx.stroke();
  ctx.fillStyle = '#191F28';
  ctx.textAlign = 'center';
  fillEditorialText(ctx, badgeStr, pbX + pbW / 2, hdrMidY + 1, { keepKanaWeight: true });
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

export function drawEditorialDynamicIsland(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  geo?: { y?: number; w?: number; h?: number }
): void {
  const diW = geo?.w ?? Math.round(W * 0.21);
  const diH = geo?.h ?? Math.round(H * 0.039);
  const diX = Math.round(W / 2 - diW / 2);
  const diY = geo?.y ?? Math.round(H * 0.183);

  // Child-like hand-drawn wobbly crayon pill trace helper (uneven segments + organic curves)
  const traceChildCrayonIsland = (ox: number, oy: number, amp: number, seed: number) => {
    const r = diH / 2;
    const pts: Array<[number, number]> = [];
    const steps = 32;
    for (let i = 0; i < steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      let bx: number;
      let by: number;
      // Capsule parameterization around center
      const halfStraight = Math.max(8, diW / 2 - r);
      const cx = diX + diW / 2 + ox;
      const cy = diY + diH / 2 + oy;
      if (Math.cos(t) >= 0) {
        bx = cx + halfStraight + Math.cos(t) * r;
        by = cy + Math.sin(t) * r;
      } else {
        bx = cx - halfStraight + Math.cos(t) * r;
        by = cy + Math.sin(t) * r;
      }
      const jitterX = Math.sin(i * 2.1 + seed) * amp + Math.cos(i * 4.3 + seed * 1.7) * (amp * 0.45);
      const jitterY = Math.cos(i * 2.7 + seed * 1.3) * amp + Math.sin(i * 3.9 - seed) * (amp * 0.55);
      pts.push([bx + jitterX, by + jitterY]);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[(i + 1) % pts.length];
      const p2 = pts[(i + 2) % pts.length];
      const mx = (p1[0] + p2[0]) / 2;
      const my = (p1[1] + p2[1]) / 2;
      ctx.quadraticCurveTo(p1[0], p1[1], mx, my);
    }
    ctx.closePath();
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Slightly crooked crayon fill base + sloppy child-like back-and-forth crayon scribble strokes
  ctx.save();
  traceChildCrayonIsland(0, 0, 3.6, 1.1);
  ctx.fillStyle = '#191F28';
  ctx.fill();
  ctx.clip();

  // Chaotic zigzag / overlapping back-and-forth crayon strokes inside the island
  for (let i = -8; i < diW + 18; i += 6) {
    const slant = (Math.sin(i * 0.53) * 8) - 4;
    const topOvershoot = -5 + Math.cos(i * 0.91) * 4;
    const botOvershoot = diH + 5 + Math.sin(i * 0.77) * 4;
    ctx.strokeStyle =
      i % 18 === 0
        ? 'rgba(25, 31, 40, 0.95)'
        : i % 12 === 0
          ? 'rgba(42, 42, 48, 0.78)'
          : 'rgba(24, 24, 28, 0.88)';
    ctx.lineWidth = 4.2 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(diX + i, diY + topOvershoot);
    ctx.quadraticCurveTo(
      diX + i + slant * 0.6,
      diY + diH * 0.5 + Math.sin(i) * 3,
      diX + i + slant,
      diY + botOvershoot
    );
    ctx.stroke();
  }
  // Tiny paper-tooth specks where the child's crayon pressed unevenly
  for (let i = 0; i < 22; i++) {
    const tx = diX + 10 + ((i * 23) % Math.max(20, diW - 20));
    const ty = diY + 5 + ((i * 19) % Math.max(8, diH - 10));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + 7, ty - 2.5 + (i % 3));
    ctx.stroke();
  }
  ctx.restore();

  // Single crisp dark crayon edge contour matching the exact filled boundary (no grey ghost lines outside)
  const contourPasses = [
    { dx: 0, dy: 0, lw: 4.4, amp: 3.6, seed: 1.1, color: '#191F28' },
  ];
  for (const p of contourPasses) {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = p.lw;
    traceChildCrayonIsland(p.dx, p.dy, p.amp, p.seed);
    ctx.stroke();
  }

  // Subtle colored crayon flecks tucked flush along the edge without extending outside
  ctx.save();
  traceChildCrayonIsland(0, 0, 3.6, 1.1);
  ctx.clip();
  ctx.strokeStyle = 'rgba(49, 130, 246, 0.42)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.16, diY + 1.5);
  ctx.quadraticCurveTo(diX + diW * 0.27, diY + 3.2, diX + diW * 0.39, diY + 1.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(251, 136, 144, 0.38)';
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.56, diY + diH - 1.5);
  ctx.quadraticCurveTo(diX + diW * 0.69, diY + diH - 3.0, diX + diW * 0.80, diY + diH - 1.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 195, 66, 0.36)';
  ctx.beginPath();
  ctx.moveTo(diX + diW * 0.08, diY + diH * 0.66);
  ctx.lineTo(diX + diW * 0.15, diY + diH * 0.86);
  ctx.stroke();
  ctx.restore();

  // Slightly wobbly hand-drawn camera ring & lens dot
  const lensX = diX + diW - Math.max(22, Math.round(diH * 0.52));
  const lensY = diY + diH / 2 + 0.6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = Math.max(2.5, diH * 0.065);
  ctx.beginPath();
  ctx.ellipse(lensX, lensY, diH * 0.21, diH * 0.19, 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#191F28';
  ctx.beginPath();
  ctx.arc(lensX - 0.4, lensY + 0.3, 4.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
  ctx.beginPath();
  ctx.arc(lensX + 1.4, lensY - 1.6, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawEditorialUniTitle(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  innerW: number,
  universityName: string,
  _uiFont: string,
  centerY?: number
): void {
  const uniTitle = (universityName || 'キャンパス').trim();
  const minchoFont = getMinchoFontFamily();
  let uniFontSize = 44;
  ctx.font = `900 ${uniFontSize}px ${minchoFont}`;
  while (uniFontSize > 26 && measureEditorialTextWidth(ctx, uniTitle, true) > innerW - 12) {
    uniFontSize -= 2;
    ctx.font = `900 ${uniFontSize}px ${minchoFont}`;
  }
  const titleY = centerY ?? Math.round(H * 0.272);
  drawColoredPencilText(ctx, uniTitle, W / 2, titleY, uniFontSize, 900, {
    inkColor: '#191F28',
    edgeColor: '#333D4B',
    waxUnderlineColor: '#FFE69B',
    maxUnderlineWidth: innerW - 12,
  });

  // Secondary mint colored-pencil accent swipe below the primary gold pencil underline
  ctx.save();
  ctx.font = `900 ${uniFontSize}px ${minchoFont}`;
  const titleMetrics = measureEditorialText(ctx, uniTitle, true);
  const underlineWidth = Math.min(innerW - 12, titleMetrics.width * 1.12);
  const underlineY = titleY + (titleMetrics.descent || uniFontSize * 0.42) + 11;
  const x1 = (W - underlineWidth) / 2 + underlineWidth * 0.25;
  const x2 = (W - underlineWidth) / 2 + underlineWidth * 0.98;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#AEEFD5';
  ctx.lineWidth = 5;
  ctx.globalAlpha = 0.50;
  ctx.beginPath();
  ctx.moveTo(x1, underlineY + 1.4);
  ctx.quadraticCurveTo((x1 + x2) / 2, underlineY - 3, x2, underlineY - 0.8);
  ctx.stroke();
  for (let x = x1; x < x2; x += 2.5) {
    const tooth = Math.sin(x * 2.45);
    ctx.globalAlpha = 0.22 + Math.abs(tooth) * 0.35;
    ctx.fillStyle = '#AEEFD5';
    ctx.fillRect(x, underlineY - 1.2 + tooth * 2.4, 1.5, 1.3);
  }
  ctx.restore();
}

/** Phone layer (transparent bg): sharp top fast-copied; only lower fade band blurred for ~6x speed */
export function drawFadedPhoneLayer(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  startY: number,
  endY: number
): void {
  const bandStart = Math.max(0, Math.floor((startY - 24) * scale));
  const bandH = Math.max(1, layer.height - bandStart);
  const bandTopCss = bandStart / scale;
  const bandHCss = H - bandTopCss;

  // Fast-copy untouched top area directly without allocation
  if (bandStart > 0) {
    ctx.drawImage(layer, 0, 0, layer.width, bandStart, 0, 0, W, bandTopCss);
  }

  const sharp = document.createElement('canvas');
  sharp.width = layer.width;
  sharp.height = bandH;
  const sCtx = sharp.getContext('2d');
  if (sCtx) {
    sCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, sharp.width, sharp.height);
    sCtx.globalCompositeOperation = 'destination-in';
    const m = sCtx.createLinearGradient(0, startY * scale - bandStart, 0, endY * scale - bandStart);
    m.addColorStop(0, 'rgba(0,0,0,1)');
    m.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    sCtx.fillStyle = m;
    sCtx.fillRect(0, 0, sharp.width, sharp.height);
    ctx.drawImage(sharp, 0, bandTopCss, W, bandHCss);
  }

  const blur = document.createElement('canvas');
  blur.width = layer.width;
  blur.height = bandH;
  const bCtx = blur.getContext('2d');
  if (bCtx) {
    bCtx.filter = `blur(${Math.round(9 * scale)}px)`;
    bCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, blur.width, blur.height);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    const span = endY - startY;
    const m = bCtx.createLinearGradient(
      0,
      (startY - span * 0.1) * scale - bandStart,
      0,
      (endY + span * 0.15) * scale - bandStart
    );
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(0.3, 'rgba(0,0,0,0.78)');
    m.addColorStop(0.7, 'rgba(0,0,0,0.42)');
    m.addColorStop(1, 'rgba(0,0,0,0)');
    bCtx.fillStyle = m;
    bCtx.fillRect(0, 0, blur.width, blur.height);
    ctx.drawImage(blur, 0, bandTopCss, W, bandHCss);
    releaseCanvasBuffer(blur);
  }
  releaseCanvasBuffer(sharp);
}

/** Frame layer (white bg, drawn with multiply): fast top multiply; lower fade band only blurred */
export function drawFadedFrameLayer(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  W: number,
  H: number,
  scale: number,
  startY: number,
  endY: number
): void {
  const bandStart = Math.max(0, Math.floor((startY - 24) * scale));
  const bandH = Math.max(1, layer.height - bandStart);
  const bandTopCss = bandStart / scale;
  const bandHCss = H - bandTopCss;

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  if (bandStart > 0) {
    ctx.drawImage(layer, 0, 0, layer.width, bandStart, 0, 0, W, bandTopCss);
  }
  ctx.restore();

  const out = document.createElement('canvas');
  out.width = layer.width;
  out.height = bandH;
  const oCtx = out.getContext('2d');
  if (!oCtx) return;
  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, out.width, out.height);

  const blur = document.createElement('canvas');
  blur.width = layer.width;
  blur.height = bandH;
  const bCtx = blur.getContext('2d');
  if (bCtx) {
    bCtx.fillStyle = '#FFFFFF';
    bCtx.fillRect(0, 0, blur.width, blur.height);
    bCtx.filter = `blur(${Math.round(9 * scale)}px)`;
    bCtx.drawImage(layer, 0, bandStart, layer.width, bandH, 0, 0, blur.width, blur.height);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    const m = bCtx.createLinearGradient(0, startY * scale - bandStart, 0, (startY + (endY - startY) * 0.5) * scale - bandStart);
    m.addColorStop(0, 'rgba(0,0,0,0)');
    m.addColorStop(1, 'rgba(0,0,0,1)');
    bCtx.fillStyle = m;
    bCtx.fillRect(0, 0, blur.width, blur.height);
    oCtx.drawImage(blur, 0, 0);
    releaseCanvasBuffer(blur);
  }

  const wash = oCtx.createLinearGradient(0, (startY + (endY - startY) * 0.35) * scale - bandStart, 0, endY * scale - bandStart);
  wash.addColorStop(0, 'rgba(255,255,255,0)');
  wash.addColorStop(1, 'rgba(255,255,255,1)');
  oCtx.fillStyle = wash;
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, Math.max(0, endY * scale - bandStart), out.width, out.height);

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(out, 0, bandTopCss, W, bandHCss);
  ctx.restore();
  releaseCanvasBuffer(out);
}



export function drawEditorialFooterBanner(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  uiFont: string
): void {
  const topLine = 'コマナビで履修・過去問・キャンパスをスマートに管理';
  const bottomLine = 'KomaNavi';
  const topFont = `700 22.5px ${uiFont}`;
  const bottomFont = `900 37px ${uiFont}`;

  ctx.save();
  ctx.textBaseline = 'middle';

  const badgeW = Math.round(W * 0.89);
  const badgeH = 104;
  const badgeX = Math.round((W - badgeW) / 2);
  const badgeY = Math.round(H * 0.882);
  const radius = Math.round(badgeH * 0.175);

  ctx.shadowColor = 'rgba(25, 31, 40, 0.16)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#000000';
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, radius);
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#8B95A1';
  ctx.lineWidth = 2.4;
  drawRoundedRect(ctx, badgeX + 1.2, badgeY + 1.2, badgeW - 2.4, badgeH - 2.4, Math.max(2, radius - 1.2));
  ctx.stroke();

  const innerMaxW = badgeW - 56;
  const topCenterY = badgeY + 32;
  const bottomCenterY = badgeY + badgeH - 32;

  ctx.fillStyle = '#FFFFFF';
  ctx.font = topFont;
  drawSpacedCenteredText(ctx, topLine, W / 2, topCenterY, 0.6, innerMaxW);

  ctx.font = bottomFont;
  drawSpacedCenteredText(ctx, bottomLine, W / 2, bottomCenterY, 0.8, innerMaxW);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#4E5968';
  ctx.font = `700 16.5px ${uiFont}`;
  fillEditorialText(ctx, '大学生のためのアプリケーション、コマナビ', W / 2, badgeY + badgeH + 29, {
    keepKanaWeight: true,
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

/**
 * Shared 4:5 Ultra-HD (2160x2700, 2x logical 1080x1350) KomaNavi Editorial Sketchbook Compositor:
 * - Preserves Warm Paper Mesh / Aurora Gradient background
 * - Generates Top Header (3%~9%), Dynamic Island (18%~22.5%), Full White Screen Interior (15.5%~88%),
 *   and Obsidian Brand Footer Banner (90%~96.5%, zero AI watermarks) independently in crisp UHD vector
 * - Blends hand-drawn crayon bezel & outer margin doodles cleanly over the Aurora canvas via multiply
 */
export function renderEditorialIphoneScene(opts: {
  targetCanvas?: HTMLCanvasElement;
  universityName: string;
  planBadge: string;
  logoImg: HTMLImageElement | null;
  templateImg?: HTMLImageElement | null;
  blurStartY?: number;
  renderPhoneScreen: (ctx: CanvasRenderingContext2D, scr: EditorialPhoneScreenGeometry) => void;
}): string | null {
  if (typeof document === 'undefined') return null;
  const BASE_SCALE = 2;
  const SCALE = resolveViralCardScale(BASE_SCALE, 2);
  const { width: W, height: H } = VIRAL_CARD_IMAGE_SIZE;
  const canvas = opts.targetCanvas ?? document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const uiFont = getLiveUiFontFamily();
  const tplImg = opts.templateImg ?? cachedTemplateEl;

  // 1) Mesh Gradient / Aurora Gradient Backdrop (Always preserved!)
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#FFF9E7');
  bgGrad.addColorStop(0.5, '#F2F4F6');
  bgGrad.addColorStop(1, '#E5E8EB');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const mintGlow = ctx.createRadialGradient(W * 0.88, H * 0.10, 20, W * 0.88, H * 0.10, 480);
  mintGlow.addColorStop(0, 'rgba(142, 224, 199, 0.43)');
  mintGlow.addColorStop(1, 'rgba(174, 239, 213, 0)');
  ctx.fillStyle = mintGlow;
  ctx.fillRect(0, 0, W, H);

  const honeyGlow = ctx.createRadialGradient(W * 0.16, H * 0.22, 18, W * 0.16, H * 0.22, 390);
  honeyGlow.addColorStop(0, 'rgba(255, 239, 191, 0.28)');
  honeyGlow.addColorStop(1, 'rgba(255, 239, 191, 0)');
  ctx.fillStyle = honeyGlow;
  ctx.fillRect(0, 0, W, H);

  const lavenderGlow = ctx.createRadialGradient(W * 0.14, H * 0.82, 24, W * 0.14, H * 0.82, 460);
  lavenderGlow.addColorStop(0, 'rgba(232, 243, 255, 0.34)');
  lavenderGlow.addColorStop(1, 'rgba(232, 243, 255, 0)');
  ctx.fillStyle = lavenderGlow;
  ctx.fillRect(0, 0, W, H);

  drawEditorialPaperGrain(ctx, W, H);

  if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
    // Template-space -> canvas-space mapping: frame is enlarged (S) around the horizontal center and moved up (TOP)
    const S = EDITORIAL_FRAME_SCALE;
    const mx = (v: number) => W * (0.5 + (v - 0.5) * S);
    const my = (v: number) => H * (EDITORIAL_FRAME_TOP + (v - EDITORIAL_TPL_FRAME_TOP) * S);

    const scrLeftPx = mx(0.101);
    const scrRightPx = mx(0.907);
    const scrWidthPx = scrRightPx - scrLeftPx;
    const padX = Math.round(W * 0.016);
    const innerX = Math.round(scrLeftPx + padX);
    const innerW = Math.round(scrWidthPx - padX * 2);

    // Dynamic Island sits in the same row as the sub-header (left title / right GPA)
    const diW = W * EDITORIAL_ISLAND_WIDTH_RATIO;
    const diH = Math.round(H * 0.052 * S);
    const diY = Math.round(my(0.164));
    const diCenterY = diY + diH / 2;
    const uniCenterY = Math.round(diCenterY + H * 0.048);

    const contentY = Math.round(H * 0.282);
    const contentH = Math.round(H * 0.866) - contentY;
    const fadeStartY = contentY + contentH + 8;
    const fadeEndY = Math.round(H * 0.918);

    // Layer P: white phone interior + all live UI (crisp UHD vector)
    const phoneLayer = document.createElement('canvas');
    phoneLayer.width = W * SCALE;
    phoneLayer.height = H * SCALE;
    const pCtx = phoneLayer.getContext('2d');
    // Layer F: crayon bezel + outer doodles on a white sheet (white = neutral under multiply)
    const frameLayer = document.createElement('canvas');
    frameLayer.width = W * SCALE;
    frameLayer.height = H * SCALE;
    const fCtx = frameLayer.getContext('2d');
    if (!pCtx || !fCtx) return null;

    pCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';
    fCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    fCtx.imageSmoothingEnabled = true;
    fCtx.imageSmoothingQuality = 'high';

    // 2) Fill the ENTIRE interior (top rounded corners down to bottom) with crisp bright textured paper
    const whiteX = mx(0.087);
    const whiteW = mx(0.919) - whiteX;
    pCtx.fillStyle = '#FFFFFF';
    drawTopRoundedRectPath(pCtx, whiteX, my(0.126), whiteW, H - my(0.126), W * 0.105 * S);
    pCtx.save();
    pCtx.shadowColor = 'rgba(255,255,255,0.9)';
    pCtx.shadowBlur = 6 * SCALE;
    pCtx.fill();
    pCtx.restore();
    pCtx.save();
    pCtx.clip();
    drawEditorialScreenGrain(pCtx, W, H);
    pCtx.restore();

    // 3) Live UI inside the interior
    // Draw the original crayon capsule and its lens together, with the original proportions.
    const lensLeft = 331 / 920;
    const lensTop = 164 / 1152;
    const lensWidth = 268 / 920;
    const lensHeight = 78 / 1152;
    const refW = tplImg.naturalWidth;
    const refH = tplImg.naturalHeight;
    const punchHeight = diW * (refH * lensHeight) / (refW * lensWidth);
    pCtx.save();
    pCtx.globalCompositeOperation = 'multiply';
    pCtx.drawImage(tplImg, refW * lensLeft, refH * lensTop, refW * lensWidth, refH * lensHeight,
      (W - diW) / 2, diCenterY - punchHeight / 2, diW, punchHeight);
    pCtx.restore();
    drawEditorialUniTitle(pCtx, W, H, innerW, opts.universityName, uiFont, uniCenterY);

    pCtx.save();
    drawTopRoundedRectPath(pCtx, whiteX, my(0.126), whiteW, H - my(0.126), W * 0.105 * S);
    pCtx.clip();
    opts.renderPhoneScreen(pCtx, {
      canvasW: W,
      canvasH: H,
      x: Math.round(scrLeftPx),
      y: contentY,
      w: Math.round(scrWidthPx),
      h: fadeEndY - contentY,
      innerX,
      innerW,
      screenInnerLeft: scrLeftPx,
      screenInnerRight: scrRightPx,
      islandWidth: diW,
      islandCenterY: diCenterY,
      contentY,
      contentH,
      uiFont,
    });
    pCtx.save();
    pCtx.globalCompositeOperation = 'multiply';
    pCtx.globalAlpha = 0.32;
    drawEditorialPaperGrain(pCtx, W, H);
    pCtx.restore();
    pCtx.restore();

    // 4) Frame layer: the reference paper and hand-drawn bezel
    fCtx.fillStyle = '#FFFFFF';
    fCtx.fillRect(0, 0, W, H);
    const cleanCrayon = getCleanCrayonLayerCanvas(tplImg);
    if (cleanCrayon) {
      fCtx.save();
      const anchorY = H * EDITORIAL_FRAME_TOP;
      fCtx.translate(W / 2, anchorY);
      fCtx.scale(S, S);
      fCtx.translate(-W / 2, -H * EDITORIAL_TPL_FRAME_TOP);
      fCtx.drawImage(cleanCrayon, 0, 0, W, H);
      fCtx.restore();
    }

    // 5) Natural bottom blur: phone layer dissolves into the gradient, frame layer dissolves into white (multiply-neutral)
    drawFadedPhoneLayer(ctx, phoneLayer, W, H, SCALE, fadeStartY, fadeEndY);
    drawFadedFrameLayer(ctx, frameLayer, W, H, SCALE, fadeStartY, fadeEndY);
    releaseCanvasBuffer(phoneLayer);
    releaseCanvasBuffer(frameLayer);

    // 6) Footer & Top Header rendered STRICTLY LAST (fixed top Z-layer)
    drawEditorialFooterBanner(ctx, W, H, uiFont);
    drawEditorialHeader(ctx, W, H, opts.planBadge, opts.logoImg, uiFont);
    return canvas.toDataURL('image/png', 1.0);
  }

  // Fallback vector sketchbook compositor if the reference has not decoded.
  // 2) Safe-Zone-Filtered Playful Outer Sketchbook Margin Doodles
  ctx.font = `700 40px ${KOMANAVI_BRAND_FONT_STACK}`;
  const fallbackTitleWidth = ctx.measureText('コマナビ').width;
  ctx.font = `700 20px ${uiFont}`;
  const vectorSafeZone = computeHeaderSafeZone({
    canvasW: W,
    canvasH: H,
    planBadge: opts.planBadge,
    badgeMeasuredWidth: ctx.measureText((opts.planBadge || 'PLAN A').trim()).width,
    titleMeasuredWidth: fallbackTitleWidth,
    bezelLeftX: Math.round(W * 0.11),
    bezelRightX: Math.round(W * 0.89),
  });
  drawOuterSketchbookDoodles(ctx, W, H, vectorSafeZone);

  // 3) Crayon-Sketch Hand-Drawn Doodle iPhone Frame
  // Outer Width = 78% of W (left/right margin 11%), Y = 13% ~ 87% (cropped cleanly at blur zone)
  const phoneW = Math.round(W * 0.78);
  const phoneX = Math.round(W * 0.11);
  const phoneY = Math.round(H * 0.13);
  const phoneH = Math.round(H * 0.86);

  const innerX = Math.round(W * 0.17);
  const innerW = Math.round(W * 0.66);
  const scrX = Math.round(W * 0.14);
  const scrY = Math.round(H * 0.156);
  const scrW = Math.round(W * 0.72);
  const scrH = phoneH - (scrY - phoneY) - 24;

  const phoneCanvas = document.createElement('canvas');
  phoneCanvas.width = W * SCALE;
  phoneCanvas.height = H * SCALE;
  const pCtx = phoneCanvas.getContext('2d');

  if (pCtx) {
    pCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';
    // Sketchy crayon side hardware buttons (left mute/vol, right power)
    pCtx.fillStyle = '#FFFFFF';
    pCtx.strokeStyle = '#191F28';
    pCtx.lineWidth = 5;
    pCtx.lineCap = 'round';
    const sideBtns = [
      { bx: phoneX - 15, by: phoneY + 145, bw: 12, bh: 32 },
      { bx: phoneX - 16, by: phoneY + 200, bw: 13, bh: 58 },
      { bx: phoneX - 16, by: phoneY + 272, bw: 13, bh: 58 },
      { bx: phoneX + phoneW + 3, by: phoneY + 225, bw: 13, bh: 82 },
    ];
    for (const b of sideBtns) {
      drawSketchyRoundedRect(pCtx, b.bx, b.by, b.bw, b.bh, 6, 1.5);
      pCtx.fill();
      pCtx.stroke();
    }

    // Crisp pure white phone screen base inside crayon frame
    pCtx.save();
    drawSketchyRoundedRect(pCtx, scrX, scrY, scrW, scrH, 68, 2.5);
    pCtx.fillStyle = '#FFFFFF';
    pCtx.fill();
    pCtx.clip();

    drawEditorialScreenGrain(pCtx, W, H);
    const islandWidth = W * EDITORIAL_ISLAND_WIDTH_RATIO;
    const islandHeight = H * 0.039;
    const islandY = H * 0.183;
    drawEditorialDynamicIsland(pCtx, W, H, { y: islandY, w: islandWidth, h: islandHeight });
    drawEditorialUniTitle(pCtx, W, H, innerW, opts.universityName, uiFont);

    // Render sub-header (31%~34%) & main content (35%~85%, height 50%)
    opts.renderPhoneScreen(pCtx, {
      canvasW: W,
      canvasH: H,
      x: scrX,
      y: scrY,
      w: scrW,
      h: scrH,
      innerX,
      innerW,
      screenInnerLeft: scrX,
      screenInnerRight: scrX + scrW,
      islandWidth,
      islandCenterY: islandY + islandHeight / 2,
      contentY: Math.round(H * 0.35),
      contentH: Math.round(H * 0.50),
      uiFont,
    });
    pCtx.save();
    pCtx.globalCompositeOperation = 'multiply';
    pCtx.globalAlpha = 0.32;
    drawEditorialPaperGrain(pCtx, W, H);
    pCtx.restore();
    pCtx.restore();

    // Textured Black Charcoal Crayon Bezel Frame + Colorful Pastel Crayon Highlights
    drawCrayonSketchyRoundedRect(pCtx, scrX - 10, scrY - 10, scrW + 20, scrH + 20, 74, 3.2, 22);

    // Subtle cheerful crayon highlight flecks embedded inside dark crayon bezel
    pCtx.save();
    pCtx.lineCap = 'round';
    const crayonFlecks = [
      { x1: scrX + 95, y1: scrY - 12, x2: scrX + 165, y2: scrY - 11, col: 'rgba(251, 136, 144, 0.55)' },
      { x1: scrX + scrW - 180, y1: scrY - 11, x2: scrX + scrW - 95, y2: scrY - 12, col: 'rgba(255, 195, 66, 0.55)' },
      { x1: scrX + scrW + 11, y1: scrY + 120, x2: scrX + scrW + 12, y2: scrY + 195, col: 'rgba(49, 130, 246, 0.55)' },
      { x1: scrX - 11, y1: scrY + 260, x2: scrX - 12, y2: scrY + 330, col: 'rgba(63, 213, 153, 0.5)' },
      { x1: scrX + scrW + 10, y1: scrY + 540, x2: scrX + scrW + 11, y2: scrY + 615, col: 'rgba(251, 136, 144, 0.5)' },
    ];
    for (const f of crayonFlecks) {
      pCtx.strokeStyle = f.col;
      pCtx.lineWidth = 4.5;
      pCtx.beginPath();
      pCtx.moveTo(f.x1, f.y1);
      pCtx.lineTo(f.x2, f.y2);
      pCtx.stroke();
    }
    pCtx.restore();

    // 4) Bottom Blur / Fade Region: Y 82% ~ 90%
    const blurStartY = opts.blurStartY ?? Math.round(H * 0.82);
    const fadeEndY = Math.round(H * 0.90);

    const fadeCanvas = document.createElement('canvas');
    fadeCanvas.width = W * SCALE;
    fadeCanvas.height = H * SCALE;
    const fCtx = fadeCanvas.getContext('2d');

    if (fCtx) {
      fCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      fCtx.drawImage(phoneCanvas, 0, 0, W, H);
      fCtx.globalCompositeOperation = 'destination-in';
      const sharpMask = fCtx.createLinearGradient(0, blurStartY, 0, fadeEndY);
      sharpMask.addColorStop(0, 'rgba(0,0,0,1)');
      sharpMask.addColorStop(0.5, 'rgba(0,0,0,0.46)');
      sharpMask.addColorStop(1, 'rgba(0,0,0,0)');
      fCtx.fillStyle = sharpMask;
      fCtx.fillRect(0, 0, W, H);
      fCtx.globalCompositeOperation = 'source-over';
      ctx.drawImage(fadeCanvas, 0, 0, W, H);

      const blurLayer = document.createElement('canvas');
      blurLayer.width = W * SCALE;
      blurLayer.height = H * SCALE;
      const bCtx = blurLayer.getContext('2d');
      if (bCtx) {
        bCtx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
        bCtx.filter = 'blur(14px)';
        bCtx.drawImage(phoneCanvas, 0, 0, W, H);
        bCtx.filter = 'none';
        bCtx.globalCompositeOperation = 'destination-in';
        const blurMask = bCtx.createLinearGradient(0, blurStartY, 0, fadeEndY + 18);
        blurMask.addColorStop(0, 'rgba(0,0,0,0)');
        blurMask.addColorStop(0.4, 'rgba(0,0,0,0.65)');
        blurMask.addColorStop(0.8, 'rgba(0,0,0,0.28)');
        blurMask.addColorStop(1, 'rgba(0,0,0,0)');
        bCtx.fillStyle = blurMask;
        bCtx.fillRect(0, blurStartY - 12, W, fadeEndY - blurStartY + 36);
        bCtx.globalCompositeOperation = 'source-over';
        ctx.drawImage(blurLayer, 0, 0, W, H);
        releaseCanvasBuffer(blurLayer);
      }
      releaseCanvasBuffer(fadeCanvas);
    } else {
      ctx.drawImage(phoneCanvas, 0, 0, W, H);
    }
    releaseCanvasBuffer(phoneCanvas);

    // Soft warm paper fade right into footer zone
    const mistGrad = ctx.createLinearGradient(0, blurStartY + 24, 0, fadeEndY + 10);
    mistGrad.addColorStop(0, 'rgba(241, 239, 231, 0)');
    mistGrad.addColorStop(0.65, 'rgba(241, 239, 231, 0.78)');
    mistGrad.addColorStop(1, 'rgba(235, 232, 222, 0.96)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, blurStartY + 24, W, fadeEndY - blurStartY + 12);
  }

  // 5) Bottom Obsidian Footer Banner + Top Header rendered STRICTLY LAST (fixed top Z-layer)
  drawEditorialFooterBanner(ctx, W, H, uiFont);
  drawEditorialHeader(ctx, W, H, opts.planBadge, opts.logoImg, uiFont);

  return canvas.toDataURL('image/png', 1.0);
}
