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

export interface ArchSignageRects {
  gantryBanner: AtlasUvRect;
  bridgeFascia: AtlasUvRect;
  raceControlSign: AtlasUvRect;
  garageHeaders: AtlasUvRect[];
}

export interface ArchTextureSet {
  concretePanelMap: THREE.CanvasTexture;
  concretePanelBump: THREE.CanvasTexture;
  claddingMap: THREE.CanvasTexture;
  claddingBump: THREE.CanvasTexture;
  shutterMap: THREE.CanvasTexture;
  shutterBump: THREE.CanvasTexture;
  signageAtlasMap: THREE.CanvasTexture;
  signageRects: ArchSignageRects;
  corrugatedRoofMap: THREE.CanvasTexture;
  corrugatedRoofBump: THREE.CanvasTexture;
  glassGridMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createArchTextures(maxAnisotropy: number, lengthKm = 3.03): ArchTextureSet {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16));

  // 1. WARM MEDITERRANEAN SANDSTONE / LIMESTONE PLASTER BLOCKS (512x512)
  const [cpC, cpCtx] = makeCanvas(512, 512);
  const [cpB, cpBCtx] = makeCanvas(512, 512);
  const rngC = createRng(1024);
  cpCtx.fillStyle = '#bfb193'; // warm recessed mortar tone
  cpCtx.fillRect(0, 0, 512, 512);
  cpBCtx.fillStyle = '#7c7c7c';
  cpBCtx.fillRect(0, 0, 512, 512);

  for (let row = 0; row < 4; row++) {
    const offset = row % 2 === 1 ? 128 : 0;
    for (let col = -1; col < 3; col++) {
      const bx = col * 256 + offset;
      const by = row * 128;
      const r = Math.round(220 + (rngC() - 0.5) * 18);
      const g = Math.round(206 + (rngC() - 0.5) * 16);
      const b = Math.round(176 + (rngC() - 0.5) * 15);
      cpCtx.fillStyle = `rgb(${r},${g},${b})`;
      cpCtx.fillRect(bx + 3, by + 3, 250, 122);
      cpBCtx.fillStyle = '#a8a8a8';
      cpBCtx.fillRect(bx + 3, by + 3, 250, 122);
      cpBCtx.strokeStyle = '#5a5a5a';
      cpBCtx.lineWidth = 3;
      cpBCtx.strokeRect(bx + 2, by + 2, 252, 124);
    }
  }
  // Soft painterly plaster mottling (no harsh industrial tie holes or dark grit)
  for (let i = 0; i < 420; i++) {
    const x = rngC() * 512;
    const y = rngC() * 512;
    const rad = 10 + rngC() * 26;
    const light = rngC() > 0.5;
    cpCtx.fillStyle = light
      ? `rgba(248,242,226,${(0.05 + rngC() * 0.06).toFixed(2)})`
      : `rgba(155,138,108,${(0.04 + rngC() * 0.06).toFixed(2)})`;
    cpCtx.beginPath();
    cpCtx.arc(x, y, rad, 0, Math.PI * 2);
    cpCtx.fill();
  }

  // 2. WARM WEATHERED TIMBER / SANDSTONE-UMBER ARCHITECTURAL CLADDING (256x256)
  const [clC, clCtx] = makeCanvas(256, 256);
  const [clB, clBCtx] = makeCanvas(256, 256);
  for (let x = 0; x < 256; x++) {
    const wave = Math.sin((x / 256) * Math.PI * 2 * 8);
    const r = Math.round(154 + wave * 12);
    const g = Math.round(128 + wave * 10);
    const b = Math.round(101 + wave * 8);
    clCtx.fillStyle = `rgb(${r},${g},${b})`;
    clCtx.fillRect(x, 0, 1, 256);
    const bv = Math.round(128 + wave * 56);
    clBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    clBCtx.fillRect(x, 0, 1, 256);
  }
  clCtx.fillStyle = 'rgba(92,72,52,0.28)';
  clCtx.fillRect(0, 126, 256, 3);

  // 3. GARAGE ROLLER SHUTTER DOOR — warm muted bronze-taupe slats (256x256)
  const [shC, shCtx] = makeCanvas(256, 256);
  const [shB, shBCtx] = makeCanvas(256, 256);
  shCtx.fillStyle = '#7b7162';
  shCtx.fillRect(0, 0, 256, 256);
  shBCtx.fillStyle = '#909090';
  shBCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    shCtx.fillStyle = y % 32 === 0 ? '#8c8170' : '#7a7060';
    shCtx.fillRect(0, y, 256, 13);
    shCtx.fillStyle = '#5a5246';
    shCtx.fillRect(0, y + 13, 256, 3);
    shBCtx.fillStyle = '#c4c4c4';
    shBCtx.fillRect(0, y + 2, 256, 10);
    shBCtx.fillStyle = '#525252';
    shBCtx.fillRect(0, y + 13, 256, 3);
  }
  // Bottom warm stone rubber seal
  shCtx.fillStyle = '#4a4339';
  shCtx.fillRect(0, 240, 256, 16);

  // 4. START / FINISH GANTRY BANNER — warm slate-espresso & terracotta (1024x192)
  const [gbC, gbCtx] = makeCanvas(1024, 192);
  gbCtx.fillStyle = '#353b40';
  gbCtx.fillRect(0, 0, 1024, 192);
  // Subtle diagonal terracotta accents on flanks
  gbCtx.fillStyle = '#bd5638';
  gbCtx.beginPath();
  gbCtx.moveTo(0, 0);
  gbCtx.lineTo(130, 0);
  gbCtx.lineTo(82, 192);
  gbCtx.lineTo(0, 192);
  gbCtx.closePath();
  gbCtx.fill();
  gbCtx.beginPath();
  gbCtx.moveTo(894, 192);
  gbCtx.lineTo(1024, 192);
  gbCtx.lineTo(1024, 0);
  gbCtx.lineTo(942, 0);
  gbCtx.closePath();
  gbCtx.fill();
  // Crisp cream checkered mini tab
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      gbCtx.fillStyle = (r + c) % 2 === 0 ? '#f2ebdb' : '#353b40';
      gbCtx.fillRect(148 + c * 16, 64 + r * 16, 16, 16);
      gbCtx.fillRect(828 + c * 16, 64 + r * 16, 16, 16);
    }
  }
  gbCtx.fillStyle = '#f6efe0';
  gbCtx.font = '700 66px "Space Grotesk", Arial, sans-serif';
  gbCtx.textAlign = 'center';
  gbCtx.textBaseline = 'middle';
  gbCtx.fillText('APEX VALLEY', 512, 82);
  gbCtx.fillStyle = '#d4ccb8';
  gbCtx.font = '600 26px "JetBrains Mono", monospace';
  gbCtx.fillText(`INTERNATIONAL CIRCUIT  ·  ${lengthKm.toFixed(2)} KM`, 512, 138);

  // 5. RACE CONTROL TOWER SIGN (512x128)
  const [rcC, rcCtx] = makeCanvas(512, 128);
  rcCtx.fillStyle = '#383d42';
  rcCtx.fillRect(0, 0, 512, 128);
  rcCtx.fillStyle = '#bd5638';
  rcCtx.fillRect(0, 114, 512, 14);
  rcCtx.fillStyle = '#f5efe0';
  rcCtx.font = '700 48px "Space Grotesk", Arial, sans-serif';
  rcCtx.textAlign = 'center';
  rcCtx.textBaseline = 'middle';
  rcCtx.fillText('RACE CONTROL', 256, 62);

  // 6. INDIVIDUAL GARAGE BAY HEADER SIGN PLATES (warm earthy Witness-friendly team hues)
  const teamDefs = [
    { num: '01–02', name: 'VORTEX GP', accent: '#c45238' },
    { num: '03–04', name: 'KRONOS AERO', accent: '#42739e' },
    { num: '05–06', name: 'NORDIC RACING', accent: '#4d8e62' },
    { num: '07–08', name: 'SOLARIS MOTOR', accent: '#cf9734' },
    { num: '09–10', name: 'VALKYRIE ENG', accent: '#6d7e8a' },
    { num: '11–12', name: 'ALPINE WORKS', accent: '#9e533c' },
  ];
  const garageHeaderCanvases = teamDefs.map((team) => {
    const [tc, tCtx] = makeCanvas(512, 96);
    tCtx.fillStyle = '#3d3933';
    tCtx.fillRect(0, 0, 512, 96);
    tCtx.fillStyle = team.accent;
    tCtx.fillRect(0, 0, 22, 96);
    tCtx.fillRect(0, 84, 512, 12);
    tCtx.fillStyle = '#f4eee0';
    tCtx.font = '700 34px "Space Grotesk", Arial, sans-serif';
    tCtx.textAlign = 'left';
    tCtx.textBaseline = 'middle';
    tCtx.fillText(team.name, 42, 46);
    tCtx.fillStyle = '#cfc6b3';
    tCtx.font = '600 22px "JetBrains Mono", monospace';
    tCtx.textAlign = 'right';
    tCtx.fillText(`BAY ${team.num}`, 488, 46);
    return tc;
  });

  // 7. WARM SUNLIT CREAM-TRAVERTINE STANDING-SEAM ROOF (256x256)
  const [rfC, rfCtx] = makeCanvas(256, 256);
  const [rfB, rfBCtx] = makeCanvas(256, 256);
  for (let x = 0; x < 256; x++) {
    const w = Math.sin((x / 256) * Math.PI * 2 * 16);
    const r = Math.round(234 + w * 12);
    const g = Math.round(224 + w * 11);
    const b = Math.round(202 + w * 10);
    rfCtx.fillStyle = `rgb(${r},${g},${b})`;
    rfCtx.fillRect(x, 0, 1, 256);
    const bv = Math.round(128 + w * 60);
    rfBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    rfBCtx.fillRect(x, 0, 1, 256);
  }
  rfCtx.fillStyle = 'rgba(130,112,86,0.20)';
  rfCtx.fillRect(0, 125, 256, 4);

  // 8. CROSSOVER BRIDGE FASCIA — warm limestone & terracotta (1024x160)
  const [bfC, bfCtx] = makeCanvas(1024, 160);
  bfCtx.fillStyle = '#efe8d6';
  bfCtx.fillRect(0, 0, 1024, 160);
  bfCtx.fillStyle = '#47423c';
  bfCtx.fillRect(0, 0, 1024, 22);
  bfCtx.fillRect(0, 138, 1024, 22);
  bfCtx.fillStyle = '#bd5638';
  bfCtx.fillRect(0, 22, 1024, 14);
  bfCtx.fillStyle = '#38342e';
  bfCtx.font = '700 58px "Space Grotesk", Arial, sans-serif';
  bfCtx.textAlign = 'center';
  bfCtx.textBaseline = 'middle';
  bfCtx.fillText('APEX MOTORSPORT BRIDGE', 512, 86);

  // 9. GLASS MULLION GRID — bright sky-reflecting teal-blue glazing (256x256)
  const [glC, glCtx] = makeCanvas(256, 256);
  const grad = glCtx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#8cc0dd');
  grad.addColorStop(0.55, '#4b7a98');
  grad.addColorStop(1, '#315269');
  glCtx.fillStyle = grad;
  glCtx.fillRect(0, 0, 256, 256);
  glCtx.strokeStyle = '#5a4e40';
  glCtx.lineWidth = 10;
  glCtx.strokeRect(5, 5, 246, 246);
  glCtx.beginPath();
  glCtx.moveTo(128, 0);
  glCtx.lineTo(128, 256);
  glCtx.stroke();

  // Pack all 9 architectural signage plates into one 1024x1024 POT atlas with 8px bleed gutters
  const pad = 8;
  const atlasSize = 1024;
  const [sgC, sgCtx] = makeCanvas(atlasSize, atlasSize);
  sgCtx.fillStyle = '#38342f';
  sgCtx.fillRect(0, 0, atlasSize, atlasSize);
  const fitTile = (src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement => {
    const [out, octx] = makeCanvas(w, h);
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(src, 0, 0, w, h);
    return out;
  };
  const signageRects: ArchSignageRects = {
    gantryBanner: drawTileWithBleed(
      sgCtx,
      fitTile(gbC, 1024 - pad * 2, 192 - pad * 2),
      pad,
      pad,
      pad,
      atlasSize,
      atlasSize
    ),
    bridgeFascia: drawTileWithBleed(
      sgCtx,
      fitTile(bfC, 1024 - pad * 2, 160 - pad * 2),
      pad,
      192 + pad,
      pad,
      atlasSize,
      atlasSize
    ),
    raceControlSign: drawTileWithBleed(
      sgCtx,
      fitTile(rcC, 512 - pad * 2, 128 - pad * 2),
      pad,
      352 + pad,
      pad,
      atlasSize,
      atlasSize
    ),
    garageHeaders: garageHeaderCanvases.map((hc, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      return drawTileWithBleed(
        sgCtx,
        fitTile(hc, 512 - pad * 2, 96 - pad * 2),
        col * 512 + pad,
        480 + row * 96 + pad,
        pad,
        atlasSize,
        atlasSize
      );
    }),
  };
  const signageAtlasMap = finishTex(
    sgC,
    true,
    aniso,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping
  );

  const concretePanelMap = finishTex(cpC, true, aniso);
  const concretePanelBump = finishTex(cpB, false, aniso);
  const claddingMap = finishTex(clC, true, aniso);
  const claddingBump = finishTex(clB, false, aniso);
  const shutterMap = finishTex(shC, true, aniso, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  const shutterBump = finishTex(shB, false, aniso, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
  const corrugatedRoofMap = finishTex(rfC, true, aniso);
  const corrugatedRoofBump = finishTex(rfB, false, aniso);
  const glassGridMap = finishTex(glC, true, aniso);

  const list = [
    concretePanelMap,
    concretePanelBump,
    claddingMap,
    claddingBump,
    shutterMap,
    shutterBump,
    signageAtlasMap,
    corrugatedRoofMap,
    corrugatedRoofBump,
    glassGridMap,
  ];

  return {
    concretePanelMap,
    concretePanelBump,
    claddingMap,
    claddingBump,
    shutterMap,
    shutterBump,
    signageAtlasMap,
    signageRects,
    corrugatedRoofMap,
    corrugatedRoofBump,
    glassGridMap,
    dispose: () => list.forEach((t) => t.dispose()),
  };
}
