import * as THREE from 'three';
import pineTreeUrl from '../assets/images/pine_tree.webp';
import oakTreeUrl from '../assets/images/oak_tree.webp';
import autumnTreeUrl from '../assets/images/autumn_tree.webp';
import pineBoughUrl from '../assets/images/pine_bough.webp';
import oakBranchUrl from '../assets/images/oak_branch.webp';
import bushShrubUrl from '../assets/images/bush_shrub.webp';

export type CutoutTextureKey =
  | 'pineTreeMap'
  | 'oakTreeMap'
  | 'autumnTreeMap'
  | 'pineBoughMap'
  | 'oakBranchMap'
  | 'bushShrubMap';

export interface FoliageTextureSet {
  barkMap: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  grassTuftMap: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  pineTreeMap: THREE.Texture;
  oakTreeMap: THREE.Texture;
  autumnTreeMap: THREE.Texture;
  pineBoughMap: THREE.Texture;
  oakBranchMap: THREE.Texture;
  bushShrubMap: THREE.Texture;
  onCutoutReady?: (key: CutoutTextureKey, cb: (tex: THREE.Texture) => void) => void;
  dispose: () => void;
}

interface RawMipLevel {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Dilates RGB from opaque edge pixels into adjacent transparent (a === 0) pixels
 * so bilinear filtering never bleeds dark background colors onto leaf edges.
 */
function bleedTransparentRgb(data: Uint8Array, w: number, h: number): void {
  const scratch = new Uint8Array(data);
  const dirs = [-4, 4, -w * 4, w * 4];
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = rowOff + x * 4;
      if (scratch[i + 3] > 0) continue;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      for (let d = 0; d < 4; d++) {
        if (d === 0 && x === 0) continue;
        if (d === 1 && x === w - 1) continue;
        if (d === 2 && y === 0) continue;
        if (d === 3 && y === h - 1) continue;
        const ni = i + dirs[d];
        if (scratch[ni + 3] > 8) {
          rSum += scratch[ni];
          gSum += scratch[ni + 1];
          bSum += scratch[ni + 2];
          count++;
        }
      }
      if (count > 0) {
        data[i] = (rSum / count) | 0;
        data[i + 1] = (gSum / count) | 0;
        data[i + 2] = (bSum / count) | 0;
      }
    }
  }
}

/**
 * Builds bottom-up RGBA mipmap levels from a top-down POT source buffer using
 * alpha-weighted RGB averaging and binary-searched alpha scaling so thin pine
 * needles and oak twigs retain silhouette coverage at mid and far distances.
 */
export function buildCoveragePreservingMipmaps(
  topDownRgba: Uint8Array | Uint8ClampedArray,
  size: number,
  alphaTest = 0.27
): RawMipLevel[] {
  // Flip rows vertically so DataTexture works identically with flipY = false on all mobile WebGL2 drivers
  const base = new Uint8Array(size * size * 4);
  const rowBytes = size * 4;
  for (let y = 0; y < size; y++) {
    const srcOff = (size - 1 - y) * rowBytes;
    const dstOff = y * rowBytes;
    base.set(topDownRgba.subarray(srcOff, srcOff + rowBytes), dstOff);
  }
  bleedTransparentRgb(base, size, size);

  const threshold = alphaTest * 255;
  let baseOpaque = 0;
  for (let i = 3; i < base.length; i += 4) {
    if (base[i] >= threshold) baseOpaque++;
  }
  const targetCoverage = baseOpaque / (size * size);

  const levels: RawMipLevel[] = [{ data: base, width: size, height: size }];
  let prev = base;
  let pw = size;
  let ph = size;

  while (pw > 1 || ph > 1) {
    const nw = Math.max(1, pw >> 1);
    const nh = Math.max(1, ph >> 1);
    const next = new Uint8Array(nw * nh * 4);
    const rawAlphas = new Float32Array(nw * nh);

    for (let y = 0; y < nh; y++) {
      const sy = y * 2;
      for (let x = 0; x < nw; x++) {
        const sx = x * 2;
        let rW = 0;
        let gW = 0;
        let bW = 0;
        let rU = 0;
        let gU = 0;
        let bU = 0;
        let aSum = 0;
        let wSum = 0;
        let cnt = 0;

        for (let dy = 0; dy < 2; dy++) {
          const yy = Math.min(ph - 1, sy + dy);
          for (let dx = 0; dx < 2; dx++) {
            const xx = Math.min(pw - 1, sx + dx);
            const si = (yy * pw + xx) * 4;
            const a = prev[si + 3];
            const wf = a / 255;
            rW += prev[si] * wf;
            gW += prev[si + 1] * wf;
            bW += prev[si + 2] * wf;
            rU += prev[si];
            gU += prev[si + 1];
            bU += prev[si + 2];
            aSum += a;
            wSum += wf;
            cnt++;
          }
        }

        const di = (y * nw + x) * 4;
        if (wSum > 1e-4) {
          next[di] = Math.round(rW / wSum);
          next[di + 1] = Math.round(gW / wSum);
          next[di + 2] = Math.round(bW / wSum);
        } else {
          next[di] = Math.round(rU / cnt);
          next[di + 1] = Math.round(gU / cnt);
          next[di + 2] = Math.round(bU / cnt);
        }
        rawAlphas[y * nw + x] = aSum / cnt;
      }
    }

    // Preserve alphaTest coverage at each mip level (capped so distant foliage stays airy, not blocky)
    let scale = 1.0;
    const totalPixels = nw * nh;
    if (targetCoverage > 0 && nw >= 8 && nh >= 8) {
      let lo = 1.0;
      let hi = 3.2;
      const calcCov = (s: number) => {
        let hit = 0;
        for (let k = 0; k < totalPixels; k++) {
          if (Math.min(255, rawAlphas[k] * s) >= threshold) hit++;
        }
        return hit / totalPixels;
      };
      if (calcCov(1.0) < targetCoverage) {
        if (calcCov(hi) <= targetCoverage) {
          scale = hi;
        } else {
          for (let iter = 0; iter < 10; iter++) {
            const mid = (lo + hi) * 0.5;
            if (calcCov(mid) < targetCoverage) {
              lo = mid;
            } else {
              hi = mid;
            }
          }
          scale = (lo + hi) * 0.5;
        }
      }
    }

    for (let k = 0; k < totalPixels; k++) {
      next[k * 4 + 3] = Math.min(255, Math.round(rawAlphas[k] * scale));
    }

    levels.push({ data: next, width: nw, height: nh });
    prev = next;
    pw = nw;
    ph = nh;
  }

  return levels;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createBarkTextures(maxAniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, ctx] = makeCanvas(256, 256);
  const [b, bctx] = makeCanvas(256, 256);
  const rng = seeded(9012);

  ctx.fillStyle = '#4c3e32';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#7c7c7c';
  bctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 180; i++) {
    const x = rng() * 256;
    const w = 1.5 + rng() * 5.0;
    const shade = rng();
    ctx.fillStyle = shade > 0.5 ? 'rgba(94, 78, 64, 0.55)' : 'rgba(36, 28, 22, 0.65)';
    ctx.fillRect(x, 0, w, 256);
    bctx.fillStyle = shade > 0.5 ? 'rgba(200,200,200,0.45)' : 'rgba(36,36,36,0.55)';
    bctx.fillRect(x, 0, w, 256);
  }

  for (let i = 0; i < 90; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    ctx.fillStyle = 'rgba(26, 20, 16, 0.42)';
    ctx.fillRect(x, y, 4 + rng() * 14, 1.5);
    bctx.fillStyle = 'rgba(25,25,25,0.45)';
    bctx.fillRect(x, y, 4 + rng() * 14, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAniso);

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = Math.min(4, maxAniso);

  return [map, bump];
}

function createGrassTuftTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const rng = seeded(7721);

  const blades = 38;
  for (let i = 0; i < blades; i++) {
    const u = (i / (blades - 1)) * 0.88 + 0.06;
    const baseX = u * 256 + (rng() - 0.5) * 14;
    const tipX = baseX + (u - 0.5) * 95 + (rng() - 0.5) * 42;
    const tipY = 22 + rng() * 98;
    const halfW = 3.2 + rng() * 3.8;
    const ctrlX = (baseX + tipX) * 0.5 + (rng() - 0.5) * 24;
    const ctrlY = (256 + tipY) * 0.48;

    const grad = ctx.createLinearGradient(baseX, 256, tipX, tipY);
    const shade = 0.72 + rng() * 0.28;
    grad.addColorStop(0, `rgb(${Math.floor(72 * shade)}, ${Math.floor(92 * shade)}, ${Math.floor(42 * shade)})`);
    grad.addColorStop(0.55, `rgb(${Math.floor(155 * shade)}, ${Math.floor(178 * shade)}, ${Math.floor(88 * shade)})`);
    grad.addColorStop(1, `rgb(${Math.floor(215 * shade)}, ${Math.floor(220 * shade)}, ${Math.floor(132 * shade)})`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - halfW, 256);
    ctx.quadraticCurveTo(ctrlX - halfW * 0.4, ctrlY, tipX, tipY);
    ctx.quadraticCurveTo(ctrlX + halfW * 0.4, ctrlY, baseX + halfW, 256);
    ctx.closePath();
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = Math.min(8, maxAniso);
  return map;
}

function createRockTextures(maxAniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, ctx] = makeCanvas(256, 256);
  const [b, bctx] = makeCanvas(256, 256);
  const rng = seeded(3308);

  ctx.fillStyle = '#c4c2be';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 650; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = 1.5 + rng() * 7.5;
    const v = Math.floor(110 + rng() * 120);
    ctx.fillStyle = `rgba(${v},${v},${v - 4},0.34)`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.4, r * 0.7, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();

    const bv = Math.floor(30 + rng() * 195);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  ctx.strokeStyle = 'rgba(42,40,38,0.28)';
  bctx.strokeStyle = 'rgba(22,22,22,0.42)';
  for (let i = 0; i < 24; i++) {
    const x0 = rng() * 256;
    const y0 = rng() * 256;
    ctx.lineWidth = 0.8 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + (rng() - 0.5) * 70, y0 + (rng() - 0.5) * 28);
    ctx.stroke();
    bctx.lineWidth = ctx.lineWidth;
    bctx.beginPath();
    bctx.moveTo(x0, y0);
    bctx.lineTo(x0 + (rng() - 0.5) * 70, y0 + (rng() - 0.5) * 28);
    bctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAniso);

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = Math.min(4, maxAniso);

  return [map, bump];
}

function makePlaceholderTex(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildMipmappedCutoutTex(
  img: HTMLImageElement,
  maxAniso: number,
  alphaTest: number
): THREE.DataTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const mipmaps = buildCoveragePreservingMipmaps(imgData.data, size, alphaTest);

  const tex = new THREE.DataTexture(mipmaps[0].data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.mipmaps = mipmaps as unknown as ImageData[];
  tex.anisotropy = Math.min(8, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createFoliageTextures(
  maxAniso: number,
  onTextureReady?: () => void,
  onAllReady?: () => void
): FoliageTextureSet {
  const [barkMap, barkBump] = createBarkTextures(maxAniso);
  const grassTuftMap = createGrassTuftTexture(maxAniso);
  const [rockMap, rockBump] = createRockTextures(maxAniso);

  const entries: Array<{ key: CutoutTextureKey; url: string; alphaTest: number }> = [
    { key: 'pineTreeMap', url: pineTreeUrl, alphaTest: 0.26 },
    { key: 'oakTreeMap', url: oakTreeUrl, alphaTest: 0.28 },
    { key: 'autumnTreeMap', url: autumnTreeUrl, alphaTest: 0.28 },
    { key: 'pineBoughMap', url: pineBoughUrl, alphaTest: 0.26 },
    { key: 'oakBranchMap', url: oakBranchUrl, alphaTest: 0.26 },
    { key: 'bushShrubMap', url: bushShrubUrl, alphaTest: 0.28 },
  ];

  const currentMap: Record<CutoutTextureKey, THREE.Texture> = {
    pineTreeMap: makePlaceholderTex(),
    oakTreeMap: makePlaceholderTex(),
    autumnTreeMap: makePlaceholderTex(),
    pineBoughMap: makePlaceholderTex(),
    oakBranchMap: makePlaceholderTex(),
    bushShrubMap: makePlaceholderTex(),
  };
  const listeners = new Map<CutoutTextureKey, Array<(tex: THREE.Texture) => void>>();
  const loadedKeys = new Set<CutoutTextureKey>();
  let disposed = false;

  const set: FoliageTextureSet = {
    barkMap,
    barkBump,
    grassTuftMap,
    rockMap,
    rockBump,
    pineTreeMap: currentMap.pineTreeMap,
    oakTreeMap: currentMap.oakTreeMap,
    autumnTreeMap: currentMap.autumnTreeMap,
    pineBoughMap: currentMap.pineBoughMap,
    oakBranchMap: currentMap.oakBranchMap,
    bushShrubMap: currentMap.bushShrubMap,
    onCutoutReady: (key, cb) => {
      if (loadedKeys.has(key)) {
        cb(currentMap[key]);
        return;
      }
      const list = listeners.get(key) ?? [];
      list.push(cb);
      listeners.set(key, list);
    },
    dispose: () => {
      disposed = true;
      barkMap.dispose();
      barkBump.dispose();
      grassTuftMap.dispose();
      rockMap.dispose();
      rockBump.dispose();
      for (const key of Object.keys(currentMap) as CutoutTextureKey[]) {
        currentMap[key].dispose();
      }
      listeners.clear();
    },
  };

  let remaining = entries.length;
  const finishOne = () => {
    onTextureReady?.();
    remaining -= 1;
    if (remaining <= 0) {
      onAllReady?.();
    }
  };

  for (const entry of entries) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) return;
      const oldTex = currentMap[entry.key];
      const nextTex = buildMipmappedCutoutTex(img, maxAniso, entry.alphaTest);
      currentMap[entry.key] = nextTex;
      set[entry.key] = nextTex;
      loadedKeys.add(entry.key);
      const cbs = listeners.get(entry.key);
      if (cbs) {
        cbs.forEach((cb) => cb(nextTex));
        listeners.delete(entry.key);
      }
      oldTex.dispose();
      finishOne();
    };
    img.onerror = () => {
      if (disposed) return;
      finishOne();
    };
    img.src = entry.url;
  }

  return set;
}
