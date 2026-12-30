import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCircuitData, getTerrainHeight, type CircuitData } from './apexTrackMath';
import { createProceduralTextures } from './apexTextures';
import { createSafetyTextures } from './safetyTextures';
import { createArchTextures } from './architectureTextures';
import { createTracksideTextures } from './tracksideTextures';
import { createFoliageTextures } from './foliageTextures';
import { buildStep1Circuit } from './trackGeometry';
import { buildStep2Safety } from './safetyProps';
import { buildStep3Architecture } from './architectureProps';
import { buildStep4Trackside } from './tracksideProps';
import { buildStep5Foliage } from './foliageProps';
import { createLightingRig, type LightingMood } from './lighting';
import { getActiveBoostPads, sampleTrackAt } from './trackMath';

export interface ApexWorldResult {
  group: THREE.Group;
  circuit: CircuitData;
  lighting: ReturnType<typeof createLightingRig>;
  setMood: (mood: LightingMood) => void;
  setShadowFocus: (x: number, z: number, halfExtent: number) => void;
  getTerrainHeightAt: (x: number, z: number) => number;
  update: (time: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

const BOOST_PAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BOOST_PAD_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float cx = abs(vUv.x - 0.5) * 2.0;
    float edge = smoothstep(1.0, 0.84, cx);
    float endFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
    float scroll = fract(vUv.y * 3.4 - uTime * 2.8 + cx * 0.58);
    float band = smoothstep(0.16, 0.34, scroll) * smoothstep(0.84, 0.58, scroll);
    float trail = smoothstep(0.0, 0.6, scroll) * 0.32;
    float pulse = 0.9 + 0.1 * sin(uTime * 6.5 - vUv.y * 9.0);
    vec3 deepCyan = vec3(0.02, 0.18, 0.28);
    vec3 brightCyan = vec3(0.08, 0.84, 1.0);
    vec3 hotWhite = vec3(0.95, 1.45, 1.55);
    vec3 col = mix(deepCyan, mix(brightCyan, hotWhite, band * 0.55), max(trail, band)) * pulse;
    float rim = smoothstep(0.78, 0.96, cx);
    col = mix(col, vec3(1.1, 1.45, 1.6), rim * 0.72);
    gl_FragColor = vec4(col, edge * endFade * 0.92);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildApexBoostPadMeshes(): {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'ApexBoostPads';
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: BOOST_PAD_VERT,
    fragmentShader: BOOST_PAD_FRAG,
  });

  const geometries: THREE.BufferGeometry[] = [];
  const pads = getActiveBoostPads();
  const segsZ = 8;

  for (const pad of pads) {
    const halfLen = pad.lengthMeters * 0.5;
    const halfW = pad.widthMeters * 0.5;
    const metaT = sampleTrackAt(pad.t);
    const totalLen = getCircuitData().totalLength;
    const dtSpan = halfLen / Math.max(1, totalLen);

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segsZ; i++) {
      const v = i / segsZ;
      const sampleT = pad.t + (v * 2 - 1) * dtSpan;
      const frame = sampleTrackAt(sampleT);
      const cx = frame.position.x + frame.binormal.x * pad.lateralCenter + frame.normal.x * 0.08;
      const cy = frame.position.y + frame.binormal.y * pad.lateralCenter + frame.normal.y * 0.08;
      const cz = frame.position.z + frame.binormal.z * pad.lateralCenter + frame.normal.z * 0.08;

      const lx = cx - frame.binormal.x * halfW;
      const ly = cy - frame.binormal.y * halfW;
      const lz = cz - frame.binormal.z * halfW;
      const rx = cx + frame.binormal.x * halfW;
      const ry = cy + frame.binormal.y * halfW;
      const rz = cz + frame.binormal.z * halfW;

      positions.push(lx, ly, lz, rx, ry, rz);
      uvs.push(0, v, 1, v);

      if (i < segsZ) {
        const base = i * 2;
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geometries.push(geo);
    void metaT;
  }

  let mergedGeo: THREE.BufferGeometry | null = null;
  if (geometries.length > 0) {
    mergedGeo = mergeGeometries(geometries, false);
    if (mergedGeo) {
      mergedGeo.computeBoundingSphere();
      const mesh = new THREE.Mesh(mergedGeo, material);
      mesh.name = 'BoostPads_Merged';
      mesh.userData.apexWorld = true;
      mesh.renderOrder = 2;
      group.add(mesh);
    } else {
      // Fallback if merge ever returns null
      geometries.forEach((geo, idx) => {
        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `BoostPad_${pads[idx]?.id ?? idx}`;
        mesh.userData.apexWorld = true;
        mesh.renderOrder = 2;
        group.add(mesh);
      });
    }
  }

  return {
    group,
    material,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      mergedGeo?.dispose();
      material.dispose();
    },
  };
}

/**
 * Mounts the full *The Witness*-styled Apex Valley Circuit (terrain, asphalt, kerbs,
 * grandstands, pit lane, trackside props, botanical trees & impostor forest,
 * cerulean sky dome, flat-bottomed cumulus clouds, and animated boost pads)
 * into a shared Three.js scene.
 */
export function buildApexWorld(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  isMobile: boolean
): ApexWorldResult {
  const circuit = getCircuitData();
  const group = new THREE.Group();
  group.name = 'ApexValleyWorld';

  const lighting = createLightingRig(scene, renderer, isSoftwareGl, isMobile);

  const rawMaxAniso = renderer.capabilities.getMaxAnisotropy();
  const maxAniso = isMobile ? Math.min(4, rawMaxAniso) : rawMaxAniso;

  const foliageTextures = createFoliageTextures(
    maxAniso,
    () => {},
    () => {
      renderer.shadowMap.needsUpdate = true;
    }
  );

  const apexTextures = createProceduralTextures(maxAniso);
  const step1 = buildStep1Circuit(circuit, apexTextures, isMobile);
  group.add(step1.group);

  const safetyTextures = createSafetyTextures(maxAniso);
  const step2 = buildStep2Safety(circuit, safetyTextures);
  group.add(step2.group);

  const archTextures = createArchTextures(maxAniso, circuit.totalLength / 1000);
  const step3 = buildStep3Architecture(circuit, archTextures);
  group.add(step3.group);

  const tracksideTextures = createTracksideTextures(maxAniso);
  const step4 = buildStep4Trackside(circuit, tracksideTextures, {
    safety: step2.layout,
    arch: step3.layout,
  });
  group.add(step4.group);

  const step5 = buildStep5Foliage(
    circuit,
    foliageTextures,
    {
      safety: step2.layout,
      arch: step3.layout,
      trackside: step4.layout,
    },
    renderer,
    isMobile
  );
  group.add(step5.group);

  const boostPads = buildApexBoostPadMeshes();
  group.add(boostPads.group);

  const syncTreeLighting = () => {
    const sunDir = lighting.sunLight.position
      .clone()
      .sub(lighting.sunLight.target.position)
      .normalize();
    const fog = scene.fog;
    const fogColor = fog ? fog.color.clone() : new THREE.Color(0x90cbeb);
    const fogDensity = fog instanceof THREE.FogExp2 ? fog.density : 0.00021;
    const sunScale = THREE.MathUtils.clamp(lighting.sunLight.intensity * 0.14 + 0.08, 0.34, 0.56);
    const hemiScale = THREE.MathUtils.clamp(lighting.hemiLight.intensity * 0.25 + 0.72, 0.86, 1.12);
    const hemiSky = lighting.hemiLight.color.clone().lerp(fogColor, 0.28).multiplyScalar(hemiScale);
    const hemiGround = lighting.hemiLight.groundColor.clone().lerp(fogColor, 0.18).multiplyScalar(hemiScale);
    step5.updateTreeLighting({
      sunDir,
      sunColor: lighting.sunLight.color.clone().multiplyScalar(sunScale),
      hemiSky,
      hemiGround,
      fogColor,
      fogDensity,
    });
  };

  const setMood = (mood: LightingMood) => {
    lighting.applyMood(mood);
    syncTreeLighting();
    const glowStrength = mood === 'dusk' ? 1.0 : mood === 'golden' ? 0.35 : 0.0;
    step3.setDuskGlow(glowStrength);
    step4.setDuskGlow(glowStrength);
    renderer.shadowMap.needsUpdate = true;
  };

  setMood('golden');

  return {
    group,
    circuit,
    lighting,
    setMood,
    setShadowFocus: (x: number, z: number, halfExtent: number) => {
      lighting.setShadowFocus(x, z, halfExtent);
    },
    getTerrainHeightAt: (x: number, z: number) => getTerrainHeight(x, z, circuit),
    update: (time: number, camera: THREE.Camera) => {
      boostPads.material.uniforms.uTime.value = time;
      step5.updateTrees(camera, time);
    },
    dispose: () => {
      boostPads.dispose();
      step5.dispose();
      foliageTextures.dispose();
      step4.dispose();
      tracksideTextures.dispose();
      step3.dispose();
      archTextures.dispose();
      step2.dispose();
      safetyTextures.dispose();
      step1.dispose();
      apexTextures.dispose();
      lighting.dispose();
    },
  };
}
