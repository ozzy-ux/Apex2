import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { type CircuitData, fbm2D } from './trackMath';
import { buildFoliageLayout, type FoliageLayout, type FoliagePrebuiltLayouts } from './foliageMath';
import type { FoliageTextureSet } from './foliageTextures';
import {
  buildWitnessTreeImpostorSystem,
  TREE_NATIVE_HEIGHT,
  type TreeLodLightingState,
  type TreeLodStats,
  type WitnessTreeImpostorSystem,
  type WitnessTreeInstance,
} from './witnessTreeImpostor';

export interface Step5BuildResult {
  group: THREE.Group;
  layout: FoliageLayout;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  updateTrees: (camera: THREE.Camera, timeSec: number) => void;
  updateTreeLighting: (state: TreeLodLightingState) => void;
  setTreeWireframe: (enabled: boolean) => void;
  getTreeStats: () => TreeLodStats | null;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _cBottom = new THREE.Color();
const _cMid = new THREE.Color();
const _cTop = new THREE.Color();
const _cMix = new THREE.Color();
const _lobeNrm = new THREE.Vector3();
const _crownNrm = new THREE.Vector3();
const _nrm = new THREE.Vector3();

// *The Witness* sunlit Mediterranean grove palettes — rich, balanced, zero chalky whites or muddy teal
const GREEN_GROVE_PALETTE = [
  0x47962b, // classic Witness emerald
  0x66b430, // bright sunlit leaf green
  0x33752a, // deep lush pine-emerald
  0x84c436, // glowing sunlit chartreuse-lime
  0x54a22e, // rich mid meadow green
  0x2c6427, // deep canopy forest green
  0x70ae34, // warm olive-meadow green
];

const AUTUMN_GROVE_PALETTE = [
  0xf29620, // blazing saffron-orange
  0xf2be2a, // sunlit golden yellow
  0xe6721c, // warm amber-tangerine
  0xdfa928, // honey gold
  0xdc4424, // fiery vermilion maple
  0xf5ad24, // radiant marigold
];

const RUBY_ACCENT_PALETTE = [0xb62828, 0x9c1e22, 0xc7362e];
const BLOSSOM_ACCENT_PALETTE = [0xee6c9f, 0xf68bb5, 0xffb3d1, 0xe35d93];

const BUSH_GREEN_PALETTE = [
  0x5ea32d, // sunlit Witness shrub green
  0x4a8e2a, // lush mid emerald shrub
  0x78b932, // bright lime-olive tuft
  0x3e7a2a, // deep soft moss shrub
  0x82b334, // golden-green meadow shrub
];

const BUSH_AUTUMN_PALETTE = [
  0xe69824, // warm marigold shrub
  0xd97422, // amber-orange shrub
  0xd6a62c, // golden-wheat shrub
  0xc45e24, // russet autumn shrub
];

const TUFT_GREEN_PALETTE = [0x73b334, 0x88c03c, 0x9ebd38, 0x5c9b30];
const TUFT_AUTUMN_PALETTE = [0xcfb034, 0xc4952c, 0xd9a83c];

const LIMESTONE_BOULDER_PALETTE = [
  0xd2cbb8, // warm pale limestone
  0xc5bca6, // sun-bleached travertine
  0xbab2a0, // soft warm pebble grey
  0xdad3c2, // bright cream sandstone
  0xb0aa9b, // cool dove stone
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a crisp pale silver-ivory birch bark texture with subtle dark horizontal
 * lenticel bands for autumn/blossom groves (inspired by *The Witness*).
 */
function createBirchBarkTexture(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bctx = b.getContext('2d')!;

  const rng = mulberry32(61421);

  ctx.fillStyle = '#ddd6c7';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, size, size);

  // Subtle vertical cream/warm-grey mottling
  for (let i = 0; i < 65; i++) {
    const x = rng() * size;
    const w = 4 + rng() * 14;
    ctx.fillStyle = rng() > 0.45 ? 'rgba(244, 240, 232, 0.35)' : 'rgba(176, 165, 148, 0.28)';
    ctx.fillRect(x, 0, w, size);
  }

  // Characteristic dark horizontal birch lenticels & diamond knots
  for (let i = 0; i < 120; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 10 + rng() * 34;
    const h = 1.6 + rng() * 3.8;
    const dark = 56 + Math.floor(rng() * 52);
    ctx.fillStyle = `rgba(${dark + 10}, ${dark + 4}, ${dark - 2}, ${0.42 + rng() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.5, h * 0.5, (rng() - 0.5) * 0.08, 0, Math.PI * 2);
    ctx.fill();

    bctx.fillStyle = 'rgba(34,34,34,0.6)';
    bctx.beginPath();
    bctx.ellipse(x, y, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    bctx.fill();
  }

  // Darker papery base band streaks
  for (let i = 0; i < 28; i++) {
    const x = rng() * size;
    const y = size * 0.72 + rng() * size * 0.28;
    const w = 6 + rng() * 20;
    const h = 8 + rng() * 26;
    ctx.fillStyle = 'rgba(72, 62, 52, 0.24)';
    ctx.fillRect(x, y, w, h);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;

  return { map, bump };
}

/**
 * Enhances a standard PBR material with pole-free 3D painterly leaf-cluster micro-variation
 * and warm sunlit subsurface translucency wrap so volumetric lobes look plush, velvety,
 * and glowing in Golden, Overcast, and Dusk moods alike (zero UV seams, zero flat-card edges).
 */
function applyWitnessFoliageShader(mat: THREE.MeshStandardMaterial): void {
  mat.customProgramCacheKey = () => 'witness-volumetric-foliage-v2';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vFoliageLocalPos;
        varying vec3 vFoliageWorldNormal;
        varying vec3 vFoliageViewPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vFoliageLocalPos = position;
        vec3 instNrm = normal;
        #ifdef USE_INSTANCING
          instNrm = mat3(instanceMatrix) * instNrm;
        #endif
        vFoliageWorldNormal = normalize(mat3(modelMatrix) * instNrm);
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vFoliageViewPos = (viewMatrix * worldPosition).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vFoliageLocalPos;
        varying vec3 vFoliageWorldNormal;
        varying vec3 vFoliageViewPos;

        float witnessDapple(vec3 p) {
          float n1 = sin(p.x * 19.0 + p.y * 13.0) * cos(p.z * 17.0 - p.x * 11.0);
          float n2 = sin(p.y * 31.0 - p.z * 23.0 + p.x * 19.0);
          float n3 = cos(p.x * 47.0 + p.z * 43.0 - p.y * 37.0);
          return (n1 * 0.50 + n2 * 0.32 + n3 * 0.18);
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Crisp 3D painterly leaf-cluster stipple breaks up smooth sphere shading into lush painted foliage
        float dapple = witnessDapple(vFoliageLocalPos * 1.45);
        float fineLeaf = witnessDapple(vFoliageLocalPos * 3.8 + vec3(4.1, -2.3, 1.7));
        float micro = witnessDapple(vFoliageLocalPos * 7.2 + vec3(-1.9, 3.4, -2.8));
        float tuft = smoothstep(-0.62, 0.58, dapple * 0.62 + fineLeaf * 0.28 + micro * 0.10);
        // Distinct cool-shadow pocket vs sunlit warm leaf-tip contrast like *The Witness*
        float stipple = mix(0.84, 1.14, tuft);
        diffuseColor.rgb *= stipple;
        diffuseColor.rgb = mix(
          diffuseColor.rgb * vec3(0.92, 0.98, 1.04),
          diffuseColor.rgb * vec3(1.09, 1.05, 0.90),
          tuft
        );
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        // Velvety *The Witness* wrap-lighting & warm backlit canopy translucency
        #if NUM_DIR_LIGHTS > 0
          vec3 wSunDir = normalize(directionalLights[0].direction);
          vec3 wSunCol = directionalLights[0].color;
          float ndl = dot(normal, wSunDir);
          float wrapSun = clamp((ndl + 0.58) / 1.58, 0.0, 1.0);
          vec3 viewDirFrag = normalize(-vViewPosition);
          float backLit = pow(clamp(dot(viewDirFrag, -wSunDir), 0.0, 1.0), 2.4);
          float rimLift = pow(1.0 - clamp(dot(normal, viewDirFrag), 0.0, 1.0), 2.2);
          float upMask = smoothstep(-0.35, 0.78, vFoliageWorldNormal.y);

          // Warm golden-green scatter through sunlit outer canopy edges
          float sssAmt = (wrapSun * 0.12 + backLit * 0.22 + rimLift * upMask * 0.14);
          reflectedLight.directDiffuse += diffuseColor.rgb * wSunCol * sssAmt;
        #endif
        `
      );
  };
}

function normalizeForMergeWithColor(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = g.index ? g.toNonIndexed() : g.clone();
  if (!nonIndexed.attributes.normal) {
    nonIndexed.computeVertexNormals();
  }
  if (!nonIndexed.attributes.uv) {
    const count = nonIndexed.attributes.position.count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (!nonIndexed.attributes.color) {
    const count = nonIndexed.attributes.position.count;
    const colors = new Float32Array(count * 3);
    colors.fill(1);
    nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  for (const key of Object.keys(nonIndexed.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
      nonIndexed.deleteAttribute(key);
    }
  }
  g.dispose();
  return nonIndexed;
}

interface LobeSpec {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  detail?: number;
  bumpAmp?: number;
  phase?: number;
}

/**
 * Builds a plush, volumetric *The Witness* cloud canopy from overlapping organically
 * sculpted 3D lobes (zero flat cards, zero razor-thin edge-on slivers from any angle!).
 * Normals blend each puff's rounded shape with a unified crown dome normal so the tree
 * reads as one rich, sunlit cushion with crisp overlapping sub-cluster highlights.
 */
function buildWitnessVolumetricCanopy(
  lobes: LobeSpec[],
  options: {
    centerY: number;
    halfHeight: number;
    maxRadius: number;
    bottomHex: number;
    midHex: number;
    topHex: number;
    crownBlend?: number;
    innerAo?: number;
    flattenBottom?: number;
  }
): THREE.BufferGeometry {
  const {
    centerY,
    halfHeight,
    maxRadius,
    bottomHex,
    midHex,
    topHex,
    crownBlend = 0.56,
    innerAo = 0.34,
    flattenBottom = 0.72,
  } = options;

  _cBottom.setHex(bottomHex);
  _cMid.setHex(midHex);
  _cTop.setHex(topHex);

  const safeH = Math.max(0.001, halfHeight * 2);
  const safeR = Math.max(0.001, maxRadius);
  const parts: THREE.BufferGeometry[] = [];

  for (let li = 0; li < lobes.length; li++) {
    const l = lobes[li];
    const detail = l.detail ?? 2;
    const bumpAmp = l.bumpAmp ?? 0.14;
    const phase = l.phase ?? li * 1.73;
    const rawGeo = new THREE.IcosahedronGeometry(1.0, detail);
    // Weld shared vertices before displacement so computeVertexNormals produces silky-smooth normals (no flat triangle facets!)
    rawGeo.deleteAttribute('normal');
    rawGeo.deleteAttribute('uv');
    const geo = mergeVertices(rawGeo, 1e-4);
    rawGeo.dispose();
    const pos = geo.attributes.position as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const ux = pos.getX(i);
      const uy = pos.getY(i);
      const uz = pos.getZ(i);

      // Multi-frequency scalloped cushion displacement so silhouettes read fluffy and organic
      const lump1 = Math.sin(ux * 3.1 + phase) * Math.cos(uz * 2.9 - phase * 0.7) * Math.cos(uy * 2.5 + phase * 0.4);
      const lump2 = Math.sin(ux * 5.9 - uy * 4.7 + phase * 1.4) * Math.sin(uz * 5.3 + ux * 3.9);
      const disp = 1.0 + bumpAmp * (lump1 * 0.68 + lump2 * 0.32);

      // Gently cushion the bottom of each puff like dense foliage settling under gravity
      const yShape = uy < 0 ? uy * flattenBottom : uy * 1.04;

      pos.setXYZ(
        i,
        l.x + ux * l.rx * disp,
        l.y + yShape * l.ry * disp,
        l.z + uz * l.rz * disp
      );
    }

    // Compute smooth per-lobe normals across welded vertices before converting for merge
    geo.computeVertexNormals();
    const g = normalizeForMergeWithColor(geo);
    const gPos = g.attributes.position as THREE.BufferAttribute;
    const gNrm = g.attributes.normal as THREE.BufferAttribute;
    const gCol = g.attributes.color as THREE.BufferAttribute;

    for (let i = 0; i < gPos.count; i++) {
      const vx = gPos.getX(i);
      const vy = gPos.getY(i);
      const vz = gPos.getZ(i);

      // Blend local puff normal with unified upward-biased crown dome normal
      _lobeNrm.set(gNrm.getX(i), gNrm.getY(i), gNrm.getZ(i));
      _crownNrm.set(vx * 0.85, (vy - centerY) * 0.72 + safeR * 0.58, vz * 0.85);
      if (_crownNrm.lengthSq() < 1e-6) {
        _crownNrm.set(0, 1, 0);
      } else {
        _crownNrm.normalize();
      }
      _nrm.copy(_lobeNrm).lerp(_crownNrm, crownBlend).normalize();
      gNrm.setXYZ(i, _nrm.x, _nrm.y, _nrm.z);

      // Height gradient: warm moss/russet shadow base -> vibrant mid -> sunlit bright crown cap
      const h = Math.max(0, Math.min(1, (vy - (centerY - halfHeight)) / safeH));
      const hSmooth = h * h * (3 - 2 * h);
      if (hSmooth < 0.48) {
        _cMix.copy(_cBottom).lerp(_cMid, hSmooth / 0.48);
      } else {
        _cMix.copy(_cMid).lerp(_cTop, (hSmooth - 0.48) / 0.52);
      }

      // Soft inner-cavity AO so crevices between overlapping puffs feel plush and deep
      const shell = Math.min(
        1,
        Math.hypot(vx / safeR, (vy - centerY) / (halfHeight * 1.15), vz / safeR)
      );
      const localUp = Math.max(0, Math.min(1, (vy - l.y) / Math.max(0.01, l.ry) * 0.5 + 0.5));
      const ao =
        1.0 -
        innerAo * (1.0 - shell) * (1.0 - h * 0.62) -
        0.14 * (1.0 - localUp);
      const sunTipLift = 1.0 + 0.14 * Math.pow(h, 1.4) * (0.4 + 0.6 * shell);

      _cMix.multiplyScalar(Math.max(0.45, ao * sunTipLift));
      gCol.setXYZ(i, _cMix.r, _cMix.g, _cMix.b);
    }

    parts.push(g);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Failed to merge Witness volumetric canopy');
  return merged;
}

function createTaperedBranchTube(
  points: THREE.Vector3[],
  radiusStart: number,
  radiusEnd: number,
  tubularSegments = 6,
  radialSegments = 7,
  rootFlare = 1.0,
  uvTileY = 2.0
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1.0, radialSegments, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const ringStride = radialSegments + 1;

  for (let s = 0; s <= tubularSegments; s++) {
    const t = s / tubularSegments;
    const center = curve.getPointAt(t);
    const flare = rootFlare > 1.0 ? 1 + (rootFlare - 1) * Math.pow(1 - t, 3.6) : 1.0;
    const r = (radiusStart + (radiusEnd - radiusStart) * Math.pow(t, 0.85)) * flare;
    for (let j = 0; j < ringStride; j++) {
      const idx = s * ringStride + j;
      const vx = pos.getX(idx) - center.x;
      const vy = pos.getY(idx) - center.y;
      const vz = pos.getZ(idx) - center.z;
      pos.setXYZ(idx, center.x + vx * r, center.y + vy * r, center.z + vz * r);
      uv.setXY(idx, (j / radialSegments) * 1.5, t * uvTileY);
    }
  }

  geo.computeVertexNormals();
  return normalizeForMergeWithColor(geo);
}

/**
 * Adds 3–4 short sculpted surface root buttresses plunging into the soil slope so
 * trunks physically anchor into grassy hillsides instead of looking pasted on.
 */
function addRootButtresses(
  parts: THREE.BufferGeometry[],
  count: number,
  baseRadius: number,
  seed: number
): void {
  const rng = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.48;
    const reach = baseRadius * (2.25 + rng() * 0.95);
    const topY = 0.08 + rng() * 0.06;
    parts.push(
      createTaperedBranchTube(
        [
          new THREE.Vector3(Math.cos(a) * baseRadius * 0.42, topY, Math.sin(a) * baseRadius * 0.42),
          new THREE.Vector3(Math.cos(a) * reach * 0.58, 0.005, Math.sin(a) * reach * 0.58),
          new THREE.Vector3(Math.cos(a) * reach, -0.10, Math.sin(a) * reach),
        ],
        baseRadius * 0.54,
        baseRadius * 0.16,
        3,
        5,
        1.0,
        0.7
      )
    );
  }
}

function applyTrunkGradient(
  geo: THREE.BufferGeometry,
  minY: number,
  maxY: number,
  bottomHex: number,
  topHex: number
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  _cBottom.setHex(bottomHex);
  _cTop.setHex(topHex);
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - minY) / span));
    // Subtle contact AO dip near ground line without turning the whole trunk charcoal-black
    const contactAo = 0.80 + 0.20 * Math.min(1, Math.max(0, (y + 0.04) / 0.22));
    _cMix.copy(_cBottom).lerp(_cTop, t).multiplyScalar(contactAo);
    colors[i * 3] = _cMix.r;
    colors[i * 3 + 1] = _cMix.g;
    colors[i * 3 + 2] = _cMix.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function makeFarLobes(nearLobes: LobeSpec[]): LobeSpec[] {
  return nearLobes.slice(0, Math.min(6, nearLobes.length)).map((l) => ({
    ...l,
    rx: l.rx * 1.12,
    ry: l.ry * 1.1,
    rz: l.rz * 1.12,
    detail: 1,
  }));
}

/**
 * Tall billowing oval/cypress plume tree with layered cushion tiers & grounded splayed roots.
 */
function createWitnessPlumeTree(): {
  trunk: THREE.BufferGeometry;
  canopyNear: THREE.BufferGeometry;
  canopyFar: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [
    createTaperedBranchTube(
      [
        new THREE.Vector3(0, -0.06, 0),
        new THREE.Vector3(0.009, 0.22, -0.006),
        new THREE.Vector3(-0.007, 0.46, 0.007),
        new THREE.Vector3(0, 0.68, 0),
      ],
      0.036,
      0.012,
      5,
      6,
      1.65,
      2.6
    ),
  ];
  addRootButtresses(trunkParts, 3, 0.036, 701);
  const trunk = mergeGeometries(trunkParts, false);
  trunkParts.forEach((p) => p.dispose());
  if (!trunk) throw new Error('Failed to merge Witness plume trunk');
  applyTrunkGradient(trunk, -0.08, 0.68, 0xcab69f, 0xffffff);

  const nearLobes: LobeSpec[] = [
    { x: 0.02, y: 0.56, z: -0.01, rx: 0.21, ry: 0.21, rz: 0.21, detail: 2, bumpAmp: 0.18, phase: 0.4 },
    { x: -0.03, y: 0.78, z: 0.03, rx: 0.16, ry: 0.19, rz: 0.16, detail: 2, bumpAmp: 0.19, phase: 1.8 },
    { x: 0.02, y: 0.96, z: -0.02, rx: 0.10, ry: 0.12, rz: 0.10, detail: 1, bumpAmp: 0.17, phase: 2.9 },
    { x: 0.16, y: 0.45, z: 0.08, rx: 0.14, ry: 0.13, rz: 0.13, detail: 1, bumpAmp: 0.20, phase: 3.4 },
    { x: -0.15, y: 0.50, z: -0.08, rx: 0.14, ry: 0.14, rz: 0.14, detail: 1, bumpAmp: 0.20, phase: 4.1 },
    { x: -0.06, y: 0.43, z: 0.15, rx: 0.13, ry: 0.12, rz: 0.13, detail: 1, bumpAmp: 0.20, phase: 5.2 },
    { x: 0.09, y: 0.68, z: -0.13, rx: 0.14, ry: 0.13, rz: 0.13, detail: 1, bumpAmp: 0.20, phase: 6.1 },
    { x: -0.12, y: 0.71, z: 0.11, rx: 0.12, ry: 0.12, rz: 0.12, detail: 1, bumpAmp: 0.19, phase: 7.3 },
    { x: 0.10, y: 0.85, z: 0.06, rx: 0.10, ry: 0.10, rz: 0.10, detail: 1, bumpAmp: 0.18, phase: 8.2 },
  ];

  const opts = {
    centerY: 0.64,
    halfHeight: 0.42,
    maxRadius: 0.30,
    bottomHex: 0x678062,
    midHex: 0xd0dbc6,
    topHex: 0xfffce4,
    crownBlend: 0.42,
    innerAo: 0.34,
    flattenBottom: 0.78,
  };

  return {
    trunk,
    canopyNear: buildWitnessVolumetricCanopy(nearLobes, opts),
    canopyFar: buildWitnessVolumetricCanopy(makeFarLobes(nearLobes), opts),
  };
}

/**
 * Full billowing grove/oak tree with expressive curved limbs, splayed roots,
 * and rich interlocking volumetric pillow clusters.
 */
function createWitnessGroveTree(seed: number, wider: boolean): {
  trunk: THREE.BufferGeometry;
  canopyNear: THREE.BufferGeometry;
  canopyFar: THREE.BufferGeometry;
} {
  const rng = mulberry32(seed);
  const spread = wider ? 1.16 : 1.00;
  const mainH = wider ? 0.42 : 0.46;
  const leanX = (rng() - 0.5) * 0.05;
  const leanZ = (rng() - 0.5) * 0.05;

  const trunkParts: THREE.BufferGeometry[] = [
    createTaperedBranchTube(
      [
        new THREE.Vector3(0, -0.06, 0),
        new THREE.Vector3(leanX * 0.4, mainH * 0.36, leanZ * 0.4),
        new THREE.Vector3(leanX, mainH * 0.72, leanZ),
        new THREE.Vector3(leanX * 0.65, mainH + 0.04, leanZ * 0.55),
      ],
      0.044,
      0.022,
      5,
      7,
      1.72,
      2.4
    ),
  ];
  addRootButtresses(trunkParts, 4, 0.044, seed + 19);

  const limbAngles = wider ? [0.2, 1.75, 3.35, 4.95] : [0.35, 2.4, 4.45];
  const limbTips: THREE.Vector3[] = [];
  limbAngles.forEach((ba, idx) => {
    const a = ba + (rng() - 0.5) * 0.28;
    const reach = (wider ? 0.23 : 0.19) * (0.9 + rng() * 0.2);
    const y0 = mainH * (0.56 + (idx % 2) * 0.14);
    const y1 = mainH + (wider ? 0.13 : 0.18) + rng() * 0.05;
    const tx = leanX * 0.65 + Math.cos(a) * reach;
    const tz = leanZ * 0.65 + Math.sin(a) * reach;
    limbTips.push(new THREE.Vector3(tx, y1 + 0.06, tz));
    trunkParts.push(
      createTaperedBranchTube(
        [
          new THREE.Vector3(leanX * 0.68, y0, leanZ * 0.68),
          new THREE.Vector3(
            leanX * 0.68 + Math.cos(a) * reach * 0.52,
            (y0 + y1) * 0.54,
            leanZ * 0.68 + Math.sin(a) * reach * 0.52
          ),
          new THREE.Vector3(tx, y1, tz),
        ],
        0.022,
        0.011,
        4,
        5,
        1.0,
        1.2
      )
    );
  });

  const trunk = mergeGeometries(trunkParts, false);
  trunkParts.forEach((p) => p.dispose());
  if (!trunk) throw new Error('Failed to merge Witness grove trunk');
  applyTrunkGradient(trunk, -0.08, mainH + 0.18, 0xcab69f, 0xffffff);

  const centerY = mainH + (wider ? 0.24 : 0.28);
  const nearLobes: LobeSpec[] = [
    // Slightly asymmetric tall crown core so trees never look like flat pancakes or mushrooms
    { x: leanX * 0.5 - 0.03, y: centerY + 0.05, z: leanZ * 0.5 + 0.02, rx: 0.24 * spread, ry: 0.23, rz: 0.23 * spread, detail: 2, bumpAmp: 0.18, phase: seed * 0.01 },
    // Tall offset summit puff cluster
    { x: leanX * 0.4 + 0.07, y: centerY + 0.23, z: leanZ * 0.4 - 0.04, rx: 0.17 * spread, ry: 0.17, rz: 0.16 * spread, detail: 2, bumpAmp: 0.18, phase: seed * 0.01 + 2.4 },
    { x: leanX * 0.4 - 0.11, y: centerY + 0.19, z: leanZ * 0.4 + 0.08, rx: 0.14 * spread, ry: 0.15, rz: 0.14 * spread, detail: 1, bumpAmp: 0.19, phase: seed * 0.01 + 4.9 },
  ];

  // Rich organic cluster lobe seated over each branch tip
  limbTips.forEach((tip, idx) => {
    nearLobes.push({
      x: tip.x,
      y: tip.y + 0.03 + (idx % 2) * 0.04,
      z: tip.z,
      rx: (0.17 + (idx % 2) * 0.035) * spread,
      ry: 0.16 + (idx % 2) * 0.03,
      rz: (0.17 + ((idx + 1) % 2) * 0.03) * spread,
      detail: 2,
      bumpAmp: 0.19,
      phase: seed * 0.01 + idx * 2.1,
    });
  });

  // Extra asymmetric outer leaf-cluster puffs break up rounded edges
  const outerCount = wider ? 6 : 5;
  for (let i = 0; i < outerCount; i++) {
    const a = (i / outerCount) * Math.PI * 2 + 0.65 + (rng() - 0.5) * 0.4;
    const d = (0.20 + rng() * 0.09) * spread;
    nearLobes.push({
      x: leanX * 0.5 + Math.cos(a) * d,
      y: centerY - 0.03 + (rng() - 0.35) * 0.22,
      z: leanZ * 0.5 + Math.sin(a) * d,
      rx: (0.11 + rng() * 0.045) * spread,
      ry: 0.11 + rng() * 0.04,
      rz: (0.11 + rng() * 0.045) * spread,
      detail: 1,
      bumpAmp: 0.20,
      phase: seed * 0.02 + i * 3.0,
    });
  }

  const opts = {
    centerY,
    halfHeight: wider ? 0.32 : 0.35,
    maxRadius: 0.43 * spread,
    bottomHex: 0x617c5d,
    midHex: 0xd0dbc6,
    topHex: 0xfffce4,
    crownBlend: 0.42,
    innerAo: 0.36,
    flattenBottom: 0.74,
  };

  return {
    trunk,
    canopyNear: buildWitnessVolumetricCanopy(nearLobes, opts),
    canopyFar: buildWitnessVolumetricCanopy(makeFarLobes(nearLobes), opts),
  };
}

/**
 * Slender pale silver-bark autumn birch / glowing blossom tree with delicate forked limbs
 * and airy stacked golden-cream volumetric puffs.
 */
function createWitnessLightTrunkTree(): {
  trunk: THREE.BufferGeometry;
  canopyNear: THREE.BufferGeometry;
  canopyFar: THREE.BufferGeometry;
} {
  const trunkParts: THREE.BufferGeometry[] = [
    createTaperedBranchTube(
      [
        new THREE.Vector3(0, -0.06, 0),
        new THREE.Vector3(0.016, 0.24, -0.01),
        new THREE.Vector3(-0.012, 0.48, 0.012),
        new THREE.Vector3(0, 0.70, 0),
      ],
      0.032,
      0.013,
      5,
      6,
      1.55,
      2.8
    ),
    createTaperedBranchTube(
      [new THREE.Vector3(0, 0.42, 0), new THREE.Vector3(0.095, 0.55, 0.055), new THREE.Vector3(0.16, 0.65, 0.085)],
      0.014,
      0.008,
      4,
      5,
      1.0,
      1.2
    ),
    createTaperedBranchTube(
      [new THREE.Vector3(0, 0.47, 0), new THREE.Vector3(-0.095, 0.60, -0.05), new THREE.Vector3(-0.145, 0.69, -0.08)],
      0.014,
      0.008,
      4,
      5,
      1.0,
      1.2
    ),
  ];
  addRootButtresses(trunkParts, 3, 0.032, 911);
  const trunk = mergeGeometries(trunkParts, false);
  trunkParts.forEach((p) => p.dispose());
  if (!trunk) throw new Error('Failed to merge Witness birch trunk');
  applyTrunkGradient(trunk, -0.08, 0.70, 0xded8cd, 0xffffff);

  const nearLobes: LobeSpec[] = [
    { x: 0.0, y: 0.67, z: 0.0, rx: 0.20, ry: 0.21, rz: 0.20, detail: 2, bumpAmp: 0.18, phase: 0.9 },
    { x: -0.02, y: 0.87, z: 0.02, rx: 0.15, ry: 0.17, rz: 0.15, detail: 2, bumpAmp: 0.19, phase: 2.3 },
    { x: 0.17, y: 0.65, z: 0.10, rx: 0.14, ry: 0.13, rz: 0.13, detail: 2, bumpAmp: 0.19, phase: 3.1 },
    { x: -0.15, y: 0.71, z: -0.09, rx: 0.14, ry: 0.14, rz: 0.13, detail: 2, bumpAmp: 0.19, phase: 4.5 },
    { x: -0.07, y: 0.56, z: 0.14, rx: 0.12, ry: 0.11, rz: 0.12, detail: 1, bumpAmp: 0.20, phase: 5.4 },
    { x: 0.09, y: 0.78, z: -0.12, rx: 0.12, ry: 0.12, rz: 0.12, detail: 1, bumpAmp: 0.20, phase: 6.7 },
    { x: 0.03, y: 0.99, z: 0.02, rx: 0.09, ry: 0.10, rz: 0.09, detail: 1, bumpAmp: 0.18, phase: 7.9 },
  ];

  const opts = {
    centerY: 0.72,
    halfHeight: 0.36,
    maxRadius: 0.31,
    bottomHex: 0x8f664a,
    midHex: 0xe7dbc9,
    topHex: 0xfffce6,
    crownBlend: 0.44,
    innerAo: 0.30,
    flattenBottom: 0.74,
  };

  return {
    trunk,
    canopyNear: buildWitnessVolumetricCanopy(nearLobes, opts),
    canopyFar: buildWitnessVolumetricCanopy(makeFarLobes(nearLobes), opts),
  };
}

/**
 * Builds a plush low dome shrub from 5 overlapping organic 3D puffs (zero flat cutout
 * sheets poking sideways out of the meadow grass!).
 */
function createWitnessBushGeometry(): THREE.BufferGeometry {
  const lobes: LobeSpec[] = [
    { x: 0.0, y: 0.36, z: 0.0, rx: 0.56, ry: 0.42, rz: 0.52, detail: 2, bumpAmp: 0.16 },
    { x: 0.38, y: 0.25, z: 0.18, rx: 0.38, ry: 0.30, rz: 0.36, detail: 1, bumpAmp: 0.16 },
    { x: -0.36, y: 0.24, z: 0.22, rx: 0.36, ry: 0.28, rz: 0.36, detail: 1, bumpAmp: 0.16 },
    { x: 0.14, y: 0.24, z: -0.38, rx: 0.36, ry: 0.28, rz: 0.34, detail: 1, bumpAmp: 0.16 },
    { x: -0.26, y: 0.28, z: -0.28, rx: 0.34, ry: 0.30, rz: 0.34, detail: 1, bumpAmp: 0.16 },
  ];
  return buildWitnessVolumetricCanopy(lobes, {
    centerY: 0.32,
    halfHeight: 0.48,
    maxRadius: 0.82,
    bottomHex: 0x5c7554,
    midHex: 0xc8d4bd,
    topHex: 0xfffce4,
    crownBlend: 0.65,
    innerAo: 0.32,
    flattenBottom: 0.62,
  });
}

function makeDoubleSidedSameNormalWithColor(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const front = geo.clone();
  const back = geo.clone();
  const pos = back.attributes.position as THREE.BufferAttribute;
  const nrm = back.attributes.normal as THREE.BufferAttribute;
  const uv = back.attributes.uv as THREE.BufferAttribute;
  const col = back.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    for (const attr of [pos, nrm, col]) {
      const x1 = attr.getX(i + 1);
      const y1 = attr.getY(i + 1);
      const z1 = attr.getZ(i + 1);
      attr.setXYZ(i + 1, attr.getX(i + 2), attr.getY(i + 2), attr.getZ(i + 2));
      attr.setXYZ(i + 2, x1, y1, z1);
    }
    const u1 = uv.getX(i + 1);
    const v1 = uv.getY(i + 1);
    uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
    uv.setXY(i + 2, u1, v1);
  }
  const merged = mergeGeometries([front, back], false);
  front.dispose();
  back.dispose();
  geo.dispose();
  if (!merged) throw new Error('Failed to build double-sided tuft geometry');
  return merged;
}

/**
 * Clean sculpted meadow grass tuft from fanned curved tapered blades.
 */
function createWitnessGrassTuftGeometry(): THREE.BufferGeometry {
  const rng = mulberry32(8821);
  const blades: THREE.BufferGeometry[] = [];
  const bladeCount = 9;
  _cBottom.setHex(0x6b8c4e);
  _cTop.setHex(0xfffce0);

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
    const h = 0.42 + rng() * 0.32;
    const w = 0.08 + rng() * 0.04;
    const lean = 0.16 + rng() * 0.22;
    const r0 = 0.06 + rng() * 0.18;

    const geo = new THREE.PlaneGeometry(w, h, 1, 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);

    for (let v = 0; v < pos.count; v++) {
      const lx = pos.getX(v);
      const ly = pos.getY(v) + h * 0.5;
      const t = Math.max(0, Math.min(1, ly / h));
      const widthScale = t < 0.5 ? 1.0 - t * 0.22 : (1.0 - t) * 1.78;
      const archZ = t * t * lean;
      const archY = ly * (1 - t * 0.14);
      pos.setXYZ(v, lx * Math.max(0.08, widthScale), archY, archZ);

      _cMix.copy(_cBottom).lerp(_cTop, Math.pow(t, 0.85));
      col[v * 3] = _cMix.r;
      col[v * 3 + 1] = _cMix.g;
      col[v * 3 + 2] = _cMix.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.rotateY(angle);
    geo.translate(Math.cos(angle) * r0, 0, Math.sin(angle) * r0);
    geo.computeVertexNormals();

    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    for (let v = 0; v < nrm.count; v++) {
      _nrm.set(nrm.getX(v) * 0.35, 0.92, nrm.getZ(v) * 0.35).normalize();
      nrm.setXYZ(v, _nrm.x, _nrm.y, _nrm.z);
    }

    blades.push(normalizeForMergeWithColor(geo));
  }

  const merged = mergeGeometries(blades, false);
  blades.forEach((b) => b.dispose());
  if (!merged) throw new Error('Failed to merge Witness grass tuft geometry');
  return makeDoubleSidedSameNormalWithColor(merged);
}

/**
 * Smooth warm Mediterranean limestone/sandstone boulders with gently faceted layered
 * silhouettes and mossy-base to sunlit-cream vertex color shading.
 */
function createWitnessBoulderGeometry(variant: 'loaf' | 'slab'): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = ico.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const seed = variant === 'loaf' ? 0.0 : 2.1;
  _cBottom.setHex(0x888f75);
  _cTop.setHex(0xf7f2e4);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const broad =
      1 +
      Math.sin(x * 1.9 + y * 1.4 + seed) * 0.13 +
      Math.cos(z * 2.1 - x * 1.2 + seed) * 0.11;
    let yy = y;
    if (variant === 'slab') {
      yy = y > 0.36 ? 0.36 + (y - 0.36) * 0.38 : y * 0.85;
    } else {
      yy = y > 0.56 ? 0.56 + (y - 0.56) * 0.45 : y * 0.92;
    }
    if (y < -0.55) {
      yy = -0.55 + (y + 0.55) * 0.35;
    }

    const sx = variant === 'slab' ? 1.18 : 1.02;
    const sz = variant === 'slab' ? 0.94 : 0.96;
    pos.setXYZ(i, x * broad * sx, yy * broad, z * broad * sz);

    const h = Math.max(0, Math.min(1, (yy + 0.6) / 1.45));
    const hSmooth = h * h * (3 - 2 * h);
    _cMix.copy(_cBottom).lerp(_cTop, hSmooth);
    col[i * 3] = _cMix.r;
    col[i * 3 + 1] = _cMix.g;
    col[i * 3 + 2] = _cMix.b;
  }

  ico.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ico.computeVertexNormals();
  return normalizeForMergeWithColor(ico);
}

interface TreeInstanceSpec {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotationY: number;
  tiltX: number;
  tiltZ: number;
  colorHex: number;
}

function addTreeInstances(
  parent: THREE.Group,
  name: string,
  specs: TreeInstanceSpec[],
  trunkGeo: THREE.BufferGeometry,
  canopyGeo: THREE.BufferGeometry,
  trunkMat: THREE.Material,
  canopyMat: THREE.Material,
  castShadow: boolean
): void {
  if (specs.length === 0) return;

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, specs.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, specs.length);
  trunks.name = `${name}_Trunks`;
  canopies.name = `${name}_Canopies`;
  trunks.castShadow = castShadow;
  trunks.receiveShadow = true;
  canopies.castShadow = castShadow;
  canopies.receiveShadow = true;

  specs.forEach((t, i) => {
    _dummy.position.set(t.x, t.y, t.z);
    _dummy.rotation.set(t.tiltX, t.rotationY, t.tiltZ);
    _dummy.scale.set(t.scaleX, t.scaleY, t.scaleZ);
    _dummy.updateMatrix();
    trunks.setMatrixAt(i, _dummy.matrix);
    canopies.setMatrixAt(i, _dummy.matrix);
    canopies.setColorAt(i, _color.setHex(t.colorHex));
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  parent.add(trunks, canopies);
}

/**
 * Picks a color-blocked *The Witness* biome color based on smooth spatial noise
 * so trees naturally group into rich waves of golden autumn, emerald/lime groves,
 * deep ruby focal trees, and warm ivory-cream blossom accents.
 */
function pickWitnessBiomeColor(
  x: number,
  z: number,
  idx: number
): { colorHex: number; biome: 'green' | 'autumn' | 'ruby' | 'blossom' } {
  const biomeNoise = fbm2D(x * 0.0042 + 2.7, z * 0.0042 - 1.9, 2);
  const westBias = x < -45 ? Math.min(0.45, (-45 - x) / 360) : -0.10;
  const autumnScore = biomeNoise + westBias;

  const blossomNoise = fbm2D(x * 0.0046 - 4.1, z * 0.0046 + 3.2, 2);
  if (blossomNoise > 0.62 || idx % 8 === 2) {
    return {
      colorHex: BLOSSOM_ACCENT_PALETTE[idx % BLOSSOM_ACCENT_PALETTE.length],
      biome: 'blossom',
    };
  }
  if (autumnScore > 0.72) {
    return {
      colorHex: AUTUMN_GROVE_PALETTE[idx % AUTUMN_GROVE_PALETTE.length],
      biome: 'autumn',
    };
  }
  if (idx % 47 === 11) {
    return {
      colorHex: RUBY_ACCENT_PALETTE[idx % RUBY_ACCENT_PALETTE.length],
      biome: 'ruby',
    };
  }
  return {
    colorHex: GREEN_GROVE_PALETTE[idx % GREEN_GROVE_PALETTE.length],
    biome: 'green',
  };
}

/**
 * Step 5 Natural Environment layer — upgraded volumetric *The Witness*-inspired trees:
 * - Zero flat intersecting cards (no razor-thin edge-on slivers or spiky paper petals)
 * - Sculpted multi-lobe 3D cloud canopies with crown-bent normals & baked cavity AO
 * - Custom painterly shader adding pole-free leaf-cluster stipple & sunlit translucency wrap
 * - Textured bark (oak + crisp silver-ivory birch) with splayed root buttresses & base AO
 * - Tighter multi-height woodland groves & volumetric low dome shrubs
 */
export function buildStep5Foliage(
  circuit: CircuitData,
  tex: FoliageTextureSet,
  prebuilt?: FoliagePrebuiltLayouts,
  renderer?: THREE.WebGLRenderer
): Step5BuildResult {
  const group = new THREE.Group();
  group.name = 'ApexValley_Step5_Foliage';

  const layout = buildFoliageLayout(circuit, prebuilt);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const birchBark = createBirchBarkTexture();

  const witnessDarkBarkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.barkMap,
    bumpMap: tex.barkBump,
    bumpScale: 0.04,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });

  const witnessBirchBarkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: birchBark.map,
    bumpMap: birchBark.bump,
    bumpScale: 0.025,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });

  const witnessLeafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });
  applyWitnessFoliageShader(witnessLeafMat);

  const witnessTuftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.FrontSide,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.14,
  });

  const witnessRockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });

  materials.push(
    witnessDarkBarkMat,
    witnessBirchBarkMat,
    witnessLeafMat,
    witnessTuftMat,
    witnessRockMat
  );

  let treeSystem: WitnessTreeImpostorSystem | null = null;

  if (renderer) {
    const treeInstances: WitnessTreeInstance[] = [];
    const DARK_BARK = 0x7a5b54;
    const BIRCH_BARK = 0xd6cfc0;

    layout.pines.forEach((p, idx) => {
      const { colorHex, biome } = pickWitnessBiomeColor(p.x, p.z, idx);
      const s = (p.height * 1.05) / TREE_NATIVE_HEIGHT;
      const wVar = 0.96 + ((idx * 37) % 100) / 340;
      treeInstances.push({
        x: p.x,
        y: p.y - 0.14,
        z: p.z,
        scaleX: s * wVar,
        scaleY: s,
        scaleZ: s * wVar,
        rotationY: p.rotationY,
        tiltX: p.tiltX * 0.45,
        tiltZ: p.tiltZ * 0.45,
        leafColorHex: colorHex,
        barkColorHex: biome === 'autumn' || biome === 'blossom' ? BIRCH_BARK : DARK_BARK,
      });
    });

    layout.broadleafs.forEach((o, idx) => {
      const { colorHex, biome } = pickWitnessBiomeColor(o.x, o.z, idx + 1000);
      const s = (o.height * 1.12) / TREE_NATIVE_HEIGHT;
      const wVar = 1.04 + ((idx * 53) % 100) / 320;
      treeInstances.push({
        x: o.x,
        y: o.y - 0.12,
        z: o.z,
        scaleX: s * wVar,
        scaleY: s,
        scaleZ: s * wVar,
        rotationY: o.rotationY,
        tiltX: o.tiltX * 0.4,
        tiltZ: o.tiltZ * 0.4,
        leafColorHex: colorHex,
        barkColorHex: biome === 'autumn' || biome === 'blossom' ? BIRCH_BARK : DARK_BARK,
      });
    });

    treeSystem = buildWitnessTreeImpostorSystem(treeInstances, renderer);
    group.add(treeSystem.group);
  } else {
    // Fallback when invoked without a WebGLRenderer (keeps layout-only callers working)
    const plume = createWitnessPlumeTree();
    geometries.push(plume.trunk, plume.canopyNear, plume.canopyFar);
    const plumeNear: TreeInstanceSpec[] = layout.pines.slice(0, 120).map((p, idx) => {
      const { colorHex } = pickWitnessBiomeColor(p.x, p.z, idx);
      const h = p.height * 1.06;
      return {
        x: p.x,
        y: p.y - 0.14,
        z: p.z,
        scaleX: h,
        scaleY: h,
        scaleZ: h,
        rotationY: p.rotationY,
        tiltX: p.tiltX * 0.5,
        tiltZ: p.tiltZ * 0.5,
        colorHex,
      };
    });
    addTreeInstances(group, 'WitnessPlume_Near', plumeNear, plume.trunk, plume.canopyNear, witnessDarkBarkMat, witnessLeafMat, true);
  }

  // Trackside Shrubs — sculpted multi-dome pillows anchored cleanly in grass
  const bushGeo = createWitnessBushGeometry();
  geometries.push(bushGeo);
  const bushes = new THREE.InstancedMesh(bushGeo, witnessLeafMat, layout.bushes.length);
  bushes.name = 'Trackside_Bushes';
  bushes.castShadow = false;
  bushes.receiveShadow = true;
  layout.bushes.forEach((b, i) => {
    const biome = pickWitnessBiomeColor(b.x, b.z, i + 2500).biome;
    const palette = biome === 'autumn' ? BUSH_AUTUMN_PALETTE : BUSH_GREEN_PALETTE;
    _dummy.position.set(b.x, b.y - 0.08, b.z);
    _dummy.rotation.set(0, b.rotationY, 0);
    _dummy.scale.set(b.scaleX * 1.45, b.scaleY * 1.2, b.scaleZ * 1.45);
    _dummy.updateMatrix();
    bushes.setMatrixAt(i, _dummy.matrix);
    bushes.setColorAt(i, _color.setHex(palette[i % palette.length]));
  });
  bushes.instanceMatrix.needsUpdate = true;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  bushes.computeBoundingSphere();
  group.add(bushes);

  // Barrier-seam Grass Tufts
  const tuftGeo = createWitnessGrassTuftGeometry();
  geometries.push(tuftGeo);
  const tufts = new THREE.InstancedMesh(tuftGeo, witnessTuftMat, layout.grassTufts.length);
  tufts.name = 'BarrierSeam_GrassTufts';
  tufts.receiveShadow = true;
  layout.grassTufts.forEach((t, i) => {
    const biome = pickWitnessBiomeColor(t.x, t.z, i + 4000).biome;
    const palette = biome === 'autumn' ? TUFT_AUTUMN_PALETTE : TUFT_GREEN_PALETTE;
    _dummy.position.set(t.x, t.y - 0.02, t.z);
    _dummy.rotation.set(0, t.rotationY, 0);
    _dummy.scale.set(t.scale * 1.05, t.scale * 0.95, t.scale * 1.05);
    _dummy.updateMatrix();
    tufts.setMatrixAt(i, _dummy.matrix);
    tufts.setColorAt(i, _color.setHex(palette[i % palette.length]));
  });
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
  tufts.computeBoundingSphere();
  group.add(tufts);

  // Embedded Mediterranean Limestone & Sandstone Boulders
  const rockLoafGeo = createWitnessBoulderGeometry('loaf');
  const rockSlabGeo = createWitnessBoulderGeometry('slab');
  geometries.push(rockLoafGeo, rockSlabGeo);
  const loafRocks = layout.rocks.filter((_, i) => i % 2 === 0);
  const slabRocks = layout.rocks.filter((_, i) => i % 2 === 1);

  const addBoulderMesh = (
    name: string,
    geo: THREE.BufferGeometry,
    items: typeof layout.rocks,
    seedOffset: number
  ) => {
    if (items.length === 0) return;
    const mesh = new THREE.InstancedMesh(geo, witnessRockMat, items.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    items.forEach((r, i) => {
      _dummy.position.set(r.x, r.y, r.z);
      _dummy.rotation.set(r.rotationX, r.rotationY, r.rotationZ);
      _dummy.scale.set(r.scaleX * 1.12, r.scaleY * 1.08, r.scaleZ * 1.12);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
      mesh.setColorAt(
        i,
        _color.setHex(LIMESTONE_BOULDER_PALETTE[(i + seedOffset) % LIMESTONE_BOULDER_PALETTE.length])
      );
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };

  addBoulderMesh('Hillside_Boulders', rockLoafGeo, loafRocks, 0);
  addBoulderMesh('Hillside_BoulderSlabs', rockSlabGeo, slabRocks, 2);

  return {
    group,
    layout,
    materials,
    geometries,
    updateTrees: (camera: THREE.Camera, timeSec: number) => {
      treeSystem?.update(camera, timeSec);
    },
    updateTreeLighting: (state: TreeLodLightingState) => {
      treeSystem?.updateLighting(state);
    },
    setTreeWireframe: (enabled: boolean) => {
      treeSystem?.setWireframe(enabled);
    },
    getTreeStats: () => treeSystem?.getStats() ?? null,
    dispose: () => {
      treeSystem?.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      birchBark.map.dispose();
      birchBark.bump.dispose();
    },
  };
}
