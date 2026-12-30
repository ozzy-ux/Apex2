import * as THREE from 'three';
import type { CircuitData } from './apexTrackMath';
import {
  buildTracksideLayout,
  type BroadcastTowerSpec,
  type FlagpoleSpec,
  type FloodlightMastSpec,
  type SponsorBoardSpec,
  type TimingPylonSpec,
  type TracksideLayout,
  type TracksidePrebuiltLayouts,
  type WindsockSpec,
} from './tracksideMath';
import type { TracksideTextureSet } from './tracksideTextures';
import { batchStaticMeshes } from './meshBatch';
import { remapGeometryUvToRect, type AtlasUvRect } from './atlas';

export interface Step4BuildResult {
  group: THREE.Group;
  layout: TracksideLayout;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  setDuskGlow: (strength: number) => void;
  dispose: () => void;
}

interface SharedMats {
  concrete: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  aluminum: THREE.MeshStandardMaterial;
  redAccent: THREE.MeshStandardMaterial;
  ledFace: THREE.MeshStandardMaterial;
  pylonScreen: THREE.MeshStandardMaterial;
  tallyRed: THREE.MeshStandardMaterial;
  sponsorMat: THREE.MeshStandardMaterial;
  flagMat: THREE.MeshStandardMaterial;
  windsockMat: THREE.MeshStandardMaterial;
}

function buildSponsorBoard(
  spec: SponsorBoardSpec,
  mats: SharedMats,
  geometries: THREE.BufferGeometry[],
  sponsorRects: AtlasUvRect[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = spec.id;
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.rotationY;

  const frontMat = mats.sponsorMat;
  const uvRect = sponsorRects[spec.brandIndex % sponsorRects.length];

  if (spec.kind === 'pitwall') {
    const panelGeo = new THREE.BoxGeometry(spec.width, spec.height, 0.08);
    remapGeometryUvToRect(panelGeo, uvRect, [4]);
    geometries.push(panelGeo);
    const panel = new THREE.Mesh(panelGeo, [
      mats.darkSteel,
      mats.darkSteel,
      mats.darkSteel,
      mats.darkSteel,
      frontMat,
      mats.darkSteel,
    ]);
    panel.position.y = spec.height * 0.5;
    g.add(panel);
    return g;
  }

  // Trackside free-standing portal-framed double-sided sponsor hoarding
  const legSpread = spec.width * 0.5 + 0.1;
  const footGeo = new THREE.BoxGeometry(0.62, 1.6, 1.25);
  const postGeo = new THREE.BoxGeometry(0.16, spec.height + 0.58, 0.16);
  const braceGeo = new THREE.BoxGeometry(0.1, spec.height + 0.25, 0.1);
  const boardGeo = new THREE.BoxGeometry(spec.width, spec.height, 0.16);
  remapGeometryUvToRect(boardGeo, uvRect, [4, 5]);
  geometries.push(footGeo, postGeo, braceGeo, boardGeo);

  for (const sx of [-legSpread, legSpread]) {
    const foot = new THREE.Mesh(footGeo, mats.concrete);
    foot.position.set(sx, -0.46, 0);
    foot.receiveShadow = true;
    g.add(foot);

    const post = new THREE.Mesh(postGeo, mats.darkSteel);
    post.position.set(sx, (spec.height + 0.58) * 0.5, 0);
    post.castShadow = true;
    g.add(post);

    const brace = new THREE.Mesh(braceGeo, mats.darkSteel);
    brace.position.set(sx, (spec.height + 0.2) * 0.45, -0.52);
    brace.rotation.x = 0.44;
    g.add(brace);
  }

  const board = new THREE.Mesh(boardGeo, [
    mats.darkSteel,
    mats.darkSteel,
    mats.darkSteel,
    mats.darkSteel,
    frontMat,
    frontMat,
  ]);
  board.position.set(0, spec.height * 0.5 + 0.42, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  g.add(board);

  return g;
}

function buildFloodlightMast(
  spec: FloodlightMastSpec,
  mats: SharedMats,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = spec.id;
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.rotationY;

  // Octagonal concrete anchor plinth
  const plinthGeo = new THREE.CylinderGeometry(1.15, 1.45, 1.5, 8);
  const plinth = new THREE.Mesh(plinthGeo, mats.concrete);
  plinth.position.y = 0.5;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Base flange plate
  const flangeGeo = new THREE.CylinderGeometry(0.72, 0.78, 0.22, 10);
  const flange = new THREE.Mesh(flangeGeo, mats.darkSteel);
  flange.position.y = 1.32;
  g.add(flange);

  // Tapered galvanized steel mast pole
  const poleH = spec.height;
  const poleGeo = new THREE.CylinderGeometry(0.24, 0.52, poleH, 10);
  const pole = new THREE.Mesh(poleGeo, mats.steel);
  pole.position.y = 1.35 + poleH * 0.5;
  pole.castShadow = true;
  g.add(pole);

  // Vertical maintenance ladder rail along rear of mast
  const ladderGeo = new THREE.BoxGeometry(0.32, poleH - 2.0, 0.14);
  const ladder = new THREE.Mesh(ladderGeo, mats.darkSteel);
  ladder.position.set(0, 1.35 + poleH * 0.5, -0.44);
  g.add(ladder);

  // Angled top stadium floodlight rack frame (tilted downward ~22° toward asphalt!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.35 + poleH + 0.2, 0.45);
  headGroup.rotation.x = 0.38;

  const armGeo = new THREE.BoxGeometry(5.6, 0.24, 0.36);
  for (const ry of [-0.62, 0.62]) {
    const arm = new THREE.Mesh(armGeo, mats.darkSteel);
    arm.position.y = ry;
    headGroup.add(arm);
  }
  const uprightGeo = new THREE.BoxGeometry(0.22, 1.85, 0.34);
  for (const ux of [-2.4, 0, 2.4]) {
    const up = new THREE.Mesh(uprightGeo, mats.darkSteel);
    up.position.x = ux;
    headGroup.add(up);
  }

  // 8 individual LED floodlight heads (2 rows x 4 across) with visors and emissive lenses
  const houseGeo = new THREE.BoxGeometry(1.06, 0.62, 0.44);
  const lensGeo = new THREE.PlaneGeometry(0.92, 0.48);
  const visorGeo = new THREE.BoxGeometry(1.08, 0.06, 0.36);
  for (const ry of [-0.62, 0.62]) {
    for (let i = 0; i < 4; i++) {
      const lx = -1.95 + i * 1.3;
      const housing = new THREE.Mesh(houseGeo, mats.darkSteel);
      housing.position.set(lx, ry, 0.18);
      housing.castShadow = true;
      headGroup.add(housing);

      const lens = new THREE.Mesh(lensGeo, mats.ledFace);
      lens.position.set(lx, ry, 0.415);
      headGroup.add(lens);

      const visor = new THREE.Mesh(visorGeo, mats.darkSteel);
      visor.position.set(lx, ry + 0.32, 0.38);
      headGroup.add(visor);
    }
  }
  g.add(headGroup);

  geometries.push(plinthGeo, flangeGeo, poleGeo, ladderGeo, armGeo, uprightGeo, houseGeo, lensGeo, visorGeo);
  return g;
}

function buildTimingPylon(
  spec: TimingPylonSpec,
  mats: SharedMats,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'DigitalTimingPylon';
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.rotationY;

  const H = spec.height;

  // Tiered concrete foundation plinth
  const baseGeo = new THREE.BoxGeometry(4.8, 1.35, 3.6);
  const base = new THREE.Mesh(baseGeo, mats.concrete);
  base.position.y = 0.68;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  // Structural dark steel pedestal collar
  const collarGeo = new THREE.BoxGeometry(3.8, 2.2, 2.4);
  const collar = new THREE.Mesh(collarGeo, mats.darkSteel);
  collar.position.y = 2.45;
  collar.castShadow = true;
  g.add(collar);

  // Sleek tall monolith housing body
  const screenH = H - 5.2;
  const bodyGeo = new THREE.BoxGeometry(3.85, screenH, 1.72);
  const body = new THREE.Mesh(bodyGeo, mats.darkSteel);
  body.position.y = 3.55 + screenH * 0.5;
  body.castShadow = true;
  g.add(body);

  // Architectural side aluminum bevel fins framing the LED display
  const finGeo = new THREE.BoxGeometry(0.28, screenH + 0.9, 1.95);
  for (const fx of [-2.02, 2.02]) {
    const fin = new THREE.Mesh(finGeo, mats.aluminum);
    fin.position.set(fx, 3.55 + screenH * 0.5, 0);
    fin.castShadow = true;
    g.add(fin);
  }

  // Twin bright vertical LED timing screens (front & rear faces so visible from pit lane & Turn 1!)
  const screenGeo = new THREE.PlaneGeometry(3.55, screenH - 0.6);
  const frontScreen = new THREE.Mesh(screenGeo, mats.pylonScreen);
  frontScreen.position.set(0, 3.55 + screenH * 0.5, 0.88);
  g.add(frontScreen);

  const rearScreen = new THREE.Mesh(screenGeo, mats.pylonScreen);
  rearScreen.position.set(0, 3.55 + screenH * 0.5, -0.88);
  rearScreen.rotation.y = Math.PI;
  g.add(rearScreen);

  // Bold crimson top cap crown & lightning spire
  const capGeo = new THREE.BoxGeometry(4.45, 0.95, 2.15);
  const cap = new THREE.Mesh(capGeo, mats.redAccent);
  cap.position.y = 3.55 + screenH + 0.45;
  cap.castShadow = true;
  g.add(cap);

  const spireGeo = new THREE.CylinderGeometry(0.05, 0.1, 2.8, 8);
  const spire = new THREE.Mesh(spireGeo, mats.steel);
  spire.position.y = 3.55 + screenH + 2.3;
  g.add(spire);

  const beaconGeo = new THREE.SphereGeometry(0.16, 8, 8);
  const beacon = new THREE.Mesh(beaconGeo, mats.tallyRed);
  beacon.position.y = 3.55 + screenH + 3.72;
  g.add(beacon);

  geometries.push(baseGeo, collarGeo, bodyGeo, finGeo, screenGeo, capGeo, spireGeo, beaconGeo);
  return g;
}

function buildBroadcastTower(
  spec: BroadcastTowerSpec,
  mats: SharedMats,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = spec.id;
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.rotationY;

  const H = spec.height;
  const footGeo = new THREE.BoxGeometry(0.9, 2.0, 0.9);
  const legGeo = new THREE.BoxGeometry(0.18, H, 0.18);
  const rungGeo = new THREE.BoxGeometry(2.6, 0.12, 0.12);
  const deckGeo = new THREE.BoxGeometry(3.6, 0.34, 3.6);
  const railGeo = new THREE.BoxGeometry(3.6, 0.08, 0.08);
  const postGeo = new THREE.BoxGeometry(0.1, 1.15, 0.1);
  const canopyPostGeo = new THREE.BoxGeometry(0.12, 2.6, 0.12);
  const canopyGeo = new THREE.BoxGeometry(4.1, 0.16, 4.1);
  geometries.push(footGeo, legGeo, rungGeo, deckGeo, railGeo, postGeo, canopyPostGeo, canopyGeo);

  // 4 steel lattice legs on deep concrete pads anchored into sloped hillsides
  const half = 1.25;
  for (const [lx, lz] of [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ]) {
    const foot = new THREE.Mesh(footGeo, mats.concrete);
    foot.position.set(lx, -0.42, lz);
    foot.receiveShadow = true;
    g.add(foot);

    const leg = new THREE.Mesh(legGeo, mats.steel);
    leg.position.set(lx, H * 0.5, lz);
    leg.castShadow = true;
    g.add(leg);
  }

  // Horizontal cross-ties up the tower shaft
  const tiers = 3;
  for (let t = 1; t <= tiers; t++) {
    const ty = (t / (tiers + 1)) * H;
    for (const lz of [-half, half]) {
      const r = new THREE.Mesh(rungGeo, mats.darkSteel);
      r.position.set(0, ty, lz);
      g.add(r);
    }
    for (const lx of [-half, half]) {
      const r = new THREE.Mesh(rungGeo, mats.darkSteel);
      r.position.set(lx, ty, 0);
      r.rotation.y = Math.PI / 2;
      g.add(r);
    }
  }

  // Elevated operator platform deck & safety railing
  const deck = new THREE.Mesh(deckGeo, mats.darkSteel);
  deck.position.y = H;
  deck.castShadow = true;
  g.add(deck);

  for (const rz of [-1.72, 1.72]) {
    const barTop = new THREE.Mesh(railGeo, mats.aluminum);
    barTop.position.set(0, H + 1.12, rz);
    g.add(barTop);
    const barMid = new THREE.Mesh(railGeo, mats.aluminum);
    barMid.position.set(0, H + 0.58, rz);
    g.add(barMid);
  }
  for (const rx of [-1.72, 1.72]) {
    const barTop = new THREE.Mesh(railGeo, mats.aluminum);
    barTop.position.set(rx, H + 1.12, 0);
    barTop.rotation.y = Math.PI / 2;
    g.add(barTop);
    const barMid = new THREE.Mesh(railGeo, mats.aluminum);
    barMid.position.set(rx, H + 0.58, 0);
    barMid.rotation.y = Math.PI / 2;
    g.add(barMid);
  }
  for (const [px, pz] of [
    [-1.72, -1.72],
    [1.72, -1.72],
    [-1.72, 1.72],
    [1.72, 1.72],
  ]) {
    const p = new THREE.Mesh(postGeo, mats.aluminum);
    p.position.set(px, H + 0.6, pz);
    g.add(p);

    const cp = new THREE.Mesh(canopyPostGeo, mats.darkSteel);
    cp.position.set(px, H + 1.35, pz);
    g.add(cp);
  }

  // Sun shade canopy roof
  const canopy = new THREE.Mesh(canopyGeo, mats.steel);
  canopy.position.set(0, H + 2.7, 0);
  canopy.rotation.x = 0.08;
  canopy.castShadow = true;
  g.add(canopy);

  // Mounted broadcast TV camera on tripod aimed directly down-line (+Z)
  const tripodGeo = new THREE.CylinderGeometry(0.08, 0.28, 1.35, 6);
  const tripod = new THREE.Mesh(tripodGeo, mats.darkSteel);
  tripod.position.set(0, H + 0.85, 0.65);
  g.add(tripod);

  const camBodyGeo = new THREE.BoxGeometry(0.46, 0.42, 0.86);
  const camBody = new THREE.Mesh(camBodyGeo, mats.darkSteel);
  camBody.position.set(0, H + 1.62, 0.72);
  g.add(camBody);

  const lensGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.62, 12);
  lensGeo.rotateX(Math.PI / 2);
  const lens = new THREE.Mesh(lensGeo, mats.aluminum);
  lens.position.set(0, H + 1.62, 1.38);
  g.add(lens);

  const tallyGeo = new THREE.SphereGeometry(0.065, 8, 8);
  const tally = new THREE.Mesh(tallyGeo, mats.tallyRed);
  tally.position.set(0, H + 1.88, 1.04);
  g.add(tally);

  geometries.push(tripodGeo, camBodyGeo, lensGeo, tallyGeo);
  return g;
}

function createWavingFlagGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 12, 4);
  // Shift so hoist edge sits cleanly at x = 0
  geo.translate(width * 0.5, 0, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = x / width;
    const wave = Math.sin(u * Math.PI * 2.2) * 0.22 * u + Math.sin(u * Math.PI * 4.4 + y) * 0.04 * u;
    const droop = -u * u * 0.28;
    pos.setZ(i, wave);
    pos.setY(i, y + droop);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildFlagpole(
  spec: FlagpoleSpec,
  mats: SharedMats,
  geometries: THREE.BufferGeometry[],
  flagGeos: THREE.PlaneGeometry[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = spec.id;
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.rotationY;

  const plinthGeo = new THREE.CylinderGeometry(0.45, 0.56, 0.55, 8);
  const plinth = new THREE.Mesh(plinthGeo, mats.concrete);
  plinth.position.y = 0.15;
  g.add(plinth);

  const poleGeo = new THREE.CylinderGeometry(0.06, 0.13, spec.height, 8);
  const pole = new THREE.Mesh(poleGeo, mats.aluminum);
  pole.position.y = 0.3 + spec.height * 0.5;
  pole.castShadow = true;
  g.add(pole);

  const finialGeo = new THREE.SphereGeometry(0.14, 8, 8);
  const finial = new THREE.Mesh(finialGeo, mats.redAccent);
  finial.position.y = 0.35 + spec.height + 0.08;
  g.add(finial);

  const flag = new THREE.Mesh(flagGeos[spec.designIndex % flagGeos.length], mats.flagMat);
  flag.position.set(0.08, spec.height - 0.85, 0);
  flag.castShadow = true;
  g.add(flag);

  geometries.push(plinthGeo, poleGeo, finialGeo);
  return g;
}

function buildWindsock(
  spec: WindsockSpec,
  mats: SharedMats,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = spec.id;
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.rotationY;

  const plinthGeo = new THREE.CylinderGeometry(0.42, 0.52, 0.5, 8);
  const plinth = new THREE.Mesh(plinthGeo, mats.concrete);
  plinth.position.y = 0.15;
  g.add(plinth);

  const poleGeo = new THREE.CylinderGeometry(0.06, 0.11, spec.height, 8);
  const pole = new THREE.Mesh(poleGeo, mats.steel);
  pole.position.y = 0.25 + spec.height * 0.5;
  pole.castShadow = true;
  g.add(pole);

  // Horizontal pivot boom + open wire hoop
  const boomGeo = new THREE.BoxGeometry(0.65, 0.06, 0.06);
  const boom = new THREE.Mesh(boomGeo, mats.darkSteel);
  boom.position.set(0.32, spec.height + 0.15, 0);
  g.add(boom);

  const hoopGeo = new THREE.TorusGeometry(0.42, 0.035, 6, 16);
  hoopGeo.rotateY(Math.PI / 2);
  const hoop = new THREE.Mesh(hoopGeo, mats.darkSteel);
  hoop.position.set(0.65, spec.height + 0.15, 0);
  g.add(hoop);

  // Tapered drooping striped windsock cone
  const sockGeo = new THREE.CylinderGeometry(0.18, 0.42, 2.75, 16, 1, true);
  sockGeo.rotateZ(-Math.PI / 2 - 0.22); // slight breeze droop
  const sock = new THREE.Mesh(sockGeo, mats.windsockMat);
  sock.position.set(1.98, spec.height - 0.16, 0);
  sock.castShadow = true;
  g.add(sock);

  geometries.push(plinthGeo, poleGeo, boomGeo, hoopGeo, sockGeo);
  return g;
}

/**
 * Assembles the complete Step 4 Trackside Signage, Floodlights, Timing Pylon,
 * Broadcast Towers, Ceremonial Flags & Windsocks layer.
 */
export function buildStep4Trackside(
  circuit: CircuitData,
  tex: TracksideTextureSet,
  prebuilt?: TracksidePrebuiltLayouts
): Step4BuildResult {
  const group = new THREE.Group();
  group.name = 'ApexValley_Step4_Trackside';

  const layout = buildTracksideLayout(circuit, prebuilt);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const sponsorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.sponsorAtlasMap,
    roughness: 0.48,
    metalness: 0.14,
  });

  const flagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.flagAtlasMap,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const mats: SharedMats = {
    concrete: new THREE.MeshStandardMaterial({
      color: 0xc2beb6,
      roughness: 0.9,
      metalness: 0.02,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x6f7782,
      roughness: 0.38,
      metalness: 0.82,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x22262d,
      roughness: 0.46,
      metalness: 0.68,
    }),
    aluminum: new THREE.MeshStandardMaterial({
      color: 0xc4cad2,
      roughness: 0.32,
      metalness: 0.86,
    }),
    redAccent: new THREE.MeshStandardMaterial({
      color: 0xc43227,
      roughness: 0.42,
      metalness: 0.25,
    }),
    ledFace: new THREE.MeshStandardMaterial({
      color: 0xeef5ff,
      map: tex.ledMatrixMap,
      emissive: 0xfff3dc,
      emissiveIntensity: 0.15,
      roughness: 0.2,
    }),
    pylonScreen: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.timingPylonMap,
      emissive: 0xffffff,
      emissiveMap: tex.timingPylonMap,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    }),
    tallyRed: new THREE.MeshStandardMaterial({
      color: 0xff2f26,
      emissive: 0xff2f26,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    }),
    sponsorMat,
    flagMat,
    windsockMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.windsockMap,
      roughness: 0.82,
      side: THREE.DoubleSide,
    }),
  };

  materials.push(
    mats.concrete,
    mats.steel,
    mats.darkSteel,
    mats.aluminum,
    mats.redAccent,
    mats.ledFace,
    mats.pylonScreen,
    mats.tallyRed,
    mats.windsockMat,
    mats.sponsorMat,
    mats.flagMat
  );

  // Build all sponsor hoardings + pit wall branding
  for (const sb of layout.sponsorBoards) {
    group.add(buildSponsorBoard(sb, mats, geometries, tex.sponsorAtlasRects));
  }

  // Build stadium floodlight masts
  for (const fm of layout.floodlights) {
    group.add(buildFloodlightMast(fm, mats, geometries));
  }

  // Build freestanding digital timing tower pylon
  group.add(buildTimingPylon(layout.timingPylon, mats, geometries));

  // Build TV broadcast camera towers
  for (const bt of layout.broadcastTowers) {
    group.add(buildBroadcastTower(bt, mats, geometries));
  }

  // Build ceremonial waving flagpoles with atlas-remapped UVs sharing one sculpted cloth template
  const baseFlagGeo = createWavingFlagGeometry(3.4, 2.05);
  const flagGeos = tex.flagAtlasRects.map((rect) => {
    const fg = baseFlagGeo.clone();
    remapGeometryUvToRect(fg, rect);
    geometries.push(fg);
    return fg;
  });
  baseFlagGeo.dispose();
  for (const fp of layout.flagpoles) {
    group.add(buildFlagpole(fp, mats, geometries, flagGeos));
  }

  // Build aviation windsocks
  for (const ws of layout.windsocks) {
    group.add(buildWindsock(ws, mats, geometries));
  }

  // Lightweight dusk fill pools under key floodlight clusters (0 intensity in daytime!)
  const duskLights: THREE.PointLight[] = [
    new THREE.PointLight(0xffe8c8, 0, 110, 1.4), // Start Grid & Main Straight
    new THREE.PointLight(0xffe4bc, 0, 95, 1.4),  // Pit Lane Apron
    new THREE.PointLight(0xffe8c8, 0, 120, 1.4), // Turn 1 Hairpin Apex
  ];
  duskLights[0].position.set(16, 20, 92);
  duskLights[1].position.set(-6, 17, 66);
  duskLights[2].position.set(248, 22, 62);
  duskLights.forEach((l) => {
    l.visible = false;
    group.add(l);
  });

  // Merge repeated static single-material trackside prop meshes (floodlights, towers, frames, poles)
  batchStaticMeshes(group, geometries);

  const setDuskGlow = (strength: number) => {
    const isDusk = strength > 0.5;
    mats.ledFace.emissiveIntensity = isDusk ? 4.6 : strength > 0.2 ? 0.5 : 0.08;
    mats.pylonScreen.emissiveIntensity = isDusk ? 2.15 : 0.58;
    mats.tallyRed.emissiveIntensity = isDusk ? 3.0 : 1.3;
    const poolIntensity = isDusk ? 265 : 0;
    duskLights[0].intensity = poolIntensity;
    duskLights[1].intensity = poolIntensity * 0.9;
    duskLights[2].intensity = poolIntensity * 1.15;
    duskLights.forEach((l) => {
      l.visible = isDusk;
    });
  };

  return {
    group,
    layout,
    materials,
    geometries,
    setDuskGlow,
    dispose: () => {
      new Set(geometries).forEach((g) => g.dispose());
      new Set(materials).forEach((m) => m.dispose());
      duskLights.forEach((l) => l.dispose());
    },
  };
}
