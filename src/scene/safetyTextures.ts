import * as THREE from 'three';
import { drawTileWithBleed, type AtlasUvRect } from './atlas';

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finishTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  aniso: number,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = wrapS;
  t.wrapT = wrapT;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

export interface SafetyTextureSet {
  kerbMap: THREE.CanvasTexture;
  kerbBump: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  gravelBump: THREE.CanvasTexture;
  armcoMap: THREE.CanvasTexture;
  armcoBump: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  fenceMap: THREE.CanvasTexture;
  fenceAlpha: THREE.CanvasTexture;
  tireBeltMap: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  brakingBoardAtlasMap: THREE.CanvasTexture;
  brakingBoardRects: Record<'200' | '150' | '100' | '50', AtlasUvRect>;
  dispose: () => void;
}

export function createSafetyTextures(maxAnisotropy: number): SafetyTextureSet {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16));

  // 1. WARM TERRACOTTA / CREAM KERB (256 width x 512 length along kerb)
  const [kColC, kColCtx] = makeCanvas(256, 512);
  const [kBmpC, kBmpCtx] = makeCanvas(256, 512);
  const rngK = createRng(31415);

  for (let i = 0; i < 4; i++) {
    const y0 = i * 128;
    const isRed = i % 2 === 0;
    kColCtx.fillStyle = isRed ? '#c25537' : '#f2ebdb';
    kColCtx.fillRect(0, y0, 256, 128);
    kBmpCtx.fillStyle = '#c2c2c2';
    kBmpCtx.fillRect(0, y0, 256, 128);
    kColCtx.fillStyle = 'rgba(72,62,48,0.28)';
    kColCtx.fillRect(0, y0, 256, 4);
    kBmpCtx.fillStyle = '#5a5a5a';
    kBmpCtx.fillRect(0, y0, 256, 4);
  }
  // Soft rumble ridges
  for (let y = 0; y < 512; y += 16) {
    kColCtx.fillStyle = 'rgba(82,66,48,0.06)';
    kColCtx.fillRect(26, y, 178, 5);
    kBmpCtx.fillStyle = '#9c9c9c';
    kBmpCtx.fillRect(26, y, 178, 5);
  }
  // Gentle painterly patina
  for (let i = 0; i < 450; i++) {
    const x = rngK() * 256;
    const y = rngK() * 512;
    const r = 1.5 + rngK() * 4;
    kColCtx.fillStyle = `rgba(148,132,102,${(0.05 + rngK() * 0.12).toFixed(2)})`;
    kColCtx.fillRect(x, y, r, r * 1.3);
  }
  // Subtle warm scuffing
  for (let i = 0; i < 24; i++) {
    const x = 14 + rngK() * 195;
    const y = rngK() * 512;
    kColCtx.fillStyle = `rgba(52,48,44,${(0.04 + rngK() * 0.08).toFixed(2)})`;
    kColCtx.fillRect(x, y, 6 + rngK() * 16, 22 + rngK() * 64);
  }
  // Soft warm sandstone edge blend on outer lip
  const kEdge = kColCtx.createLinearGradient(200, 0, 256, 0);
  kEdge.addColorStop(0, 'rgba(130,112,78,0)');
  kEdge.addColorStop(1, 'rgba(130,112,78,0.34)');
  kColCtx.fillStyle = kEdge;
  kColCtx.fillRect(200, 0, 56, 512);

  // 2. WARM SUNLIT SANDSTONE & OCHRE RAKED GRAVEL TRAP (512x512)
  const gSize = 512;
  const [gColC, gColCtx] = makeCanvas(gSize, gSize);
  const [gBmpC, gBmpCtx] = makeCanvas(gSize, gSize);
  const rngG = createRng(8271);

  gColCtx.fillStyle = '#dec99b';
  gColCtx.fillRect(0, 0, gSize, gSize);
  gBmpCtx.fillStyle = '#808080';
  gBmpCtx.fillRect(0, 0, gSize, gSize);

  // Gentle warm raked sand/gravel furrows (softer than high-contrast corrugated stripes)
  for (let x = 0; x < gSize; x++) {
    const wave = Math.sin((x / gSize) * Math.PI * 2 * 10);
    gColCtx.fillStyle = wave > 0 ? `rgba(255,248,226,${(wave * 0.14).toFixed(3)})` : `rgba(156,126,76,${(-wave * 0.16).toFixed(3)})`;
    gColCtx.fillRect(x, 0, 1, gSize);
    const bv = Math.round(128 + wave * 34);
    gBmpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    gBmpCtx.fillRect(x, 0, 1, gSize);
  }
  // Soft painterly warm sandstone pebbles
  for (let i = 0; i < 4200; i++) {
    const px = rngG() * gSize;
    const py = rngG() * gSize;
    const rad = 1.2 + rngG() * 3.0;
    const tone = 185 + Math.floor(rngG() * 58);
    gColCtx.fillStyle = `rgb(${tone}, ${Math.round(tone * 0.89)}, ${Math.round(tone * 0.68)})`;
    gColCtx.beginPath();
    gColCtx.arc(px, py, rad, 0, Math.PI * 2);
    gColCtx.fill();

    const bv = 105 + Math.floor(rngG() * 90);
    gBmpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    gBmpCtx.beginPath();
    gBmpCtx.arc(px, py, rad, 0, Math.PI * 2);
    gBmpCtx.fill();
  }

  // 3. WEATHERED PEWTER-BRONZE ARMCO W-BEAM GUARDRAIL (256 height x 512 length)
  const [arColC, arColCtx] = makeCanvas(512, 256);
  const [arBmpC, arBmpCtx] = makeCanvas(512, 256);
  const rngAr = createRng(5541);
  for (let y = 0; y < 256; y++) {
    const u = y / 255;
    const wave = Math.sin(u * Math.PI * 3.0);
    const r = Math.round(168 + wave * 24);
    const g = Math.round(164 + wave * 22);
    const b = Math.round(154 + wave * 20);
    arColCtx.fillStyle = `rgb(${r},${g},${b})`;
    arColCtx.fillRect(0, y, 512, 1);
    const bv = Math.round(128 + wave * 75);
    arBmpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    arBmpCtx.fillRect(0, y, 512, 1);
  }
  for (const sx of [16, 272]) {
    arColCtx.fillStyle = 'rgba(88,82,72,0.45)';
    arColCtx.fillRect(sx, 0, 14, 256);
    for (const by of [38, 128, 218]) {
      arColCtx.fillStyle = '#5c564c';
      arColCtx.beginPath();
      arColCtx.arc(sx + 7, by, 5.5, 0, Math.PI * 2);
      arColCtx.fill();
    }
  }
  for (let i = 0; i < 320; i++) {
    const x = rngAr() * 512;
    const y = rngAr() * 256;
    arColCtx.fillStyle = rngAr() > 0.5 ? 'rgba(255,248,232,0.06)' : 'rgba(110,98,80,0.07)';
    arColCtx.fillRect(x, y, 12 + rngAr() * 26, 3 + rngAr() * 9);
  }

  // 4. WARM LIMESTONE-SANDSTONE PIT WALL & JERSEY BARRIER (512x256)
  const [cColC, cColCtx] = makeCanvas(512, 256);
  const [cBmpC, cBmpCtx] = makeCanvas(512, 256);
  const rngC = createRng(9981);
  cColCtx.fillStyle = '#d4c6ab';
  cColCtx.fillRect(0, 0, 512, 256);
  cBmpCtx.fillStyle = '#909090';
  cBmpCtx.fillRect(0, 0, 512, 256);

  for (let i = 0; i < 900; i++) {
    const x = rngC() * 512;
    const y = rngC() * 256;
    const s = 4 + rngC() * 14;
    const light = rngC() > 0.5;
    cColCtx.fillStyle = light ? 'rgba(248,240,222,0.10)' : 'rgba(155,138,108,0.10)';
    cColCtx.fillRect(x, y, s, s * 0.7);
    const bv = 105 + Math.floor(rngC() * 55);
    cBmpCtx.fillStyle = `rgba(${bv},${bv},${bv},0.22)`;
    cBmpCtx.fillRect(x, y, s, s * 0.7);
  }
  for (const px of [0, 256]) {
    cColCtx.fillStyle = 'rgba(112,98,78,0.34)';
    cColCtx.fillRect(px, 0, 5, 256);
    cBmpCtx.fillStyle = '#585858';
    cBmpCtx.fillRect(px, 0, 5, 256);
  }
  const dirtG = cColCtx.createLinearGradient(0, 175, 0, 256);
  dirtG.addColorStop(0, 'rgba(110,98,72,0)');
  dirtG.addColorStop(1, 'rgba(110,98,72,0.30)');
  cColCtx.fillStyle = dirtG;
  cColCtx.fillRect(0, 175, 512, 81);
  // Warm terracotta top accent stripe
  cColCtx.fillStyle = '#bd5638';
  cColCtx.fillRect(0, 14, 512, 18);

  // 5. ALPHA-CUTOUT FIA CHAIN-LINK CATCH FENCE (256x256)
  const [fColC, fColCtx] = makeCanvas(256, 256);
  const [fAlpC, fAlpCtx] = makeCanvas(256, 256);
  fColCtx.fillStyle = '#9aa2ac';
  fColCtx.fillRect(0, 0, 256, 256);
  fAlpCtx.fillStyle = '#000000';
  fAlpCtx.fillRect(0, 0, 256, 256);
  fAlpCtx.strokeStyle = '#ffffff';
  fAlpCtx.lineWidth = 4.2;
  const cell = 32;
  for (let i = -256; i < 512; i += cell) {
    fAlpCtx.beginPath();
    fAlpCtx.moveTo(i, 0);
    fAlpCtx.lineTo(i + 256, 256);
    fAlpCtx.stroke();
    fAlpCtx.beginPath();
    fAlpCtx.moveTo(i + 256, 0);
    fAlpCtx.lineTo(i, 256);
    fAlpCtx.stroke();
  }
  // Tension cable horizontal wires
  fAlpCtx.lineWidth = 6;
  for (const wy of [4, 88, 172, 252]) {
    fAlpCtx.beginPath();
    fAlpCtx.moveTo(0, wy);
    fAlpCtx.lineTo(256, wy);
    fAlpCtx.stroke();
  }

  // 6. TIRE CONVEYOR BELT FACE (warm terracotta/cream safety wrap)
  const [tbC, tbCtx] = makeCanvas(512, 128);
  tbCtx.fillStyle = '#383a3e';
  tbCtx.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    tbCtx.fillStyle = i % 2 === 0 ? '#c25537' : '#efe8d6';
    tbCtx.fillRect(x, 12, 128, 104);
    tbCtx.fillStyle = '#48443e';
    tbCtx.fillRect(x + 60, 12, 8, 104);
  }
  const rngTb = createRng(1777);
  for (let i = 0; i < 24; i++) {
    tbCtx.fillStyle = `rgba(48,44,40,${(0.08 + rngTb() * 0.14).toFixed(2)})`;
    tbCtx.fillRect(rngTb() * 512, rngTb() * 128, 18 + rngTb() * 44, 6 + rngTb() * 18);
  }

  // 7. TIRE TREAD BUMP (128x128)
  const [ttC, ttCtx] = makeCanvas(128, 128);
  ttCtx.fillStyle = '#606060';
  ttCtx.fillRect(0, 0, 128, 128);
  ttCtx.fillStyle = '#d8d8d8';
  for (let x = 0; x < 128; x += 24) {
    ttCtx.fillRect(x + 4, 0, 14, 128);
  }

  // 8. BRAKING DISTANCE BOARDS (200 / 150 / 100 / 50) packed into one 1024x512 POT atlas
  const brakingBoardRects = {} as Record<'200' | '150' | '100' | '50', AtlasUvRect>;
  const labels: Array<'200' | '150' | '100' | '50'> = ['200', '150', '100', '50'];
  const bbPad = 8;
  const bbAtlasW = 1024;
  const bbAtlasH = 512;
  const [bbAtlasC, bbAtlasCtx] = makeCanvas(bbAtlasW, bbAtlasH);
  bbAtlasCtx.fillStyle = '#ecebe4';
  bbAtlasCtx.fillRect(0, 0, bbAtlasW, bbAtlasH);
  labels.forEach((label, idx) => {
    const [bC, bCtx] = makeCanvas(256, 320);
    bCtx.fillStyle = label === '50' ? '#e8c456' : '#f2ebdb';
    bCtx.fillRect(0, 0, 256, 320);
    bCtx.strokeStyle = '#3b3732';
    bCtx.lineWidth = 14;
    bCtx.strokeRect(10, 10, 236, 300);
    bCtx.fillStyle = '#bd5638';
    bCtx.fillRect(17, 17, 222, 34);
    bCtx.fillStyle = '#32302d';
    bCtx.font = 'bold 116px "Space Grotesk", Arial, sans-serif';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillText(label, 128, 176);
    bCtx.font = 'bold 30px "JetBrains Mono", monospace';
    bCtx.fillStyle = '#635c50';
    bCtx.fillText('METERS', 128, 256);

    const [fitC, fitCtx] = makeCanvas(256 - bbPad * 2, 320 - bbPad * 2);
    fitCtx.imageSmoothingEnabled = true;
    fitCtx.imageSmoothingQuality = 'high';
    fitCtx.drawImage(bC, 0, 0, fitC.width, fitC.height);
    brakingBoardRects[label] = drawTileWithBleed(
      bbAtlasCtx,
      fitC,
      idx * 256 + bbPad,
      bbPad,
      bbPad,
      bbAtlasW,
      bbAtlasH
    );
  });
  const brakingBoardAtlasMap = finishTex(
    bbAtlasC,
    true,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );

  const kerbMap = finishTex(kColC, true, aniso);
  const kerbBump = finishTex(kBmpC, false, aniso);
  const gravelMap = finishTex(gColC, true, aniso);
  const gravelBump = finishTex(gBmpC, false, aniso);
  const armcoMap = finishTex(arColC, true, aniso);
  const armcoBump = finishTex(arBmpC, false, aniso);
  const concreteMap = finishTex(cColC, true, aniso);
  const concreteBump = finishTex(cBmpC, false, aniso);
  const fenceMap = finishTex(fColC, true, aniso);
  const fenceAlpha = finishTex(fAlpC, false, aniso);
  const tireBeltMap = finishTex(tbC, true, aniso);
  const tireTreadBump = finishTex(ttC, false, aniso);

  const list = [
    kerbMap,
    kerbBump,
    gravelMap,
    gravelBump,
    armcoMap,
    armcoBump,
    concreteMap,
    concreteBump,
    fenceMap,
    fenceAlpha,
    tireBeltMap,
    tireTreadBump,
    brakingBoardAtlasMap,
  ];

  return {
    kerbMap,
    kerbBump,
    gravelMap,
    gravelBump,
    armcoMap,
    armcoBump,
    concreteMap,
    concreteBump,
    fenceMap,
    fenceAlpha,
    tireBeltMap,
    tireTreadBump,
    brakingBoardAtlasMap,
    brakingBoardRects,
    dispose: () => list.forEach((t) => t.dispose()),
  };
}
