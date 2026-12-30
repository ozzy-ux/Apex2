import * as THREE from 'three';
import {
  type CircuitData,
  type TrackSample,
  getTerrainHeight,
  queryNearestTrack,
  queryNearestPit,
  fbm2D,
} from './apexTrackMath';
import type { ProceduralTextureSet } from './apexTextures';

export interface Step1BuildResult {
  group: THREE.Group;
  trackSurface: THREE.Mesh;
  terrainMeshes: THREE.Mesh[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  dispose: () => void;
}

/** Helper to push a vertex into position, normal, uv, color arrays */
function pushVert(
  pos: number[],
  uv: number[],
  col: number[],
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  r: number,
  g: number,
  b: number
) {
  pos.push(x, y, z);
  uv.push(u, v);
  col.push(r, g, b);
}

function buildTrackRibbon(
  circuit: CircuitData,
  textures: ProceduralTextureSet
): { mesh: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.Material } {
  const { samples, totalLength } = circuit;
  const n = samples.length;
  // Cross-section profile across road: left skirt -> left apron -> left center -> crown -> right center -> right apron -> right skirt
  const crossU = [-1.14, -1.04, -0.5, 0.0, 0.5, 1.04, 1.14];
  const crossY = [-0.55, -0.02, 0.015, 0.032, 0.015, -0.02, -0.55];
  const cols = crossU.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const distV = (i === n ? totalLength : s.s) / 9.0;
    const brakeDark = 1.0 - s.brakingIntensity * 0.24;

    for (let j = 0; j < cols; j++) {
      const f = crossU[j];
      const lat = f * s.halfWidth;
      const yOff = crossY[j];

      const x = s.position.x + s.right.x * lat + s.up.x * yOff;
      const y = s.position.y + s.right.y * lat + s.up.y * yOff;
      const z = s.position.z + s.right.z * lat + s.up.z * yOff;

      // Subtle lateral color variation: slightly dusty/warmer shoulders, darker worn center lane
      const edgeFactor = Math.min(1, Math.abs(f));
      const base = j === 0 || j === cols - 1 ? 0.55 : (0.94 + edgeFactor * 0.08) * brakeDark;
      const warmDust = edgeFactor > 0.85 ? 0.04 : 0;

      // Map U in world-proportional repeats across width
      const u = (f * s.halfWidth) / 8.5 + 0.5;
      pushVert(
        positions,
        uvs,
        colors,
        x,
        y,
        z,
        u,
        distV,
        Math.min(1, base + warmDust),
        Math.min(1, base + warmDust * 0.5),
        Math.min(1, base)
      );
    }
  }

  for (let i = 0; i < n; i++) {
    const rowA = i * cols;
    const rowB = (i + 1) * cols;
    for (let j = 0; j < cols - 1; j++) {
      const a = rowA + j;
      const b = rowA + j + 1;
      const c = rowB + j;
      const d = rowB + j + 1;
      // CCW winding when viewed from +Y (right x tangent = +up)
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.025,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.16,
    vertexColors: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'MainAsphaltRibbon';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, geometry, material };
}

function buildRacingLineOverlay(
  circuit: CircuitData,
  textures: ProceduralTextureSet
): { mesh: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.Material } {
  const { samples, totalLength } = circuit;
  const n = samples.length;
  const halfBand = 3.15;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const distV = (i === n ? totalLength : s.s) / 18.0;
    const centerLat = s.racingLineOffset;
    const crownAt = (lat: number) => {
      const ratio = Math.min(1, Math.abs(lat) / s.halfWidth);
      return 0.032 * (1 - ratio * 0.55) + 0.028;
    };

    const shade = 0.85 - s.brakingIntensity * 0.28;
    const latL = centerLat - halfBand;
    const latR = centerLat + halfBand;

    for (const [lat, u] of [
      [latL, 0],
      [latR, 1],
    ]) {
      const yOff = crownAt(lat);
      const x = s.position.x + s.right.x * lat + s.up.x * yOff;
      const y = s.position.y + s.right.y * lat + s.up.y * yOff;
      const z = s.position.z + s.right.z * lat + s.up.z * yOff;
      pushVert(positions, uvs, colors, x, y, z, u, distV, shade, shade, shade);
    }
  }

  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.racingLineMap,
    roughnessMap: textures.racingLineRoughness,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.14,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexColors: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'RubberRacingLine';
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  return { mesh, geometry, material };
}

function buildShoulderVerges(
  circuit: CircuitData,
  textures: ProceduralTextureSet
): { meshes: THREE.Mesh[]; geometries: THREE.BufferGeometry[]; material: THREE.Material } {
  const { samples, totalLength } = circuit;
  const n = samples.length;
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.shoulderMap,
    bumpMap: textures.shoulderBump,
    bumpScale: 0.04,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.16,
    vertexColors: true,
  });

  const meshes: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  for (const side of [-1, 1]) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const v = (i === n ? totalLength : s.s) / 4.2;

      const lat0 = side * (s.halfWidth + 0.16);
      const lat1 = side * (s.halfWidth + 1.45);
      const lat2 = side * (s.halfWidth + 3.90);
      const lat3 = side * (s.halfWidth + 4.95);

      const pitIn = queryNearestPit(
        s.position.x + s.right.x * lat0,
        s.position.z + s.right.z * lat0,
        circuit
      );
      const sinkForPit = side === -1 && pitIn.distance < pitIn.halfWidth + 1.1 ? -0.24 : 0;

      const pt = (lat: number, yOff: number): [number, number, number] => [
        s.position.x + s.right.x * lat + s.up.x * yOff,
        s.position.y + s.right.y * lat + s.up.y * yOff,
        s.position.z + s.right.z * lat + s.up.z * yOff,
      ];

      const p0 = pt(lat0, -0.012 + sinkForPit);
      const p1 = pt(lat1, -0.045 + sinkForPit);
      const p2 = pt(lat2, -0.085 + sinkForPit);
      const p3X = s.position.x + s.right.x * lat3;
      const p3Z = s.position.z + s.right.z * lat3;
      const p3RoadRef = s.position.y + lat3 * Math.sin(s.bankAngle);
      const p3Y = Math.min(getTerrainHeight(p3X, p3Z, circuit) - 0.18, p3RoadRef - 0.24) + sinkForPit;

      const cols: Array<{ p: [number, number, number]; u: number; c: [number, number, number] }> = [
        { p: p0, u: 0.0, c: [0.94, 0.91, 0.86] },
        { p: p1, u: 0.45, c: [0.84, 0.82, 0.72] },
        { p: p2, u: 1.05, c: [0.58, 0.68, 0.46] },
        { p: [p3X, p3Y, p3Z], u: 1.35, c: [0.46, 0.60, 0.36] },
      ];
      if (side === -1) cols.reverse();
      for (const col of cols) {
        const uVal = side === -1 ? 1.35 - col.u : col.u;
        pushVert(positions, uvs, colors, col.p[0], col.p[1], col.p[2], uVal, v, col.c[0], col.c[1], col.c[2]);
      }
    }

    for (let i = 0; i < n; i++) {
      const a = i * 4;
      const b = a + 4;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = side === 1 ? 'RightGravelShoulder' : 'LeftGravelShoulder';
    mesh.receiveShadow = true;
    meshes.push(mesh);
    geometries.push(geometry);
  }

  return { meshes, geometries, material };
}

function buildPitLaneAndApron(
  circuit: CircuitData,
  textures: ProceduralTextureSet
): { meshes: THREE.Mesh[]; geometries: THREE.BufferGeometry[]; materials: THREE.Material[] } {
  const { pitSamples, pitLength } = circuit;
  const n = pitSamples.length;
  const meshes: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // Pit asphalt ribbon (tapers cleanly flush into main straight at entry & exit)
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const crossU = [-1.14, -1.0, 0, 1.0, 1.14];
  const cols = crossU.length;

  for (let i = 0; i < n; i++) {
    const s = pitSamples[i];
    const v = s.s / 9.0;
    const isNearJunction = s.t < 0.12 || s.t > 0.88;
    const junctionBlend =
      s.t < 0.12 ? 1 - s.t / 0.12 : s.t > 0.88 ? (s.t - 0.88) / 0.12 : 0;
    const crossY = isNearJunction
      ? [-0.36, -0.008 * junctionBlend, 0.008, -0.014 * junctionBlend, -0.32]
      : [-0.42, 0.0, 0.015, 0.0, -0.42];
    for (let j = 0; j < cols; j++) {
      const f = crossU[j];
      const lat = f * s.halfWidth;
      const yOff = crossY[j];
      positions.push(
        s.position.x + s.right.x * lat + s.up.x * yOff,
        s.position.y + s.right.y * lat + s.up.y * yOff,
        s.position.z + s.right.z * lat + s.up.z * yOff
      );
      uvs.push((f * s.halfWidth) / 8.5 + 0.5, v);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const rA = i * cols;
    const rB = (i + 1) * cols;
    for (let j = 0; j < cols - 1; j++) {
      indices.push(rA + j, rA + j + 1, rB + j, rA + j + 1, rB + j + 1, rB + j);
    }
  }

  const pitGeo = new THREE.BufferGeometry();
  pitGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  pitGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  pitGeo.setIndex(indices);
  pitGeo.computeVertexNormals();

  const pitMat = new THREE.MeshStandardMaterial({
    color: 0xd6cebe, // warm limestone-slate pit lane tone
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.02,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.16,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const pitMesh = new THREE.Mesh(pitGeo, pitMat);
  pitMesh.name = 'PitLaneAsphalt';
  pitMesh.receiveShadow = true;
  meshes.push(pitMesh);
  geometries.push(pitGeo);
  materials.push(pitMat);

  // Flat service paddock asphalt apron on north side of pit lane with world-scaled UVs (no texture clone!)
  const apronGeo = new THREE.BoxGeometry(178, 0.42, 26);
  const apronUv = apronGeo.attributes.uv as THREE.BufferAttribute;
  const apronNorm = apronGeo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < apronUv.count; i++) {
    const ny = Math.abs(apronNorm.getY(i));
    const nx = Math.abs(apronNorm.getX(i));
    if (ny > 0.5) {
      apronUv.setXY(i, apronUv.getX(i) * 20, apronUv.getY(i) * 3);
    } else if (nx > 0.5) {
      apronUv.setXY(i, apronUv.getX(i) * 3, apronUv.getY(i) * 0.1);
    } else {
      apronUv.setXY(i, apronUv.getX(i) * 20, apronUv.getY(i) * 0.1);
    }
  }
  apronUv.needsUpdate = true;

  const apronMat = new THREE.MeshStandardMaterial({
    color: 0xdcd0b6, // sunlit sandstone paddock terrace tone matching pit garages
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.02,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.name = 'PaddockApron';
  // Top face sits at y = 1.985 (clean 3.5 cm step below pit lane y = 2.020, 6.5 cm above grass terrace)
  apronMesh.position.set(2, 1.775, 51.4);
  apronMesh.receiveShadow = true;
  meshes.push(apronMesh);
  geometries.push(apronGeo);
  materials.push(apronMat);

  // Pit lane solid outer edge line + speed box stencil ("60")
  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xf2ebdb,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(paintMat);

  const lPos: number[] = [];
  const lIdx: number[] = [];
  for (let i = 4; i < n - 4; i++) {
    const s = pitSamples[i];
    const latA = s.halfWidth - 0.35;
    const latB = s.halfWidth - 0.17;
    lPos.push(
      s.position.x + s.right.x * latA,
      s.position.y + 0.036,
      s.position.z + s.right.z * latA,
      s.position.x + s.right.x * latB,
      s.position.y + 0.036,
      s.position.z + s.right.z * latB
    );
  }
  const segCount = n - 8;
  for (let i = 0; i < segCount - 1; i++) {
    const a = i * 2;
    lIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lPos, 3));
  lineGeo.setIndex(lIdx);
  lineGeo.computeVertexNormals();
  const lineMesh = new THREE.Mesh(lineGeo, paintMat);
  lineMesh.name = 'PitLaneBoundaryLine';
  lineMesh.receiveShadow = true;
  meshes.push(lineMesh);
  geometries.push(lineGeo);

  // Painted "60" speed box near pit entry
  const speedIdx = Math.floor(n * 0.24);
  const sp = pitSamples[speedIdx];
  const spGeo = new THREE.PlaneGeometry(5.6, 5.2);
  spGeo.rotateX(-Math.PI / 2);
  const spMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.pitSpeedMap,
    transparent: true,
    depthWrite: false,
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const spMesh = new THREE.Mesh(spGeo, spMat);
  spMesh.name = 'PitSpeedStencil';
  spMesh.position.set(sp.position.x, sp.position.y + 0.04, sp.position.z);
  spMesh.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
  spMesh.receiveShadow = true;
  meshes.push(spMesh);
  geometries.push(spGeo);
  materials.push(spMat);

  void pitLength;
  return { meshes, geometries, materials };
}

function buildTrackMarkings(
  circuit: CircuitData,
  textures: ProceduralTextureSet
): { meshes: THREE.Mesh[]; geometries: THREE.BufferGeometry[]; materials: THREE.Material[] } {
  const { samples } = circuit;
  const n = samples.length;
  const meshes: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const whitePaintMat = new THREE.MeshStandardMaterial({
    color: 0xe6e4dc,
    roughness: 0.76,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(whitePaintMat);

  // Left & Right continuous FIA white boundary lines (dashed across pit entry & exit mouths on left side!)
  const isPitMouthLeft = (s: TrackSample) =>
    s.position.z > 74 &&
    ((s.position.x > -148 && s.position.x < -112) || (s.position.x > 116 && s.position.x < 158));

  for (const side of [-1, 1]) {
    const pos: number[] = [];
    const idx: number[] = [];
    const lineWidth = 0.22;
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const latIn = side * (s.halfWidth - 0.34);
      const latOut = side * (s.halfWidth - 0.34 + lineWidth);
      const latA = side === 1 ? latIn : latOut;
      const latB = side === 1 ? latOut : latIn;
      const yOff = 0.036;
      pos.push(
        s.position.x + s.right.x * latA + s.up.x * yOff,
        s.position.y + s.right.y * latA + s.up.y * yOff,
        s.position.z + s.right.z * latA + s.up.z * yOff,
        s.position.x + s.right.x * latB + s.up.x * yOff,
        s.position.y + s.right.y * latB + s.up.y * yOff,
        s.position.z + s.right.z * latB + s.up.z * yOff
      );
    }
    for (let i = 0; i < n; i++) {
      if (side === -1 && isPitMouthLeft(samples[i]) && i % 2 === 1) continue;
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, whitePaintMat);
    mesh.name = side === 1 ? 'RightBoundaryLine' : 'LeftBoundaryLine';
    mesh.receiveShadow = true;
    meshes.push(mesh);
    geometries.push(geo);
  }

  // Checkered Start/Finish Line at sample index 0 (framed cleanly inside white boundary lines)
  const sf: TrackSample = samples[0];
  const sfGeo = new THREE.PlaneGeometry(sf.halfWidth * 1.82, 3.1);
  sfGeo.rotateX(-Math.PI / 2);
  const sfMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.checkeredMap,
    roughness: 0.72,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const sfMesh = new THREE.Mesh(sfGeo, sfMat);
  sfMesh.name = 'StartFinishCheckeredLine';
  sfMesh.position.set(sf.position.x, sf.position.y + 0.066, sf.position.z);
  // Align plane width with right vector and length with tangent
  const sfHeading = Math.atan2(sf.tangent.x, sf.tangent.z);
  sfMesh.rotation.y = sfHeading;
  sfMesh.receiveShadow = true;
  meshes.push(sfMesh);
  geometries.push(sfGeo);
  materials.push(sfMat);

  // Staggered P1-P12 Starting Grid Brackets behind Start/Finish line
  const gridGroupPos: number[] = [];
  const gridIndices: number[] = [];
  let vCursor = 0;

  const addQuad = (
    sample: TrackSample,
    latCenter: number,
    fwdOffset: number,
    w: number,
    l: number,
    yExtra = 0.068
  ) => {
    const hw = w * 0.5;
    const hl = l * 0.5;
    const corners: [number, number][] = [
      [-hw, -hl],
      [hw, -hl],
      [-hw, hl],
      [hw, hl],
    ];
    for (const [cx, cz] of corners) {
      const lat = latCenter + cx;
      const fwd = fwdOffset + cz;
      gridGroupPos.push(
        sample.position.x + sample.right.x * lat + sample.tangent.x * fwd + sample.up.x * yExtra,
        sample.position.y + sample.right.y * lat + sample.tangent.y * fwd + sample.up.y * yExtra,
        sample.position.z + sample.right.z * lat + sample.tangent.z * fwd + sample.up.z * yExtra
      );
    }
    gridIndices.push(
      vCursor,
      vCursor + 1,
      vCursor + 2,
      vCursor + 1,
      vCursor + 3,
      vCursor + 2
    );
    vCursor += 4;
  };

  for (let slot = 0; slot < 12; slot++) {
    const metersBack = 7.5 + slot * 7.8;
    const sampleBackIdx = (n - Math.round((metersBack / circuit.totalLength) * n)) % n;
    const gs = samples[sampleBackIdx];
    const sideSign = slot % 2 === 0 ? -1 : 1; // P1 on inside-left (-right)
    const latCenter = sideSign * 2.45;
    const boxW = 2.25;
    const lineT = 0.16;
    const sideLen = 1.6;
    // Front bar + two side ticks forming classic FIA grid box
    addQuad(gs, latCenter, 0.0, boxW, lineT);
    addQuad(gs, latCenter - (boxW * 0.5 - lineT * 0.5), -sideLen * 0.5, lineT, sideLen);
    addQuad(gs, latCenter + (boxW * 0.5 - lineT * 0.5), -sideLen * 0.5, lineT, sideLen);
  }

  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridGroupPos, 3));
  gridGeo.setIndex(gridIndices);
  gridGeo.computeVertexNormals();
  const gridMesh = new THREE.Mesh(gridGeo, whitePaintMat);
  gridMesh.name = 'StartingGridBoxes';
  gridMesh.receiveShadow = true;
  meshes.push(gridMesh);
  geometries.push(gridGeo);

  // Subtle dashed pit-lane exit blend line near Turn 1 approach
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0xe6e3db,
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(dashMat);

  return { meshes, geometries, materials };
}

function buildTerrainLayer(
  circuit: CircuitData,
  textures: ProceduralTextureSet,
  name: string,
  width: number,
  depth: number,
  segX: number,
  segZ: number,
  yShift: number,
  isOuterSkirt: boolean,
  centerZ = 0
): { mesh: THREE.Mesh; geometry: THREE.BufferGeometry; material: THREE.Material } {
  const geometry = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const cMownLight = new THREE.Color('#6eab35');
  const cMownDark = new THREE.Color('#538e2d');
  const cMeadow = new THREE.Color('#4e8a32');
  const cGoldenMeadow = new THREE.Color('#bfa42c');
  const cAutumnFloor = new THREE.Color('#c97e2a');
  const cDryVerge = new THREE.Color('#baa55c');
  const cForestSlope = new THREE.Color('#366b38');
  const cHighRock = new THREE.Color('#9b8f74');
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i) + centerZ;

    let y = getTerrainHeight(x, z, circuit);
    // Keep outer skirt cleanly recessed well below the entire inner detailed patch so coarse
    // outer-mountain triangles never bridge upward through steep banked hairpins or crests.
    if (isOuterSkirt && Math.abs(x) < 620 && Math.abs(z + 195) < 510) {
      y -= 22.0;
    } else if (isOuterSkirt && Math.abs(x) < 660 && Math.abs(z + 195) < 550) {
      y -= 6.0;
    } else if (isOuterSkirt) {
      y += yShift;
    }

    posAttr.setY(i, y);

    // *The Witness* sunlit biome vertex coloring matching the feathery leaf-cloud groves
    const nLarge = fbm2D(x * 0.008 + 3.1, z * 0.008 - 11.7, 3);
    const nFine = fbm2D(x * 0.032 - 5.2, z * 0.032 + 7.9, 2);

    const nearest = queryNearestTrack(x, z, circuit);
    const pit = queryNearestPit(x, z, circuit);

    // Subtle sunlit alternating lawn stripes in infield
    const stripeWave = Math.sin(x * 0.42);
    const infieldZone = nearest.distance < 78 && y < 22 ? 1 : 0;

    if (infieldZone && nearest.distance < 42) {
      tmp.copy(stripeWave > 0 ? cMownLight : cMownDark);
    } else {
      tmp.copy(cMeadow);
    }

    // Broad warm golden-wheat meadows weaving between emerald grass patches
    const goldMix = THREE.MathUtils.clamp((nLarge - 0.36) * 0.92, 0, 0.72);
    tmp.lerp(cGoldenMeadow, goldMix);
    tmp.lerp(cDryVerge, THREE.MathUtils.clamp((nFine - 0.56) * 0.36, 0, 0.35));

    // Warm autumn ochre leaf-carpet beneath the west/northwest golden-orange birch grove!
    const biomeNoise = fbm2D(x * 0.0042 + 2.7, z * 0.0042 - 1.9, 2);
    const westBias = x < -45 ? Math.min(0.45, (-45 - x) / 360) : -0.10;
    const autumnFloorT = THREE.MathUtils.clamp((biomeNoise + westBias - 0.66) * 3.8, 0, 0.78);
    if (autumnFloorT > 0) {
      tmp.lerp(cAutumnFloor, autumnFloorT);
    }

    // Sun-baked sandy verge edge right outside trackside gravel shoulder
    if (nearest.distance < nearest.sample.halfWidth + 7.5 || pit.distance < pit.halfWidth + 4.5) {
      const edgeT = 1 - Math.max(0, (nearest.distance - (nearest.sample.halfWidth + 1.5)) / 6.0);
      tmp.lerp(cDryVerge, THREE.MathUtils.clamp(edgeT * 0.58, 0, 0.58));
    }

    // Deeper lush emerald-sage outer hillsides & ridges
    const radial = Math.hypot(x * 0.80, (z + 185) * 0.92);
    if (radial > 520 || y > 30) {
      const forestT = Math.min(1, Math.max((radial - 520) / 260, (y - 30) / 42));
      tmp.lerp(cForestSlope, forestT * 0.68);
    }

    // Warm pale sandstone limestone on tallest distant ridge peaks
    if (y > 82) {
      const rockT = Math.min(1, (y - 82) / 95);
      tmp.lerp(cHighRock, rockT * 0.55);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  // Scale UVs on terrain layers so grass texel density stays consistent across the 3 km valley
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;
  const uvScale = isOuterSkirt ? 96 / 28 : 44 / 28;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uvAttr.getX(i) * uvScale, uvAttr.getY(i) * uvScale);
  }
  uvAttr.needsUpdate = true;

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.grassMap,
    bumpMap: textures.grassBump,
    bumpScale: isOuterSkirt ? 0.04 : 0.08,
    roughnessMap: textures.grassRoughness,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.22,
    vertexColors: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.z = centerZ;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, geometry, material };
}

/**
 * Assembles the complete Step 1 Track Surface & Terrain Foundation group.
 */
export function buildStep1Circuit(
  circuit: CircuitData,
  textures: ProceduralTextureSet,
  isMobile = false
): Step1BuildResult {
  const group = new THREE.Group();
  group.name = 'ApexValley_Step1_Foundation';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Detailed inner circuit terrain + seamless outer mountain valley skirt covering 3 km loop
  const innerSegX = isMobile ? 128 : 192;
  const innerSegZ = isMobile ? 104 : 160;
  const outerSeg = isMobile ? 56 : 88;
  const innerTerrain = buildTerrainLayer(
    circuit,
    textures,
    'InnerCircuitTerrain',
    1280,
    1060,
    innerSegX,
    innerSegZ,
    0,
    false,
    -195
  );
  const outerTerrain = buildTerrainLayer(
    circuit,
    textures,
    'OuterValleyMountains',
    3800,
    3800,
    outerSeg,
    outerSeg,
    -0.65,
    true,
    -195
  );
  group.add(outerTerrain.mesh, innerTerrain.mesh);
  geometries.push(outerTerrain.geometry, innerTerrain.geometry);
  materials.push(outerTerrain.material, innerTerrain.material);

  // 2. Main asphalt track ribbon
  const track = buildTrackRibbon(circuit, textures);
  group.add(track.mesh);
  geometries.push(track.geometry);
  materials.push(track.material);

  // 3. Crushed-stone trackside shoulder verges (seam-hiding asphalt -> grass blend)
  const shoulders = buildShoulderVerges(circuit, textures);
  shoulders.meshes.forEach((m) => group.add(m));
  geometries.push(...shoulders.geometries);
  materials.push(shoulders.material);

  // 4. Rubberized apex-hugging racing line decal ribbon
  const racingLine = buildRacingLineOverlay(circuit, textures);
  group.add(racingLine.mesh);
  geometries.push(racingLine.geometry);
  materials.push(racingLine.material);

  // 5. Pit lane asphalt & flat paddock apron
  const pit = buildPitLaneAndApron(circuit, textures);
  pit.meshes.forEach((m) => group.add(m));
  geometries.push(...pit.geometries);
  materials.push(...pit.materials);

  // 6. Painted FIA track markings (white boundary lines, checkered start/finish, P1-P12 grid)
  const markings = buildTrackMarkings(circuit, textures);
  markings.meshes.forEach((m) => group.add(m));
  geometries.push(...markings.geometries);
  materials.push(...markings.materials);

  return {
    group,
    trackSurface: track.mesh,
    terrainMeshes: [innerTerrain.mesh, outerTerrain.mesh],
    materials,
    geometries,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
