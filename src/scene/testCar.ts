import * as THREE from 'three';
import type { CarState } from './carPhysics';

export interface TestCarRig {
  group: THREE.Group;
  applyState: (state: CarState) => void;
  setDuskGlow: (strength: number) => void;
  setWireframe: (enabled: boolean) => void;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 112);
  grad.addColorStop(0.0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.save();
  ctx.scale(0.58, 1.0);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 224, 256);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a sleek, low-poly procedural GT3 test car oriented facing +Z
 * so rotation.y = Math.atan2(dx, dz) points cleanly down the track.
 */
export function buildTestCar(): TestCarRig {
  const group = new THREE.Group();
  group.name = 'ApexValley_TestCar';

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'Car_ChassisPivot';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyPaintMat = new THREE.MeshStandardMaterial({
    color: 0xd93829,
    metalness: 0.48,
    roughness: 0.28,
    envMapIntensity: 1.05,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x171a21,
    metalness: 0.35,
    roughness: 0.62,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0e1824,
    metalness: 0.9,
    roughness: 0.1,
    envMapIntensity: 1.25,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16171a,
    metalness: 0.05,
    roughness: 0.88,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xbec5cf,
    metalness: 0.82,
    roughness: 0.25,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff6e0,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x6a1111,
    emissive: 0xff241c,
    emissiveIntensity: 0.8,
    roughness: 0.25,
  });

  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  materials.push(
    bodyPaintMat,
    carbonMat,
    glassMat,
    tireMat,
    rimMat,
    headlightMat,
    taillightMat,
    shadowMat
  );

  // Road-aligned pivot keeps wheels and contact shadow flush on steep banks & slopes
  const groundPivot = new THREE.Group();
  groundPivot.add(bodyPivot);
  group.add(groundPivot);

  // Soft grounded contact shadow decal (zero shadow-map rebuild cost while driving)
  const shadowGeo = new THREE.PlaneGeometry(2.55, 5.15);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.04;
  groundPivot.add(shadowMesh);
  geometries.push(shadowGeo);

  // Sculpted side-profile main body extruded across car width
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.22, 0.24);
  bodyShape.lineTo(2.14, 0.22);
  bodyShape.quadraticCurveTo(2.28, 0.34, 2.20, 0.56);
  bodyShape.lineTo(1.88, 0.68);
  bodyShape.lineTo(1.05, 0.78);
  bodyShape.lineTo(0.28, 1.18);
  bodyShape.lineTo(-0.88, 1.16);
  bodyShape.lineTo(-1.58, 0.84);
  bodyShape.lineTo(-2.14, 0.76);
  bodyShape.lineTo(-2.24, 0.52);
  bodyShape.closePath();

  const bodyWidth = 1.84;
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: bodyWidth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.06,
  });
  // Center along Z then rotate so profile +X faces forward (+Z)
  bodyGeo.translate(0, 0, -bodyWidth * 0.5);
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.computeVertexNormals();
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyPaintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyPivot.add(bodyMesh);
  geometries.push(bodyGeo);

  // Dark tinted cockpit greenhouse overlay
  const canopyGeo = new THREE.BoxGeometry(1.42, 0.42, 1.92);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.position.set(0, 0.96, -0.22);
  bodyPivot.add(canopy);
  geometries.push(canopyGeo);

  // White racing stripe along hood/roof centerline
  const stripeGeo = new THREE.BoxGeometry(0.22, 0.03, 3.6);
  const stripe = new THREE.Mesh(stripeGeo, rimMat);
  stripe.position.set(0, 0.79, 0.25);
  stripe.rotation.x = 0.07;
  bodyPivot.add(stripe);
  geometries.push(stripeGeo);

  // Carbon front splitter & rear diffuser skirt
  const splitterGeo = new THREE.BoxGeometry(2.04, 0.08, 0.56);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.20, 2.12);
  bodyPivot.add(splitter);
  geometries.push(splitterGeo);

  const floorGeo = new THREE.BoxGeometry(1.98, 0.14, 4.18);
  const floor = new THREE.Mesh(floorGeo, carbonMat);
  floor.position.set(0, 0.24, -0.02);
  bodyPivot.add(floor);
  geometries.push(floorGeo);

  // Rear GT wing + dual uprights + endplates
  const wingGeo = new THREE.BoxGeometry(2.08, 0.06, 0.42);
  const wing = new THREE.Mesh(wingGeo, carbonMat);
  wing.position.set(0, 1.14, -2.02);
  wing.rotation.x = -0.14;
  bodyPivot.add(wing);
  geometries.push(wingGeo);

  const pylonGeo = new THREE.BoxGeometry(0.06, 0.44, 0.24);
  for (const sx of [-0.46, 0.46]) {
    const pylon = new THREE.Mesh(pylonGeo, carbonMat);
    pylon.position.set(sx, 0.92, -1.96);
    bodyPivot.add(pylon);
  }
  geometries.push(pylonGeo);

  const endplateGeo = new THREE.BoxGeometry(0.05, 0.30, 0.50);
  for (const sx of [-1.04, 1.04]) {
    const ep = new THREE.Mesh(endplateGeo, bodyPaintMat);
    ep.position.set(sx, 1.12, -2.02);
    bodyPivot.add(ep);
  }
  geometries.push(endplateGeo);

  // Headlight strips (+Z front)
  const headGeo = new THREE.BoxGeometry(0.42, 0.09, 0.08);
  for (const sx of [-0.64, 0.64]) {
    const hl = new THREE.Mesh(headGeo, headlightMat);
    hl.position.set(sx, 0.56, 2.22);
    bodyPivot.add(hl);
  }
  geometries.push(headGeo);

  // Full-width LED tail/brake bar (-Z rear)
  const tailGeo = new THREE.BoxGeometry(1.66, 0.09, 0.08);
  const tail = new THREE.Mesh(tailGeo, taillightMat);
  tail.position.set(0, 0.66, -2.24);
  bodyPivot.add(tail);
  geometries.push(tailGeo);

  // 4 Wheels (front pair steer + spin; rear pair spin)
  const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.28, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.30, 10);
  rimGeo.rotateZ(Math.PI / 2);
  geometries.push(tireGeo, rimGeo);

  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];
  const wheelCoords: Array<[number, number, number, boolean]> = [
    [-0.98, 0.34, 1.38, true],
    [0.98, 0.34, 1.38, true],
    [-0.98, 0.34, -1.36, false],
    [0.98, 0.34, -1.36, false],
  ];

  for (const [wx, wy, wz, isFront] of wheelCoords) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, wy, wz);
    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinGroup.add(tire, rim);
    steerPivot.add(spinGroup);
    groundPivot.add(steerPivot);
    if (isFront) frontWheelPivots.push(steerPivot);
    wheelMeshes.push(spinGroup);
  }

  let duskStrength = 0.35;

  return {
    group,
    applyState: (state: CarState) => {
      group.position.set(state.x, state.y, state.z);
      group.rotation.order = 'YXZ';
      group.rotation.y = state.heading;
      groundPivot.rotation.order = 'ZXY';
      groundPivot.rotation.x = state.roadPitch;
      groundPivot.rotation.z = state.roadRoll;
      bodyPivot.rotation.order = 'ZXY';
      bodyPivot.rotation.x = state.pitch - state.roadPitch;
      bodyPivot.rotation.z = state.roll - state.roadRoll;

      for (const fp of frontWheelPivots) {
        fp.rotation.y = state.steerAngle;
      }
      for (const wm of wheelMeshes) {
        wm.rotation.x = state.wheelSpin;
      }
      taillightMat.emissiveIntensity = state.braking ? 3.8 : 0.75 + duskStrength * 1.1;
    },
    setDuskGlow: (strength: number) => {
      duskStrength = strength;
      headlightMat.emissiveIntensity = 1.0 + strength * 2.8;
      taillightMat.emissiveIntensity = 0.75 + strength * 1.1;
    },
    setWireframe: (enabled: boolean) => {
      for (const mat of materials) {
        if ('wireframe' in mat) {
          (mat as THREE.MeshStandardMaterial).wireframe = enabled;
          mat.needsUpdate = true;
        }
      }
    },
    dispose: () => {
      shadowTex.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
