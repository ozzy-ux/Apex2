import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRandom } from './seededRandom';
import { GLACIER_FOG_COLOR, GLACIER_FOG_DENSITY } from './glacierSky';
import { batchStaticMeshes } from './staticMeshBatcher';
import {
  GLACIER_LAKE_WATER_Y,
  sampleTrackArray,
  sampleTrackAt,
  TrackFrame,
} from './trackMath';

export interface GlacierWorldResult {
  group: THREE.Group;
  update: (time: number, focusPos?: THREE.Vector3) => void;
  dispose: () => void;
}

const FROZEN_LAKE_VERT = `
  varying vec3 vWorldPos;
  varying float vFogDepth;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FROZEN_LAKE_FRAG = `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vWorldPos;
  varying float vFogDepth;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = p * 2.08 + vec2(11.3, 27.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vWorldPos.xz * 0.014;
    float n1 = fbm(p);
    float n2 = noise(p * 3.1 + vec2(4.2, -1.7));

    // Stylized sharp glacial pressure cracks etched in the clear blue lake ice
    float ridgeA = 1.0 - abs(noise(p * 2.4 + vec2(n1 * 0.8)) * 2.0 - 1.0);
    float ridgeB = 1.0 - abs(noise(p * 5.2 - vec2(n2 * 0.65, 2.3)) * 2.0 - 1.0);
    float crack = smoothstep(0.92, 0.995, ridgeA) * 0.65 + smoothstep(0.94, 0.998, ridgeB) * 0.45;

    float dist = length(vWorldPos.xz) / 480.0;
    float snowDrift = smoothstep(0.56, 0.84, fbm(p * 0.92 + vec2(7.4, -3.1)) + smoothstep(0.45, 0.98, dist) * 0.34);

    // Linear-space crisp glacial sapphire -> pale milky shoreline ice -> wind-dusted snow patches
    vec3 deepIce = vec3(0.038, 0.22, 0.44);
    vec3 clearCyan = vec3(0.14, 0.48, 0.68);
    vec3 shoreFrost = vec3(0.68, 0.82, 0.92);
    vec3 snowPatch = vec3(0.84, 0.91, 0.97);

    vec3 col = mix(deepIce, clearCyan, n1 * 0.68 + 0.16);
    col = mix(col, shoreFrost, smoothstep(0.55, 0.98, dist) * 0.48);
    col = mix(col, snowPatch, snowDrift * 0.46);
    col = mix(col, vec3(0.76, 0.92, 1.0), clamp(crack, 0.0, 1.0) * 0.65);

    // Crisp sun specular sheen gliding across clear un-drifted ice
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
    float spec = pow(max(0.0, halfVec.y), 68.0) * (1.0 - snowDrift * 0.75);
    float glint = sin(uTime * 0.9 + vWorldPos.x * 0.04 + vWorldPos.z * 0.03) * 0.12 + 0.88;
    col += vec3(0.95, 0.98, 1.05) * spec * 0.85 * glint;

    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildSnowSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.45, 'rgba(235, 248, 255, 0.68)');
  grad.addColorStop(1, 'rgba(220, 242, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Frosted alpine spruce with drooping bough tiers, darker needles, and snow only on the upper crown.
 */
function buildFrostedPineGeometries(variant: 'tall' | 'young' = 'tall'): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const tall = variant === 'tall';
  const trunkH = tall ? 4.6 : 2.7;
  const trunk = new THREE.CylinderGeometry(tall ? 0.26 : 0.2, tall ? 0.64 : 0.44, trunkH, 6);
  trunk.translate(0, trunkH * 0.5, 0);

  const tiers = tall
    ? [
        { r: 3.85, h: 4.3, y: 3.55, dark: 0x14342c, snow: 0xcfe4f0 },
        { r: 3.15, h: 4.0, y: 5.85, dark: 0x183c34, snow: 0xdcecf6 },
        { r: 2.4, h: 3.7, y: 8.05, dark: 0x1d463c, snow: 0xe8f4fb },
        { r: 1.55, h: 3.5, y: 10.15, dark: 0x245248, snow: 0xf4fbff },
      ]
    : [
        { r: 2.55, h: 3.15, y: 2.15, dark: 0x16362e, snow: 0xd5e8f2 },
        { r: 1.95, h: 2.75, y: 3.75, dark: 0x1c4038, snow: 0xe6f2f8 },
        { r: 1.22, h: 2.45, y: 5.25, dark: 0x234a40, snow: 0xf3faff },
      ];

  const colored: THREE.BufferGeometry[] = [];
  for (const tier of tiers) {
    const geo = new THREE.ConeGeometry(tier.r, tier.h, 7, 2);
    geo.translate(0, tier.y, 0);
    const g = geo.toNonIndexed();
    geo.dispose();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const cDark = new THREE.Color(tier.dark);
    const cNeedle = new THREE.Color(tier.dark).offsetHSL(0.01, 0.04, 0.06);
    const cSnow = new THREE.Color(tier.snow);
    const tmp = new THREE.Color();
    const y0 = tier.y - tier.h * 0.5;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const ang = Math.atan2(z, x);
      const ny = Math.max(0, Math.min(1, (y - y0) / tier.h));
      const bough = 1 + Math.sin(ang * 3.0 + tier.y) * 0.1 + Math.cos(ang * 5.0) * 0.05;
      if (ny < 0.42) {
        x *= bough * 1.08;
        z *= bough * 1.08;
        y -= (0.42 - ny) * 0.42;
      } else {
        x *= bough;
        z *= bough;
      }
      pos.setXYZ(i, x, y, z);
      tmp.copy(cDark).lerp(cNeedle, ny * 0.45);
      const snowMix = Math.max(0, (ny - 0.58) / 0.42);
      tmp.lerp(cSnow, snowMix * 0.7);
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.computeVertexNormals();
    colored.push(g);
  }

  const merged = mergeGeometries(colored, false);
  for (const g of colored) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge frosted pine crown geometries');
  }
  return { trunkGeo: trunk, foliageGeo: merged };
}

/**
 * Faceted tapered glacial ice spire shard geometry (grounded at y = 0).
 */
function buildIceSpireGeometry(seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const geo = new THREE.ConeGeometry(1.0, 1.0, 6, 3);
  geo.translate(0, 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);

  const cDeep = new THREE.Color(0x4c9fc9);
  const cMid = new THREE.Color(0x9be2fa);
  const cTip = new THREE.Color(0xf2fbff);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    // Asymmetric chiseled ice shard flutes
    const chisel = 1.0 + Math.sin(ang * 3.0 + seed) * 0.18 + (y < 0.9 ? (rand() - 0.5) * 0.08 : 0);
    x *= chisel * (1.0 - y * 0.14);
    z *= chisel * 0.88 * (1.0 - y * 0.14);
    // Subtle natural lean near tip
    x += y * y * 0.09;
    pos.setXYZ(i, x, y, z);

    if (y < 0.45) tmp.copy(cDeep).lerp(cMid, y / 0.45);
    else tmp.copy(cMid).lerp(cTip, (y - 0.45) / 0.55);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Angular glacial slate boulder with snow-dusted top faces.
 */
function buildSnowBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cRock = new THREE.Color(0x52657b);
  const cSnow = new THREE.Color(0xeef7ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const warp = 1.0 + Math.sin(x * 3.1 + z * 2.4) * 0.16 + Math.cos(y * 2.9 - x * 2.1) * 0.12;
    pos.setXYZ(i, x * warp * 1.15, (y < 0 ? y * 0.55 : y) * warp * 0.78, z * warp);
    const snowMix = Math.max(0, Math.min(1, (y + 0.08) / 0.55));
    tmp.copy(cRock).lerp(cSnow, snowMix * 0.85);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the Glacier Pass world environment:
 * - Procedural glowing frozen glacial lake floor with etched pressure cracks
 * - Continuous sculpted alpine snow basin seamlessly framing the track (guaranteed clearance)
 * - Glacial concrete support piers beneath elevated track segments
 * - Towering faceted glacial ice spires in the lake basin & outer ridges
 * - Frosted alpine spruce pines & snow-dusted slate boulders (InstancedMesh)
 * - Camera-wrapped drifting snow particles
 */
export function buildGlacierWorld(isMobile = false): GlacierWorldResult {
  const group = new THREE.Group();
  group.name = 'GlacierPassWorld';
  const disposables: Array<{ dispose: () => void }> = [];

  const trackSamples = sampleTrackArray(240);
  const rand = createSeededRandom(8243);

  // Quick helper to find nearest track frame info (XZ horizontal distance + road elevation)
  const nearestTrackInfo = (x: number, z: number): { horizDist: number; roadY: number; halfW: number; frame: TrackFrame } => {
    let bestSq = Infinity;
    let best = trackSamples[0];
    for (let i = 0; i < trackSamples.length; i++) {
      const f = trackSamples[i];
      const dx = x - f.position.x;
      const dz = z - f.position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = f;
      }
    }
    return {
      horizDist: Math.sqrt(bestSq),
      roadY: best.position.y,
      halfW: best.width * 0.5,
      frame: best,
    };
  };

  // Crevasse Drop landmark: a dark ice trench on the inside of the west plunge.
  const crevasseCenters: Array<{ x: number; z: number }> = [];
  for (let t = 0.712; t <= 0.780; t += 0.004) {
    const f = sampleTrackAt(t);
    crevasseCenters.push({
      x: f.position.x - f.binormal.x * 64,
      z: f.position.z - f.binormal.z * 64,
    });
  }
  const distToCrevasse = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < crevasseCenters.length - 1; i++) {
      const a = crevasseCenters[i];
      const b = crevasseCenters[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / lenSq));
      const dx = x - (a.x + abx * u);
      const dz = z - (a.z + abz * u);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  };

  // --- 1. Procedural Frozen Glacial Lake Floor ---
  const lakeGeo = new THREE.CircleGeometry(680, 72);
  lakeGeo.rotateX(-Math.PI * 0.5);
  const lakeUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.48, 0.50, -0.72).normalize() },
    uFogColor: { value: new THREE.Color(GLACIER_FOG_COLOR) },
    uFogDensity: { value: GLACIER_FOG_DENSITY },
  };
  const lakeMat = new THREE.ShaderMaterial({
    vertexShader: FROZEN_LAKE_VERT,
    fragmentShader: FROZEN_LAKE_FRAG,
    uniforms: lakeUniforms,
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.y = GLACIER_LAKE_WATER_Y;
  lakeMesh.receiveShadow = false;
  group.add(lakeMesh);
  disposables.push(lakeGeo, lakeMat);

  // --- 2. Sculpted Snow Terrain Basin with Guaranteed Road Clearance ---
  const terrainRadius = 1520;
  const gridSegs = isMobile ? 76 : 104;
  const terrainGeo = new THREE.PlaneGeometry(terrainRadius * 2, terrainRadius * 2, gridSegs, gridSegs);
  terrainGeo.rotateX(-Math.PI * 0.5);

  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const tCols = new Float32Array(tPos.count * 3);

  const terrainHeightRaw = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    // Smooth central glacial lake depression (exposes the cracked sapphire ice inside the loop!)
    const basin = Math.min(1, Math.max(0, (r - 240) / 280));
    const basinSmooth = basin * basin * (3 - 2 * basin);
    const outerRise = Math.min(1, Math.max(0, (r - 480) / 860));
    const ridgeWave =
      Math.sin(x * 0.0046 + 0.8) * Math.cos(z * 0.0042 - 0.5) * 34 +
      Math.sin(x * 0.011 - z * 0.0085) * 18 +
      Math.cos(x * 0.019 + z * 0.016) * 7.5;
    let h = GLACIER_LAKE_WATER_Y - 12.0 + basinSmooth * 22.0 + outerRise * outerRise * 165.0 + ridgeWave * (0.28 + outerRise * 0.92);

    // Subtle rocky shore islands around the western & eastern edges of the basin
    const westIsle = Math.hypot(x + 95, z + 35);
    if (westIsle < 110) {
      const w = 1 - westIsle / 110;
      h = Math.max(h, GLACIER_LAKE_WATER_Y + w * w * 14.0 - 2.0);
    }

    return h;
  };

  const sampleRoadClearedY = (x: number, z: number): number => {
    let h = terrainHeightRaw(x, z);
    const info = nearestTrackInfo(x, z);
    // Carve a guaranteed clear corridor below the road deck so terrain NEVER clips the track!
    const safeClear = info.halfW + 16;
    if (info.horizDist < safeClear + 55) {
      const maxAllowed = info.roadY - 7.8;
      const u = Math.max(0, Math.min(1, (info.horizDist - safeClear) / 55));
      const blend = u * u * (3 - 2 * u);
      const carved = Math.min(h, maxAllowed);
      h = carved * (1 - blend) + h * blend;
    }
    // The west plunge sits over the lake basin, so raise a snow shelf the crevasse can cut into.
    const shelfDist = distToCrevasse(x, z);
    if (shelfDist < 86) {
      const u = 1 - shelfDist / 86;
      const blend = u * u * (3 - 2 * u);
      const shelf = GLACIER_LAKE_WATER_Y + 13;
      h = h * (1 - blend) + Math.max(h, shelf) * blend;
    }
    return h;
  };

  const sampleGroundY = (x: number, z: number): number => {
    let h = sampleRoadClearedY(x, z);
    const info = nearestTrackInfo(x, z);
    const crevasseDist = distToCrevasse(x, z);
    if (crevasseDist < 42 && info.horizDist > info.halfW + 22) {
      const bowl = 1 - crevasseDist / 42;
      h -= bowl * bowl * 16;
    }
    return h;
  };

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    tPos.setY(i, sampleGroundY(x, z));
  }
  terrainGeo.computeVertexNormals();

  const tNorm = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const cShoreIce = new THREE.Color(0x2f7eaa);
  const cWetShore = new THREE.Color(0x4f97bc);
  const cSnowFlat = new THREE.Color(0xd4e6f2);
  const cSnowShade = new THREE.Color(0x8eafc6);
  const cSlateRock = new THREE.Color(0x2c4258);
  const cGorgeIce = new THREE.Color(0x1d5f86);
  const tmpC = new THREE.Color();

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const y = tPos.getY(i);
    const z = tPos.getZ(i);
    const ny = tNorm.getY(i);
    if (y < GLACIER_LAKE_WATER_Y + 1.4) {
      tmpC.copy(cShoreIce);
    } else if (y < GLACIER_LAKE_WATER_Y + 5.5) {
      const f = Math.max(0, Math.min(1, (y - (GLACIER_LAKE_WATER_Y + 1.4)) / 4.1));
      tmpC.copy(cWetShore).lerp(cSnowShade, f);
    } else if (ny < 0.74) {
      // Exposed cool blue-slate rock strata on steeper alpine slopes
      const rockMix = Math.max(0, Math.min(1, (0.74 - ny) / 0.26));
      tmpC.copy(cSnowShade).lerp(cSlateRock, rockMix * 0.92);
    } else {
      const altMix = Math.max(0, Math.min(1, (y - GLACIER_LAKE_WATER_Y) / 95));
      tmpC.copy(cSnowShade).lerp(cSnowFlat, 0.28 + altMix * 0.72);
    }
    const gorge = distToCrevasse(x, z);
    if (gorge < 16) {
      tmpC.lerp(cGorgeIce, (1 - gorge / 16) * 0.35);
    }
    tCols[i * 3] = tmpC.r;
    tCols[i * 3 + 1] = tmpC.g;
    tCols[i * 3 + 2] = tmpC.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: false,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // Continuous ice gorge so the Crevasse camera reads as a trench, not scattered blocks.
  const crevasseGroup = new THREE.Group();
  crevasseGroup.name = 'GlacierCrevasse';
  const crevasseFloorMat = new THREE.MeshStandardMaterial({
    color: 0x04121c,
    roughness: 0.32,
    metalness: 0.12,
    emissive: 0x072c46,
    emissiveIntensity: 0.22,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  const crevasseWallMat = new THREE.MeshStandardMaterial({
    color: 0x3a8fbe,
    roughness: 0.28,
    metalness: 0.08,
    emissive: 0x0c4d73,
    emissiveIntensity: 0.18,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  disposables.push(crevasseFloorMat, crevasseWallMat);

  const floorPos: number[] = [];
  const floorIdx: number[] = [];
  const wallPos: number[] = [];
  const wallIdx: number[] = [];
  const pushWallQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number
  ) => {
    const base = wallPos.length / 3;
    wallPos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    wallIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const crevasseProfile = crevasseCenters.map((c, i) => {
    const jag = Math.sin(i * 0.42) * 0.7 + Math.sin(i * 0.17 + 1.2) * 0.45;
    const rimY = sampleRoadClearedY(c.x, c.z);
    return {
      x: c.x,
      z: c.z,
      rimY,
      floorY: rimY - 10.6 - Math.sin(i * 0.31) * 0.4,
      lipY: rimY + 3.8 + Math.max(0, jag) * 0.4,
      inner: 9.8 + jag,
      outer: 14.6 + jag * 0.3,
    };
  });

  for (let i = 0; i < crevasseProfile.length; i++) {
    const c = crevasseProfile[i];
    const prev = crevasseProfile[Math.max(0, i - 1)];
    const next = crevasseProfile[Math.min(crevasseProfile.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const px = -tz / len;
    const pz = tx / len;
    floorPos.push(
      c.x + px * c.inner, c.floorY, c.z + pz * c.inner,
      c.x - px * c.inner, c.floorY, c.z - pz * c.inner
    );
    if (i < crevasseProfile.length - 1) {
      const i0 = i * 2;
      floorIdx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
    }

    if (i === crevasseProfile.length - 1) continue;
    const n = crevasseProfile[i + 1];
    const nPrev = crevasseProfile[i];
    const nNext = crevasseProfile[Math.min(crevasseProfile.length - 1, i + 2)];
    const ntx = nNext.x - nPrev.x;
    const ntz = nNext.z - nPrev.z;
    const nlen = Math.hypot(ntx, ntz) || 1;
    const npx = -ntz / nlen;
    const npz = ntx / nlen;
    const midY = c.floorY + (c.lipY - c.floorY) * 0.46;
    const nMidY = n.floorY + (n.lipY - n.floorY) * 0.46;

    for (const side of [-1, 1]) {
      const ix = c.x + px * side * c.inner;
      const iz = c.z + pz * side * c.inner;
      const ox = c.x + px * side * c.outer;
      const oz = c.z + pz * side * c.outer;
      const nix = n.x + npx * side * n.inner;
      const niz = n.z + npz * side * n.inner;
      const nox = n.x + npx * side * n.outer;
      const noz = n.z + npz * side * n.outer;
      // Inner cliff in two bands so the ice strata read from the Crevasse camera.
      pushWallQuad(ix, c.floorY, iz, nix, n.floorY, niz, ix, midY, iz, nix, nMidY, niz);
      pushWallQuad(ix, midY, iz, nix, nMidY, niz, ix, c.lipY, iz, nix, n.lipY, niz);
      pushWallQuad(ox, c.rimY - 1.6, oz, nox, n.rimY - 1.6, noz, ox, c.lipY, oz, nox, n.lipY, noz);
      pushWallQuad(ix, c.lipY, iz, nix, n.lipY, niz, ox, c.lipY, oz, nox, n.lipY, noz);
    }
  }

  const floorGeo = new THREE.BufferGeometry();
  floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorPos, 3));
  floorGeo.setIndex(floorIdx);
  floorGeo.computeVertexNormals();
  const floorMesh = new THREE.Mesh(floorGeo, crevasseFloorMat);
  crevasseGroup.add(floorMesh);
  disposables.push(floorGeo);

  const wallMeshGeo = new THREE.BufferGeometry();
  wallMeshGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallMeshGeo.setIndex(wallIdx);
  wallMeshGeo.computeVertexNormals();
  const wallMesh = new THREE.Mesh(wallMeshGeo, crevasseWallMat);
  crevasseGroup.add(wallMesh);
  disposables.push(wallMeshGeo);
  group.add(crevasseGroup);

  // --- 3. Architectural Bridge Piers under Elevated Track Sections ---
  const pierMat = new THREE.MeshStandardMaterial({
    color: 0x4a6278,
    roughness: 0.78,
    metalness: 0.12,
    flatShading: true,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0xb7d4e6,
    roughness: 0.62,
    metalness: 0.08,
    flatShading: true,
  });
  const pierCapGeo = new THREE.BoxGeometry(13.8, 2.8, 5.6);
  const pierShaftGeo = new THREE.CylinderGeometry(3.15, 4.55, 1.0, 8);
  const pierCollarGeo = new THREE.CylinderGeometry(5.6, 7.1, 3.4, 8);
  disposables.push(pierMat, collarMat, pierCapGeo, pierShaftGeo, pierCollarGeo);

  const pierCount = 30;
  for (let i = 0; i < pierCount; i++) {
    const f = trackSamples[Math.floor((i / pierCount) * trackSamples.length)];
    const deckY = f.position.y - 4.4;
    const baseSurfaceY = Math.max(GLACIER_LAKE_WATER_Y - 1.5, sampleGroundY(f.position.x, f.position.z));
    const span = deckY - baseSurfaceY;
    if (span < 10.5) continue;

    const cap = new THREE.Mesh(pierCapGeo, pierMat);
    cap.position.set(f.position.x, deckY - 0.8, f.position.z);
    cap.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);

    const shaft = new THREE.Mesh(pierShaftGeo, pierMat);
    shaft.scale.set(1, span + 2.0, 1);
    shaft.position.set(f.position.x, baseSurfaceY + (span - 0.5) * 0.5, f.position.z);

    const collar = new THREE.Mesh(pierCollarGeo, collarMat);
    collar.position.set(f.position.x, baseSurfaceY + 1.4, f.position.z);

    group.add(cap, shaft, collar);
  }

  // --- 4. Towering Sculpted Glacial Ice Spires ---
  const spireGeo = buildIceSpireGeometry(311);
  const spireMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.05,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    flatShading: false,
  });
  disposables.push(spireGeo, spireMat);

  const spireTransforms: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3; color: THREE.Color }> = [];
  const pushSpireCluster = (cx: number, cz: number, baseY: number, mainHeight: number, shards: number) => {
    for (let s = 0; s < shards; s++) {
      const ang = (s / shards) * Math.PI * 2 + rand() * 0.8;
      const dist = s === 0 ? 0 : (10 + rand() * 18) * (mainHeight / 70);
      const x = cx + Math.cos(ang) * dist;
      const z = cz + Math.sin(ang) * dist;
      const h = mainHeight * (s === 0 ? 1.0 : 0.42 + rand() * 0.44);
      const rad = (s === 0 ? 0.22 : 0.18 + rand() * 0.09) * h;
      const tint = new THREE.Color().setHSL(0.55 + (rand() - 0.5) * 0.04, 0.28 + rand() * 0.18, 0.86 + rand() * 0.12);
      spireTransforms.push({
        pos: new THREE.Vector3(x, baseY - 3.5, z),
        rot: new THREE.Euler((rand() - 0.5) * 0.32, rand() * Math.PI * 2, (rand() - 0.5) * 0.32),
        scale: new THREE.Vector3(rad, h, rad),
        color: tint,
      });
    }
  };

  // Dramatic hero glacial ice islands inside the central frozen lake (well clear of track!)
  const lakeClusters = [
    { x: -18, z: -22, h: 78, n: 5 },
    { x: 118, z: -55, h: 64, n: 4 },
    { x: -135, z: -78, h: 56, n: 4 },
    { x: 48, z: 95, h: 52, n: 4 },
    { x: -165, z: 88, h: 48, n: 3 },
    { x: 162, z: 108, h: 46, n: 3 },
  ];
  for (const lc of lakeClusters) {
    pushSpireCluster(lc.x, lc.z, GLACIER_LAKE_WATER_Y, lc.h, lc.n);
  }

  // Towering outer ridge ice spires framing the circuit horizon
  const outerClusterCount = isMobile ? 16 : 26;
  let placedOuter = 0;
  for (let attempt = 0; attempt < outerClusterCount * 8 && placedOuter < outerClusterCount; attempt++) {
    const ang = rand() * Math.PI * 2;
    const rad = 520 + rand() * 440;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const info = nearestTrackInfo(x, z);
    if (info.horizDist < info.halfW + 46) continue;
    if (distToCrevasse(x, z) < 48) continue;
    const gy = sampleGroundY(x, z);
    pushSpireCluster(x, z, gy, 54 + rand() * 72, 3 + Math.floor(rand() * 2));
    placedOuter++;
  }

  const spireInst = new THREE.InstancedMesh(spireGeo, spireMat, spireTransforms.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spireTransforms.length; i++) {
    const st = spireTransforms[i];
    dummy.position.copy(st.pos);
    dummy.rotation.copy(st.rot);
    dummy.scale.copy(st.scale);
    dummy.updateMatrix();
    spireInst.setMatrixAt(i, dummy.matrix);
    spireInst.setColorAt(i, st.color);
  }
  spireInst.instanceMatrix.needsUpdate = true;
  if (spireInst.instanceColor) spireInst.instanceColor.needsUpdate = true;
  spireInst.computeBoundingSphere();
  group.add(spireInst);

  // Broken ice seracs along the crevasse lips so the gorge reads as fractured glacier ice.
  const seracGeo = buildIceSpireGeometry(772);
  disposables.push(seracGeo);
  const seracData: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3; color: THREE.Color }> = [];
  for (let i = 2; i < crevasseCenters.length - 2; i += 2) {
    const c = crevasseCenters[i];
    const prev = crevasseCenters[i - 1];
    const next = crevasseCenters[i + 1];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const px = -tz / len;
    const pz = tx / len;
    let farSide = 1;
    let farDist = -1;
    for (const side of [-1, 1]) {
      const info = nearestTrackInfo(c.x + px * side * 20, c.z + pz * side * 20);
      if (info.horizDist > farDist) {
        farDist = info.horizDist;
        farSide = side;
      }
    }
    for (const side of [-1, 1]) {
      const far = side === farSide;
      const lat = far ? 16.2 + rand() * 1.4 : 14.4 + rand() * 1.0;
      const x = c.x + px * side * lat;
      const z = c.z + pz * side * lat;
      const info = nearestTrackInfo(x, z);
      if (info.horizDist < info.halfW + 20) continue;
      const gy = sampleGroundY(x, z);
      const h = far ? 7.2 + rand() * 4.2 : 4.0 + rand() * 2.2;
      const rad = h * (0.16 + rand() * 0.06);
      seracData.push({
        pos: new THREE.Vector3(x, gy - 0.6, z),
        rot: new THREE.Euler((rand() - 0.5) * 0.28, rand() * Math.PI * 2, (rand() - 0.5) * 0.22),
        scale: new THREE.Vector3(rad, h, rad * 0.86),
        color: new THREE.Color().setHSL(0.54, 0.34, far ? 0.78 : 0.84),
      });
    }
  }
  if (seracData.length > 0) {
    const seracInst = new THREE.InstancedMesh(seracGeo, spireMat, seracData.length);
    for (let i = 0; i < seracData.length; i++) {
      const sd = seracData[i];
      dummy.position.copy(sd.pos);
      dummy.rotation.copy(sd.rot);
      dummy.scale.copy(sd.scale);
      dummy.updateMatrix();
      seracInst.setMatrixAt(i, dummy.matrix);
      seracInst.setColorAt(i, sd.color);
    }
    seracInst.instanceMatrix.needsUpdate = true;
    if (seracInst.instanceColor) seracInst.instanceColor.needsUpdate = true;
    seracInst.computeBoundingSphere();
    group.add(seracInst);
  }

  // --- 5. Frosted Alpine Pines, clustered into shoreline and ridge groves ---
  const tallPine = buildFrostedPineGeometries('tall');
  const youngPine = buildFrostedPineGeometries('young');
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3d2f26, roughness: 0.92, metalness: 0.0 });
  const foliageMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.02,
    flatShading: true,
  });
  disposables.push(tallPine.trunkGeo, tallPine.foliageGeo, youngPine.trunkGeo, youngPine.foliageGeo, trunkMat, foliageMat);

  type PineInstance = { pos: THREE.Vector3; yaw: number; lean: number; scale: number; wide: number; tint: THREE.Color };
  const tallPines: PineInstance[] = [];
  const youngPines: PineInstance[] = [];
  const pineClear = (x: number, z: number): number | null => {
    const info = nearestTrackInfo(x, z);
    if (info.horizDist < info.halfW + 18) return null;
    if (distToCrevasse(x, z) < 46) return null;
    const gy = sampleGroundY(x, z);
    if (gy < GLACIER_LAKE_WATER_Y + 4.0 || gy > 78) return null;
    return gy;
  };
  const pushPine = (x: number, z: number, young: boolean) => {
    const gy = pineClear(x, z);
    if (gy === null) return;
    const bucket = young ? youngPines : tallPines;
    bucket.push({
      pos: new THREE.Vector3(x, gy - 0.45, z),
      yaw: rand() * Math.PI * 2,
      lean: (rand() - 0.5) * 0.08,
      scale: young ? 0.78 + rand() * 0.55 : 0.92 + rand() * 1.05,
      wide: 0.88 + rand() * 0.28,
      tint: new THREE.Color().setHSL(0.42 + (rand() - 0.5) * 0.04, 0.34 + rand() * 0.12, 0.42 + (rand() - 0.5) * 0.1),
    });
  };

  const groveCount = isMobile ? 16 : 26;
  for (let g = 0; g < groveCount; g++) {
    const ang = (g / groveCount) * Math.PI * 2 + rand() * 0.18;
    const rad = 300 + rand() * 420;
    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad;
    const members = 5 + Math.floor(rand() * 6);
    for (let m = 0; m < members; m++) {
      const ox = (rand() - 0.5) * 46;
      const oz = (rand() - 0.5) * 46;
      pushPine(cx + ox, cz + oz, rand() < 0.38);
    }
  }

  const scatterTarget = isMobile ? 40 : 70;
  for (let attempt = 0; attempt < scatterTarget * 12 && tallPines.length + youngPines.length < groveCount * 6 + scatterTarget; attempt++) {
    const ang = rand() * Math.PI * 2;
    const rad = 270 + rand() * 620;
    pushPine(Math.cos(ang) * rad, Math.sin(ang) * rad, rand() < 0.32);
  }

  const plantPines = (
    pines: PineInstance[],
    trunkGeo: THREE.BufferGeometry,
    foliageGeo: THREE.BufferGeometry
  ) => {
    if (pines.length === 0) return;
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, pines.length);
    const crownInst = new THREE.InstancedMesh(foliageGeo, foliageMat, pines.length);
    for (let i = 0; i < pines.length; i++) {
      const pd = pines[i];
      dummy.position.copy(pd.pos);
      dummy.rotation.set(pd.lean, pd.yaw, pd.lean * 0.6);
      dummy.scale.set(pd.scale * pd.wide, pd.scale, pd.scale * pd.wide);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      crownInst.setColorAt(i, pd.tint);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    group.add(trunkInst, crownInst);
  };
  plantPines(tallPines, tallPine.trunkGeo, tallPine.foliageGeo);
  plantPines(youngPines, youngPine.trunkGeo, youngPine.foliageGeo);

  // --- 6. Snow-Dusted Slate Boulders along shorelines & ridges ---
  const boulderGeo = buildSnowBoulderGeometry();
  const boulderMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
    flatShading: true,
  });
  disposables.push(boulderGeo, boulderMat);

  const boulderCount = isMobile ? 48 : 88;
  const boulderData: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 }> = [];
  for (let attempt = 0; attempt < boulderCount * 10 && boulderData.length < boulderCount; attempt++) {
    const ang = rand() * Math.PI * 2;
    const rad = 165 + rand() * 680;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const info = nearestTrackInfo(x, z);
    if (info.horizDist < info.halfW + 15) continue;
    if (distToCrevasse(x, z) < 42) continue;
    const gy = Math.max(GLACIER_LAKE_WATER_Y - 1.2, sampleGroundY(x, z));
    const s = 3.2 + rand() * 7.8;
    boulderData.push({
      pos: new THREE.Vector3(x, gy - s * 0.22, z),
      rot: new THREE.Euler(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5),
      scale: new THREE.Vector3(s * (0.9 + rand() * 0.4), s * (0.75 + rand() * 0.35), s * (0.9 + rand() * 0.35)),
    });
  }

  if (boulderData.length > 0) {
    const bInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderData.length);
    for (let i = 0; i < boulderData.length; i++) {
      const bd = boulderData[i];
      dummy.position.copy(bd.pos);
      dummy.rotation.copy(bd.rot);
      dummy.scale.copy(bd.scale);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
    }
    bInst.instanceMatrix.needsUpdate = true;
    bInst.computeBoundingSphere();
    group.add(bInst);
  }

  // Clustered shoreline boulders and low ice chunks where the lake meets the snow bank.
  const shoreChunkCount = isMobile ? 28 : 48;
  const shoreChunks: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 }> = [];
  for (let i = 0; i < shoreChunkCount * 4 && shoreChunks.length < shoreChunkCount; i++) {
    const ang = rand() * Math.PI * 2;
    let shore: { x: number; z: number; y: number } | null = null;
    for (let r = 170; r < 430; r += 6) {
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const y = sampleGroundY(x, z);
      if (y > GLACIER_LAKE_WATER_Y + 0.8) {
        shore = { x, z, y };
        break;
      }
    }
    if (!shore) continue;
    const info = nearestTrackInfo(shore.x, shore.z);
    if (info.horizDist < info.halfW + 16) continue;
    if (distToCrevasse(shore.x, shore.z) < 42) continue;
    const s = 2.4 + rand() * 4.6;
    shoreChunks.push({
      pos: new THREE.Vector3(shore.x + (rand() - 0.5) * 8, shore.y - s * 0.18, shore.z + (rand() - 0.5) * 8),
      rot: new THREE.Euler(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.35),
      scale: new THREE.Vector3(s * (1.1 + rand() * 0.5), s * (0.42 + rand() * 0.28), s * (0.9 + rand() * 0.4)),
    });
  }
  if (shoreChunks.length > 0) {
    const shoreInst = new THREE.InstancedMesh(boulderGeo, boulderMat, shoreChunks.length);
    for (let i = 0; i < shoreChunks.length; i++) {
      const sc = shoreChunks[i];
      dummy.position.copy(sc.pos);
      dummy.rotation.copy(sc.rot);
      dummy.scale.copy(sc.scale);
      dummy.updateMatrix();
      shoreInst.setMatrixAt(i, dummy.matrix);
    }
    shoreInst.instanceMatrix.needsUpdate = true;
    shoreInst.computeBoundingSphere();
    group.add(shoreInst);
  }

  // Batch static support piers cleanly into two draw calls
  batchStaticMeshes(group, {
    namePrefix: 'GlacierWorldBatch',
    disposables,
    exclude: [lakeMesh, terrainMesh, crevasseGroup],
  });

  // --- 7. Lightweight Camera-Wrapped Falling Snow Particles ---
  const snowCount = isMobile ? 650 : 1350;
  const snowSpan = 160;
  const snowHeight = 95;
  const snowOffsets = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  const snowPhases = new Float32Array(snowCount);
  const snowPositions = new Float32Array(snowCount * 3);

  for (let i = 0; i < snowCount; i++) {
    snowOffsets[i * 3] = (rand() - 0.5) * snowSpan;
    snowOffsets[i * 3 + 1] = rand() * snowHeight;
    snowOffsets[i * 3 + 2] = (rand() - 0.5) * snowSpan;
    snowSpeeds[i] = 4.8 + rand() * 5.2;
    snowPhases[i] = rand() * Math.PI * 2;
    snowPositions[i * 3] = snowOffsets[i * 3];
    snowPositions[i * 3 + 1] = snowOffsets[i * 3 + 1];
    snowPositions[i * 3 + 2] = snowOffsets[i * 3 + 2];
  }

  const snowGeo = new THREE.BufferGeometry();
  const snowAttr = new THREE.BufferAttribute(snowPositions, 3);
  snowGeo.setAttribute('position', snowAttr);
  const snowTex = buildSnowSpriteTexture();
  const snowMat = new THREE.PointsMaterial({
    map: snowTex,
    color: 0xffffff,
    size: 0.78,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  group.add(snowPoints);
  disposables.push(snowGeo, snowTex, snowMat);

  let prevTime = 0;

  return {
    group,
    update: (time: number, focusPos?: THREE.Vector3) => {
      lakeUniforms.uTime.value = time;
      const dt = Math.min(0.08, Math.max(0, time - prevTime));
      prevTime = time;

      const fx = focusPos ? focusPos.x : 0;
      const fy = focusPos ? focusPos.y : 20;
      const fz = focusPos ? focusPos.z : 0;
      const halfSpan = snowSpan * 0.5;
      const halfH = snowHeight * 0.5;

      for (let i = 0; i < snowCount; i++) {
        const i3 = i * 3;
        let ox = snowOffsets[i3] + Math.sin(time * 0.8 + snowPhases[i]) * 2.4 * dt + 2.2 * dt;
        let oy = snowOffsets[i3 + 1] - snowSpeeds[i] * dt;
        let oz = snowOffsets[i3 + 2] + Math.cos(time * 0.65 + snowPhases[i]) * 1.9 * dt;

        // Wrap smoothly relative to current camera/focus position (zero GC!)
        ox = ((((ox - fx) + halfSpan) % snowSpan) + snowSpan) % snowSpan - halfSpan + fx;
        oy = ((((oy - fy) + halfH) % snowHeight) + snowHeight) % snowHeight - halfH + fy;
        oz = ((((oz - fz) + halfSpan) % snowSpan) + snowSpan) % snowSpan - halfSpan + fz;

        snowOffsets[i3] = ox;
        snowOffsets[i3 + 1] = oy;
        snowOffsets[i3 + 2] = oz;
        snowPositions[i3] = ox;
        snowPositions[i3 + 1] = oy;
        snowPositions[i3 + 2] = oz;
      }
      snowAttr.needsUpdate = true;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
