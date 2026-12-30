import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';
import { buildNormalMapCanvas } from './granitePbrMaps';
import { batchStaticMeshes } from './staticMeshBatcher';
import {
  getActiveBoostPads,
  getTrackMetadata,
  sampleTrackArray,
  sampleTrackAt,
  TRACK_DECK_THICKNESS,
} from './trackMath';

export const GLACIER_TUNNEL_T_START = 0.535;
export const GLACIER_TUNNEL_T_END = 0.665;
export const GLACIER_FINISH_T = 0.04;

export interface GlacierTrackResult {
  group: THREE.Group;
  update: (time: number) => void;
  dispose: () => void;
}

const GLACIER_BOOST_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GLACIER_BOOST_FRAG = `
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 gUv = vec2(floor(vUv.x * 28.0) / 28.0, floor(vUv.y * 44.0) / 44.0);
    float cx = abs(gUv.x - 0.5) * 2.0;
    float edge = smoothstep(0.98, 0.84, cx);
    float endFade = smoothstep(0.0, 0.11, vUv.y) * smoothstep(1.0, 0.89, vUv.y);

    // +cx pushes center peak ahead (+v) so chevrons form forward-pointing '^' arrows
    float scroll = fract(gUv.y * 3.6 - uTime * 3.1 + cx * 0.58);
    float band = smoothstep(0.16, 0.34, scroll) * smoothstep(0.84, 0.60, scroll);
    float trail = smoothstep(0.0, 0.65, scroll) * 0.30;
    float pulse = 0.88 + 0.12 * sin(uTime * 6.8 - vUv.y * 10.5);

    // Linear-space arctic cyan -> glacier white glow for crisp ACES contrast
    vec3 deepIce = vec3(0.012, 0.10, 0.24);
    vec3 cyan = vec3(0.05, 0.72, 1.05);
    vec3 white = vec3(1.25, 1.48, 1.65);
    vec3 col = mix(deepIce, mix(cyan, white, band * 0.72), max(trail, band)) * pulse;

    float rim = smoothstep(0.76, 0.94, cx);
    col = mix(col, vec3(0.75, 1.42, 1.75), rim * 0.82);
    gl_FragColor = vec4(col, edge * endFade * 0.96);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface AsphaltPbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Procedural dark slate winter asphalt with subtle frosted snow shoulders,
 * tire-polished wheel tracks, center dashes, and paired normal/roughness maps.
 */
function createWinterAsphaltPBR(maxAnisotropy: number): AsphaltPbrSet {
  const rand = createSeededRandom(5521);
  const size = 512;

  const albedoC = document.createElement('canvas');
  albedoC.width = size;
  albedoC.height = size;
  const ctx = albedoC.getContext('2d')!;

  const heightC = document.createElement('canvas');
  heightC.width = size;
  heightC.height = size;
  const hctx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = size;
  roughC.height = size;
  const rctx = roughC.getContext('2d')!;

  // Base dark blue-slate asphalt
  ctx.fillStyle = '#2d3948';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#7c7c7c';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#b4b4b4'; // ~0.70 roughness
  rctx.fillRect(0, 0, size, size);

  // Subtle tire-polished wheel tracks along left & right lanes
  const trackCenters = [0.27, 0.36, 0.64, 0.73];
  for (const tc of trackCenters) {
    const cx = tc * size;
    const grad = ctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
    grad.addColorStop(0, 'rgba(18, 24, 34, 0)');
    grad.addColorStop(0.5, 'rgba(16, 22, 32, 0.32)');
    grad.addColorStop(1, 'rgba(18, 24, 34, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 28, 0, 56, size);

    const rGrad = rctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
    rGrad.addColorStop(0, 'rgba(110, 110, 110, 0)');
    rGrad.addColorStop(0.5, 'rgba(95, 95, 95, 0.55)'); // slightly glossier damp slate
    rGrad.addColorStop(1, 'rgba(110, 110, 110, 0)');
    rctx.fillStyle = rGrad;
    rctx.fillRect(cx - 28, 0, 56, size);
  }

  // Fine mineral slate aggregate speckles
  for (let i = 0; i < 6200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 1.9;
    const light = rand() > 0.45;
    ctx.fillStyle = light ? `rgba(128, 152, 178, ${0.06 + rand() * 0.08})` : `rgba(16, 22, 30, ${0.09 + rand() * 0.1})`;
    ctx.fillRect(x, y, r, r);
    const hv = light ? 148 : 98;
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.22)`;
    hctx.fillRect(x, y, r, r);
  }

  // Subtle wind-blown frost streaks drifting across edges
  for (const side of [0, 1]) {
    const base = side === 0 ? 0 : size;
    const dir = side === 0 ? 1 : -1;
    for (let s = 0; s < 55; s++) {
      const y = rand() * size;
      const reach = 24 + rand() * 58;
      const w = 3 + rand() * 11;
      const grad = ctx.createLinearGradient(base, y, base + dir * reach, y);
      grad.addColorStop(0, `rgba(226, 244, 255, ${0.68 + rand() * 0.24})`);
      grad.addColorStop(0.45, `rgba(206, 232, 248, ${0.28 + rand() * 0.22})`);
      grad.addColorStop(1, 'rgba(206, 232, 248, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(side === 0 ? 0 : size - reach, y, reach, w);

      const rg = rctx.createLinearGradient(base, y, base + dir * reach, y);
      rg.addColorStop(0, 'rgba(235, 235, 235, 0.72)');
      rg.addColorStop(1, 'rgba(235, 235, 235, 0)');
      rctx.fillStyle = rg;
      rctx.fillRect(side === 0 ? 0 : size - reach, y, reach, w);
    }
  }

  // Crisp icy-white solid lane edge lines
  const edgeOffset = Math.round(size * 0.068);
  ctx.fillStyle = 'rgba(228, 244, 255, 0.88)';
  ctx.fillRect(edgeOffset, 0, 8, size);
  ctx.fillRect(size - edgeOffset - 8, 0, 8, size);

  // Subtle translucent frost shoulder strip outside edge lines
  const frostL = ctx.createLinearGradient(0, 0, edgeOffset, 0);
  frostL.addColorStop(0, 'rgba(220, 240, 252, 0.78)');
  frostL.addColorStop(1, 'rgba(200, 226, 246, 0.14)');
  ctx.fillStyle = frostL;
  ctx.fillRect(0, 0, edgeOffset, size);

  const frostR = ctx.createLinearGradient(size, 0, size - edgeOffset, 0);
  frostR.addColorStop(0, 'rgba(220, 240, 252, 0.78)');
  frostR.addColorStop(1, 'rgba(200, 226, 246, 0.14)');
  ctx.fillStyle = frostR;
  ctx.fillRect(size - edgeOffset, 0, edgeOffset, size);

  // Crisp dashed center line (two dashes per tile so tiling stays seamless)
  ctx.fillStyle = 'rgba(182, 234, 255, 0.82)';
  ctx.fillRect(size * 0.5 - 4, 28, 8, 128);
  ctx.fillRect(size * 0.5 - 4, 284, 8, 128);

  const normalC = buildNormalMapCanvas(heightC, 1.35);

  const makeTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAnisotropy;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const map = makeTex(albedoC, true);
  const normalMap = makeTex(normalC, false);
  const roughnessMap = makeTex(roughC, false);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates crisp directional chevron warning panel canvas texture for outer curves.
 */
function createIceChevronTexture(side: -1 | 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0d1b2e';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle top/bottom cyan border trim
  ctx.fillStyle = '#4dd8ff';
  ctx.fillRect(0, 0, 256, 7);
  ctx.fillRect(0, 121, 256, 7);

  // Outer corner on right (+1) bends LEFT ('<'), outer corner on left (-1) bends RIGHT ('>')
  const pointDir = side > 0 ? -1 : 1;
  ctx.strokeStyle = '#6fe8ff';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const offset of [-54, 42]) {
    const cx = 128 + offset;
    const tip = cx + pointDir * 30;
    const back = cx - pointDir * 22;
    ctx.beginPath();
    ctx.moveTo(back, 24);
    ctx.lineTo(tip, 64);
    ctx.lineTo(back, 104);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates crisp illuminated "GLACIER PASS" overhead gantry sign texture.
 */
function createGlacierBannerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 224;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 224);
  grad.addColorStop(0, '#0a1829');
  grad.addColorStop(0.5, '#122a44');
  grad.addColorStop(1, '#0b1c30');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 224);

  // Frosted ice top/bottom accent rails
  ctx.fillStyle = '#66dcff';
  ctx.fillRect(0, 0, 1024, 10);
  ctx.fillRect(0, 214, 1024, 10);

  // Subtle geometric ice diamond accents
  ctx.strokeStyle = 'rgba(130, 228, 255, 0.36)';
  ctx.lineWidth = 4;
  for (const x of [92, 932]) {
    ctx.beginPath();
    ctx.moveTo(x, 68);
    ctx.lineTo(x + 36, 112);
    ctx.lineTo(x, 156);
    ctx.lineTo(x - 36, 112);
    ctx.closePath();
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eff9ff';
  ctx.font = '800 84px system-ui, -apple-system, sans-serif';
  ctx.fillText('GLACIER PASS', 512, 102);

  ctx.fillStyle = '#74e0ff';
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('START  ·  FINISH', 512, 174);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates crisp alternating ice-blue & snow-white painted rumble curb texture.
 */
function createIceCurbTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const stripes = 4;
  const h = c.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#eaf6ff' : '#3fb9eb';
    ctx.fillRect(0, i * h, c.width, h);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(120, 175, 210, 0.25)' : 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(0, i * h, c.width, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the complete Glacier Pass racing track:
 * - Dark slate winter asphalt PBR ribbon with frosted shoulders
 * - Glacial concrete under-deck & packed snow outer shoulder berms
 * - Alternating ice-blue/white curbs + sleek guardrails with glowing cyan guide strips
 * - Outer-corner glowing directional chevrons (InstancedMesh)
 * - Sculpted Start/Finish Glacier Gate Arch & checkered starting grid
 * - Translucent North Ice-Crystal Tunnel with structural ribs & entrance portal crystals
 * - Animated arctic boost pads
 */
export function buildGlacierTrack(maxAnisotropy = 4, isMobile = false): GlacierTrackResult {
  const group = new THREE.Group();
  group.name = 'GlacierPassTrack';
  const disposables: Array<{ dispose: () => void }> = [];

  const SEGMENTS = isMobile ? 380 : 540;
  const frames = sampleTrackArray(SEGMENTS);
  const meta = getTrackMetadata('glacier');
  const totalLen = meta.totalLengthMeters;
  const tileLen = 28; // meters per asphalt texture repeat

  const asphalt = createWinterAsphaltPBR(maxAnisotropy);
  const curbTex = createIceCurbTexture();
  curbTex.anisotropy = maxAnisotropy;
  disposables.push(asphalt, curbTex);

  // --- Shared PBR Materials ---
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    normalMap: asphalt.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: asphalt.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });

  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x9ab8d4,
    roughness: 0.84,
    metalness: 0.08,
  });

  const snowBermMat = new THREE.MeshStandardMaterial({
    color: 0xe6f2fc,
    roughness: 0.9,
    metalness: 0.02,
  });

  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.52,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const railBeamMat = new THREE.MeshStandardMaterial({
    color: 0xcbe3f4,
    roughness: 0.34,
    metalness: 0.52,
  });

  const railGlowMat = new THREE.MeshStandardMaterial({
    color: 0x72e2ff,
    emissive: 0x24b4e6,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.15,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x4b5d73,
    roughness: 0.36,
    metalness: 0.72,
  });

  const pylonIceMat = new THREE.MeshStandardMaterial({
    color: 0xaee6ff,
    emissive: 0x1a6890,
    emissiveIntensity: 0.24,
    roughness: 0.22,
    metalness: 0.1,
  });

  const iceCrystalMat = new THREE.MeshPhysicalMaterial({
    color: 0x8ce8ff,
    emissive: 0x1a6b96,
    emissiveIntensity: 0.18,
    roughness: 0.14,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const portalCrystalMat = new THREE.MeshPhysicalMaterial({
    color: 0x9cecff,
    emissive: 0x2180b0,
    emissiveIntensity: 0.22,
    roughness: 0.16,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.78,
  });

  disposables.push(roadMat, deckMat, snowBermMat, curbMat, railBeamMat, railGlowMat, steelMat, pylonIceMat, iceCrystalMat, portalCrystalMat);

  // --- 1. Continuous Road Ribbon, Under-Deck, Snow Berms, Curbs & Guardrail Beams ---
  const roadPos: number[] = [];
  const roadNorm: number[] = [];
  const roadUv: number[] = [];
  const roadIdx: number[] = [];

  const deckPos: number[] = [];
  const deckIdx: number[] = [];

  const bermPos: number[] = [];
  const bermIdx: number[] = [];

  const curbPos: number[] = [];
  const curbNorm: number[] = [];
  const curbUv: number[] = [];
  const curbIdx: number[] = [];

  const railPos: number[] = [];
  const railIdx: number[] = [];

  const glowPos: number[] = [];
  const glowIdx: number[] = [];

  const deckDepth = TRACK_DECK_THICKNESS;
  const curbW = 1.05;
  const railInnerOff = 0.38;
  const railThick = 0.36;
  const railBotY = 0.56;
  const railTopY = 1.18;
  const glowBotY = 0.74;
  const glowTopY = 0.94;
  const bermOut = 2.4;

  const railPosts: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }> = [];
  const _xAxis = new THREE.Vector3();
  const _yAxis = new THREE.Vector3();
  const _zAxis = new THREE.Vector3();
  const _basis = new THREE.Matrix4();

  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const hw = f.width * 0.5;
    const dist = (i / SEGMENTS) * totalLen;
    const vUv = dist / tileLen;
    const curbV = dist / 9.5;

    const p = f.position;
    const b = f.binormal;
    const n = f.normal;

    const lx = p.x - b.x * hw;
    const ly = p.y - b.y * hw;
    const lz = p.z - b.z * hw;
    const rx = p.x + b.x * hw;
    const ry = p.y + b.y * hw;
    const rz = p.z + b.z * hw;

    // Road top
    roadPos.push(lx, ly, lz, rx, ry, rz);
    roadNorm.push(n.x, n.y, n.z, n.x, n.y, n.z);
    roadUv.push(0, vUv, 1, vUv);

    // Tapered glacial concrete under-deck
    const underHw = hw + 0.95;
    const botHw = hw * 0.76;
    deckPos.push(
      p.x - b.x * underHw - n.x * 0.14,
      p.y - b.y * underHw - n.y * 0.14,
      p.z - b.z * underHw - n.z * 0.14,
      p.x + b.x * underHw - n.x * 0.14,
      p.y + b.y * underHw - n.y * 0.14,
      p.z + b.z * underHw - n.z * 0.14,
      p.x - b.x * botHw - n.x * deckDepth,
      p.y - b.y * botHw - n.y * deckDepth,
      p.z - b.z * botHw - n.z * deckDepth,
      p.x + b.x * botHw - n.x * deckDepth,
      p.y + b.y * botHw - n.y * deckDepth,
      p.z + b.z * botHw - n.z * deckDepth
    );

    // Outer packed snow shoulder berms & ice-blue rumble curbs
    for (const side of [-1, 1]) {
      const eIn = hw - curbW;
      const eOut = hw + 0.15;
      curbPos.push(
        p.x + b.x * side * eIn + n.x * 0.035,
        p.y + b.y * side * eIn + n.y * 0.035,
        p.z + b.z * side * eIn + n.z * 0.035,
        p.x + b.x * side * eOut + n.x * 0.075,
        p.y + b.y * side * eOut + n.y * 0.075,
        p.z + b.z * side * eOut + n.z * 0.075
      );
      curbNorm.push(n.x, n.y, n.z, n.x, n.y, n.z);
      curbUv.push(side < 0 ? 0 : 1, curbV, side < 0 ? 1 : 0, curbV);

      const bermIn = hw + 0.05;
      const bermCrest = hw + 1.05;
      const bermEdge = hw + bermOut;
      bermPos.push(
        p.x + b.x * side * bermIn - n.x * 0.08,
        p.y + b.y * side * bermIn - n.y * 0.08,
        p.z + b.z * side * bermIn - n.z * 0.08,
        p.x + b.x * side * bermCrest + n.x * 0.34,
        p.y + b.y * side * bermCrest + n.y * 0.34,
        p.z + b.z * side * bermCrest + n.z * 0.34,
        p.x + b.x * side * bermEdge - n.x * 1.15,
        p.y + b.y * side * bermEdge - n.y * 1.15,
        p.z + b.z * side * bermEdge - n.z * 1.15
      );

      // Guardrail box cross-section (inner bottom, inner top, outer top, outer bottom)
      const rIn = hw + railInnerOff;
      const rOut = rIn + railThick;
      railPos.push(
        p.x + b.x * side * rIn + n.x * railBotY,
        p.y + b.y * side * rIn + n.y * railBotY,
        p.z + b.z * side * rIn + n.z * railBotY,
        p.x + b.x * side * rIn + n.x * railTopY,
        p.y + b.y * side * rIn + n.y * railTopY,
        p.z + b.z * side * rIn + n.z * railTopY,
        p.x + b.x * side * rOut + n.x * railTopY,
        p.y + b.y * side * rOut + n.y * railTopY,
        p.z + b.z * side * rOut + n.z * railTopY,
        p.x + b.x * side * rOut + n.x * railBotY,
        p.y + b.y * side * rOut + n.y * railBotY,
        p.z + b.z * side * rOut + n.z * railBotY
      );

      // Thin inset glowing ice-cyan guide strip on inner face of guardrail
      const gIn = rIn - side * 0.03;
      glowPos.push(
        p.x + b.x * side * gIn + n.x * glowBotY,
        p.y + b.y * side * gIn + n.y * glowBotY,
        p.z + b.z * side * gIn + n.z * glowBotY,
        p.x + b.x * side * gIn + n.x * glowTopY,
        p.y + b.y * side * gIn + n.y * glowTopY,
        p.z + b.z * side * gIn + n.z * glowTopY
      );
    }

    // Record guardrail stanchion post transforms every 3 segments
    if (i < SEGMENTS && i % 3 === 0) {
      _xAxis.set(b.x, b.y, b.z);
      _yAxis.set(n.x, n.y, n.z);
      _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      _basis.makeBasis(_xAxis, _yAxis, _zAxis);
      const q = new THREE.Quaternion().setFromRotationMatrix(_basis);
      for (const side of [-1, 1]) {
        const lat = side * (hw + railInnerOff + railThick * 0.55);
        railPosts.push({
          pos: new THREE.Vector3(
            p.x + b.x * lat + n.x * 0.48,
            p.y + b.y * lat + n.y * 0.48,
            p.z + b.z * lat + n.z * 0.48
          ),
          quat: q,
        });
      }
    }

    if (i < SEGMENTS) {
      const rb = i * 2;
      roadIdx.push(rb, rb + 1, rb + 2, rb + 1, rb + 3, rb + 2);

      const db = i * 4;
      const dn = (i + 1) * 4;
      // Underside (-n), left wall (-b), right wall (+b)
      deckIdx.push(db + 2, dn + 2, db + 3, db + 3, dn + 2, dn + 3);
      deckIdx.push(db, dn, db + 2, db + 2, dn, dn + 2);
      deckIdx.push(db + 1, db + 3, dn + 1, db + 3, dn + 3, dn + 1);

      // Left curb (+n) & right curb (+n)
      const cb = i * 4;
      const cn = (i + 1) * 4;
      curbIdx.push(cb + 1, cb, cn + 1, cb, cn, cn + 1);
      curbIdx.push(cb + 2, cb + 3, cn + 2, cb + 3, cn + 3, cn + 2);

      // Left packed snow berm (+n) & right packed snow berm (+n)
      const bm = i * 6;
      const bn = (i + 1) * 6;
      bermIdx.push(bm + 1, bm, bn + 1, bm, bn, bn + 1);
      bermIdx.push(bm + 2, bm + 1, bn + 2, bm + 1, bn + 1, bn + 2);
      bermIdx.push(bm + 3, bm + 4, bn + 3, bm + 4, bn + 4, bn + 3);
      bermIdx.push(bm + 4, bm + 5, bn + 4, bm + 5, bn + 5, bn + 4);

      // Left & right guardrail beams
      const gb = i * 8;
      const gn = (i + 1) * 8;
      // Left rail (inner +b, top +n, outer -b)
      railIdx.push(gb, gn, gb + 1, gb + 1, gn, gn + 1);
      railIdx.push(gb + 1, gn + 1, gb + 2, gb + 2, gn + 1, gn + 2);
      railIdx.push(gb + 2, gn + 2, gb + 3, gb + 3, gn + 2, gn + 3);
      // Right rail (inner -b, top +n, outer +b)
      railIdx.push(gb + 4, gb + 5, gn + 4, gb + 5, gn + 5, gn + 4);
      railIdx.push(gb + 5, gb + 6, gn + 5, gb + 6, gn + 6, gn + 5);
      railIdx.push(gb + 6, gb + 7, gn + 6, gb + 7, gn + 7, gn + 6);

      // Left glowing strip (+b) & right glowing strip (-b)
      const lw = i * 4;
      const ln = (i + 1) * 4;
      glowIdx.push(lw, ln, lw + 1, lw + 1, ln, ln + 1);
      glowIdx.push(lw + 2, lw + 3, ln + 2, lw + 3, ln + 3, ln + 2);
    }
  }

  const addRibbon = (
    pos: number[],
    idx: number[],
    mat: THREE.Material,
    opts?: { norm?: number[]; uv?: number[]; receiveShadow?: boolean }
  ) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (opts?.norm) geo.setAttribute('normal', new THREE.Float32BufferAttribute(opts.norm, 3));
    if (opts?.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(opts.uv, 2));
    geo.setIndex(idx);
    if (!opts?.norm) geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = Boolean(opts?.receiveShadow);
    group.add(mesh);
    disposables.push(geo);
    return mesh;
  };

  addRibbon(roadPos, roadIdx, roadMat, { norm: roadNorm, uv: roadUv, receiveShadow: true });
  addRibbon(deckPos, deckIdx, deckMat);
  addRibbon(bermPos, bermIdx, snowBermMat, { receiveShadow: true });
  addRibbon(curbPos, curbIdx, curbMat, { norm: curbNorm, uv: curbUv, receiveShadow: true });
  addRibbon(railPos, railIdx, railBeamMat);
  addRibbon(glowPos, glowIdx, railGlowMat);

  // Guardrail stanchion posts (single instanced draw call)
  const postGeo = new THREE.BoxGeometry(0.28, 1.38, 0.34);
  const postInst = new THREE.InstancedMesh(postGeo, steelMat, railPosts.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < railPosts.length; i++) {
    dummy.position.copy(railPosts[i].pos);
    dummy.quaternion.copy(railPosts[i].quat);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(i, dummy.matrix);
  }
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  group.add(postInst);
  disposables.push(postGeo);

  // --- 2. Outer-Curve Glowing Directional Chevrons ---
  const chevLeftTex = createIceChevronTexture(-1);
  const chevRightTex = createIceChevronTexture(1);
  const chevLeftMat = new THREE.MeshStandardMaterial({
    map: chevLeftTex,
    emissive: 0x3ec8f2,
    emissiveMap: chevLeftTex,
    emissiveIntensity: 0.72,
    roughness: 0.35,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const chevRightMat = new THREE.MeshStandardMaterial({
    map: chevRightTex,
    emissive: 0x3ec8f2,
    emissiveMap: chevRightTex,
    emissiveIntensity: 0.72,
    roughness: 0.35,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  disposables.push(chevLeftTex, chevRightTex, chevLeftMat, chevRightMat);

  const chevPlacementsLeft: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }> = [];
  const chevPlacementsRight: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }> = [];
  const chevPosts: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }> = [];

  for (let i = 0; i < SEGMENTS; i += 6) {
    const f = frames[i];
    if (Math.abs(f.curvature) < 0.0085) continue;
    // Place chevrons along the OUTSIDE edge of the curve facing approaching traffic
    const side: -1 | 1 = f.curvature > 0 ? -1 : 1;
    const hw = f.width * 0.5;
    const lat = side * (hw + 1.45);
    const signPos = new THREE.Vector3(
      f.position.x + f.binormal.x * lat + f.normal.x * 2.55,
      f.position.y + f.binormal.y * lat + f.normal.y * 2.55,
      f.position.z + f.binormal.z * lat + f.normal.z * 2.55
    );
    _xAxis.set(f.binormal.x, f.binormal.y, f.binormal.z);
    _yAxis.set(f.normal.x, f.normal.y, f.normal.z);
    _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    _basis.makeBasis(_xAxis, _yAxis, _zAxis);
    const q = new THREE.Quaternion().setFromRotationMatrix(_basis);
    if (side < 0) chevPlacementsLeft.push({ pos: signPos, quat: q });
    else chevPlacementsRight.push({ pos: signPos, quat: q });

    chevPosts.push({
      pos: new THREE.Vector3(
        f.position.x + f.binormal.x * lat + f.normal.x * 1.15,
        f.position.y + f.binormal.y * lat + f.normal.y * 1.15,
        f.position.z + f.binormal.z * lat + f.normal.z * 1.15
      ),
      quat: q,
    });
  }

  const chevGeo = new THREE.PlaneGeometry(3.4, 1.7);
  const chevPostGeo = new THREE.CylinderGeometry(0.11, 0.14, 2.35, 6);
  disposables.push(chevGeo, chevPostGeo);

  const addChevInst = (list: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion }>, mat: THREE.Material) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(chevGeo, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      dummy.position.copy(list[i].pos);
      dummy.quaternion.copy(list[i].quat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  };
  addChevInst(chevPlacementsLeft, chevLeftMat);
  addChevInst(chevPlacementsRight, chevRightMat);

  if (chevPosts.length > 0) {
    const cPostInst = new THREE.InstancedMesh(chevPostGeo, steelMat, chevPosts.length);
    for (let i = 0; i < chevPosts.length; i++) {
      dummy.position.copy(chevPosts[i].pos);
      dummy.quaternion.copy(chevPosts[i].quat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cPostInst.setMatrixAt(i, dummy.matrix);
    }
    cPostInst.instanceMatrix.needsUpdate = true;
    cPostInst.computeBoundingSphere();
    group.add(cPostInst);
  }

  // --- 3. Start / Finish Checkered Line & Glacier Gate Arch ---
  const sf = sampleTrackAt(GLACIER_FINISH_T);
  _xAxis.set(sf.binormal.x, sf.binormal.y, sf.binormal.z);
  _yAxis.set(sf.normal.x, sf.normal.y, sf.normal.z);
  _zAxis.set(-sf.tangent.x, -sf.tangent.y, -sf.tangent.z);
  _basis.makeBasis(_xAxis, _yAxis, _zAxis);

  const gateGroup = new THREE.Group();
  gateGroup.name = 'GlacierStartGate';
  gateGroup.position.set(sf.position.x, sf.position.y, sf.position.z);
  gateGroup.quaternion.setFromRotationMatrix(_basis);

  // Checkered start/finish stripe on road
  const checkerC = document.createElement('canvas');
  checkerC.width = 512;
  checkerC.height = 96;
  const chCtx = checkerC.getContext('2d')!;
  const cols = 16;
  const rows = 3;
  const cw = checkerC.width / cols;
  const ch = checkerC.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      chCtx.fillStyle = (r + c) % 2 === 0 ? '#f4fbff' : '#0f1c2b';
      chCtx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const checkerTex = new THREE.CanvasTexture(checkerC);
  checkerTex.colorSpace = THREE.SRGBColorSpace;
  checkerTex.anisotropy = maxAnisotropy;
  const checkerGeo = new THREE.PlaneGeometry(sf.width * 0.88, 3.6);
  const checkerMat = new THREE.MeshStandardMaterial({
    map: checkerTex,
    roughness: 0.62,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const checkerMesh = new THREE.Mesh(checkerGeo, checkerMat);
  checkerMesh.rotation.x = -Math.PI * 0.5;
  checkerMesh.position.y = 0.04;
  checkerMesh.receiveShadow = true;
  gateGroup.add(checkerMesh);
  disposables.push(checkerTex, checkerGeo, checkerMat);

  // Twin sculpted glacier gate buttress towers + ice-crystal shoulder fins
  const spanHalf = sf.width * 0.5 + 1.8;
  const plinthGeo = new THREE.BoxGeometry(3.8, 2.2, 5.2);
  const towerGeo = new THREE.BoxGeometry(2.1, 13.5, 2.8);
  const finGeo = new THREE.ConeGeometry(1.5, 8.8, 5);
  const capGeo = new THREE.BoxGeometry(3.2, 1.4, 3.8);
  const archSpan = spanHalf * 2 + 1.6;
  const beamGeo = new THREE.BoxGeometry(archSpan, 1.6, 2.6);
  const upperArchGeo = new THREE.TorusGeometry(spanHalf * 1.02, 0.58, 8, 28, Math.PI);
  const signGeo = new THREE.BoxGeometry(archSpan * 0.68, 3.2, 0.55);
  const bannerTex = createGlacierBannerTexture();
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissive: 0x3ec8ff,
    emissiveMap: bannerTex,
    emissiveIntensity: 0.36,
    roughness: 0.3,
    metalness: 0.2,
  });
  disposables.push(plinthGeo, towerGeo, finGeo, capGeo, beamGeo, upperArchGeo, signGeo, bannerTex, bannerMat);

  for (const side of [-1, 1]) {
    const plinth = new THREE.Mesh(plinthGeo, snowBermMat);
    plinth.position.set(side * spanHalf, 0.9, 0);
    const tower = new THREE.Mesh(towerGeo, steelMat);
    tower.position.set(side * spanHalf, 7.6, 0);
    tower.rotation.z = side * 0.08;
    const iceInlay = new THREE.Mesh(new THREE.BoxGeometry(0.65, 11.4, 3.0), pylonIceMat);
    iceInlay.position.set(side * (spanHalf - side * 0.55), 7.6, 0);
    iceInlay.rotation.z = side * 0.08;
    const cap = new THREE.Mesh(capGeo, railBeamMat);
    cap.position.set(side * (spanHalf - side * 0.48), 14.3, 0);
    // Dramatic flared glacial crystal wing fins rising outward from each tower
    const finA = new THREE.Mesh(finGeo, portalCrystalMat);
    finA.position.set(side * (spanHalf + 2.1), 10.6, 0);
    finA.rotation.z = -side * 0.46;
    const finB = new THREE.Mesh(finGeo, portalCrystalMat);
    finB.position.set(side * (spanHalf + 1.4), 6.2, -1.2);
    finB.scale.set(0.75, 0.72, 0.75);
    finB.rotation.set(-0.22, 0.3, -side * 0.62);
    gateGroup.add(plinth, tower, iceInlay, cap, finA, finB);
    disposables.push(iceInlay.geometry);
  }

  const crossBeam = new THREE.Mesh(beamGeo, steelMat);
  crossBeam.position.set(0, 14.2, 0);
  const archRib = new THREE.Mesh(upperArchGeo, pylonIceMat);
  archRib.position.set(0, 13.8, 0);
  archRib.scale.set(1, 0.28, 1.35);
  const signMesh = new THREE.Mesh(signGeo, bannerMat);
  signMesh.position.set(0, 12.1, 0);
  gateGroup.add(crossBeam, archRib, signMesh);

  // Subtle glowing ice-cyan gantry light strip across underside of start bridge
  const lightBarGeo = new THREE.BoxGeometry(archSpan * 0.86, 0.24, 0.42);
  const lightBar = new THREE.Mesh(lightBarGeo, railGlowMat);
  lightBar.position.set(0, 13.3, 0);
  gateGroup.add(lightBar);
  disposables.push(lightBarGeo);

  // Rotating crystalline zenith diamond perched cleanly at top of Glacier Gate arch
  const gateCrystalGeo = new THREE.OctahedronGeometry(1.75, 0);
  const gateCrystal = new THREE.Mesh(gateCrystalGeo, pylonIceMat);
  gateCrystal.position.set(0, 18.2, 0);
  gateCrystal.scale.set(0.85, 1.35, 0.85);
  gateGroup.add(gateCrystal);
  disposables.push(gateCrystalGeo);

  group.add(gateGroup);

  // --- 4. Translucent Ice-Crystal Tunnel along the High North Crystal Bend ---
  const tStartIdx = Math.floor(GLACIER_TUNNEL_T_START * SEGMENTS);
  const tEndIdx = Math.floor(GLACIER_TUNNEL_T_END * SEGMENTS);
  const archRadialSegs = 10;

  const glassPos: number[] = [];
  const glassIdx: number[] = [];
  const tunnelStripPos: number[] = [];
  const tunnelStripIdx: number[] = [];

  const tunnelHeight = 11.2;
  const tunnelSampleStep = 2;
  let ringCount = 0;

  for (let i = tStartIdx; i <= tEndIdx; i += tunnelSampleStep) {
    const f = frames[i % SEGMENTS];
    const hw = f.width * 0.5 + 0.9;
    const p = f.position;
    const b = f.binormal;
    const n = f.normal;

    for (let k = 0; k <= archRadialSegs; k++) {
      const ang = (k / archRadialSegs) * Math.PI; // 0 = right, PI = left
      const lat = Math.cos(ang) * hw;
      // Slightly gothic pointed glacial arch profile
      const h = Math.sin(ang) * tunnelHeight + Math.pow(Math.sin(ang), 3.0) * 1.6;
      glassPos.push(
        p.x + b.x * lat + n.x * h,
        p.y + b.y * lat + n.y * h,
        p.z + b.z * lat + n.z * h
      );
    }

    // Subtle interior cyan LED speed-lines along mid-lower tunnel shoulders
    for (const side of [-1, 1]) {
      const lat = side * (hw - 0.55);
      tunnelStripPos.push(
        p.x + b.x * lat + n.x * 3.1,
        p.y + b.y * lat + n.y * 3.1,
        p.z + b.z * lat + n.z * 3.1,
        p.x + b.x * lat + n.x * 3.45,
        p.y + b.y * lat + n.y * 3.45,
        p.z + b.z * lat + n.z * 3.45
      );
    }

    if (ringCount > 0) {
      const stride = archRadialSegs + 1;
      const r0 = (ringCount - 1) * stride;
      const r1 = ringCount * stride;
      for (let k = 0; k < archRadialSegs; k++) {
        glassIdx.push(r0 + k, r0 + k + 1, r1 + k, r0 + k + 1, r1 + k + 1, r1 + k);
      }

      const sb = (ringCount - 1) * 4;
      const sn = ringCount * 4;
      tunnelStripIdx.push(sb, sb + 1, sn, sb + 1, sn + 1, sn);
      tunnelStripIdx.push(sb + 2, sn + 2, sb + 3, sb + 3, sn + 2, sn + 3);
    }

    // Structural glacial steel arch ribs spaced cleanly along tunnel
    if (ringCount % 2 === 0) {
      const ribGeo = new THREE.TorusGeometry(1, 0.042, 6, 18, Math.PI);
      const ribMesh = new THREE.Mesh(ribGeo, steelMat);
      _xAxis.set(b.x, b.y, b.z);
      _yAxis.set(n.x, n.y, n.z);
      _zAxis.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      _basis.makeBasis(_xAxis, _yAxis, _zAxis);
      ribMesh.position.set(p.x, p.y, p.z);
      ribMesh.quaternion.setFromRotationMatrix(_basis);
      ribMesh.scale.set(hw + 0.15, tunnelHeight + 0.75, 11.5);
      group.add(ribMesh);
      disposables.push(ribGeo);
    }

    ringCount++;
  }

  const glassGeo = new THREE.BufferGeometry();
  glassGeo.setAttribute('position', new THREE.Float32BufferAttribute(glassPos, 3));
  glassGeo.setIndex(glassIdx);
  glassGeo.computeVertexNormals();
  const glassMesh = new THREE.Mesh(glassGeo, iceCrystalMat);
  glassMesh.renderOrder = 4;
  group.add(glassMesh);
  disposables.push(glassGeo);

  const stripGeo = new THREE.BufferGeometry();
  stripGeo.setAttribute('position', new THREE.Float32BufferAttribute(tunnelStripPos, 3));
  stripGeo.setIndex(tunnelStripIdx);
  stripGeo.computeVertexNormals();
  group.add(new THREE.Mesh(stripGeo, railGlowMat));
  disposables.push(stripGeo);

  // Dramatic flaring ice-crystal portal shards framing both tunnel entrances
  const portalShardGeo = new THREE.ConeGeometry(1.9, 11.5, 5);
  disposables.push(portalShardGeo);
  for (const idx of [tStartIdx, tEndIdx]) {
    const pf = frames[idx % SEGMENTS];
    const hw = pf.width * 0.5 + 1.8;
    _xAxis.set(pf.binormal.x, pf.binormal.y, pf.binormal.z);
    _yAxis.set(pf.normal.x, pf.normal.y, pf.normal.z);
    _zAxis.set(-pf.tangent.x, -pf.tangent.y, -pf.tangent.z);
    _basis.makeBasis(_xAxis, _yAxis, _zAxis);
    const portalGrp = new THREE.Group();
    portalGrp.position.set(pf.position.x, pf.position.y, pf.position.z);
    portalGrp.quaternion.setFromRotationMatrix(_basis);

    for (const side of [-1, 1]) {
      const s1 = new THREE.Mesh(portalShardGeo, portalCrystalMat);
      s1.position.set(side * (hw + 0.8), 6.2, 0);
      s1.rotation.z = -side * 0.34;
      const s2 = new THREE.Mesh(portalShardGeo, portalCrystalMat);
      s2.position.set(side * (hw - 2.6), 12.6, 0);
      s2.scale.set(0.75, 0.72, 0.75);
      s2.rotation.z = -side * 0.88;
      portalGrp.add(s1, s2);
    }
    group.add(portalGrp);
  }

  // --- 5. Animated Arctic Boost Pads ---
  const boostUniforms = { uTime: { value: 0 } };
  const boostMat = new THREE.ShaderMaterial({
    vertexShader: GLACIER_BOOST_VERT,
    fragmentShader: GLACIER_BOOST_FRAG,
    uniforms: boostUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    side: THREE.DoubleSide,
  });
  disposables.push(boostMat);

  for (const pad of getActiveBoostPads()) {
    const pf = sampleTrackAt(pad.t);
    const padGeo = new THREE.PlaneGeometry(pad.widthMeters, pad.lengthMeters);
    const padMesh = new THREE.Mesh(padGeo, boostMat);
    _xAxis.set(pf.binormal.x, pf.binormal.y, pf.binormal.z);
    _yAxis.set(pf.normal.x, pf.normal.y, pf.normal.z);
    _zAxis.set(-pf.tangent.x, -pf.tangent.y, -pf.tangent.z);
    _basis.makeBasis(_xAxis, _yAxis, _zAxis);
    padMesh.position.set(
      pf.position.x + pf.binormal.x * pad.lateralCenter + pf.normal.x * 0.11,
      pf.position.y + pf.binormal.y * pad.lateralCenter + pf.normal.y * 0.11,
      pf.position.z + pf.binormal.z * pad.lateralCenter + pf.normal.z * 0.11
    );
    padMesh.quaternion.setFromRotationMatrix(_basis);
    padMesh.rotateX(-Math.PI * 0.5);
    group.add(padMesh);
    disposables.push(padGeo);
  }

  // Batch static solid geometry while keeping translucent ice tunnel & animated gate crystal unbatched
  batchStaticMeshes(group, {
    namePrefix: 'GlacierTrackBatch',
    disposables,
    exclude: [glassMesh, gateCrystal],
  });

  const crystalBaseY = gateCrystal.position.y;

  return {
    group,
    update: (time: number) => {
      boostUniforms.uTime.value = time;
      gateCrystal.rotation.y = time * 1.15;
      gateCrystal.position.y = crystalBaseY + Math.sin(time * 2.0) * 0.36;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
