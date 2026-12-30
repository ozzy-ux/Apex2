import * as THREE from 'three';

/**
 * Deterministic seeded PRNG (Mulberry32) so procedural textures look identical
 * across reloads and environments.
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  racingLineMap: THREE.CanvasTexture;
  racingLineRoughness: THREE.CanvasTexture;
  shoulderMap: THREE.CanvasTexture;
  shoulderBump: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  grassRoughness: THREE.CanvasTexture;
  checkeredMap: THREE.CanvasTexture;
  pitSpeedMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates high-detail tileable procedural PBR textures for Step 1:
 * - Coarse motorsport asphalt (albedo, roughness, bump) with aggregate grain & tar seams
 * - Rubberized racing-line overlay (semi-transparent dark skid/rubber band + marbles)
 * - Crushed-stone trackside shoulder verge (albedo, bump)
 * - European meadow grass turf (albedo, bump, roughness)
 * - Crisp Start/Finish checkered line & pit speed marker decals
 */
export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16));

  // 1. ASPHALT PBR SET (512x512 seamless-ish aggregate + subtle cracks & tar lines)
  const aSize = 512;
  const [aColC, aColCtx] = makeCanvas(aSize, aSize);
  const [aRghC, aRghCtx] = makeCanvas(aSize, aSize);
  const [aBmpC, aBmpCtx] = makeCanvas(aSize, aSize);

  const aColImg = aColCtx.createImageData(aSize, aSize);
  const aRghImg = aRghCtx.createImageData(aSize, aSize);
  const aBmpImg = aBmpCtx.createImageData(aSize, aSize);
  const rngA = createRng(104729);

  // Coarse macro patches so asphalt doesn't look flat-tiled
  const coarse = new Float32Array(16 * 16);
  for (let i = 0; i < coarse.length; i++) coarse[i] = rngA();
  const sampleCoarse = (u: number, v: number) => {
    const gx = u * 16;
    const gy = v * 16;
    const x0 = Math.floor(gx) & 15;
    const y0 = Math.floor(gy) & 15;
    const x1 = (x0 + 1) & 15;
    const y1 = (y0 + 1) & 15;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = coarse[y0 * 16 + x0];
    const b = coarse[y0 * 16 + x1];
    const c = coarse[y1 * 16 + x0];
    const d = coarse[y1 * 16 + x1];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  for (let y = 0; y < aSize; y++) {
    const v = y / aSize;
    for (let x = 0; x < aSize; x++) {
      const u = x / aSize;
      const idx = (y * aSize + x) * 4;
      const macro = sampleCoarse(u, v);
      const med = sampleCoarse((u * 3) % 1, (v * 3) % 1);
      const grain = rngA();
      const speckle = grain > 0.96 ? 11 : grain < 0.05 ? -9 : (grain - 0.5) * 9;

      // Clean sunlit slate-stone asphalt matching *The Witness* painterly matte contrast
      const baseLum = 78 + macro * 13 + (med - 0.5) * 7 + speckle;
      const r = Math.max(40, Math.min(138, baseLum * 0.96));
      const g = Math.max(42, Math.min(140, baseLum * 0.99));
      const b = Math.max(46, Math.min(148, baseLum * 1.05));

      aColImg.data[idx] = r;
      aColImg.data[idx + 1] = g;
      aColImg.data[idx + 2] = b;
      aColImg.data[idx + 3] = 255;

      // Matte painterly road surface (~0.86-0.96 roughness, zero harsh specular grit)
      const rVal = Math.round(226 + (macro - 0.5) * 18 + (grain - 0.5) * 10);
      const rc = Math.max(206, Math.min(250, rVal));
      aRghImg.data[idx] = rc;
      aRghImg.data[idx + 1] = rc;
      aRghImg.data[idx + 2] = rc;
      aRghImg.data[idx + 3] = 255;

      // Subtle bump height
      const bVal = Math.max(0, Math.min(255, Math.round(128 + speckle * 1.8 + (med - 0.5) * 18)));
      aBmpImg.data[idx] = bVal;
      aBmpImg.data[idx + 1] = bVal;
      aBmpImg.data[idx + 2] = bVal;
      aBmpImg.data[idx + 3] = 255;
    }
  }
  aColCtx.putImageData(aColImg, 0, 0);
  aRghCtx.putImageData(aRghImg, 0, 0);
  aBmpCtx.putImageData(aBmpImg, 0, 0);

  // Subtle paving seam lines and sealed hairline cracks
  aColCtx.save();
  aRghCtx.save();
  aBmpCtx.save();
  for (let i = 0; i < 4; i++) {
    const startX = rngA() * aSize;
    const startY = rngA() * aSize;
    let cx = startX;
    let cy = startY;
    aColCtx.strokeStyle = 'rgba(24, 24, 28, 0.42)';
    aColCtx.lineWidth = 1.6;
    aRghCtx.strokeStyle = 'rgba(130, 130, 130, 0.55)'; // glossy tar crack filler!
    aRghCtx.lineWidth = 2.0;
    aBmpCtx.strokeStyle = 'rgba(65, 65, 65, 0.6)';
    aBmpCtx.lineWidth = 1.6;

    aColCtx.beginPath();
    aRghCtx.beginPath();
    aBmpCtx.beginPath();
    aColCtx.moveTo(cx, cy);
    aRghCtx.moveTo(cx, cy);
    aBmpCtx.moveTo(cx, cy);
    const steps = 12 + Math.floor(rngA() * 14);
    for (let s = 0; s < steps; s++) {
      cx += (rngA() - 0.45) * 18;
      cy += (rngA() - 0.5) * 14;
      aColCtx.lineTo(cx, cy);
      aRghCtx.lineTo(cx, cy);
      aBmpCtx.lineTo(cx, cy);
    }
    aColCtx.stroke();
    aRghCtx.stroke();
    aBmpCtx.stroke();
  }
  // Subtle paving longitudinal lane seam
  aColCtx.fillStyle = 'rgba(30, 32, 36, 0.14)';
  aColCtx.fillRect(aSize * 0.5 - 2, 0, 4, aSize);
  aColCtx.restore();
  aRghCtx.restore();
  aBmpCtx.restore();

  // 2. RACING LINE RUBBER OVERLAY (256 across width x 512 along track)
  const [rlColC, rlColCtx] = makeCanvas(256, 512);
  const [rlRghC, rlRghCtx] = makeCanvas(256, 512);
  rlColCtx.clearRect(0, 0, 256, 512);
  rlRghCtx.fillStyle = 'rgb(200,200,200)';
  rlRghCtx.fillRect(0, 0, 256, 512);

  // Subtle softened racing groove bands (avoid heavy shiny black tar stripes)
  const rngR = createRng(99173);
  for (let i = 0; i < 480; i++) {
    const band = rngR() > 0.5 ? 0.36 : 0.64;
    const x = (band + (rngR() - 0.5) * 0.24) * 256;
    const y = rngR() * 512;
    const w = 10 + rngR() * 26;
    const h = 42 + rngR() * 110;
    const alpha = 0.018 + rngR() * 0.032;
    rlColCtx.fillStyle = `rgba(38, 44, 54, ${alpha.toFixed(3)})`;
    rlColCtx.fillRect(x - w * 0.5, y - h * 0.5, w, h);
    const rShade = Math.round(178 + rngR() * 38);
    rlRghCtx.fillStyle = `rgba(${rShade},${rShade},${rShade},0.22)`;
    rlRghCtx.fillRect(x - w * 0.5, y - h * 0.5, w, h);
  }
  const oilGrad = rlColCtx.createLinearGradient(0, 0, 256, 0);
  oilGrad.addColorStop(0.0, 'rgba(38,44,54,0)');
  oilGrad.addColorStop(0.22, 'rgba(38,44,54,0.12)');
  oilGrad.addColorStop(0.36, 'rgba(34,40,50,0.26)');
  oilGrad.addColorStop(0.50, 'rgba(38,44,54,0.16)');
  oilGrad.addColorStop(0.64, 'rgba(34,40,50,0.26)');
  oilGrad.addColorStop(0.78, 'rgba(38,44,54,0.12)');
  oilGrad.addColorStop(1.0, 'rgba(38,44,54,0)');
  rlColCtx.fillStyle = oilGrad;
  rlColCtx.fillRect(0, 0, 256, 512);

  const rghGrad = rlRghCtx.createLinearGradient(0, 0, 256, 0);
  rghGrad.addColorStop(0, 'rgba(235,235,235,0.85)');
  rghGrad.addColorStop(0.35, 'rgba(180,180,180,0.25)');
  rghGrad.addColorStop(0.65, 'rgba(180,180,180,0.25)');
  rghGrad.addColorStop(1, 'rgba(235,235,235,0.85)');
  rlRghCtx.fillStyle = rghGrad;
  rlRghCtx.fillRect(0, 0, 256, 512);

  // 3. WARM SANDSTONE TRACKSIDE SHOULDER VERGE (256x256)
  const sSize = 256;
  const [shColC, shColCtx] = makeCanvas(sSize, sSize);
  const [shBmpC, shBmpCtx] = makeCanvas(sSize, sSize);
  const shColImg = shColCtx.createImageData(sSize, sSize);
  const shBmpImg = shBmpCtx.createImageData(sSize, sSize);
  const rngS = createRng(44927);
  for (let i = 0; i < sSize * sSize; i++) {
    const idx = i * 4;
    const n = rngS();
    const base = 178 + (n - 0.5) * 24;
    shColImg.data[idx] = Math.min(228, Math.max(115, base * 1.07));
    shColImg.data[idx + 1] = Math.min(218, Math.max(108, base * 0.99));
    shColImg.data[idx + 2] = Math.min(188, Math.max(88, base * 0.80));
    shColImg.data[idx + 3] = 255;

    const bv = Math.round(110 + n * 52);
    shBmpImg.data[idx] = bv;
    shBmpImg.data[idx + 1] = bv;
    shBmpImg.data[idx + 2] = bv;
    shBmpImg.data[idx + 3] = 255;
  }
  shColCtx.putImageData(shColImg, 0, 0);
  shBmpCtx.putImageData(shBmpImg, 0, 0);
  // Soft warm sandstone pebbles
  for (let p = 0; p < 1100; p++) {
    const px = rngS() * sSize;
    const py = rngS() * sSize;
    const rad = 1.0 + rngS() * 2.2;
    const shade = 152 + Math.floor(rngS() * 64);
    shColCtx.fillStyle = `rgb(${Math.min(240, shade + 14)}, ${Math.min(230, shade + 4)}, ${Math.max(100, shade - 22)})`;
    shColCtx.beginPath();
    shColCtx.arc(px, py, rad, 0, Math.PI * 2);
    shColCtx.fill();
    shBmpCtx.fillStyle = `rgb(${145 + Math.floor(rngS() * 65)}, ${145 + Math.floor(rngS() * 65)}, ${145 + Math.floor(rngS() * 65)})`;
    shBmpCtx.beginPath();
    shBmpCtx.arc(px, py, rad, 0, Math.PI * 2);
    shBmpCtx.fill();
  }

  // 4. PAINTERLY MEADOW GRASS TURF (bright clean neutral so *The Witness* vertex biome shines vividly!)
  const gSize = 512;
  const [gColC, gColCtx] = makeCanvas(gSize, gSize);
  const [gBmpC, gBmpCtx] = makeCanvas(gSize, gSize);
  const [gRghC, gRghCtx] = makeCanvas(gSize, gSize);
  const rngG = createRng(7331);
  gColCtx.fillStyle = '#e7eadc';
  gColCtx.fillRect(0, 0, gSize, gSize);
  gBmpCtx.fillStyle = '#808080';
  gBmpCtx.fillRect(0, 0, gSize, gSize);
  gRghCtx.fillStyle = '#ececec';
  gRghCtx.fillRect(0, 0, gSize, gSize);

  // Soft painterly sunlit & meadow-shade patches
  for (let i = 0; i < 320; i++) {
    const x = rngG() * gSize;
    const y = rngG() * gSize;
    const r = 14 + rngG() * 38;
    const light = rngG() > 0.48;
    gColCtx.fillStyle = light ? 'rgba(255, 252, 232, 0.16)' : 'rgba(182, 196, 168, 0.14)';
    gColCtx.beginPath();
    gColCtx.arc(x, y, r, 0, Math.PI * 2);
    gColCtx.fill();
  }
  // Delicate painterly grass wisps (clean rhythm without gritty dark noise)
  for (let i = 0; i < 2800; i++) {
    const x = rngG() * gSize;
    const y = rngG() * gSize;
    const len = 4 + rngG() * 8;
    const ang = -Math.PI * 0.5 + (rngG() - 0.5) * 1.1;
    const v = 202 + Math.floor(rngG() * 48);
    gColCtx.strokeStyle = `rgba(${Math.round(v * 0.96)}, ${v}, ${Math.round(v * 0.88)}, 0.34)`;
    gColCtx.lineWidth = 1.6;
    gColCtx.beginPath();
    gColCtx.moveTo(x, y);
    gColCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    gColCtx.stroke();

    const bv = 112 + Math.floor(rngG() * 75);
    gBmpCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    gBmpCtx.lineWidth = 1.2;
    gBmpCtx.beginPath();
    gBmpCtx.moveTo(x, y);
    gBmpCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    gBmpCtx.stroke();
  }

  // 5. CHECKERED START/FINISH LINE (512x128)
  const [ckC, ckCtx] = makeCanvas(512, 128);
  const cols = 20;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ckCtx.fillStyle = (r + c) % 2 === 0 ? '#f2ebdb' : '#343940';
      ckCtx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  // Subtle rubber tire scuffs across the checkered line
  const rngCk = createRng(8821);
  for (let i = 0; i < 45; i++) {
    ckCtx.fillStyle = `rgba(38, 42, 48, ${(0.05 + rngCk() * 0.10).toFixed(3)})`;
    ckCtx.fillRect(rngCk() * 512, rngCk() * 128, 3 + rngCk() * 12, 18 + rngCk() * 60);
  }
  // Warm terracotta leading bar on bottom edge
  ckCtx.fillStyle = '#bd5638';
  ckCtx.fillRect(0, 118, 512, 10);

  // 6. PIT LANE SPEED LIMIT STENCIL ("60")
  const [psC, psCtx] = makeCanvas(256, 256);
  psCtx.clearRect(0, 0, 256, 256);
  psCtx.strokeStyle = 'rgba(235, 234, 228, 0.88)';
  psCtx.lineWidth = 10;
  psCtx.strokeRect(18, 42, 220, 172);
  psCtx.fillStyle = 'rgba(235, 234, 228, 0.90)';
  psCtx.font = 'bold 124px "Space Grotesk", Arial, sans-serif';
  psCtx.textAlign = 'center';
  psCtx.textBaseline = 'middle';
  psCtx.fillText('60', 128, 132);

  const asphaltMap = finalizeTexture(aColC, true, aniso, 1, 1);
  const asphaltRoughness = finalizeTexture(aRghC, false, aniso, 1, 1);
  const asphaltBump = finalizeTexture(aBmpC, false, aniso, 1, 1);
  const racingLineMap = finalizeTexture(rlColC, true, aniso, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  const racingLineRoughness = finalizeTexture(rlRghC, false, aniso, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
  const shoulderMap = finalizeTexture(shColC, true, aniso, 1, 1);
  const shoulderBump = finalizeTexture(shBmpC, false, aniso, 1, 1);
  const grassMap = finalizeTexture(gColC, true, aniso, 28, 28);
  const grassBump = finalizeTexture(gBmpC, false, aniso, 28, 28);
  const grassRoughness = finalizeTexture(gRghC, false, aniso, 28, 28);
  const checkeredMap = finalizeTexture(ckC, true, aniso, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  const pitSpeedMap = finalizeTexture(psC, true, aniso, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);

  const all = [
    asphaltMap,
    asphaltRoughness,
    asphaltBump,
    racingLineMap,
    racingLineRoughness,
    shoulderMap,
    shoulderBump,
    grassMap,
    grassBump,
    grassRoughness,
    checkeredMap,
    pitSpeedMap,
  ];

  return {
    asphaltMap,
    asphaltRoughness,
    asphaltBump,
    racingLineMap,
    racingLineRoughness,
    shoulderMap,
    shoulderBump,
    grassMap,
    grassBump,
    grassRoughness,
    checkeredMap,
    pitSpeedMap,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
