export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  u: number;
  v: number;
}

export interface StripBand {
  v0: number;
  v1: number;
  u0: number;
  u1: number;
}

export interface TrimmedHullResult {
  strips: StripBand[];
  hullAreaRatio: number;
  emptyAirSaved: number;
  opaquePixelRatio: number;
  quadWasteRatio: number;
  stripWasteRatio: number;
  wasteReduction: number;
}

export type LodTier = 'full' | 'light' | 'far';

export interface LodConfig {
  fullMaxDist: number;
  fullFadeWidth: number;
  fullCap: number;
  lightMaxDist: number;
  lightFadeWidth: number;
  lightCap: number;
  hysteresis: number;
  ditherFade: boolean;
}

/** Calibrated for Apex Valley Circuit (~1,928 trees, heights 7-15m, high-speed driving) */
export const TRACK_LOD_DEFAULTS: LodConfig = {
  fullMaxDist: 68,
  fullFadeWidth: 12,
  fullCap: 16,
  lightMaxDist: 215,
  lightFadeWidth: 28,
  lightCap: 240,
  hysteresis: 6,
  ditherFade: true,
};

export interface LodAssignment {
  tier: LodTier;
  fullWeight: number;
  lightWeight: number;
  farWeight: number;
}

export function createSeededRandom(initialSeed = 11) {
  let seed = initialSeed % 2147483647;
  if (seed <= 0) seed += 2147483646;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const range = (a: number, b: number) => a + next() * (b - a);
  return { next, range };
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-8) return { x: 0, y: 1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Upper-hemisphere direction (Y >= 0) -> hemi-octahedral UV in [0,1]^2 */
export function dirToHemiOct(dir: Vec3): Vec2 {
  const n = normalizeVec3(dir);
  const y = Math.max(0, n.y);
  const sum = Math.abs(n.x) + y + Math.abs(n.z);
  const px = n.x / sum;
  const pz = n.z / sum;
  return {
    u: clamp01(0.5 * (px + pz) + 0.5),
    v: clamp01(0.5 * (px - pz) + 0.5),
  };
}

/** Hemi-octahedral UV in [0,1]^2 -> upper-hemisphere unit direction (Y >= 0) */
export function hemiOctToDir(u: number, v: number): Vec3 {
  const ox = u * 2 - 1;
  const oz = v * 2 - 1;
  const px = 0.5 * (ox + oz);
  const pz = 0.5 * (ox - oz);
  const py = Math.max(0, 1 - Math.abs(px) - Math.abs(pz));
  return normalizeVec3({ x: px, y: py, z: pz });
}

export function buildAtlasViewDirs(gridSize: number): Vec3[] {
  const dirs: Vec3[] = [];
  const denom = Math.max(1, gridSize - 1);
  for (let iy = 0; iy < gridSize; iy++) {
    const v = iy / denom;
    for (let ix = 0; ix < gridSize; ix++) {
      const u = ix / denom;
      dirs.push(hemiOctToDir(u, v));
    }
  }
  return dirs;
}

export function computeAtlasCameraBasis(viewDir: Vec3): {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
} {
  const forward = normalizeVec3(viewDir);
  const worldUp: Vec3 =
    Math.abs(forward.y) > 0.995 ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 };

  const right = normalizeVec3({
    x: worldUp.y * forward.z - worldUp.z * forward.y,
    y: worldUp.z * forward.x - worldUp.x * forward.z,
    z: worldUp.x * forward.y - worldUp.y * forward.x,
  });

  const up = normalizeVec3({
    x: forward.y * right.z - forward.z * right.y,
    y: forward.z * right.x - forward.x * right.z,
    z: forward.x * right.y - forward.y * right.x,
  });

  return { right, up, forward };
}

/**
 * Slices a square alpha mask into horizontal bands hugging the tree silhouette
 * (minimizing transparent overdraw vs. a flat square billboard quad).
 */
export function computeTrimmedStripsFromAlpha(
  alphaMask: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  stripCount = 8,
  alphaThreshold = 22,
  paddingPx = 2,
): TrimmedHullResult {
  const totalPixels = Math.max(1, width * height);
  let opaqueCount = 0;
  for (let i = 0; i < width * height; i++) {
    if (alphaMask[i] >= alphaThreshold) opaqueCount++;
  }

  const strips: StripBand[] = [];
  let hullArea = 0;
  let opaqueInsideHull = 0;
  const padU = paddingPx / width;
  const padV = Math.max(0.5, paddingPx * 0.5) / height;

  for (let s = 0; s < stripCount; s++) {
    const rowStart = Math.floor((s * height) / stripCount);
    const rowEnd = Math.floor(((s + 1) * height) / stripCount);
    let minX = width;
    let maxX = -1;
    let stripOpaque = 0;

    for (let y = rowStart; y < rowEnd; y++) {
      const rowOffset = y * width;
      for (let x = 0; x < width; x++) {
        if (alphaMask[rowOffset + x] >= alphaThreshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          stripOpaque++;
        }
      }
    }

    if (maxX < minX) continue;

    const u0 = clamp01(minX / width - padU);
    const u1 = clamp01((maxX + 1) / width + padU);
    const v0 = clamp01(rowStart / height - (s === 0 ? padV : 0));
    const v1 = clamp01(rowEnd / height + (s === stripCount - 1 ? padV : 0));
    if (u1 - u0 <= 1e-4 || v1 - v0 <= 1e-4) continue;

    strips.push({ v0, v1, u0, u1 });
    hullArea += (u1 - u0) * (v1 - v0);
    opaqueInsideHull += stripOpaque;
  }

  if (strips.length === 0) {
    strips.push({ v0: 0, v1: 1, u0: 0, u1: 1 });
    hullArea = 1;
  }

  const opaquePixelRatio = opaqueCount / totalPixels;
  const clampedHullArea = Math.min(1, Math.max(0.01, hullArea));
  const emptyAirSaved = clamp01(1 - clampedHullArea);
  const quadWasteRatio = clamp01(1 - opaquePixelRatio);
  const stripWasteRatio = clamp01(clampedHullArea - opaqueInsideHull / totalPixels);
  const wasteReduction =
    quadWasteRatio > 1e-5 ? clamp01(1 - stripWasteRatio / quadWasteRatio) : 0;

  return {
    strips,
    hullAreaRatio: clampedHullArea,
    emptyAirSaved,
    opaquePixelRatio,
    quadWasteRatio,
    stripWasteRatio,
    wasteReduction,
  };
}

/** Assigns LOD tier and complementary cross-fade weights with hysteresis */
export function assignLodWithHysteresis(
  distance: number,
  prevTier: LodTier,
  fullCountUsed: number,
  lightCountUsed: number,
  config: LodConfig,
): LodAssignment {
  const h = config.hysteresis;
  const fullExit = config.fullMaxDist + (prevTier === 'full' ? h : 0);
  const lightExit = config.lightMaxDist + (prevTier === 'light' ? h : 0);

  if (config.ditherFade) {
    const fullFadeStart = config.fullMaxDist - config.fullFadeWidth;
    const fullFadeEnd = config.fullMaxDist + config.fullFadeWidth;
    const lightFadeStart = config.lightMaxDist - config.lightFadeWidth;
    const lightFadeEnd = config.lightMaxDist + config.lightFadeWidth;

    if (distance < fullFadeEnd && fullCountUsed < config.fullCap) {
      if (distance <= fullFadeStart) {
        return { tier: 'full', fullWeight: 1, lightWeight: 0, farWeight: 0 };
      }
      const t = smoothstep(fullFadeStart, fullFadeEnd, distance);
      return {
        tier: t < 0.5 ? 'full' : 'light',
        fullWeight: 1 - t,
        lightWeight: t,
        farWeight: 0,
      };
    }

    if (distance < lightFadeEnd && lightCountUsed < config.lightCap) {
      if (distance <= lightFadeStart) {
        return { tier: 'light', fullWeight: 0, lightWeight: 1, farWeight: 0 };
      }
      const t = smoothstep(lightFadeStart, lightFadeEnd, distance);
      return {
        tier: t < 0.5 ? 'light' : 'far',
        fullWeight: 0,
        lightWeight: 1 - t,
        farWeight: t,
      };
    }

    return { tier: 'far', fullWeight: 0, lightWeight: 0, farWeight: 1 };
  }

  if (distance < fullExit && fullCountUsed < config.fullCap) {
    return { tier: 'full', fullWeight: 1, lightWeight: 0, farWeight: 0 };
  }
  if (distance < lightExit && lightCountUsed < config.lightCap) {
    return { tier: 'light', fullWeight: 0, lightWeight: 1, farWeight: 0 };
  }
  return { tier: 'far', fullWeight: 0, lightWeight: 0, farWeight: 1 };
}
