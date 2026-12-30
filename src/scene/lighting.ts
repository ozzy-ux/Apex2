import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type LightingMood = 'golden' | 'overcast' | 'dusk';

interface MoodConfig {
  elevationDeg: number;
  azimuthDeg: number;
  skyZenith: number;
  skyMid: number;
  skyHorizon: number;
  sunDiscColor: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  environmentIntensity: number;
  rimColor: number;
  rimIntensity: number;
  cloudTop: number;
  cloudBottom: number;
  cloudBrightness: number;
  cloudOpacity: number;
}

const MOOD_CONFIGS: Record<LightingMood, MoodConfig> = {
  // Crisp *The Witness* Mediterranean sunlight: rich cerulean zenith, turquoise horizon, warm gold sun, cool blue shadows
  golden: {
    elevationDeg: 32,
    azimuthDeg: -124,
    skyZenith: 0x1e6bd4,
    skyMid: 0x3f99eb,
    skyHorizon: 0x8cd0f2,
    sunDiscColor: 0xfff6d8,
    sunColor: 0xffefc2,
    sunIntensity: 2.72,
    hemiSky: 0x72c2ff,
    hemiGround: 0x8f7d3c,
    hemiIntensity: 1.28,
    fogColor: 0x90cbeb,
    fogDensity: 0.00021,
    exposure: 1.05,
    environmentIntensity: 0.62,
    rimColor: 0x7abfff,
    rimIntensity: 0.56,
    cloudTop: 0xffffff,
    cloudBottom: 0xbce0f7,
    cloudBrightness: 1.28,
    cloudOpacity: 0.96,
  },
  overcast: {
    elevationDeg: 46,
    azimuthDeg: -42,
    skyZenith: 0x7ba4c4,
    skyMid: 0xa4c3d8,
    skyHorizon: 0xd0e2ed,
    sunDiscColor: 0xffffff,
    sunColor: 0xf4faff,
    sunIntensity: 1.85,
    hemiSky: 0xc2dced,
    hemiGround: 0x67784e,
    hemiIntensity: 1.48,
    fogColor: 0xc6dae7,
    fogDensity: 0.00048,
    exposure: 0.92,
    environmentIntensity: 0.72,
    rimColor: 0xd0e4f2,
    rimIntensity: 0.42,
    cloudTop: 0xf5f9fc,
    cloudBottom: 0xbdd1de,
    cloudBrightness: 1.18,
    cloudOpacity: 0.90,
  },
  dusk: {
    elevationDeg: 6.5,
    azimuthDeg: -135,
    skyZenith: 0x1d2d66,
    skyMid: 0x4d5d96,
    skyHorizon: 0xe6946c,
    sunDiscColor: 0xffc688,
    sunColor: 0xff8c4a,
    sunIntensity: 2.15,
    hemiSky: 0x4c72b8,
    hemiGround: 0x2c241e,
    hemiIntensity: 0.68,
    fogColor: 0x62608a,
    fogDensity: 0.00056,
    exposure: 0.92,
    environmentIntensity: 0.34,
    rimColor: 0x769ae0,
    rimIntensity: 0.50,
    cloudTop: 0xffd6ba,
    cloudBottom: 0x8d82ad,
    cloudBrightness: 1.25,
    cloudOpacity: 0.90,
  },
};

function createPainterlySkyDome(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
} {
  const geometry = new THREE.SphereGeometry(7600, 32, 20);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x2674d6) },
      uMid: { value: new THREE.Color(0x4da3e8) },
      uHorizon: { value: new THREE.Color(0xa4d7f0) },
      uSunColor: { value: new THREE.Color(0xfff6d8) },
      uSunDir: { value: new THREE.Vector3(0, 0.5, -1).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uZenith, smoothstep(0.18, 0.72, h));

        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        // Gentle painterly atmospheric halo + crisp warm sun core
        col += uSunColor * pow(sunAmt, 14.0) * 0.22;
        col += uSunColor * smoothstep(0.9965, 0.9992, sunAmt) * 0.85;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'WitnessSkyDome';
  mesh.renderOrder = -2;
  return {
    mesh,
    material,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Builds a single-draw-call ring of crisp painterly cumulus cloud silhouettes along
 * the distant horizon (inspired by *The Witness*'s bright flat-bottomed clouds).
 */
function createHorizonClouds(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
} {
  const puffs: THREE.BufferGeometry[] = [];
  const cloudCount = 13;

  let seed = 94127;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < cloudCount; i++) {
    const angle = (i / cloudCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const dist = 2750 + rand() * 360;
    const cx = Math.cos(angle) * dist;
    const cz = -185 + Math.sin(angle) * dist;
    const baseY = 510 + rand() * 125;
    const clusterScale = 0.72 + rand() * 0.36;
    const puffCount = 3 + (i % 2 === 0 ? 1 : 0);

    for (let p = 0; p < puffCount; p++) {
      const t = (p - (puffCount - 1) * 0.5) / Math.max(1, (puffCount - 1) * 0.5); // -1..1
      const centerBias = 1 - Math.abs(t) * 0.62;
      const spread = t * (165 + rand() * 28) * clusterScale;
      const r = (76 + centerBias * 74 + rand() * 18) * clusterScale;

      const geo = new THREE.SphereGeometry(1, 18, 12);
      const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
      geo.dispose();
      const pos = nonIdx.attributes.position as THREE.BufferAttribute;
      const hAttr = new Float32Array(pos.count);

      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const yShape = vy < 0 ? vy * 0.16 : vy * 0.96;
        hAttr[v] = Math.max(0, Math.min(1, (vy + 0.18) / 1.18));
        pos.setXYZ(v, vx * r * 1.18, yShape * r, vz * r * 0.55);
      }

      nonIdx.setAttribute('aHeight', new THREE.BufferAttribute(hAttr, 1));
      nonIdx.rotateY(-angle + Math.PI * 0.5);
      const tx = cx + Math.sin(angle) * spread;
      const tz = cz - Math.cos(angle) * spread;
      nonIdx.translate(tx, baseY + centerBias * 26 * clusterScale, tz);
      for (const key of Object.keys(nonIdx.attributes)) {
        if (key !== 'position' && key !== 'aHeight') nonIdx.deleteAttribute(key);
      }
      puffs.push(nonIdx);
    }
  }

  const merged = mergeGeometries(puffs, false);
  puffs.forEach((p) => p.dispose());
  if (!merged) throw new Error('Failed to merge horizon clouds');

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0xffffff) },
      uBottom: { value: new THREE.Color(0xbce0f7) },
      uBrightness: { value: 1.55 },
      uOpacity: { value: 0.96 },
    },
    vertexShader: /* glsl */ `
      attribute float aHeight;
      varying float vHeight;
      void main() {
        vHeight = aHeight;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uBottom;
      uniform float uBrightness;
      uniform float uOpacity;
      varying float vHeight;
      void main() {
        float t = smoothstep(0.06, 0.58, vHeight);
        vec3 col = mix(uBottom, uTop * uBrightness, t);
        float alpha = uOpacity * smoothstep(0.0, 0.14, vHeight);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(merged, material);
  mesh.name = 'WitnessHorizonClouds';
  mesh.renderOrder = -1;

  return {
    mesh,
    material,
    dispose: () => {
      merged.dispose();
      material.dispose();
    },
  };
}

export interface LightingRig {
  sky: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  applyMood: (mood: LightingMood) => void;
  setShadowFocus: (x: number, z: number, halfExtent: number) => void;
  dispose: () => void;
}

/**
 * Sets up a crisp painterly gradient sky dome paired with *The Witness*-inspired bright
 * cerulean sky, flat-bottomed cumulus clouds, warm sunlit key, cool sky shadow bounce,
 * and airy blue atmospheric horizon fog.
 */
export function createLightingRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  isMobile = false
): LightingRig {
  const skyDome = createPainterlySkyDome();
  scene.add(skyDome.mesh);

  const clouds = createHorizonClouds();
  scene.add(clouds.mesh);

  const sunLight = new THREE.DirectionalLight(0xffefc2, 3.35);
  sunLight.castShadow = !isSoftwareGl;
  const shadowMapSize = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.width = shadowMapSize;
  sunLight.shadow.mapSize.height = shadowMapSize;
  const shadowSize = 620;
  sunLight.shadow.camera.left = -shadowSize;
  sunLight.shadow.camera.right = shadowSize;
  sunLight.shadow.camera.top = shadowSize;
  sunLight.shadow.camera.bottom = -shadowSize;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 1900;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.06;
  sunLight.target.position.set(0, 0, -185);
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x72c2ff, 0x8f7d3c, 0.88);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0x7abfff, 0.52);
  scene.add(rimLight);

  const sunVec = new THREE.Vector3();
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let bakedEnvMood: LightingMood | null = null;

  const bakeSkyEnvironment = (groundBounceHex: number) => {
    const envScene = new THREE.Scene();
    const envSphereGeom = new THREE.SphereGeometry(50, 32, 20);
    const envSphere = new THREE.Mesh(envSphereGeom, skyDome.material);
    envScene.add(envSphere);

    const groundBounceGeom = new THREE.CircleGeometry(42, 20);
    groundBounceGeom.rotateX(-Math.PI * 0.5);
    const groundBounceMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(groundBounceHex).multiplyScalar(0.55),
    });
    const groundBounce = new THREE.Mesh(groundBounceGeom, groundBounceMat);
    groundBounce.position.y = -24;
    envScene.add(groundBounce);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const nextEnv = pmremGenerator.fromScene(envScene, 0.025);
    pmremGenerator.dispose();
    envSphereGeom.dispose();
    groundBounceGeom.dispose();
    groundBounceMat.dispose();

    envTarget?.dispose();
    envTarget = nextEnv;
    scene.environment = envTarget.texture;
  };

  const applyMood = (mood: LightingMood) => {
    const cfg = MOOD_CONFIGS[mood];

    const phi = THREE.MathUtils.degToRad(90 - cfg.elevationDeg);
    const theta = THREE.MathUtils.degToRad(cfg.azimuthDeg);
    sunVec.setFromSphericalCoords(1, phi, theta);

    skyDome.material.uniforms.uZenith.value.setHex(cfg.skyZenith);
    skyDome.material.uniforms.uMid.value.setHex(cfg.skyMid);
    skyDome.material.uniforms.uHorizon.value.setHex(cfg.skyHorizon);
    skyDome.material.uniforms.uSunColor.value.setHex(cfg.sunDiscColor);
    skyDome.material.uniforms.uSunDir.value.copy(sunVec);

    clouds.material.uniforms.uTop.value.setHex(cfg.cloudTop);
    clouds.material.uniforms.uBottom.value.setHex(cfg.cloudBottom);
    clouds.material.uniforms.uBrightness.value = cfg.cloudBrightness;
    clouds.material.uniforms.uOpacity.value = cfg.cloudOpacity;

    sunLight.position.copy(sunVec).multiplyScalar(680).add(sunLight.target.position);
    sunLight.color.setHex(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;

    rimLight.position.set(-sunVec.x * 320, 140, -sunVec.z * 320 - 185);
    rimLight.color.setHex(cfg.rimColor);
    rimLight.intensity = cfg.rimIntensity;

    hemiLight.color.setHex(cfg.hemiSky);
    hemiLight.groundColor.setHex(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
    scene.background = new THREE.Color(cfg.fogColor);
    if (bakedEnvMood !== mood) {
      bakeSkyEnvironment(cfg.hemiGround);
      bakedEnvMood = mood;
    }
    scene.environmentIntensity = cfg.environmentIntensity;
    renderer.toneMappingExposure = cfg.exposure;
  };

  const setShadowFocus = (x: number, z: number, halfExtent: number) => {
    sunLight.target.position.set(x, 0, z);
    sunLight.position.copy(sunVec).multiplyScalar(680).add(sunLight.target.position);
    sunLight.target.updateMatrixWorld();
    const cam = sunLight.shadow.camera;
    if (cam.right !== halfExtent) {
      cam.left = -halfExtent;
      cam.right = halfExtent;
      cam.top = halfExtent;
      cam.bottom = -halfExtent;
      cam.updateProjectionMatrix();
    }
  };

  applyMood('golden');

  return {
    sky: skyDome.mesh,
    sunLight,
    hemiLight,
    rimLight,
    applyMood,
    setShadowFocus,
    dispose: () => {
      if (envTarget && scene.environment === envTarget.texture) {
        scene.environment = null;
      }
      envTarget?.dispose();
      envTarget = null;
      skyDome.dispose();
      clouds.dispose();
    },
  };
}
