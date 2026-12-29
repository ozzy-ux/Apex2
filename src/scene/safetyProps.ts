import * as THREE from 'three';
import {
  type CircuitData,
  getTerrainHeight,
  getRoadSurfacePoint,
} from './trackMath';
import {
  buildSafetyLayout,
  circularSpanLength,
  getBarrierOffsetAt,
  getGravelMoundOffset,
  type SafetyLayout,
} from './safetyMath';
import type { SafetyTextureSet } from './safetyTextures';
import { batchStaticMeshes } from './meshBatch';
import { remapGeometryUvToRect } from './atlas';

export interface Step2BuildResult {
  group: THREE.Group;
  layout: SafetyLayout;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

function createKerbMeshes(
  circuit: CircuitData,
  layout: SafetyLayout,
  textures: SafetyTextureSet,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const kerbGroup = new THREE.Group();
  kerbGroup.name = 'ApexAndExitKerbs';

  const kerbMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.kerbMap,
    bumpMap: textures.kerbBump,
    bumpScale: 0.032,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  materials.push(kerbMat);

  const n = circuit.samples.length;
  const ds = circuit.totalLength / n;

  const sausageMatrices: THREE.Matrix4[] = [];

  for (const span of layout.kerbs) {
    const segCount = circularSpanLength(span.startIndex, span.endIndex, n);
    if (segCount < 2) continue;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // 4-point beveled rumble-strip cross section (sinks into shoulder on back so zero gap!)
    const profU = [0.0, 0.25, 0.85, 1.0];
    const profW = [0.0, 0.32, 1.15, 1.38]; // meters outward from asphalt edge
    const profH = [-0.04, 0.07, 0.135, -0.22];
    const cols = 4;

    for (let k = 0; k <= segCount; k++) {
      const idx = (span.startIndex + k) % n;
      const s = circuit.samples[idx];
      const uFade = k / segCount;
      // Taper height smoothly to zero at kerb entry and exit ends
      const endTaper = Math.min(1, Math.min(uFade * 6, (1 - uFade) * 6));
      const vDist = (k * ds) / 2.6;

      for (let j = 0; j < cols; j++) {
        // Order columns left->right in +right space so CCW winding always faces +up
        const colIdx = span.side === 1 ? j : cols - 1 - j;
        const w = profW[colIdx] * (0.45 + 0.55 * endTaper);
        const hRaw = profH[colIdx];
        const h = hRaw > 0 ? hRaw * endTaper : hRaw;
        const lat = span.side * (s.halfWidth - 0.12 + w);
        const p = getRoadSurfacePoint(s, lat, h);
        positions.push(p.x, p.y, p.z);
        uvs.push(profU[colIdx], vDist);
      }

      // Drop yellow/black sausage curbs inside strong apexes
      if (span.kind === 'apex' && k > 3 && k < segCount - 3 && k % 3 === 0) {
        const latS = span.side * (s.halfWidth + 0.82);
        const pS = getRoadSurfacePoint(s, latS, 0.08);
        _dummy.position.set(pS.x, pS.y, pS.z);
        _dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        _dummy.scale.set(0.32, 0.16, 1.35);
        _dummy.updateMatrix();
        sausageMatrices.push(_dummy.matrix.clone());
      }
    }

    for (let k = 0; k < segCount; k++) {
      const rA = k * cols;
      const rB = (k + 1) * cols;
      for (let j = 0; j < cols - 1; j++) {
        indices.push(rA + j, rA + j + 1, rB + j, rA + j + 1, rB + j + 1, rB + j);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, kerbMat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    kerbGroup.add(mesh);
    geometries.push(geo);
  }

  // Instanced beveled sausage apex curbs
  if (sausageMatrices.length > 0) {
    const sGeo = new THREE.CapsuleGeometry(0.45, 0.6, 2, 8);
    sGeo.rotateX(Math.PI / 2);
    const sMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.72,
      metalness: 0.05,
    });
    const inst = new THREE.InstancedMesh(sGeo, sMat, sausageMatrices.length);
    inst.name = 'ApexSausageCurbs';
    sausageMatrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = true;
    inst.receiveShadow = true;
    kerbGroup.add(inst);
    geometries.push(sGeo);
    materials.push(sMat);
  }

  return kerbGroup;
}

function createGravelTraps(
  circuit: CircuitData,
  layout: SafetyLayout,
  textures: SafetyTextureSet,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const gGroup = new THREE.Group();
  gGroup.name = 'GravelTraps';

  const gMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.gravelMap,
    bumpMap: textures.gravelBump,
    bumpScale: 0.06,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  materials.push(gMat);

  const n = circuit.samples.length;
  const ds = circuit.totalLength / n;
  const cols = 6;

  for (const gt of layout.gravelTraps) {
    const segCount = circularSpanLength(gt.startIndex, gt.endIndex, n);
    if (segCount < 3) continue;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let k = 0; k <= segCount; k++) {
      const idx = (gt.startIndex + k) % n;
      const s = circuit.samples[idx];
      const u = k / segCount;
      const taper = Math.sin(u * Math.PI);
      const depth = gt.depthMeters * (0.45 + 0.55 * taper);
      const vDist = (k * ds) / 5.0;

      for (let j = 0; j < cols; j++) {
        const colIdx = gt.side === 1 ? j : cols - 1 - j;
        const frac = colIdx / (cols - 1);
        const distOut = gt.innerOffsetFromEdge + frac * depth;
        const lat = gt.side * (s.halfWidth + distOut);
        const x = s.position.x + s.right.x * lat;
        const z = s.position.z + s.right.z * lat;
        const groundY = getTerrainHeight(x, z, circuit);
        // Subtle raked mound rising gently at back edge into tire stack (clears terrain cleanly)
        const mound = getGravelMoundOffset(frac);
        const y = groundY + mound;
        positions.push(x, y, z);
        uvs.push(distOut / 4.2, vDist);
      }
    }

    for (let k = 0; k < segCount; k++) {
      const rA = k * cols;
      const rB = (k + 1) * cols;
      for (let j = 0; j < cols - 1; j++) {
        indices.push(rA + j, rA + j + 1, rB + j, rA + j + 1, rB + j + 1, rB + j);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, gMat);
    mesh.name = gt.id;
    mesh.receiveShadow = true;
    gGroup.add(mesh);
    geometries.push(geo);
  }

  return gGroup;
}

function createGuardrailsAndFencing(
  circuit: CircuitData,
  layout: SafetyLayout,
  textures: SafetyTextureSet,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const bGroup = new THREE.Group();
  bGroup.name = 'GuardrailsAndCatchFencing';

  const armcoMat = new THREE.MeshStandardMaterial({
    color: 0xd8d2c6,
    map: textures.armcoMap,
    bumpMap: textures.armcoBump,
    bumpScale: 0.035,
    roughness: 0.72,
    metalness: 0.24,
    envMapIntensity: 0.24,
    side: THREE.DoubleSide,
  });
  const woodRailMat = new THREE.MeshStandardMaterial({
    color: 0x9c7b55, // warm weathered cedar-oak rail matching The Witness woods
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.14,
  });
  const woodPostMat = new THREE.MeshStandardMaterial({
    color: 0x6f553b,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });
  const fenceMat = new THREE.MeshStandardMaterial({
    color: 0xb4b0a6,
    map: textures.fenceMap,
    alphaMap: textures.fenceAlpha,
    alphaTest: 0.38,
    roughness: 0.76,
    metalness: 0.22,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x625f58,
    roughness: 0.72,
    metalness: 0.25,
    envMapIntensity: 0.22,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x4d4a44,
    roughness: 0.74,
    metalness: 0.24,
    envMapIntensity: 0.20,
  });
  materials.push(armcoMat, woodRailMat, woodPostMat, fenceMat, postMat, cableMat);

  const n = circuit.samples.length;
  const ds = circuit.totalLength / n;
  const postMatrices: THREE.Matrix4[] = [];
  const woodPostMatrices: THREE.Matrix4[] = [];
  const woodRailMatrices: THREE.Matrix4[] = [];
  const stanchionMatrices: THREE.Matrix4[] = [];
  const reflectorMatrices: THREE.Matrix4[] = [];
  const reflectorColors: THREE.Color[] = [];

  // Keep steel Armco + tall catch fence only along the grandstand / main straight zone
  const isGrandstandZone = (x: number, z: number) => z > 66 && x > -152 && x < 186;
  const isSpectatorFenceZone = (x: number, z: number) => z > 72 && x > -56 && x < 178;

  for (const span of layout.barrierSpans) {
    const segCount =
      span.startIndex === 0 && span.endIndex === n - 1
        ? n
        : circularSpanLength(span.startIndex, span.endIndex, n);
    if (segCount < 3) continue;

    const railVerts: number[] = [];
    const railUvs: number[] = [];
    const railIdx: number[] = [];
    let railQuads = 0;

    const fenceVerts: number[] = [];
    const fenceUvs: number[] = [];
    const fenceIdx: number[] = [];
    let fenceQuads = 0;

    const samplePoint = (kIdx: number) => {
      const idx = (span.startIndex + kIdx) % n;
      const s = circuit.samples[idx];
      const offsetFromEdge = getBarrierOffsetAt(idx, span.side, n, layout.gravelTraps);
      const lat = span.side * (s.halfWidth + offsetFromEdge);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;
      const gy = getTerrainHeight(x, z, circuit);
      return { idx, s, x, z, gy, vDist: (kIdx * ds) / 5.5 };
    };

    for (let k = 0; k < segCount; k++) {
      const a = samplePoint(k);
      const b = samplePoint(k + 1);
      const inGsZone = isGrandstandZone(a.s.position.x, a.s.position.z);
      const hasFenceHere =
        span.hasCatchFence && isSpectatorFenceZone(a.s.position.x, a.s.position.z);

      if (inGsZone) {
        // Steel Armco W-beam along main straight / grandstands
        const base = railQuads * 4;
        railVerts.push(
          a.x, a.gy + 0.28, a.z,
          a.x, a.gy + 0.94, a.z,
          b.x, b.gy + 0.28, b.z,
          b.x, b.gy + 0.94, b.z
        );
        railUvs.push(a.vDist, 0, a.vDist, 1, b.vDist, 0, b.vDist, 1);
        railIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        railQuads++;

        if (k % 2 === 0) {
          const yaw = Math.atan2(a.s.tangent.x, a.s.tangent.z);
          _dummy.position.set(a.x, a.gy + 0.45, a.z);
          _dummy.rotation.set(0, yaw, 0);
          _dummy.scale.set(0.14, 1.12, 0.14);
          _dummy.updateMatrix();
          postMatrices.push(_dummy.matrix.clone());
        }
      } else {
        // Open low double-rail weathered timber fence throughout the woodland circuit!
        const dx = b.x - a.x;
        const dy = b.gy - a.gy;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 0.2 && segLen < 18) {
          const midX = (a.x + b.x) * 0.5;
          const midY = (a.gy + b.gy) * 0.5;
          const midZ = (a.z + b.z) * 0.5;
          const yaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(dy, segLen);
          const fullLen = Math.hypot(segLen, dy) + 0.08;

          for (const railH of [0.36, 0.72]) {
            _dummy.position.set(midX, midY + railH, midZ);
            _dummy.rotation.set(pitch, yaw, 0, 'YXZ');
            _dummy.scale.set(0.10, 0.12, fullLen);
            _dummy.updateMatrix();
            woodRailMatrices.push(_dummy.matrix.clone());
          }
          _dummy.rotation.order = 'XYZ';
        }

        if (k % 2 === 0) {
          const yaw = Math.atan2(a.s.tangent.x, a.s.tangent.z);
          _dummy.position.set(a.x, a.gy + 0.42, a.z);
          _dummy.rotation.set(0, yaw, 0);
          _dummy.scale.set(0.18, 0.96, 0.18);
          _dummy.updateMatrix();
          woodPostMatrices.push(_dummy.matrix.clone());
        }
      }

      // Corner chevron reflector clips on outer bends (subtle, readable braking cue)
      if (k % 4 === 0 && Math.abs(a.s.curvature) > 0.009) {
        const yaw = Math.atan2(a.s.tangent.x, a.s.tangent.z);
        _dummy.position.set(
          a.x - a.s.right.x * span.side * 0.10,
          a.gy + 0.56,
          a.z - a.s.right.z * span.side * 0.10
        );
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(0.05, 0.16, 0.24);
        _dummy.updateMatrix();
        reflectorMatrices.push(_dummy.matrix.clone());
        reflectorColors.push(_color.setHex(span.side === 1 ? 0xc25537 : 0xf2ebdb).clone());
      }

      // Tall spectator catch fence only directly in front of the main & T1 grandstands
      if (hasFenceHere && Math.hypot(b.x - a.x, b.z - a.z) < 16) {
        const base = fenceQuads * 4;
        fenceVerts.push(
          a.x, a.gy + 0.94, a.z,
          a.x, a.gy + 3.45, a.z,
          b.x, b.gy + 0.94, b.z,
          b.x, b.gy + 3.45, b.z
        );
        fenceUvs.push(a.vDist * 2.2, 0, a.vDist * 2.2, 1.8, b.vDist * 2.2, 0, b.vDist * 2.2, 1.8);
        fenceIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        fenceQuads++;

        if (k % 4 === 0) {
          const yaw = Math.atan2(a.s.tangent.x, a.s.tangent.z);
          _dummy.position.set(
            a.x + a.s.right.x * span.side * 0.08,
            a.gy + 1.9,
            a.z + a.s.right.z * span.side * 0.08
          );
          _dummy.rotation.set(0, yaw, 0);
          _dummy.scale.set(0.11, 3.65, 0.11);
          _dummy.updateMatrix();
          stanchionMatrices.push(_dummy.matrix.clone());
        }
      }
    }

    if (railQuads > 0) {
      const railGeo = new THREE.BufferGeometry();
      railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railVerts, 3));
      railGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railUvs, 2));
      railGeo.setIndex(railIdx);
      railGeo.computeVertexNormals();
      const railMesh = new THREE.Mesh(railGeo, armcoMat);
      railMesh.name = 'GrandstandArmcoRail';
      railMesh.castShadow = true;
      railMesh.receiveShadow = true;
      bGroup.add(railMesh);
      geometries.push(railGeo);
    }

    if (fenceQuads > 0) {
      const fGeo = new THREE.BufferGeometry();
      fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fenceVerts, 3));
      fGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fenceUvs, 2));
      fGeo.setIndex(fenceIdx);
      fGeo.computeVertexNormals();
      const fMesh = new THREE.Mesh(fGeo, fenceMat);
      fMesh.name = 'FIACatchFence';
      fMesh.receiveShadow = false;
      bGroup.add(fMesh);
      geometries.push(fGeo);
    }
  }

  // Instanced galvanized Armco posts (grandstand straight)
  if (postMatrices.length > 0) {
    const pGeo = new THREE.BoxGeometry(1, 1, 1);
    const pInst = new THREE.InstancedMesh(pGeo, postMat, postMatrices.length);
    pInst.name = 'ArmcoHPosts';
    postMatrices.forEach((m, i) => pInst.setMatrixAt(i, m));
    pInst.instanceMatrix.needsUpdate = true;
    pInst.computeBoundingSphere();
    pInst.castShadow = true;
    bGroup.add(pInst);
    geometries.push(pGeo);
  }

  // Instanced weathered timber woodland posts & horizontal double rails
  if (woodPostMatrices.length > 0) {
    const wpGeo = new THREE.BoxGeometry(1, 1, 1);
    const wpInst = new THREE.InstancedMesh(wpGeo, woodPostMat, woodPostMatrices.length);
    wpInst.name = 'WoodFencePosts';
    woodPostMatrices.forEach((m, i) => wpInst.setMatrixAt(i, m));
    wpInst.instanceMatrix.needsUpdate = true;
    wpInst.computeBoundingSphere();
    wpInst.castShadow = true;
    wpInst.receiveShadow = true;
    bGroup.add(wpInst);
    geometries.push(wpGeo);
  }
  if (woodRailMatrices.length > 0) {
    const wrGeo = new THREE.BoxGeometry(1, 1, 1);
    const wrInst = new THREE.InstancedMesh(wrGeo, woodRailMat, woodRailMatrices.length);
    wrInst.name = 'WoodFenceRails';
    woodRailMatrices.forEach((m, i) => wrInst.setMatrixAt(i, m));
    wrInst.instanceMatrix.needsUpdate = true;
    wrInst.computeBoundingSphere();
    wrInst.castShadow = true;
    wrInst.receiveShadow = true;
    bGroup.add(wrInst);
    geometries.push(wrGeo);
  }

  // Instanced catch-fence steel stanchion masts (grandstand zone only)
  if (stanchionMatrices.length > 0) {
    const stGeo = new THREE.CylinderGeometry(0.45, 0.55, 1, 6);
    const stInst = new THREE.InstancedMesh(stGeo, postMat, stanchionMatrices.length);
    stInst.name = 'CatchFenceStanchions';
    stanchionMatrices.forEach((m, i) => stInst.setMatrixAt(i, m));
    stInst.instanceMatrix.needsUpdate = true;
    stInst.computeBoundingSphere();
    stInst.castShadow = true;
    bGroup.add(stInst);
    geometries.push(stGeo);
  }

  // Instanced reflective delineator tabs
  if (reflectorMatrices.length > 0) {
    const rGeo = new THREE.BoxGeometry(1, 1, 1);
    const rMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.1,
    });
    const rInst = new THREE.InstancedMesh(rGeo, rMat, reflectorMatrices.length);
    rInst.name = 'BarrierReflectors';
    reflectorMatrices.forEach((m, i) => {
      rInst.setMatrixAt(i, m);
      rInst.setColorAt(i, reflectorColors[i]);
    });
    rInst.instanceMatrix.needsUpdate = true;
    if (rInst.instanceColor) rInst.instanceColor.needsUpdate = true;
    rInst.computeBoundingSphere();
    bGroup.add(rInst);
    geometries.push(rGeo);
    materials.push(rMat);
  }

  return bGroup;
}

function createTireBarrierStacks(
  circuit: CircuitData,
  layout: SafetyLayout,
  textures: SafetyTextureSet,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const tGroup = new THREE.Group();
  tGroup.name = 'TireBarrierStacks';

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x33353a,
    bumpMap: textures.tireTreadBump,
    bumpScale: 0.03,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.14,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.tireBeltMap,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide,
  });
  materials.push(tireMat, beltMat);

  const n = circuit.samples.length;
  const ds = circuit.totalLength / n;
  const tireMatrices: THREE.Matrix4[] = [];

  for (const gt of layout.gravelTraps) {
    const segCount = circularSpanLength(gt.startIndex, gt.endIndex, n);
    if (segCount < 4) continue;

    const beltPos: number[] = [];
    const beltUv: number[] = [];
    const beltIdx: number[] = [];

    for (let k = 1; k < segCount; k++) {
      const idx = (gt.startIndex + k) % n;
      const nextIdx = (gt.startIndex + k + 1) % n;
      const s = circuit.samples[idx];
      const sNext = circuit.samples[nextIdx];
      const backOffset = getBarrierOffsetAt(idx, gt.side, n, layout.gravelTraps) - 0.95;
      const nextBackOffset = getBarrierOffsetAt(nextIdx, gt.side, n, layout.gravelTraps) - 0.95;
      const lat = gt.side * (s.halfWidth + backOffset);
      const nextLat = gt.side * (sNext.halfWidth + nextBackOffset);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;
      const nx = sNext.position.x + sNext.right.x * nextLat;
      const nz = sNext.position.z + sNext.right.z * nextLat;
      const gy = getTerrainHeight(x, z, circuit);
      const segLen = Math.hypot(nx - x, nz - z);
      const subCount = Math.max(1, Math.ceil(segLen / 1.85));
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);

      // Stack 3 flattened tires high along the back edge facing oncoming gravel runoff
      for (let sub = 0; sub < subCount; sub++) {
        const f = sub / subCount;
        const tx = x + (nx - x) * f;
        const tz = z + (nz - z) * f;
        const tgy = sub === 0 ? gy : getTerrainHeight(tx, tz, circuit);
        for (let tier = 0; tier < 3; tier++) {
          _dummy.position.set(tx, tgy + 0.22 + tier * 0.36, tz);
          _dummy.rotation.set(Math.PI / 2, 0, yaw);
          _dummy.scale.set(1.0, 1.0, 0.92);
          _dummy.updateMatrix();
          tireMatrices.push(_dummy.matrix.clone());
        }
      }

      // Painted conveyor-belt face wrapping the track-facing side of the tire wall
      const fx = x - s.right.x * gt.side * 0.56;
      const fz = z - s.right.z * gt.side * 0.56;
      const v = (k * ds) / 5.0;
      beltPos.push(fx, gy + 0.08, fz, fx, gy + 1.12, fz);
      beltUv.push(v, 0, v, 1);
    }

    const pairs = beltPos.length / 6;
    for (let i = 0; i < pairs - 1; i++) {
      const a = i * 2;
      beltIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    if (pairs > 1) {
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.Float32BufferAttribute(beltPos, 3));
      bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(beltUv, 2));
      bGeo.setIndex(beltIdx);
      bGeo.computeVertexNormals();
      const bMesh = new THREE.Mesh(bGeo, beltMat);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      tGroup.add(bMesh);
      geometries.push(bGeo);
    }
  }

  if (tireMatrices.length > 0) {
    const tGeo = new THREE.TorusGeometry(0.42, 0.17, 5, 10);
    const tInst = new THREE.InstancedMesh(tGeo, tireMat, tireMatrices.length);
    tInst.name = 'StackedBarrierTires';
    tireMatrices.forEach((m, i) => tInst.setMatrixAt(i, m));
    tInst.instanceMatrix.needsUpdate = true;
    tInst.computeBoundingSphere();
    tInst.castShadow = true;
    tInst.receiveShadow = true;
    tGroup.add(tInst);
    geometries.push(tGeo);
  }

  return tGroup;
}

function createConcretePitWall(
  layout: SafetyLayout,
  textures: SafetyTextureSet,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const pwGroup = new THREE.Group();
  pwGroup.name = 'ConcretePitWall';

  const { startX, endX, z } = layout.pitWallRange;
  const length = endX - startX;
  const centerX = (startX + endX) * 0.5;
  const baseY = 1.98;

  // Extruded Jersey-style sloped concrete barrier profile
  const shape = new THREE.Shape();
  shape.moveTo(-0.32, 0);
  shape.lineTo(0.32, 0);
  shape.lineTo(0.22, 0.34);
  shape.lineTo(0.16, 1.18);
  shape.lineTo(-0.16, 1.18);
  shape.lineTo(-0.22, 0.34);
  shape.closePath();

  const wallGeo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  // Extrude runs along +Z; rotate so it spans along +X from startX to endX
  wallGeo.rotateY(Math.PI / 2);
  wallGeo.translate(startX, baseY, z);

  // Tile UVs naturally along wall length
  const uv = wallGeo.attributes.uv as THREE.BufferAttribute;
  const pos = wallGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, pos.getX(i) / 7.0, (pos.getY(i) - baseY) / 1.25);
  }
  uv.needsUpdate = true;

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.concreteMap,
    bumpMap: textures.concreteBump,
    bumpScale: 0.03,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  const wallMesh = new THREE.Mesh(wallGeo, concreteMat);
  wallMesh.name = 'PitWallConcreteBody';
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  pwGroup.add(wallMesh);
  geometries.push(wallGeo);
  materials.push(concreteMat);

  // Tall alpha-cutout pit wall catch fence + steel angled stanchions
  const fenceH = 2.6;
  const fGeo = new THREE.PlaneGeometry(length, fenceH);
  const uvF = fGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvF.count; i++) {
    uvF.setXY(i, uvF.getX(i) * (length / 4.2), uvF.getY(i) * 1.4);
  }
  uvF.needsUpdate = true;
  const fMat = new THREE.MeshStandardMaterial({
    color: 0xbab4a8,
    map: textures.fenceMap,
    alphaMap: textures.fenceAlpha,
    alphaTest: 0.38,
    roughness: 0.76,
    metalness: 0.22,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  const fenceMesh = new THREE.Mesh(fGeo, fMat);
  fenceMesh.name = 'PitWallCatchFence';
  fenceMesh.position.set(centerX, baseY + 1.18 + fenceH * 0.5, z);
  pwGroup.add(fenceMesh);
  geometries.push(fGeo);
  materials.push(fMat);

  // Warm slate-bronze stanchions along pit wall every 6m
  const postCount = Math.floor(length / 6) + 1;
  const postGeo = new THREE.BoxGeometry(0.11, fenceH + 0.1, 0.11);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x625f58,
    roughness: 0.72,
    metalness: 0.25,
    envMapIntensity: 0.22,
  });
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount);
  postInst.name = 'PitWallStanchions';
  for (let i = 0; i < postCount; i++) {
    _dummy.position.set(startX + i * 6, baseY + 1.18 + fenceH * 0.5, z);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    postInst.setMatrixAt(i, _dummy.matrix);
  }
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  postInst.castShadow = true;
  pwGroup.add(postInst);
  geometries.push(postGeo);
  materials.push(postMat);

  // Top horizontal tension rail beam
  const railGeo = new THREE.BoxGeometry(length, 0.08, 0.09);
  const railMesh = new THREE.Mesh(railGeo, postMat);
  railMesh.position.set(centerX, baseY + 1.18 + fenceH, z);
  pwGroup.add(railMesh);
  geometries.push(railGeo);

  return pwGroup;
}

function createBrakingBoards(
  circuit: CircuitData,
  layout: SafetyLayout,
  textures: SafetyTextureSet,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const bGroup = new THREE.Group();
  bGroup.name = 'BrakingDistanceBoards';

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x4b4740,
    roughness: 0.76,
    metalness: 0.20,
    envMapIntensity: 0.20,
  });
  materials.push(frameMat);

  const postGeo = new THREE.BoxGeometry(0.08, 1.85, 0.08);
  const footGeo = new THREE.BoxGeometry(1.15, 0.14, 0.36);
  const boardGeo = new THREE.BoxGeometry(1.12, 1.38, 0.08);
  geometries.push(postGeo, footGeo, boardGeo);

  const faceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.brakingBoardAtlasMap,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  materials.push(faceMat);
  const boardGeoCache = new Map<string, THREE.BoxGeometry>();

  for (const spec of layout.brakingBoards) {
    const s = circuit.samples[spec.sampleIndex];
    const lat = spec.side * spec.lateralOffset;
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    const gy = getTerrainHeight(x, z, circuit);

    const stand = new THREE.Group();
    stand.position.set(x, gy, z);
    // Face oncoming traffic (opposite tangent direction)
    stand.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);

    const foot = new THREE.Mesh(footGeo, frameMat);
    foot.position.y = 0.07;
    foot.castShadow = true;
    stand.add(foot);

    for (const px of [-0.42, 0.42]) {
      const p = new THREE.Mesh(postGeo, frameMat);
      p.position.set(px, 0.92, -0.05);
      p.castShadow = true;
      stand.add(p);
    }

    let labelGeo = boardGeoCache.get(spec.distanceLabel);
    if (!labelGeo) {
      labelGeo = boardGeo.clone();
      remapGeometryUvToRect(labelGeo, textures.brakingBoardRects[spec.distanceLabel], [4, 5]);
      boardGeoCache.set(spec.distanceLabel, labelGeo);
      geometries.push(labelGeo);
    }

    const board = new THREE.Mesh(labelGeo, [
      frameMat,
      frameMat,
      frameMat,
      frameMat,
      faceMat,
      faceMat,
    ]);
    board.position.set(0, 1.25, 0);
    board.castShadow = true;
    board.receiveShadow = true;
    stand.add(board);

    bGroup.add(stand);
  }

  return bGroup;
}

function createMarshalPosts(
  circuit: CircuitData,
  layout: SafetyLayout,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const mGroup = new THREE.Group();
  mGroup.name = 'FIAMarshalPosts';

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xcabca0, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.18 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c574f, roughness: 0.74, metalness: 0.22, envMapIntensity: 0.22 });
  const claddingMat = new THREE.MeshStandardMaterial({ color: 0xc4623c, roughness: 0.80, metalness: 0.04, envMapIntensity: 0.18 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xefe8d6, roughness: 0.84, metalness: 0.04, envMapIntensity: 0.18 });
  const extMat = new THREE.MeshStandardMaterial({ color: 0xb84632, roughness: 0.52, metalness: 0.18, envMapIntensity: 0.22 });
  const ledHousingMat = new THREE.MeshStandardMaterial({ color: 0x3b3833, roughness: 0.76, metalness: 0.18, envMapIntensity: 0.20 });
  const ledScreenMat = new THREE.MeshStandardMaterial({
    color: 0x1d2d1e,
    emissive: 0x2ca84b,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });
  materials.push(concreteMat, steelMat, claddingMat, roofMat, extMat, ledHousingMat, ledScreenMat);

  const plinthGeo = new THREE.BoxGeometry(3.4, 0.5, 2.8);
  const legGeo = new THREE.BoxGeometry(0.14, 2.65, 0.14);
  const wallGeo = new THREE.BoxGeometry(3.0, 1.05, 0.12);
  const sideWallGeo = new THREE.BoxGeometry(0.12, 1.05, 2.2);
  const roofGeo = new THREE.BoxGeometry(3.7, 0.14, 3.1);
  const extGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.62, 10);
  const panelGeo = new THREE.BoxGeometry(0.85, 0.65, 0.14);
  const screenGeo = new THREE.PlaneGeometry(0.68, 0.48);
  geometries.push(plinthGeo, legGeo, wallGeo, sideWallGeo, roofGeo, extGeo, panelGeo, screenGeo);

  for (const spec of layout.marshalPosts) {
    const s = circuit.samples[spec.sampleIndex];
    const lat = spec.side * spec.lateralOffset;
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    const gy = getTerrainHeight(x, z, circuit);

    const post = new THREE.Group();
    post.name = spec.id;
    post.position.set(x, gy - 0.18, z);
    // Orient front face toward track centerline
    const lookX = s.position.x - x;
    const lookZ = s.position.z - z;
    post.rotation.y = Math.atan2(lookX, lookZ);

    const plinth = new THREE.Mesh(plinthGeo, concreteMat);
    plinth.position.y = 0.25;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    post.add(plinth);

    // 4 steel support corner columns
    for (const [lx, lz] of [
      [-1.4, -1.05],
      [1.4, -1.05],
      [-1.4, 1.05],
      [1.4, 1.05],
    ]) {
      const leg = new THREE.Mesh(legGeo, steelMat);
      leg.position.set(lx, 1.82, lz);
      leg.castShadow = true;
      post.add(leg);
    }

    // Orange FIA safety waist cladding (front, left, right)
    const frontWall = new THREE.Mesh(wallGeo, claddingMat);
    frontWall.position.set(0, 1.02, 1.05);
    frontWall.castShadow = true;
    frontWall.receiveShadow = true;
    post.add(frontWall);

    const sideLeft = new THREE.Mesh(sideWallGeo, claddingMat);
    sideLeft.position.set(-1.42, 1.02, 0);
    sideLeft.castShadow = true;
    post.add(sideLeft);

    const sideRight = new THREE.Mesh(sideWallGeo, claddingMat);
    sideRight.position.set(1.42, 1.02, 0);
    sideRight.castShadow = true;
    post.add(sideRight);

    // Sloped canopy roof overhang
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(0, 3.16, 0.12);
    roof.rotation.x = 0.12;
    roof.castShadow = true;
    roof.receiveShadow = true;
    post.add(roof);

    // Pair of red fire extinguishers inside post corner
    for (const ex of [-0.95, -0.66]) {
      const ext = new THREE.Mesh(extGeo, extMat);
      ext.position.set(ex, 0.81, 0.72);
      ext.castShadow = true;
      post.add(ext);
    }

    // Overhead digital corner LED flag status board
    const ledBox = new THREE.Mesh(panelGeo, ledHousingMat);
    ledBox.position.set(1.15, 2.55, 1.15);
    ledBox.castShadow = true;
    post.add(ledBox);

    const screen = new THREE.Mesh(screenGeo, ledScreenMat);
    screen.position.set(1.15, 2.55, 1.225);
    post.add(screen);

    mGroup.add(post);
  }

  return mGroup;
}

/**
 * Assembles the complete Step 2 Safety Infrastructure layer.
 */
export function buildStep2Safety(
  circuit: CircuitData,
  textures: SafetyTextureSet
): Step2BuildResult {
  const group = new THREE.Group();
  group.name = 'ApexValley_Step2_Safety';

  const layout = buildSafetyLayout(circuit);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  group.add(
    createKerbMeshes(circuit, layout, textures, geometries, materials),
    createGravelTraps(circuit, layout, textures, geometries, materials),
    createGuardrailsAndFencing(circuit, layout, textures, geometries, materials),
    createTireBarrierStacks(circuit, layout, textures, geometries, materials),
    createConcretePitWall(layout, textures, geometries, materials),
    createBrakingBoards(circuit, layout, textures, geometries, materials),
    createMarshalPosts(circuit, layout, geometries, materials)
  );

  // Merge repeated static single-material safety meshes (braking stands, marshal posts, kerbs, rails)
  batchStaticMeshes(group, geometries);

  void _mat4;

  return {
    group,
    layout,
    materials,
    geometries,
    dispose: () => {
      new Set(geometries).forEach((g) => g.dispose());
      new Set(materials).forEach((m) => m.dispose());
    },
  };
}
