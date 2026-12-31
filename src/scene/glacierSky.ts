import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export const GLACIER_FOG_COLOR = '#8ebfdc';
export const GLACIER_FOG_DENSITY = 0.00024;

export interface GlacierSkyRig {
  group: THREE.Group;
  fog: THREE.FogExp2;
  backgroundColor: THREE.Color;
  environment: THREE.Texture | null;
  update: (time: number) => void;
  dispose: () => void;
}

const GLACIER_SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GLACIER_SKY_FRAG = `
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBelowColor;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(13.7, 29.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = dir.y;

    vec3 col;
    if (y >= 0.0) {
      float tLow = smoothstep(0.0, 0.24, y);
      float tHigh = smoothstep(0.18, 0.80, y);
      col = mix(uHorizonColor, uMidSkyColor, tLow);
      col = mix(col, uZenithColor, tHigh);
    } else {
      col = mix(uHorizonColor, uBelowColor, smoothstep(0.0, -0.34, y));
    }

    // Crisp icy solar scattering, clean solar disc & subtle 22-deg ice-crystal sun-dog halo
    vec3 sunD = normalize(uSunDir);
    float sunDot = max(0.0, dot(dir, sunD));
    float horizonBand = exp(-abs(y) * 10.5);
    col += mix(vec3(0.16, 0.28, 0.40), vec3(0.32, 0.40, 0.46), pow(sunDot, 2.0)) * horizonBand * 0.42;
    col += vec3(0.84, 0.94, 1.0) * pow(sunDot, 8.0) * 0.26;
    col += vec3(1.0, 0.97, 0.90) * pow(sunDot, 42.0) * 0.65;
    col += vec3(1.55, 1.56, 1.48) * smoothstep(0.9972, 0.9991, sunDot) * 1.5;

    // Subtle 22-degree ice halo ring around the high alpine sun
    float haloDist = abs(sunDot - 0.927); // cos(22 deg) ≈ 0.927
    float iceHalo = exp(-haloDist * haloDist * 2600.0) * smoothstep(0.02, 0.16, y);
    col += vec3(0.76, 0.90, 1.0) * iceHalo * 0.12;

    // Subtle daylight-tuned arctic aurora ribbons shimmering high above the northern peaks (-Z)
    if (y > 0.08 && y < 0.72) {
      float northMask = smoothstep(0.12, -0.62, dir.z);
      float elevMask = smoothstep(0.08, 0.22, y) * (1.0 - smoothstep(0.46, 0.72, y));
      if (northMask > 0.001 && elevMask > 0.001) {
        float waveA = sin(dir.x * 5.2 + uTime * 0.085 + dir.y * 2.1);
        float waveB = sin(dir.x * 11.4 - uTime * 0.055 + 1.8);
        float curtainCoord = dir.x * 2.4 + waveA * 0.36 + waveB * 0.14;
        float ribbonA = exp(-pow((y - (0.28 + waveA * 0.055 + waveB * 0.02)), 2.0) * 145.0);
        float ribbonB = exp(-pow((y - (0.37 - waveB * 0.048)), 2.0) * 190.0);
        float streak = 0.55 + 0.45 * noise(vec2(curtainCoord * 3.8, uTime * 0.04));
        vec3 auroraTeal = vec3(0.16, 0.92, 0.78);
        vec3 auroraViolet = vec3(0.38, 0.54, 0.98);
        vec3 aurora = (auroraTeal * ribbonA + auroraViolet * ribbonB * 0.75) * streak;
        col += aurora * northMask * elevMask * 0.22;
      }
    }

    // Windswept high-altitude cirrus ice clouds
    if (y > 0.03) {
      vec2 uv = dir.xz / (y + 0.24) * 1.48;
      float stretch = fbm(vec2(uv.x * 1.65 + uTime * 0.005, uv.y * 0.78 - uTime * 0.002));
      float puff = smoothstep(0.49, 0.80, stretch) * smoothstep(0.03, 0.18, y) * (1.0 - smoothstep(0.58, 0.92, y));
      vec3 shadowCol = vec3(0.66, 0.79, 0.94);
      vec3 litCol = vec3(1.08, 1.11, 1.14);
      vec3 cloudCol = mix(shadowCol, litCol, smoothstep(0.50, 0.84, stretch + sunDot * 0.20));
      col = mix(col, cloudCol, puff * 0.58);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface SnowRidgeOptions {
  radius: number;
  radialWidth: number;
  baseY: number;
  minHeight: number;
  maxHeight: number;
  angularSegs: number;
  seed: number;
  baseColor: number;
  rockColor: number;
  snowShadowColor: number;
  snowColor: number;
  snowLine: number;
  roughness: number;
  northDipStrength?: number;
}

/**
 * Seamless 360° snow-capped alpine mountain ring with smooth shaded ridgelines
 * and inward-facing faces framing the Glacier Pass basin.
 */
function buildSnowPeakRing(opts: SnowRidgeOptions): THREE.Mesh {
  const rand = createSeededRandom(opts.seed);
  const segs = opts.angularSegs;
  const rows = 3;
  const stride = segs + 1;

  const ridgeHeights: number[] = [];
  const ridgeRadii: number[] = [];
  const midOffsets: number[] = [];

  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;

  for (let i = 0; i <= segs; i++) {
    const a = ((i % segs) / segs) * Math.PI * 2;
    const ridgedA = 1.0 - Math.abs(Math.sin(a * 5 + p1));
    const ridgedB = 1.0 - Math.abs(Math.sin(a * 11 + p2));
    const ridgedC = 1.0 - Math.abs(Math.cos(a * 19 + p3));
    const swell = 0.5 + 0.5 * Math.sin(a * 3 + p4);
    const normH = Math.max(
      0.08,
      Math.min(1.0, Math.pow(ridgedA, 1.5) * 0.36 + Math.pow(ridgedB, 1.8) * 0.30 + Math.pow(ridgedC, 1.9) * 0.18 + swell * 0.16)
    );
    // Subtle saddle dip due north (-Z) so the hero twin alpine spire commands the skyline
    const northAlign = Math.max(0, -Math.sin(a));
    const dip = 1.0 - Math.pow(northAlign, 6.0) * (opts.northDipStrength ?? 0);
    const h = (opts.minHeight + normH * (opts.maxHeight - opts.minHeight)) * dip;
    ridgeHeights.push(h);
    ridgeRadii.push(opts.radius + Math.sin(a * 6 + p2) * opts.radialWidth * 0.25 + (i === segs ? 0 : (rand() - 0.5) * 48));
    midOffsets.push(i === segs ? 0 : (rand() - 0.5) * 34);
  }
  ridgeHeights[segs] = ridgeHeights[0];
  ridgeRadii[segs] = ridgeRadii[0];
  midOffsets[segs] = midOffsets[0];

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const cBase = new THREE.Color(opts.baseColor);
  const cRock = new THREE.Color(opts.rockColor);
  const cSnowShadow = new THREE.Color(opts.snowShadowColor);
  const cSnow = new THREE.Color(opts.snowColor);
  const tmpC = new THREE.Color();

  for (let r = 0; r <= rows; r++) {
    for (let i = 0; i <= segs; i++) {
      const a = ((i % segs) / segs) * Math.PI * 2;
      const peakH = ridgeHeights[i];
      const crestR = ridgeRadii[i];

      let rad = crestR;
      let y = opts.baseY;
      if (r === 0) {
        rad = crestR - opts.radialWidth * 0.66;
        y = opts.baseY;
      } else if (r === 1) {
        rad = crestR - opts.radialWidth * 0.26 + midOffsets[i];
        y = opts.baseY + peakH * (0.46 + Math.sin(a * 11 + p3) * 0.08);
      } else if (r === 2) {
        rad = crestR;
        y = opts.baseY + peakH;
      } else {
        rad = crestR + opts.radialWidth * 0.58;
        y = opts.baseY - 60;
      }

      positions.push(Math.cos(a) * rad, y, Math.sin(a) * rad);

      const hFrac = Math.max(0, Math.min(1, (y - opts.baseY) / opts.maxHeight));
      if (r === 0) {
        tmpC.copy(cBase);
      } else if (hFrac < opts.snowLine * 0.65) {
        tmpC.copy(cBase).lerp(cRock, hFrac / Math.max(0.08, opts.snowLine * 0.65));
      } else if (hFrac < opts.snowLine) {
        tmpC.copy(cRock).lerp(cSnowShadow, (hFrac - opts.snowLine * 0.65) / Math.max(0.08, opts.snowLine * 0.35));
      } else {
        const snowT = Math.min(1, (hFrac - opts.snowLine) / 0.22);
        tmpC.copy(cSnowShadow).lerp(cSnow, snowT);
      }
      colors.push(tmpC.r, tmpC.g, tmpC.b);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < segs; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness,
    metalness: 0.04,
    flatShading: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * Towering sculpted twin glacial alpine horn landmark rising far beyond the north ridge (-Z).
 */
function buildGlacierCrownSpire(): { group: THREE.Group; disposables: Array<{ dispose: () => void }> } {
  const group = new THREE.Group();
  group.name = 'GlacierCrownSpire';
  const disposables: Array<{ dispose: () => void }> = [];

  const makePeak = (
    radius: number,
    height: number,
    radialSegs: number,
    seed: number,
    posX: number,
    posY: number,
    posZ: number,
    rotY: number
  ) => {
    const rand = createSeededRandom(seed);
    const geo = new THREE.ConeGeometry(radius, height, radialSegs, 5);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);

    const cBase = new THREE.Color(0x526e8e);
    const cSlate = new THREE.Color(0x6c88a8);
    const cIce = new THREE.Color(0xbce3f7);
    const cSnow = new THREE.Color(0xf6fbff);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      const y = pos.getY(i);
      let z = pos.getZ(i);
      const hNorm = Math.max(0, Math.min(1, (y + height * 0.5) / height));
      const ang = Math.atan2(z, x);

      // Sharp glacial arête flutes curving gracefully upward into a dramatic alpine horn
      const flute = Math.sin(ang * 4.0 + hNorm * 1.4 + seed) * 0.14 + Math.cos(ang * 7.0 - hNorm * 0.8) * 0.08;
      const skirtFlare = Math.pow(1.0 - hNorm, 1.45) * 0.38;
      const scale = 1.0 + flute * (1.0 - hNorm * 0.45) + skirtFlare + (hNorm < 0.96 ? (rand() - 0.5) * 0.035 : 0);
      x *= scale;
      z *= scale;
      // Gentle dramatic lean along +X for iconic silhouette
      x += Math.pow(hNorm, 1.9) * radius * 0.24;
      pos.setXYZ(i, x, y, z);

      if (hNorm < 0.28) {
        tmp.copy(cBase).lerp(cSlate, hNorm / 0.28);
      } else if (hNorm < 0.52) {
        const ridgeIce = Math.max(0, flute * 2.6);
        tmp.copy(cSlate).lerp(cIce, Math.min(1, (hNorm - 0.28) / 0.24 + ridgeIce * 0.35));
      } else {
        tmp.copy(cIce).lerp(cSnow, Math.min(1, (hNorm - 0.52) / 0.26));
      }
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.06,
      flatShading: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(posX, posY, posZ);
    mesh.rotation.y = rotY;
    group.add(mesh);
    disposables.push(geo, mat);
  };

  // Hero central glacial horn + flanking shoulder peaks positioned due north across the frozen basin
  makePeak(440, 920, 14, 17, 25, 360, -1780, 0.35);
  makePeak(340, 680, 12, 41, -330, 240, -1840, -0.82);
  makePeak(310, 610, 12, 73, 390, 210, -1760, 1.15);

  return { group, disposables };
}

/**
 * Lightweight sunlit arctic cloud clusters drifting high above the peaks.
 */
function buildArcticCloudBanks(isMobile: boolean, seed: number): {
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
} {
  const rand = createSeededRandom(seed);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const baseGeo = new THREE.IcosahedronGeometry(1, 1);
  const pos = baseGeo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color('#ffffff');
  const cMid = new THREE.Color('#eef7ff');
  const cUnder = new THREE.Color('#b6d2ec');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < -0.14) {
      pos.setY(i, -0.14 + (y + 0.14) * 0.38);
    }
    const ny = Math.max(0, Math.min(1, (pos.getY(i) + 0.5) / 1.5));
    if (ny < 0.45) {
      tmp.copy(cUnder).lerp(cMid, ny / 0.45);
    } else {
      tmp.copy(cMid).lerp(cTop, (ny - 0.45) / 0.55);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  baseGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  baseGeo.computeVertexNormals();

  const cloudMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: new THREE.Color('#d9eeff'),
    emissiveIntensity: 0.28,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: false,
    fog: false,
  });

  const clusterCount = isMobile ? 14 : 22;
  const totalPuffs = clusterCount * 4;
  const puffInst = new THREE.InstancedMesh(baseGeo, cloudMat, totalPuffs);
  const dummy = new THREE.Object3D();
  let idx = 0;

  for (let i = 0; i < clusterCount; i++) {
    const angle = (i / clusterCount) * Math.PI * 2 + (rand() - 0.5) * 0.24;
    const dist = 860 + rand() * 880;
    const baseY = 270 + rand() * 230;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const yaw = angle + Math.PI * 0.5 + (rand() - 0.5) * 0.5;
    const clusterScale = 0.85 + rand() * 0.55;

    for (let p = 0; p < 4; p++) {
      const along = (p - 1.5) * 42 * clusterScale;
      const side = (rand() - 0.5) * 20 * clusterScale;
      const ox = Math.cos(yaw) * along - Math.sin(yaw) * side;
      const oz = Math.sin(yaw) * along + Math.cos(yaw) * side;
      const archLift = p === 1 || p === 2 ? 12 * clusterScale : 0;
      const s = (p === 1 || p === 2 ? 36 + rand() * 22 : 24 + rand() * 16) * clusterScale;

      dummy.position.set(cx + ox, baseY + archLift + (rand() - 0.5) * 8, cz + oz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s * 1.62, s * 0.54, s * 1.02);
      dummy.updateMatrix();
      puffInst.setMatrixAt(idx++, dummy.matrix);
    }
  }
  puffInst.instanceMatrix.needsUpdate = true;
  puffInst.computeBoundingSphere();
  group.add(puffInst);
  disposables.push(baseGeo, cloudMat);

  return { group, disposables };
}

export function createGlacierSky(renderer?: THREE.WebGLRenderer, isMobile = false): GlacierSkyRig {
  const group = new THREE.Group();
  group.name = 'GlacierPassSky';

  const disposables: Array<{ dispose: () => void }> = [];
  const sunDir = new THREE.Vector3(0.48, 0.50, -0.72).normalize();

  const skyGeo = new THREE.SphereGeometry(5400, 36, 22);
  const skyUniforms = {
    uSunDir: { value: sunDir },
    uZenithColor: { value: new THREE.Color('#1452a8') },
    uMidSkyColor: { value: new THREE.Color('#4ea6ea') },
    uHorizonColor: { value: new THREE.Color('#b7ddf3') },
    uBelowColor: { value: new THREE.Color('#5f82a4') },
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: GLACIER_SKY_VERT,
    fragmentShader: GLACIER_SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // Two concentric seamless snow-capped mountain rings framing the glacier basin
  const innerRing = buildSnowPeakRing({
    radius: 1380,
    radialWidth: 420,
    baseY: -78,
    minHeight: 195,
    maxHeight: 460,
    angularSegs: isMobile ? 64 : 96,
    seed: 9103,
    baseColor: 0x567594,
    rockColor: 0x6f8ca8,
    snowShadowColor: 0xc2dff2,
    snowColor: 0xf4fbff,
    snowLine: 0.48,
    roughness: 0.88,
    northDipStrength: 0.28,
  });
  const outerRing = buildSnowPeakRing({
    radius: 2150,
    radialWidth: 560,
    baseY: -105,
    minHeight: 330,
    maxHeight: 740,
    angularSegs: isMobile ? 72 : 108,
    seed: 4481,
    baseColor: 0x86aecf,
    rockColor: 0x98bdd9,
    snowShadowColor: 0xd4eaf7,
    snowColor: 0xf9fdff,
    snowLine: 0.42,
    roughness: 0.92,
    northDipStrength: 0.18,
  });
  group.add(innerRing, outerRing);
  disposables.push(innerRing.geometry, innerRing.material as THREE.Material, outerRing.geometry, outerRing.material as THREE.Material);

  // Distant hero glacial twin alpine spire landmark due north
  const crown = buildGlacierCrownSpire();
  group.add(crown.group);
  disposables.push(...crown.disposables);

  // High-altitude sunlit arctic clouds
  const clouds = buildArcticCloudBanks(isMobile, 3191);
  group.add(clouds.group);
  disposables.push(...clouds.disposables);

  // Bake crisp icy daylight PMREM environment from the sky dome for realistic car & glass reflections
  let environment: THREE.Texture | null = null;
  if (renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envDome = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 10), skyMat);
      envScene.add(envDome);
      environment = pmrem.fromScene(envScene, 0.04).texture;
      envDome.geometry.dispose();
      pmrem.dispose();
    } catch {
      environment = null;
    }
  }

  const backgroundColor = new THREE.Color('#7eb6d8');
  const fog = new THREE.FogExp2(GLACIER_FOG_COLOR, GLACIER_FOG_DENSITY);

  return {
    group,
    fog,
    backgroundColor,
    environment,
    update: (time: number) => {
      skyUniforms.uTime.value = time;
      clouds.group.rotation.y = time * 0.0032;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      environment?.dispose();
    },
  };
}
