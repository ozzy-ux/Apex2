import * as THREE from 'three';
import {
  buildAtlasViewDirs,
  computeAtlasCameraBasis,
  computeTrimmedStripsFromAlpha,
  createSeededRandom,
  StripBand,
  TRACK_LOD_DEFAULTS,
  TrimmedHullResult,
  assignLodWithHysteresis,
  LodTier,
} from './impostorMath';

export const TREE_NATIVE_HEIGHT = 6.0;
export const TREE_CENTER_Y = 3.0;
export const TREE_BAKE_HALF_SIZE = 3.75;
export const ATLAS_GRID_SIZE = 6;
export const ATLAS_CELL_PX = 128;
export const ATLAS_TEX_PX = ATLAS_GRID_SIZE * ATLAS_CELL_PX; // 768x768

const BAYER_4X4_GLSL = /* glsl */ `
float bayer4(vec2 p) {
  vec2 m = mod(floor(p), 4.0);
  int idx = int(m.y) * 4 + int(m.x);
  if (idx == 0) return 0.0 / 16.0;
  if (idx == 1) return 8.0 / 16.0;
  if (idx == 2) return 2.0 / 16.0;
  if (idx == 3) return 10.0 / 16.0;
  if (idx == 4) return 12.0 / 16.0;
  if (idx == 5) return 4.0 / 16.0;
  if (idx == 6) return 14.0 / 16.0;
  if (idx == 7) return 6.0 / 16.0;
  if (idx == 8) return 3.0 / 16.0;
  if (idx == 9) return 11.0 / 16.0;
  if (idx == 10) return 1.0 / 16.0;
  if (idx == 11) return 9.0 / 16.0;
  if (idx == 12) return 15.0 / 16.0;
  if (idx == 13) return 7.0 / 16.0;
  if (idx == 14) return 13.0 / 16.0;
  return 5.0 / 16.0;
}
`;

export interface WitnessTreeInstance {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotationY: number;
  tiltX: number;
  tiltZ: number;
  leafColorHex: number;
  barkColorHex: number;
}

export interface TreeLodLightingState {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
}

export interface TreeLodStats {
  total: number;
  full: number;
  cards: number;
  impostors: number;
  stripCount: number;
  emptyAirSavedPct: number;
  wasteReductionPct: number;
}

export interface WitnessTreeImpostorSystem {
  group: THREE.Group;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  hullStats: TrimmedHullResult;
  update: (camera: THREE.Camera, timeSec: number) => void;
  updateLighting: (state: TreeLodLightingState) => void;
  setWireframe: (enabled: boolean) => void;
  getStats: () => TreeLodStats;
  dispose: () => void;
}

function buildBufferGeometry(
  attrs: Record<string, [number[], number]>,
  index?: number[],
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, [data, size]] of Object.entries(attrs)) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  }
  if (index) g.setIndex(index);
  return g;
}

function paintCanvas(
  size: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildTrimmedStripGeometry(
  strips: StripBand[],
  halfSize: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  strips.forEach((s, i) => {
    const x0 = (s.u0 - 0.5) * 2 * halfSize;
    const x1 = (s.u1 - 0.5) * 2 * halfSize;
    const y0 = (s.v0 - 0.5) * 2 * halfSize;
    const y1 = (s.v1 - 0.5) * 2 * halfSize;
    const base = i * 4;
    positions.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0);
    uvs.push(s.u0, s.v0, s.u1, s.v0, s.u1, s.v1, s.u0, s.v1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeDynamicAttr(
  geo: THREE.BufferGeometry,
  name: string,
  maxInstances: number,
  itemSize: number,
  fill = 1,
): THREE.InstancedBufferAttribute {
  const arr = new Float32Array(maxInstances * itemSize);
  arr.fill(fill);
  const attr = new THREE.InstancedBufferAttribute(arr, itemSize);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, attr);
  return attr;
}

/**
 * Generates our signature curved-branch blossom tree geometry across two 3D tiers:
 * - Full tier: smooth TubeGeometry(14,7) trunk & 6 branches + sculpted diamond petals
 * - Card tier: low-poly TubeGeometry(4,4) trunk & branches + 81 procedural sprig cards
 * Neutral luminance is stored in `aShade` so a single shared tree shape & atlas tints cleanly
 * across sakura blossom, Witness green, autumn saffron, and ruby biomes!
 */
function buildSignatureTreeGeometries() {
  const { next, range } = createSeededRandom(11);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const dummy = new THREE.Object3D();

  const branches = [
    [V(-0.1, 1.9, 0), V(-1.1, 2.8, 0.3), V(-2.2, 3.5, 0.4)],
    [V(-0.1, 2.4, 0), V(0.9, 3.1, -0.2), V(2.1, 3.8, -0.1)],
    [V(0.05, 3.1, 0), V(-0.6, 4.0, -0.4), V(-1.2, 4.7, -0.7)],
    [V(0.05, 3.1, 0), V(0.4, 4.2, 0.2), V(0.6, 5.2, 0.3)],
    [V(-0.1, 2.6, 0), V(0.2, 3.3, 1.0), V(0.6, 3.9, 1.8)],
    [V(0, 2.8, 0), V(-0.2, 3.5, -1.0), V(0.3, 4.0, -1.9)],
  ];
  const limbs = [
    [V(0, -0.25, 0), V(0.25, 1.1, 0.05), V(-0.18, 2.2, 0), V(0.05, 3.2, 0)],
    ...branches,
  ];
  const clumps: Array<[THREE.Vector3, number]> = branches.map((b) => [
    b[2].clone().add(V(0, 0.2, 0)),
    range(1.0, 1.22),
  ]);
  clumps.push([V(0, 4.7, 0.4), 1.28], [V(-1.4, 4.0, 0.4), 0.92], [V(1.4, 4.6, -0.4), 1.0]);

  function buildWood(segments: number, radialSegments: number): THREE.BufferGeometry {
    const position: number[] = [];
    const normal: number[] = [];
    const v = new THREE.Vector3();

    limbs.forEach((path, n) => {
      const r0 = n ? 0.17 : 0.44;
      const r1 = n ? 0.04 : 0.2;
      const curve = new THREE.CatmullRomCurve3(path);
      const tube = new THREE.TubeGeometry(curve, segments, 1, radialSegments, false);
      const p = tube.attributes.position;
      for (let i = 0; i <= segments; i++) {
        const center = curve.getPointAt(i / segments);
        const r = r0 + ((r1 - r0) * i) / segments;
        for (let j = 0; j <= radialSegments; j++) {
          const k = i * (radialSegments + 1) + j;
          v.fromBufferAttribute(p, k).sub(center).multiplyScalar(r).add(center);
          p.setXYZ(k, v.x, v.y, v.z);
        }
      }
      tube.computeVertexNormals();
      const soup = tube.toNonIndexed();
      const posArr = soup.attributes.position.array;
      const normArr = soup.attributes.normal.array;
      for (let i = 0; i < posArr.length; i++) position.push(posArr[i]);
      for (let i = 0; i < normArr.length; i++) normal.push(normArr[i]);
      tube.dispose();
      soup.dispose();
    });

    return buildBufferGeometry({ position: [position, 3], normal: [normal, 3] });
  }

  function buildCrown(
    shape: THREE.BufferGeometry,
    perClump: number,
    lo: number,
    hi: number,
    spread: number,
  ): THREE.BufferGeometry {
    const position: number[] = [];
    const uv: number[] = [];
    const out: number[] = [];
    const shade: number[] = [];
    const index: number[] = [];
    const p0 = shape.attributes.position;
    const u0 = shape.attributes.uv;
    const idx0 = shape.index ? shape.index.array : [];
    const v = new THREE.Vector3();

    clumps.forEach(([center, radius]) => {
      for (let i = 0; i < perClump; i++) {
        const d = V(range(-1, 1), range(-1, 1), range(-1, 1)).normalize();
        const p = d.clone().multiplyScalar(radius * spread * (0.55 + 0.45 * Math.sqrt(next())));
        p.y *= 0.72;
        p.add(center);

        dummy.position.copy(p);
        dummy.lookAt(p.clone().add(d));
        dummy.rotateZ(range(0, Math.PI * 2));
        dummy.rotateX(range(-0.6, 0.6));
        dummy.scale.setScalar(range(lo, hi));
        dummy.updateMatrix();

        // Neutral vertical canopy shade (0.68 deep underside -> 1.12 sunlit crown top)
        const heightMix = THREE.MathUtils.clamp((p.y - 2.7) / 3.1 + range(-0.18, 0.18), 0, 1);
        const lum = 0.70 + heightMix * 0.42;

        const base = position.length / 3;
        for (let j = 0; j < p0.count; j++) {
          v.fromBufferAttribute(p0, j).applyMatrix4(dummy.matrix);
          position.push(v.x, v.y, v.z);
          uv.push(u0.getX(j), u0.getY(j));
          out.push(d.x, d.y, d.z);
          shade.push(lum);
        }
        for (let j = 0; j < idx0.length; j++) {
          index.push(base + idx0[j]);
        }
      }
    });

    shape.dispose();
    return buildBufferGeometry(
      { position: [position, 3], uv: [uv, 2], aOut: [out, 3], aShade: [shade, 1] },
      index,
    );
  }

  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, -0.5);
  petalShape.quadraticCurveTo(0.55, 0, 0, 0.5);
  petalShape.quadraticCurveTo(-0.55, 0, 0, -0.5);

  const fullWoodGeo = buildWood(14, 7);
  const fullLeafGeo = buildCrown(new THREE.ShapeGeometry(petalShape, 2), 360, 0.19, 0.32, 1.0);
  const lightWoodGeo = buildWood(4, 4);
  const lightCardGeo = buildCrown(new THREE.PlaneGeometry(1, 1), 9, 1.2, 1.6, 0.75);

  const whiteTex = paintCanvas(2, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 2, 2);
  });

  const sprigTex = paintCanvas(256, (g) => {
    for (let i = 0; i < 42; i++) {
      const a = range(0, Math.PI * 2);
      const r = 98 * Math.sqrt(next());
      const shade = range(210, 255) | 0;
      g.save();
      g.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      g.rotate(range(0, Math.PI * 2));
      g.fillStyle = `rgb(${shade},${shade},${shade})`;
      g.beginPath();
      g.moveTo(-27, 0);
      g.quadraticCurveTo(0, -27, 27, 0);
      g.quadraticCurveTo(0, 27, -27, 0);
      g.fill();
      g.restore();
    }
  });
  sprigTex.generateMipmaps = true;
  sprigTex.minFilter = THREE.LinearMipmapLinearFilter;

  return { fullWoodGeo, fullLeafGeo, lightWoodGeo, lightCardGeo, whiteTex, sprigTex };
}

/**
 * Bakes the shared 6x6 hemi-octahedral atlas (luminance + bark-mask + crown-AO + alpha)
 * and object-space normal atlas using an isolated offscreen renderer OR the main renderer.
 */
function bakeSharedAtlas(
  renderer: THREE.WebGLRenderer,
  woodGeo: THREE.BufferGeometry,
  cardGeo: THREE.BufferGeometry,
  sprigTex: THREE.Texture,
) {
  const prevTarget = renderer.getRenderTarget();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();
  const prevAutoClear = renderer.autoClear;
  const prevToneMapping = renderer.toneMapping;
  const prevScissorTest = renderer.getScissorTest();
  const prevViewport = new THREE.Vector4();
  renderer.getViewport(prevViewport);

  renderer.toneMapping = THREE.NoToneMapping;

  // Data atlas encoding: R = luminance, G = bark mask (0=leaf, 1=bark), B = AO, A = alpha
  const barkDataMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        gl_FragColor = vec4(0.95, 1.0, 0.9, 1.0);
      }
    `,
  });
  const leafDataMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uMap: { value: sprigTex } },
    vertexShader: /* glsl */ `
      attribute float aShade;
      varying float vShade;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vShade = aShade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vShade;
      varying vec2 vUv;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        if (t.a < 0.42) discard;
        float lum = clamp(vShade * t.r, 0.45, 1.0);
        gl_FragColor = vec4(lum, 0.0, clamp(vShade, 0.55, 1.0), 1.0);
      }
    `,
  });

  // Object-space normal atlas
  const barkNormalMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vN;
      void main() {
        vN = normalize(normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vN;
      void main() {
        gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0);
      }
    `,
  });
  const leafNormalMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uMap: { value: sprigTex } },
    vertexShader: /* glsl */ `
      attribute vec3 aOut;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vN = normalize(aOut);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vec4 t = texture2D(uMap, vUv);
        if (t.a < 0.42) discard;
        gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0);
      }
    `,
  });

  const studio = new THREE.Scene();
  const woodMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(woodGeo, barkDataMat);
  const leafMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(cardGeo, leafDataMat);
  studio.add(woodMesh, leafMesh);

  const bakeCam = new THREE.OrthographicCamera(
    -TREE_BAKE_HALF_SIZE,
    TREE_BAKE_HALF_SIZE,
    TREE_BAKE_HALF_SIZE,
    -TREE_BAKE_HALF_SIZE,
    0.5,
    36,
  );
  const center = new THREE.Vector3(0, TREE_CENTER_Y, 0);

  const atlasDataRT = new THREE.WebGLRenderTarget(ATLAS_TEX_PX, ATLAS_TEX_PX, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    format: THREE.RGBAFormat,
  });
  const atlasNormalRT = new THREE.WebGLRenderTarget(ATLAS_TEX_PX, ATLAS_TEX_PX, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    format: THREE.RGBAFormat,
  });

  const dirs = buildAtlasViewDirs(ATLAS_GRID_SIZE);

  // Pass 1: Data atlas
  woodMesh.material = barkDataMat;
  leafMesh.material = leafDataMat;
  renderer.setRenderTarget(atlasDataRT);
  renderer.setScissorTest(false);
  renderer.autoClear = false;
  renderer.setClearColor(new THREE.Color(0.85, 0.0, 0.85), 0);
  renderer.clear();
  renderer.setScissorTest(true);

  dirs.forEach((d, idx) => {
    const ix = idx % ATLAS_GRID_SIZE;
    const iy = Math.floor(idx / ATLAS_GRID_SIZE);
    const vx = ix * ATLAS_CELL_PX;
    const vy = iy * ATLAS_CELL_PX;
    const basis = computeAtlasCameraBasis(d);
    bakeCam.position.set(
      center.x + basis.forward.x * 14,
      center.y + basis.forward.y * 14,
      center.z + basis.forward.z * 14,
    );
    bakeCam.up.set(basis.up.x, basis.up.y, basis.up.z);
    bakeCam.lookAt(center);
    renderer.setViewport(vx, vy, ATLAS_CELL_PX, ATLAS_CELL_PX);
    renderer.setScissor(vx, vy, ATLAS_CELL_PX, ATLAS_CELL_PX);
    renderer.render(studio, bakeCam);
  });

  // Pass 2: Normal atlas
  woodMesh.material = barkNormalMat;
  leafMesh.material = leafNormalMat;
  renderer.setRenderTarget(atlasNormalRT);
  renderer.setScissorTest(false);
  renderer.setClearColor(new THREE.Color(0.5, 1.0, 0.5), 0);
  renderer.clear();
  renderer.setScissorTest(true);

  dirs.forEach((d, idx) => {
    const ix = idx % ATLAS_GRID_SIZE;
    const iy = Math.floor(idx / ATLAS_GRID_SIZE);
    const vx = ix * ATLAS_CELL_PX;
    const vy = iy * ATLAS_CELL_PX;
    const basis = computeAtlasCameraBasis(d);
    bakeCam.position.set(
      center.x + basis.forward.x * 14,
      center.y + basis.forward.y * 14,
      center.z + basis.forward.z * 14,
    );
    bakeCam.up.set(basis.up.x, basis.up.y, basis.up.z);
    bakeCam.lookAt(center);
    renderer.setViewport(vx, vy, ATLAS_CELL_PX, ATLAS_CELL_PX);
    renderer.setScissor(vx, vy, ATLAS_CELL_PX, ATLAS_CELL_PX);
    renderer.render(studio, bakeCam);
  });

  // Measure crisp silhouette hull from a single horizon view frame
  const horizonRT = new THREE.WebGLRenderTarget(128, 128, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  woodMesh.material = barkDataMat;
  leafMesh.material = leafDataMat;
  bakeCam.position.set(0, 6.2, 14);
  bakeCam.up.set(0, 1, 0);
  bakeCam.lookAt(center);
  renderer.setScissorTest(false);
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(horizonRT);
  renderer.setViewport(0, 0, 128, 128);
  renderer.clear();
  renderer.render(studio, bakeCam);

  const px = new Uint8Array(128 * 128 * 4);
  renderer.readRenderTargetPixels(horizonRT, 0, 0, 128, 128, px);
  const alphaMask = new Uint8Array(128 * 128);
  for (let i = 0; i < 128 * 128; i++) alphaMask[i] = px[i * 4 + 3];

  const hullStats = computeTrimmedStripsFromAlpha(alphaMask, 128, 128, 8, 22, 2);
  const trimmedStripGeo = buildTrimmedStripGeometry(hullStats.strips, TREE_BAKE_HALF_SIZE);

  // Restore WebGL state cleanly
  renderer.setRenderTarget(prevTarget);
  renderer.setScissorTest(prevScissorTest);
  renderer.setViewport(prevViewport);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.autoClear = prevAutoClear;
  renderer.toneMapping = prevToneMapping;

  horizonRT.dispose();
  barkDataMat.dispose();
  leafDataMat.dispose();
  barkNormalMat.dispose();
  leafNormalMat.dispose();

  return { atlasDataRT, atlasNormalRT, trimmedStripGeo, hullStats };
}

function createSharedUniforms() {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.68, 0.52, -0.52).normalize() },
    uSunColor: { value: new THREE.Color(0xffefc2) },
    uHemiSky: { value: new THREE.Color(0x72c2ff) },
    uHemiGround: { value: new THREE.Color(0x8f7d3c) },
    uFogColor: { value: new THREE.Color(0x90cbeb) },
    uFogDensity: { value: 0.00021 },
  };
}

/**
 * Builds the full 3-tier LOD Witness tree system for Apex Valley Circuit using our
 * curved-branch blossom tree shape, procedural sprig cards, silhouette-trimmed 8-strip
 * 6x6 hemi-octahedral impostors, and complementary Bayer 4x4 dithered transitions.
 */
export function buildWitnessTreeImpostorSystem(
  instances: WitnessTreeInstance[],
  renderer: THREE.WebGLRenderer,
  isMobile = false,
): WitnessTreeImpostorSystem {
  const group = new THREE.Group();
  group.name = 'WitnessTree_ImpostorLOD_System';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const treeGeos = buildSignatureTreeGeometries();
  geometries.push(
    treeGeos.fullWoodGeo,
    treeGeos.fullLeafGeo,
    treeGeos.lightWoodGeo,
    treeGeos.lightCardGeo,
  );

  const baked = bakeSharedAtlas(
    renderer,
    treeGeos.lightWoodGeo,
    treeGeos.lightCardGeo,
    treeGeos.sprigTex,
  );
  geometries.push(baked.trimmedStripGeo);

  const lodConfig = isMobile
    ? { ...TRACK_LOD_DEFAULTS, fullCap: 4, lightCap: 90 }
    : TRACK_LOD_DEFAULTS;
  const maxTotal = Math.max(1, instances.length);
  const maxFull = lodConfig.fullCap;
  const maxLight = lodConfig.lightCap;
  const shared = createSharedUniforms();

  // Attach dynamic per-instance fade + biome color attributes
  const fullWoodFade = makeDynamicAttr(treeGeos.fullWoodGeo, 'aFade', maxFull, 1, 1);
  const fullWoodCol = makeDynamicAttr(treeGeos.fullWoodGeo, 'aInstColor', maxFull, 3, 1);
  const fullLeafFade = makeDynamicAttr(treeGeos.fullLeafGeo, 'aFade', maxFull, 1, 1);
  const fullLeafCol = makeDynamicAttr(treeGeos.fullLeafGeo, 'aInstColor', maxFull, 3, 1);

  const lightWoodFade = makeDynamicAttr(treeGeos.lightWoodGeo, 'aFade', maxLight, 1, 1);
  const lightWoodCol = makeDynamicAttr(treeGeos.lightWoodGeo, 'aInstColor', maxLight, 3, 1);
  const lightCardFade = makeDynamicAttr(treeGeos.lightCardGeo, 'aFade', maxLight, 1, 1);
  const lightCardCol = makeDynamicAttr(treeGeos.lightCardGeo, 'aInstColor', maxLight, 3, 1);

  const impFade = makeDynamicAttr(baked.trimmedStripGeo, 'aFade', maxTotal, 1, 1);
  const impLeafCol = makeDynamicAttr(baked.trimmedStripGeo, 'aInstColor', maxTotal, 3, 1);
  const impBarkCol = makeDynamicAttr(baked.trimmedStripGeo, 'aBarkColor', maxTotal, 3, 1);

  // Shaders synced with Apex Valley's FogExp2 + golden/overcast/dusk lighting rigs
  const barkMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uHemiSky: shared.uHemiSky,
      uHemiGround: shared.uHemiGround,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
    },
    vertexShader: /* glsl */ `
      attribute float aFade;
      attribute vec3 aInstColor;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying float vFade;
      varying float vFogDepth;
      void main() {
        vFade = aFade;
        vColor = aInstColor;
        vec4 worldPos = instanceMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(instanceMatrix) * normal);
        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying float vFade;
      varying float vFogDepth;
      ${BAYER_4X4_GLSL}
      void main() {
        float w = abs(vFade);
        if (w < 0.999) {
          float b = bayer4(gl_FragCoord.xy);
          if (vFade >= 0.0) { if (b >= w) discard; }
          else { if (b < 1.0 - w) discard; }
        }
        vec3 n = normalize(vNormal);
        float ndl = max(dot(n, normalize(uSunDir)), 0.0);
        float hemi = n.y * 0.5 + 0.5;
        vec3 ambient = mix(uHemiGround * 0.85, uHemiSky * 0.90, hemi) * 0.62 + vec3(0.08, 0.075, 0.07);
        vec3 light = ambient + uSunColor * (0.20 + ndl * 0.72);
        vec3 col = vColor * light;
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const makeLeafMat = (map: THREE.Texture, isCard: boolean) =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: shared.uTime,
        uMap: { value: map },
        uAlphaCut: { value: isCard ? 0.44 : 0.5 },
        uSunDir: shared.uSunDir,
        uSunColor: shared.uSunColor,
        uHemiSky: shared.uHemiSky,
        uHemiGround: shared.uHemiGround,
        uFogColor: shared.uFogColor,
        uFogDensity: shared.uFogDensity,
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOut;
        attribute float aShade;
        attribute float aFade;
        attribute vec3 aInstColor;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vNormal;
        varying float vShade;
        varying float vFade;
        varying float vFogDepth;
        void main() {
          vUv = uv;
          vFade = aFade;
          vColor = aInstColor;
          vShade = aShade;
          vec4 p = instanceMatrix * vec4(position, 1.0);
          float h = clamp((position.y - 1.5) / 4.0, 0.0, 1.0);
          float sway = sin(uTime * 1.4 + position.x * 1.5 + position.z * 2.1 + instanceMatrix[3].x * 0.35) * 0.09 * h;
          p.x += sway;
          vNormal = normalize(mat3(instanceMatrix) * aOut);
          vec4 mvPos = viewMatrix * p;
          vFogDepth = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uAlphaCut;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uHemiSky;
        uniform vec3 uHemiGround;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vNormal;
        varying float vShade;
        varying float vFade;
        varying float vFogDepth;
        ${BAYER_4X4_GLSL}
        void main() {
          vec4 t = texture2D(uMap, vUv);
          if (t.a < uAlphaCut) discard;
          float w = abs(vFade);
          if (w < 0.999) {
            float b = bayer4(gl_FragCoord.xy);
            if (vFade >= 0.0) { if (b >= w) discard; }
            else { if (b < 1.0 - w) discard; }
          }
          vec3 n = normalize(vNormal);
          float lit = smoothstep(0.08, 0.92, dot(n, normalize(uSunDir)) * 0.5 + 0.5);
          vec3 ambient = mix(uHemiGround * 0.82, uHemiSky * 0.92, n.y * 0.5 + 0.5) * 0.56 + vec3(0.07, 0.075, 0.065);
          vec3 sunTerm = uSunColor * (0.34 + lit * 0.86);
          vec3 base = vColor * vShade * t.rgb;
          vec3 col = base * (ambient + sunTerm);
          float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

  const fullLeafMat = makeLeafMat(treeGeos.whiteTex, false);
  const lightCardMat = makeLeafMat(treeGeos.sprigTex, true);

  // Hemi-octahedral multi-angle trimmed strip impostor shader
  const impostorMat = new THREE.ShaderMaterial({
    uniforms: {
      uDataAtlas: { value: baked.atlasDataRT.texture },
      uNormalAtlas: { value: baked.atlasNormalRT.texture },
      uGridSize: { value: ATLAS_GRID_SIZE },
      uHalfSize: { value: TREE_BAKE_HALF_SIZE },
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uHemiSky: shared.uHemiSky,
      uHemiGround: shared.uHemiGround,
      uFogColor: shared.uFogColor,
      uFogDensity: shared.uFogDensity,
    },
    vertexShader: /* glsl */ `
      attribute float aFade;
      attribute vec3 aInstColor;
      attribute vec3 aBarkColor;
      uniform float uGridSize;
      uniform float uHalfSize;
      varying vec2 vUv0;
      varying vec2 vUv1;
      varying vec2 vUv2;
      varying vec3 vWeights;
      varying mat2 vRotXZ;
      varying vec3 vLeafCol;
      varying vec3 vBarkCol;
      varying float vFade;
      varying float vFogDepth;

      vec2 dirToHemiOct(vec3 d) {
        vec3 n = normalize(d);
        float y = max(0.0, n.y);
        float sum = abs(n.x) + y + abs(n.z);
        vec2 p = vec2(n.x, n.z) / max(sum, 1e-5);
        return clamp(vec2(0.5 * (p.x + p.y) + 0.5, 0.5 * (p.x - p.y) + 0.5), 0.0, 1.0);
      }

      vec3 hemiOctToDir(vec2 uv) {
        vec2 o = uv * 2.0 - 1.0;
        vec2 p = vec2(0.5 * (o.x + o.y), 0.5 * (o.x - o.y));
        float py = max(0.0, 1.0 - abs(p.x) - abs(p.y));
        return normalize(vec3(p.x, py, p.y));
      }

      vec2 projectToFrame(vec2 localXY, vec3 localRight, vec3 localUp, vec3 frameDir, vec2 cellIdx) {
        vec3 wUp = abs(frameDir.y) > 0.995 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
        vec3 fRight = normalize(cross(wUp, frameDir));
        vec3 fUp = normalize(cross(frameDir, fRight));
        vec3 localPt = localRight * localXY.x + localUp * localXY.y;
        vec2 proj = vec2(dot(localPt, fRight), dot(localPt, fUp));
        vec2 spriteUv = proj / (2.0 * uHalfSize) + 0.5;
        float pad = 0.5 / 128.0;
        spriteUv = clamp(spriteUv, vec2(pad), vec2(1.0 - pad));
        return (cellIdx + spriteUv) / uGridSize;
      }

      void main() {
        vFade = aFade;
        vLeafCol = aInstColor;
        vBarkCol = aBarkColor;

        float sx = length(instanceMatrix[0].xyz);
        float sy = length(instanceMatrix[1].xyz);
        float sz = length(instanceMatrix[2].xyz);
        vec3 instX = instanceMatrix[0].xyz / max(sx, 1e-5);
        vec3 instY = instanceMatrix[1].xyz / max(sy, 1e-5);
        vec3 instZ = instanceMatrix[2].xyz / max(sz, 1e-5);
        vRotXZ = mat2(instX.x, instX.z, instZ.x, instZ.z);

        vec3 worldCenter = instanceMatrix[3].xyz + vec3(0.0, ${TREE_CENTER_Y.toFixed(1)} * sy, 0.0);
        vec3 toCam = normalize(cameraPosition - worldCenter);
        vec3 wUp = abs(toCam.y) > 0.99 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
        vec3 billRight = normalize(cross(wUp, toCam));
        vec3 billUp = normalize(cross(toCam, billRight));

        vec3 localView = normalize(vec3(dot(toCam, instX), max(0.002, dot(toCam, instY)), dot(toCam, instZ)));
        vec3 localRight = normalize(vec3(dot(billRight, instX), dot(billRight, instY), dot(billRight, instZ)));
        vec3 localUp = normalize(vec3(dot(billUp, instX), dot(billUp, instY), dot(billUp, instZ)));

        float gMax = uGridSize - 1.0;
        vec2 octUv = dirToHemiOct(localView) * gMax;
        vec2 cell = clamp(floor(octUv), vec2(0.0), vec2(gMax - 1.0));
        vec2 f = clamp(octUv - cell, vec2(0.0), vec2(1.0));

        vec2 c0; vec2 c1; vec2 c2;
        if (f.x + f.y <= 1.0) {
          c0 = cell; c1 = cell + vec2(1.0, 0.0); c2 = cell + vec2(0.0, 1.0);
          vWeights = vec3(1.0 - f.x - f.y, f.x, f.y);
        } else {
          c0 = cell + vec2(1.0, 1.0); c1 = cell + vec2(0.0, 1.0); c2 = cell + vec2(1.0, 0.0);
          vWeights = vec3(f.x + f.y - 1.0, 1.0 - f.x, 1.0 - f.y);
        }

        vUv0 = projectToFrame(position.xy, localRight, localUp, hemiOctToDir(c0 / gMax), c0);
        vUv1 = projectToFrame(position.xy, localRight, localUp, hemiOctToDir(c1 / gMax), c1);
        vUv2 = projectToFrame(position.xy, localRight, localUp, hemiOctToDir(c2 / gMax), c2);

        float avgXZ = 0.5 * (sx + sz);
        vec3 worldPos = worldCenter + billRight * (position.x * avgXZ) + billUp * (position.y * sy);
        vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDataAtlas;
      uniform sampler2D uNormalAtlas;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uHemiSky;
      uniform vec3 uHemiGround;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv0;
      varying vec2 vUv1;
      varying vec2 vUv2;
      varying vec3 vWeights;
      varying mat2 vRotXZ;
      varying vec3 vLeafCol;
      varying vec3 vBarkCol;
      varying float vFade;
      varying float vFogDepth;
      ${BAYER_4X4_GLSL}

      void main() {
        vec4 d0 = texture2D(uDataAtlas, vUv0);
        vec4 d1 = texture2D(uDataAtlas, vUv1);
        vec4 d2 = texture2D(uDataAtlas, vUv2);

        float alpha = d0.a * vWeights.x + d1.a * vWeights.y + d2.a * vWeights.z;
        if (alpha < 0.42) discard;

        float w = abs(vFade);
        if (w < 0.999) {
          float b = bayer4(gl_FragCoord.xy);
          if (vFade >= 0.0) { if (b >= w) discard; }
          else { if (b < 1.0 - w) discard; }
        }

        float wa0 = d0.a * vWeights.x;
        float wa1 = d1.a * vWeights.y;
        float wa2 = d2.a * vWeights.z;
        float wSum = max(wa0 + wa1 + wa2, 1e-4);

        vec3 data = (d0.rgb * wa0 + d1.rgb * wa1 + d2.rgb * wa2) / wSum;
        float lum = clamp(data.r * 1.07, 0.52, 1.08);
        float isBark = clamp(data.g, 0.0, 1.0);

        vec3 n0 = texture2D(uNormalAtlas, vUv0).rgb * 2.0 - 1.0;
        vec3 n1 = texture2D(uNormalAtlas, vUv1).rgb * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormalAtlas, vUv2).rgb * 2.0 - 1.0;
        vec3 objN = normalize((n0 * wa0 + n1 * wa1 + n2 * wa2) / wSum);
        vec2 worldXZ = vRotXZ * objN.xz;
        vec3 worldN = normalize(vec3(worldXZ.x, objN.y, worldXZ.y));

        vec3 base = mix(vLeafCol * lum, vBarkCol * lum, isBark);
        float lit = smoothstep(0.08, 0.92, dot(worldN, normalize(uSunDir)) * 0.5 + 0.5);
        vec3 ambient = mix(uHemiGround * 0.82, uHemiSky * 0.92, worldN.y * 0.5 + 0.5) * 0.56 + vec3(0.07, 0.075, 0.065);
        vec3 sunTerm = uSunColor * (0.34 + lit * 0.86);
        vec3 col = base * (ambient + sunTerm);

        float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  // Wireframe overlay for trimmed strip hulls when user toggles Wireframe
  const wireStripMat = new THREE.ShaderMaterial({
    wireframe: true,
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(0x14b8a6) } },
    vertexShader: /* glsl */ `
      void main() {
        float sx = length(instanceMatrix[0].xyz);
        float sy = length(instanceMatrix[1].xyz);
        float sz = length(instanceMatrix[2].xyz);
        float avgXZ = 0.5 * (sx + sz);
        vec3 worldCenter = instanceMatrix[3].xyz + vec3(0.0, ${TREE_CENTER_Y.toFixed(1)} * sy, 0.0);
        vec3 toCam = normalize(cameraPosition - worldCenter);
        vec3 wUp = abs(toCam.y) > 0.99 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
        vec3 billRight = normalize(cross(wUp, toCam));
        vec3 billUp = normalize(cross(toCam, billRight));
        vec3 worldPos = worldCenter + billRight * (position.x * avgXZ) + billUp * (position.y * sy) + toCam * 0.18;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 0.85); }
    `,
  });

  materials.push(barkMat, fullLeafMat, lightCardMat, impostorMat, wireStripMat);

  const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, name: string) => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.name = name;
    m.frustumCulled = false;
    group.add(m);
    return m;
  };

  const fullWood = makeInst(treeGeos.fullWoodGeo, barkMat, maxFull, 'Trees_Full_Wood');
  const fullLeaf = makeInst(treeGeos.fullLeafGeo, fullLeafMat, maxFull, 'Trees_Full_Petals');
  const lightWood = makeInst(treeGeos.lightWoodGeo, barkMat, maxLight, 'Trees_Cards_Wood');
  const lightCard = makeInst(treeGeos.lightCardGeo, lightCardMat, maxLight, 'Trees_Cards_Sprigs');
  const impostors = makeInst(baked.trimmedStripGeo, impostorMat, maxTotal, 'Trees_Trimmed6x6_Impostors');
  const wireStrips = makeInst(baked.trimmedStripGeo, wireStripMat, maxTotal, 'Trees_Trimmed6x6_Wireframe');
  wireStrips.visible = false;

  // Precompute instance matrices & linear RGB biome colors once
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const runtime = instances.map((inst) => {
    dummy.position.set(inst.x, inst.y, inst.z);
    dummy.rotation.set(inst.tiltX, inst.rotationY, inst.tiltZ);
    dummy.scale.set(inst.scaleX, inst.scaleY, inst.scaleZ);
    dummy.updateMatrix();
    const leaf = cTmp.setHex(inst.leafColorHex).clone();
    const bark = cTmp.setHex(inst.barkColorHex).clone();
    return {
      x: inst.x,
      y: inst.y,
      z: inst.z,
      sy: inst.scaleY,
      radius: 4.8 * Math.max(inst.scaleX, inst.scaleY, inst.scaleZ),
      matrix: dummy.matrix.clone(),
      leafR: leaf.r,
      leafG: leaf.g,
      leafB: leaf.b,
      barkR: bark.r,
      barkG: bark.g,
      barkB: bark.b,
      prevTier: 'far' as LodTier,
      distance: 0,
    };
  });

  const frustum = new THREE.Frustum();
  const projScreen = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  let lastStats: TreeLodStats = {
    total: runtime.length,
    full: 0,
    cards: 0,
    impostors: 0,
    stripCount: baked.hullStats.strips.length,
    emptyAirSavedPct: Math.round(baked.hullStats.emptyAirSaved * 100),
    wasteReductionPct: Math.round(baked.hullStats.wasteReduction * 100),
  };

  const update = (camera: THREE.Camera, timeSec: number) => {
    shared.uTime.value = timeSec;
    camera.updateMatrixWorld();
    projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreen);

    const visible: typeof runtime = [];
    for (let i = 0; i < runtime.length; i++) {
      const t = runtime[i];
      sphere.center.set(t.x, t.y + TREE_CENTER_Y * t.sy, t.z);
      sphere.radius = t.radius;
      if (frustum.intersectsSphere(sphere)) {
        t.distance = sphere.center.distanceTo(camera.position);
        visible.push(t);
      }
    }
    visible.sort((a, b) => a.distance - b.distance);

    let fullCount = 0;
    let lightCount = 0;
    let farCount = 0;

    for (let i = 0; i < visible.length; i++) {
      const t = visible[i];
      const a = assignLodWithHysteresis(
        t.distance,
        t.prevTier,
        fullCount,
        lightCount,
        lodConfig,
      );
      t.prevTier = a.tier;

      if (a.fullWeight > 0.005 && fullCount < maxFull) {
        fullWood.setMatrixAt(fullCount, t.matrix);
        fullLeaf.setMatrixAt(fullCount, t.matrix);
        fullWoodFade.setX(fullCount, a.fullWeight);
        fullLeafFade.setX(fullCount, a.fullWeight);
        fullWoodCol.setXYZ(fullCount, t.barkR, t.barkG, t.barkB);
        fullLeafCol.setXYZ(fullCount, t.leafR, t.leafG, t.leafB);
        fullCount++;
      }

      if (a.lightWeight > 0.005 && lightCount < maxLight) {
        const signed = a.fullWeight > 0.005 ? -a.lightWeight : a.lightWeight;
        lightWood.setMatrixAt(lightCount, t.matrix);
        lightCard.setMatrixAt(lightCount, t.matrix);
        lightWoodFade.setX(lightCount, signed);
        lightCardFade.setX(lightCount, signed);
        lightWoodCol.setXYZ(lightCount, t.barkR, t.barkG, t.barkB);
        lightCardCol.setXYZ(lightCount, t.leafR, t.leafG, t.leafB);
        lightCount++;
      }

      if (a.farWeight > 0.005 && farCount < maxTotal) {
        const signed = a.lightWeight > 0.005 ? -a.farWeight : a.farWeight;
        impostors.setMatrixAt(farCount, t.matrix);
        wireStrips.setMatrixAt(farCount, t.matrix);
        impFade.setX(farCount, signed);
        impLeafCol.setXYZ(farCount, t.leafR, t.leafG, t.leafB);
        impBarkCol.setXYZ(farCount, t.barkR, t.barkG, t.barkB);
        farCount++;
      }
    }

    fullWood.count = fullCount;
    fullLeaf.count = fullCount;
    lightWood.count = lightCount;
    lightCard.count = lightCount;
    impostors.count = farCount;
    wireStrips.count = farCount;

    fullWood.instanceMatrix.needsUpdate = true;
    fullLeaf.instanceMatrix.needsUpdate = true;
    lightWood.instanceMatrix.needsUpdate = true;
    lightCard.instanceMatrix.needsUpdate = true;
    impostors.instanceMatrix.needsUpdate = true;
    wireStrips.instanceMatrix.needsUpdate = true;

    fullWoodFade.needsUpdate = true;
    fullLeafFade.needsUpdate = true;
    fullWoodCol.needsUpdate = true;
    fullLeafCol.needsUpdate = true;
    lightWoodFade.needsUpdate = true;
    lightCardFade.needsUpdate = true;
    lightWoodCol.needsUpdate = true;
    lightCardCol.needsUpdate = true;
    impFade.needsUpdate = true;
    impLeafCol.needsUpdate = true;
    impBarkCol.needsUpdate = true;

    lastStats = {
      ...lastStats,
      full: fullCount,
      cards: lightCount,
      impostors: farCount,
    };
  };

  const updateLighting = (state: TreeLodLightingState) => {
    shared.uSunDir.value.copy(state.sunDir).normalize();
    shared.uSunColor.value.copy(state.sunColor);
    shared.uHemiSky.value.copy(state.hemiSky);
    shared.uHemiGround.value.copy(state.hemiGround);
    shared.uFogColor.value.copy(state.fogColor);
    shared.uFogDensity.value = state.fogDensity;
  };

  const setWireframe = (enabled: boolean) => {
    barkMat.wireframe = enabled;
    fullLeafMat.wireframe = enabled;
    lightCardMat.wireframe = enabled;
    wireStrips.visible = enabled;
  };

  return {
    group,
    materials,
    geometries,
    hullStats: baked.hullStats,
    update,
    updateLighting,
    setWireframe,
    getStats: () => lastStats,
    dispose: () => {
      treeGeos.whiteTex.dispose();
      treeGeos.sprigTex.dispose();
      baked.atlasDataRT.dispose();
      baked.atlasNormalRT.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
