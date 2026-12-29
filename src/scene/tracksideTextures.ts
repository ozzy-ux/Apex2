import * as THREE from 'three';
import { drawTileWithBleed, type AtlasUvRect } from './atlas';

export interface TracksideTextureSet {
  sponsorAtlasMap: THREE.CanvasTexture;
  sponsorAtlasRects: AtlasUvRect[];
  timingPylonMap: THREE.CanvasTexture;
  flagAtlasMap: THREE.CanvasTexture;
  flagAtlasRects: AtlasUvRect[];
  windsockMap: THREE.CanvasTexture;
  ledMatrixMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeColorTex(c: HTMLCanvasElement, maxAniso: number, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

interface BrandSpec {
  name: string;
  sub: string;
  bg: string;
  accent: string;
  fg: string;
  stripe: string;
}

const BRANDS: BrandSpec[] = [
  { name: 'APEX TYRES', sub: 'SOFT · MEDIUM · HARD', bg: '#373c42', accent: '#c25537', fg: '#f4eee0', stripe: '#e6be58' },
  { name: 'KRONOS OIL', sub: 'SYNTHETIC RACING FLUID', bg: '#2f536e', accent: '#df8b36', fg: '#f6f0e2', stripe: '#7db8dc' },
  { name: 'VORTEX AERO', sub: 'CARBON ENGINEERING', bg: '#455157', accent: '#489e8c', fg: '#f4eee0', stripe: '#e6decb' },
  { name: 'SOLARIS EV', sub: 'HYBRID POWERTRAINS', bg: '#2e6346', accent: '#e4bd5c', fg: '#f5f0e2', stripe: '#6cc078' },
  { name: 'ALPINE CHRONO', sub: 'OFFICIAL TIMEKEEPER', bg: '#f0eadb', accent: '#bd5638', fg: '#34322e', stripe: '#546c7d' },
  { name: 'VALKYRIE FUEL', sub: 'OCTANE 102', bg: '#a44632', accent: '#f2ebdb', fg: '#f8f2e4', stripe: '#403b35' },
  { name: 'NORDIC BANK', sub: 'PRIVATE CAPITAL', bg: '#36506b', accent: '#8cbbe0', fg: '#f2eee4', stripe: '#d4ae58' },
  { name: 'VELOCITY LIVE', sub: 'GLOBAL BROADCAST', bg: '#423e45', accent: '#cf6554', fg: '#f6f0e2', stripe: '#eab066' },
];

function fitTile(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const [out, octx] = makeCanvas(w, h);
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, 0, 0, w, h);
  return out;
}

function createSponsorCanvas(brand: BrandSpec): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(1024, 256);

  // Subtle matte panel background
  ctx.fillStyle = brand.bg;
  ctx.fillRect(0, 0, 1024, 256);

  // Subtle diagonal geometric motorsport chevron bands on both flanks
  ctx.save();
  ctx.fillStyle = brand.accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(148, 0);
  ctx.lineTo(88, 256);
  ctx.lineTo(0, 256);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = brand.stripe;
  ctx.beginPath();
  ctx.moveTo(158, 0);
  ctx.lineTo(192, 0);
  ctx.lineTo(132, 256);
  ctx.lineTo(98, 256);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = brand.accent;
  ctx.beginPath();
  ctx.moveTo(920, 0);
  ctx.lineTo(1024, 0);
  ctx.lineTo(1024, 256);
  ctx.lineTo(860, 256);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Crisp top & bottom trim borders
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, 0, 1024, 6);
  ctx.fillRect(0, 250, 1024, 6);

  // Subtle printed vinyl seam line in center
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(511, 0, 2, 256);

  // Main brand wordmark
  ctx.fillStyle = brand.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 84px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(brand.name, 520, 118);

  // Crisp descriptor subtitle
  ctx.fillStyle = brand.accent === brand.bg ? brand.fg : brand.stripe;
  if (brand.bg === '#f0eadb') {
    ctx.fillStyle = '#5c5850';
  }
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText(brand.sub, 520, 186);

  return c;
}

function createTimingPylonTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 1024);

  // Warm matte slate backing
  ctx.fillStyle = '#2f353b';
  ctx.fillRect(0, 0, 256, 1024);

  // Top terracotta circuit banner
  ctx.fillStyle = '#bd5638';
  ctx.fillRect(10, 12, 236, 98);
  ctx.fillStyle = '#f6efe0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 32px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText('APEX VALLEY', 128, 48);
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillStyle = '#f8e6c8';
  ctx.fillText('LIVE TIMING · DRY', 128, 84);

  // Sub-header strip
  ctx.fillStyle = '#3d454d';
  ctx.fillRect(10, 122, 236, 44);
  ctx.fillStyle = '#c8c4b6';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText('POS  TEAM     GAP', 128, 145);

  // Original fictional timing rows
  const rows = [
    { pos: '1', code: 'VRX', gap: '1:18.41', color: '#e05246' },
    { pos: '2', code: 'KRN', gap: '+0.184', color: '#f0a23b' },
    { pos: '3', code: 'NDR', gap: '+0.391', color: '#4ea8de' },
    { pos: '4', code: 'SLR', gap: '+0.602', color: '#38b588' },
    { pos: '5', code: 'VLK', gap: '+0.788', color: '#d9d9d9' },
    { pos: '6', code: 'ALP', gap: '+0.915', color: '#d45f7a' },
    { pos: '7', code: 'MTR', gap: '+1.104', color: '#8ab4e8' },
    { pos: '8', code: 'ZPH', gap: '+1.348', color: '#d4c36a' },
    { pos: '9', code: 'AXN', gap: '+1.612', color: '#9ca8b8' },
    { pos: '10', code: 'VLT', gap: '+1.895', color: '#b57edc' },
  ];

  let ry = 180;
  const rowH = 72;
  rows.forEach((r, i) => {
    ctx.fillStyle = i === 0 ? '#1c2430' : '#13171e';
    ctx.fillRect(10, ry, 236, rowH - 8);

    // Team color bar on left edge
    ctx.fillStyle = r.color;
    ctx.fillRect(10, ry, 8, rowH - 8);

    // Position number box
    ctx.fillStyle = i === 0 ? '#e6b84c' : '#262d38';
    ctx.fillRect(24, ry + 10, 42, 44);
    ctx.fillStyle = i === 0 ? '#12151a' : '#f2f5f8';
    ctx.textAlign = 'center';
    ctx.font = '800 26px "JetBrains Mono", monospace';
    ctx.fillText(r.pos, 45, ry + 34);

    // 3-letter code
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5f7fa';
    ctx.font = '700 27px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(r.code, 78, ry + 34);

    // Gap / lap time
    ctx.textAlign = 'right';
    ctx.fillStyle = i === 0 ? '#8ef0a8' : '#f4cf7a';
    ctx.font = '600 21px "JetBrains Mono", monospace';
    ctx.fillText(r.gap, 236, ry + 34);

    ry += rowH;
  });

  // Footer weather / track temperature readout
  ctx.fillStyle = '#1b2029';
  ctx.fillRect(10, 916, 236, 94);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4cf7a';
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText('TRACK 31°C', 128, 948);
  ctx.fillStyle = '#9db4cc';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText('AIR 22°C · 14:22', 128, 984);

  // Fine LED pixel scanline mask for authentic screen look
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < 1024; y += 6) {
    ctx.fillRect(0, y, 256, 2);
  }

  return finalizeColorTex(c, maxAniso);
}

function createFlagCanvas(designIndex: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(512, 320);

  if (designIndex === 0) {
    // Classic motorsport checkered flag
    const cols = 8;
    const rows = 5;
    const cw = 512 / cols;
    const ch = 320 / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f5f7' : '#181c22';
        ctx.fillRect(x * cw, y * ch, cw, ch);
      }
    }
  } else if (designIndex === 1) {
    // Apex Valley circuit terracotta & coastal slate banner
    ctx.fillStyle = '#3b434a';
    ctx.fillRect(0, 0, 512, 320);
    ctx.fillStyle = '#bd5638';
    ctx.fillRect(0, 0, 512, 108);
    ctx.fillStyle = '#f2ebdb';
    ctx.fillRect(0, 108, 512, 22);
    ctx.font = '800 54px "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('APEX', 256, 224);
  } else if (designIndex === 2) {
    // Vertical teal/white/navy racing tri-band
    ctx.fillStyle = '#152538';
    ctx.fillRect(0, 0, 170, 320);
    ctx.fillStyle = '#f2f4f7';
    ctx.fillRect(170, 0, 172, 320);
    ctx.fillStyle = '#25a89d';
    ctx.fillRect(342, 0, 170, 320);
  } else if (designIndex === 3) {
    // Gold & forest alpine pennant
    ctx.fillStyle = '#164234';
    ctx.fillRect(0, 0, 512, 320);
    ctx.fillStyle = '#e5b84b';
    ctx.beginPath();
    ctx.moveTo(0, 110);
    ctx.lineTo(512, 0);
    ctx.lineTo(512, 72);
    ctx.lineTo(0, 182);
    ctx.closePath();
    ctx.fill();
  } else {
    // Bold amber / charcoal diagonal
    ctx.fillStyle = '#20242c';
    ctx.fillRect(0, 0, 512, 320);
    ctx.fillStyle = '#e0652b';
    ctx.fillRect(0, 200, 512, 120);
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(0, 180, 512, 20);
  }

  // Subtle woven fabric sheen lines
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let x = 0; x < 512; x += 8) {
    ctx.fillRect(x, 0, 2, 320);
  }

  return c;
}

function createWindsockTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  const bands = 5;
  const bw = 512 / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#e85224' : '#f4f4f2';
    ctx.fillRect(i * bw, 0, bw, 128);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 120, 512, 8);
  return finalizeColorTex(c, maxAniso);
}

function createLedMatrixTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 128);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 8; col++) {
      const cx = col * 32 + 16;
      const cy = row * 32 + 16;
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 11);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.65, '#eef5ff');
      grad.addColorStop(1, '#9ab2cf');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return finalizeColorTex(c, maxAniso);
}

export function createTracksideTextures(maxAniso: number): TracksideTextureSet {
  const pad = 8;

  // Pack 8 sponsor boards (2x4 grid, 1024x256 cells) into one 2048x1024 POT atlas
  const sponsorW = 2048;
  const sponsorH = 1024;
  const [spAtlasC, spAtlasCtx] = makeCanvas(sponsorW, sponsorH);
  spAtlasCtx.fillStyle = '#181c22';
  spAtlasCtx.fillRect(0, 0, sponsorW, sponsorH);
  const sponsorAtlasRects: AtlasUvRect[] = BRANDS.map((brand, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tile = fitTile(createSponsorCanvas(brand), 1024 - pad * 2, 256 - pad * 2);
    return drawTileWithBleed(
      spAtlasCtx,
      tile,
      col * 1024 + pad,
      row * 256 + pad,
      pad,
      sponsorW,
      sponsorH
    );
  });
  const sponsorAtlasMap = finalizeColorTex(spAtlasC, maxAniso);

  // Pack 5 flags (2x3 grid, 512x320 cells) into one 1024x1024 POT atlas
  const flagW = 1024;
  const flagH = 1024;
  const [flAtlasC, flAtlasCtx] = makeCanvas(flagW, flagH);
  flAtlasCtx.fillStyle = '#181c22';
  flAtlasCtx.fillRect(0, 0, flagW, flagH);
  const flagAtlasRects: AtlasUvRect[] = [0, 1, 2, 3, 4].map((idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tile = fitTile(createFlagCanvas(idx), 512 - pad * 2, 320 - pad * 2);
    return drawTileWithBleed(
      flAtlasCtx,
      tile,
      col * 512 + pad,
      row * 320 + pad,
      pad,
      flagW,
      flagH
    );
  });
  const flagAtlasMap = finalizeColorTex(flAtlasC, maxAniso);

  const timingPylonMap = createTimingPylonTexture(maxAniso);
  const windsockMap = createWindsockTexture(maxAniso);
  const ledMatrixMap = createLedMatrixTexture(maxAniso);

  return {
    sponsorAtlasMap,
    sponsorAtlasRects,
    timingPylonMap,
    flagAtlasMap,
    flagAtlasRects,
    windsockMap,
    ledMatrixMap,
    dispose: () => {
      sponsorAtlasMap.dispose();
      timingPylonMap.dispose();
      flagAtlasMap.dispose();
      windsockMap.dispose();
      ledMatrixMap.dispose();
    },
  };
}
