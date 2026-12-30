import * as THREE from 'three';
import { type CircuitData } from './apexTrackMath';
import {
  buildArchitectureLayout,
  type ArchFootprint,
  type ArchitectureLayout,
} from './architectureMath';
import type { ArchTextureSet } from './architectureTextures';
import { batchStaticMeshes } from './meshBatch';
import { remapGeometryUvToRect } from './atlas';

export interface Step3BuildResult {
  group: THREE.Group;
  layout: ArchitectureLayout;
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  setDuskGlow: (strength: number) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

interface SharedArchMats {
  concrete: THREE.MeshStandardMaterial;
  cladding: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  lightSteel: THREE.MeshStandardMaterial;
  roofMetal: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  warmWindow: THREE.MeshStandardMaterial;
  darkFrame: THREE.MeshStandardMaterial;
  redAccent: THREE.MeshStandardMaterial;
  startLightRed: THREE.MeshStandardMaterial;
  signage: THREE.MeshStandardMaterial;
}

function buildPitGarageComplex(
  fp: ArchFootprint,
  tex: ArchTextureSet,
  mats: SharedArchMats,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = fp.id;
  g.position.set(fp.centerX, fp.baseY, fp.centerZ);

  const W = fp.width; // 120m -> 12 bays x 10m? Wait: 6 team pairs x 19m + flanks
  const D = fp.depth; // 14m
  const groundH = 5.4;
  const upperH = 4.6;

  // Recessed cool-shadowed interior core box matching *The Witness* cool shadow bounces
  const coreGeo = new THREE.BoxGeometry(W - 1.2, groundH, D - 1.2);
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x353e4a, roughness: 0.94, envMapIntensity: 0.14 });
  materials.push(coreMat);
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.set(0, groundH * 0.5, -0.5);
  core.castShadow = true;
  core.receiveShadow = true;
  g.add(core);
  geometries.push(coreGeo);

  // Rear concrete service wall (slightly inset from side walls to avoid coplanar corner z-fighting)
  const rearGeo = new THREE.BoxGeometry(W - 2.16, groundH + upperH, 0.8);
  const rear = new THREE.Mesh(rearGeo, mats.concrete);
  rear.position.set(0, (groundH + upperH) * 0.5, -D * 0.5 + 0.42);
  rear.castShadow = true;
  rear.receiveShadow = true;
  g.add(rear);
  geometries.push(rearGeo);

  // Side end-walls with sleek architectural dark cladding & crimson accent stripe
  const sideGeo = new THREE.BoxGeometry(1.1, groundH + upperH + 0.5, D);
  const endBandGeo = new THREE.BoxGeometry(0.14, 1.25, D + 0.1);
  const endTrimGeo = new THREE.BoxGeometry(0.18, 0.22, D + 0.14);
  for (const sx of [-W * 0.5 + 0.55, W * 0.5 - 0.55]) {
    const sw = new THREE.Mesh(sideGeo, mats.concrete);
    sw.position.set(sx, (groundH + upperH + 0.5) * 0.5, 0);
    sw.castShadow = true;
    sw.receiveShadow = true;
    g.add(sw);

    const outSign = sx < 0 ? -1 : 1;
    const band = new THREE.Mesh(endBandGeo, mats.cladding);
    band.position.set(sx + outSign * 0.56, groundH + 0.25, 0);
    g.add(band);

    const trimLine = new THREE.Mesh(endTrimGeo, mats.redAccent);
    trimLine.position.set(sx + outSign * 0.58, groundH + 0.92, 0);
    g.add(trimLine);
  }
  geometries.push(sideGeo, endBandGeo, endTrimGeo);

  // 12 individual garage bays with concrete structural piers, shutters (open/half/closed), tools & team fascia
  const bayCount = 12;
  const baySpacing = (W - 2.4) / bayCount;
  const pierGeo = new THREE.BoxGeometry(0.95, groundH + 0.2, 1.35);
  const shutterGeo = new THREE.PlaneGeometry(baySpacing - 1.35, 3.8);
  const shutterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.shutterMap,
    bumpMap: tex.shutterBump,
    bumpScale: 0.03,
    roughness: 0.84,
    metalness: 0.12,
    envMapIntensity: 0.18,
  });
  materials.push(shutterMat);
  const toolGeo = new THREE.BoxGeometry(2.1, 1.05, 0.8);
  const toolMat = new THREE.MeshStandardMaterial({ color: 0xb85038, roughness: 0.62, metalness: 0.16, envMapIntensity: 0.22 });
  const tireGeo = new THREE.TorusGeometry(0.32, 0.14, 6, 12);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x303338, roughness: 0.92, envMapIntensity: 0.14 });
  const ledGeo = new THREE.BoxGeometry(baySpacing - 3.2, 0.14, 0.38);
  materials.push(toolMat, tireMat);
  geometries.push(pierGeo, shutterGeo, toolGeo, tireGeo, ledGeo);

  // Varied bay shutter heights so the pit lane feels alive and authentic!
  const bayOpenFractions = [0.85, 0.65, 0.0, 0.9, 0.35, 0.85, 0.15, 0.9, 0.7, 0.0, 0.8, 0.55];

  for (let i = 0; i <= bayCount; i++) {
    const px = -W * 0.5 + 1.2 + i * baySpacing;
    const pier = new THREE.Mesh(pierGeo, mats.concrete);
    pier.position.set(px, groundH * 0.5, D * 0.5 - 0.68);
    pier.castShadow = true;
    pier.receiveShadow = true;
    g.add(pier);

    if (i < bayCount) {
      const bx = px + baySpacing * 0.5;
      const openFrac = bayOpenFractions[i];
      const closedH = 3.8 * (1 - openFrac);

      // Overhead shutter panel scaled down cleanly from top header
      if (closedH > 0.18) {
        const sh = new THREE.Mesh(shutterGeo, shutterMat);
        sh.scale.set(1, closedH / 3.8, 1);
        sh.position.set(bx, 3.9 - closedH * 0.5, D * 0.5 - 0.55);
        g.add(sh);
      }

      // Interior glow strip visible inside open bays
      if (openFrac > 0.3) {
        const led = new THREE.Mesh(ledGeo, mats.warmWindow);
        led.position.set(bx, 4.05, D * 0.5 - 2.6);
        g.add(led);

        // Red tool chest + stacked spare tires inside bay opening
        const chest = new THREE.Mesh(toolGeo, toolMat);
        chest.position.set(bx - 1.8, 0.53, D * 0.5 - 3.6);
        g.add(chest);

        for (let t = 0; t < 3; t++) {
          const tyre = new THREE.Mesh(tireGeo, tireMat);
          tyre.rotation.x = Math.PI / 2;
          tyre.position.set(bx + 2.2, 0.16 + t * 0.28, D * 0.5 - 2.9);
          g.add(tyre);
        }
      }
    }
  }

  // Team branding header fascia across pairs of bays (6 original fictional teams sharing signage atlas)
  for (let p = 0; p < 6; p++) {
    const headerGeo = new THREE.BoxGeometry(baySpacing * 2 - 0.18, 1.32, 0.42);
    remapGeometryUvToRect(headerGeo, tex.signageRects.garageHeaders[p], [4]);
    geometries.push(headerGeo);
    const hdr = new THREE.Mesh(headerGeo, [
      mats.darkFrame,
      mats.darkFrame,
      mats.darkFrame,
      mats.darkFrame,
      mats.signage,
      mats.darkFrame,
    ]);
    hdr.position.set(-W * 0.5 + 1.2 + (p * 2 + 1) * baySpacing, 4.78, D * 0.5 + 0.05);
    hdr.castShadow = true;
    g.add(hdr);
  }

  // Cantilevered mid-deck awning overhang protecting pit-stop aprons
  const awningGeo = new THREE.BoxGeometry(W + 1.2, 0.52, 4.8);
  const awning = new THREE.Mesh(awningGeo, mats.cladding);
  awning.position.set(0, groundH + 0.24, D * 0.5 + 2.1);
  awning.castShadow = true;
  awning.receiveShadow = true;
  g.add(awning);
  geometries.push(awningGeo);

  // Subtle crimson trim accent line along canopy edge
  const trimGeo = new THREE.BoxGeometry(W + 1.25, 0.16, 0.18);
  const trim = new THREE.Mesh(trimGeo, mats.redAccent);
  trim.position.set(0, groundH + 0.24, D * 0.5 + 4.52);
  g.add(trim);
  geometries.push(trimGeo);

  // Upper Paddock Club Hospitality Suite (recessed floor-to-ceiling tinted glass)
  const upperBoxGeo = new THREE.BoxGeometry(W - 2.0, upperH - 0.3, D - 1.8);
  const upperBox = new THREE.Mesh(upperBoxGeo, mats.glass);
  upperBox.position.set(0, groundH + upperH * 0.5 + 0.15, -0.4);
  upperBox.castShadow = true;
  upperBox.receiveShadow = true;
  g.add(upperBox);
  geometries.push(upperBoxGeo);

  // Warm interior ceiling strip glow visible clearly behind translucent glass facade
  const glowBandGeo = new THREE.BoxGeometry(W - 4.4, upperH - 1.3, D - 2.6);
  const glowBand = new THREE.Mesh(glowBandGeo, mats.warmWindow);
  glowBand.position.set(0, groundH + upperH * 0.5 + 0.1, -0.4);
  g.add(glowBand);
  geometries.push(glowBandGeo);

  // Vertical architectural dark aluminum mullions along glass hospitality facade
  const mullionGeo = new THREE.BoxGeometry(0.18, upperH, 0.32);
  const mCount = 24;
  const mullionInst = new THREE.InstancedMesh(mullionGeo, mats.darkFrame, mCount);
  for (let i = 0; i < mCount; i++) {
    const mx = -W * 0.5 + 3 + (i / (mCount - 1)) * (W - 6);
    _dummy.position.set(mx, groundH + upperH * 0.5 + 0.15, D * 0.5 - 1.28);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    mullionInst.setMatrixAt(i, _dummy.matrix);
  }
  mullionInst.instanceMatrix.needsUpdate = true;
  mullionInst.computeBoundingSphere();
  g.add(mullionInst);
  geometries.push(mullionGeo);

  // Sweeping cantilevered roof slab
  const roofGeo = new THREE.BoxGeometry(W + 3.4, 0.65, D + 5.8);
  const roof = new THREE.Mesh(roofGeo, mats.cladding);
  roof.position.set(0, groundH + upperH + 0.35, 1.1);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);
  geometries.push(roofGeo);

  // Glass terrace balustrade along upper deck front edge
  const railGeo = new THREE.BoxGeometry(W - 2, 1.05, 0.08);
  const rail = new THREE.Mesh(railGeo, mats.glass);
  rail.position.set(0, groundH + 1.02, D * 0.5 + 4.35);
  g.add(rail);
  geometries.push(railGeo);

  // Rooftop mechanical HVAC units & satellite dishes for authentic skyline realism
  const hvacGeo = new THREE.BoxGeometry(3.8, 1.45, 2.6);
  const fanGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.18, 12);
  geometries.push(hvacGeo, fanGeo);
  for (let i = 0; i < 6; i++) {
    const hx = -44 + i * 17.5;
    const hvac = new THREE.Mesh(hvacGeo, mats.lightSteel);
    hvac.position.set(hx, groundH + upperH + 1.4, -2.5);
    hvac.castShadow = true;
    g.add(hvac);

    const fan = new THREE.Mesh(fanGeo, mats.darkFrame);
    fan.position.set(hx, groundH + upperH + 2.15, -2.5);
    g.add(fan);
  }

  return g;
}

function buildRaceControlTower(
  fp: ArchFootprint,
  tex: ArchTextureSet,
  mats: SharedArchMats,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = fp.id;
  g.position.set(fp.centerX, fp.baseY, fp.centerZ);

  // Solid concrete core plinth & elevator shaft
  const plinthGeo = new THREE.BoxGeometry(11.5, 11.2, 9.6);
  const plinth = new THREE.Mesh(plinthGeo, mats.concrete);
  plinth.position.set(0, 5.6, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);
  geometries.push(plinthGeo);

  // Vertical dark architectural corner fins wrapping the concrete core
  const finGeo = new THREE.BoxGeometry(0.65, 18.8, 1.2);
  for (const [fx, fz] of [
    [-5.85, 4.3],
    [5.85, 4.3],
    [-5.85, -4.3],
    [5.85, -4.3],
  ]) {
    const fin = new THREE.Mesh(finGeo, mats.cladding);
    fin.position.set(fx, 9.4, fz);
    fin.castShadow = true;
    g.add(fin);
  }
  geometries.push(finGeo);

  // Cantilevered Mid Observation Level (Stewards / Media)
  const midSlabGeo = new THREE.BoxGeometry(15.2, 0.72, 12.8);
  const midSlab = new THREE.Mesh(midSlabGeo, mats.cladding);
  midSlab.position.set(0.6, 11.2, 1.0);
  midSlab.castShadow = true;
  g.add(midSlab);

  const midGlassGeo = new THREE.BoxGeometry(14.2, 3.6, 11.8);
  const midGlass = new THREE.Mesh(midGlassGeo, mats.glass);
  midGlass.position.set(0.6, 13.36, 1.0);
  midGlass.castShadow = true;
  g.add(midGlass);

  const midGlowGeo = new THREE.BoxGeometry(12.8, 2.2, 10.4);
  const midGlow = new THREE.Mesh(midGlowGeo, mats.warmWindow);
  midGlow.position.set(0.6, 13.36, 1.0);
  g.add(midGlow);

  // Upper Cantilevered Race Control Deck (projects out toward Start/Finish & Turn 1!)
  const topSlabGeo = new THREE.BoxGeometry(17.8, 0.85, 14.6);
  const topSlab = new THREE.Mesh(topSlabGeo, mats.cladding);
  topSlab.position.set(1.2, 15.2, 1.8);
  topSlab.castShadow = true;
  g.add(topSlab);

  const topGlassGeo = new THREE.BoxGeometry(16.8, 4.2, 13.6);
  const topGlass = new THREE.Mesh(topGlassGeo, mats.glass);
  topGlass.position.set(1.2, 17.7, 1.8);
  topGlass.castShadow = true;
  g.add(topGlass);

  const topGlow = new THREE.Mesh(new THREE.BoxGeometry(15.2, 2.6, 12.0), mats.warmWindow);
  topGlow.position.set(1.2, 17.7, 1.8);
  g.add(topGlow);
  geometries.push(topGlow.geometry);

  // Crisp "RACE CONTROL" fascia board overlooking main straight
  const signGeo = new THREE.BoxGeometry(12.2, 2.3, 0.4);
  remapGeometryUvToRect(signGeo, tex.signageRects.raceControlSign, [4, 5]);
  const sign = new THREE.Mesh(signGeo, [
    mats.darkFrame,
    mats.darkFrame,
    mats.darkFrame,
    mats.darkFrame,
    mats.signage,
    mats.signage,
  ]);
  sign.position.set(1.2, 20.6, 10.02);
  sign.castShadow = true;
  g.add(sign);

  // Rooftop overhanging crown slab
  const crownGeo = new THREE.BoxGeometry(19.2, 0.85, 16.0);
  const crown = new THREE.Mesh(crownGeo, mats.cladding);
  crown.position.set(1.2, 20.2, 1.8);
  crown.castShadow = true;
  crown.receiveShadow = true;
  g.add(crown);

  // Rooftop weather / radar dome & communications mast
  const domeGeo = new THREE.SphereGeometry(1.45, 16, 12);
  const dome = new THREE.Mesh(domeGeo, mats.roofMetal);
  dome.position.set(-3.2, 21.85, 0.2);
  dome.castShadow = true;
  g.add(dome);

  const mastGeo = new THREE.CylinderGeometry(0.14, 0.34, 8.8, 8);
  const mast = new THREE.Mesh(mastGeo, mats.steel);
  mast.position.set(5.2, 25.0, -1.0);
  mast.castShadow = true;
  g.add(mast);

  // Exterior red aviation warning beacon atop mast
  const beaconGeo = new THREE.SphereGeometry(0.24, 8, 8);
  const beacon = new THREE.Mesh(beaconGeo, mats.startLightRed);
  beacon.position.set(5.2, 29.55, -1.0);
  g.add(beacon);

  // Exterior angled steel stair tower on west side
  const stairGeo = new THREE.BoxGeometry(2.2, 14.8, 4.4);
  const stair = new THREE.Mesh(stairGeo, mats.steel);
  stair.position.set(-6.9, 7.4, -1.2);
  stair.castShadow = true;
  g.add(stair);

  geometries.push(midSlabGeo, midGlassGeo, midGlowGeo, topSlabGeo, topGlassGeo, signGeo, crownGeo, domeGeo, mastGeo, beaconGeo, stairGeo);
  return g;
}

function buildStartFinishGantry(
  layout: ArchitectureLayout,
  tex: ArchTextureSet,
  mats: SharedArchMats,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const { x, leftZ, rightZ, roadY, clearanceY } = layout.startGantry;
  const g = new THREE.Group();
  g.name = 'StartFinishGantry';

  const span = rightZ - leftZ;
  const midZ = (leftZ + rightZ) * 0.5;
  const legH = clearanceY - roadY + 2.8;

  // Heavy twin-column portal legs anchored cleanly on both sides
  const footingGeo = new THREE.BoxGeometry(2.8, 1.35, 1.9);
  const colGeo = new THREE.BoxGeometry(0.55, legH, 0.55);
  const strutGeo = new THREE.BoxGeometry(0.24, 2.2, 0.24);
  geometries.push(footingGeo, colGeo, strutGeo);

  for (const lz of [leftZ, rightZ]) {
    const foot = new THREE.Mesh(footingGeo, mats.concrete);
    foot.position.set(x, roadY + 0.35, lz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    g.add(foot);

    for (const cx of [x - 0.85, x + 0.85]) {
      const col = new THREE.Mesh(colGeo, mats.steel);
      col.position.set(cx, roadY + legH * 0.5, lz);
      col.castShadow = true;
      g.add(col);
    }

    // Horizontal bracing rungs linking twin columns
    for (let r = 0; r < 4; r++) {
      const rung = new THREE.Mesh(strutGeo, mats.steel);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(x, roadY + 2.4 + r * 2.2, lz);
      g.add(rung);
    }
  }

  // Horizontal steel truss chords spanning the main straight
  const chordGeo = new THREE.BoxGeometry(0.42, 0.42, span + 1.2);
  geometries.push(chordGeo);
  for (const [cx, cy] of [
    [x - 0.85, clearanceY],
    [x + 0.85, clearanceY],
    [x - 0.85, clearanceY + 2.6],
    [x + 0.85, clearanceY + 2.6],
  ]) {
    const chord = new THREE.Mesh(chordGeo, mats.steel);
    chord.position.set(cx, cy, midZ);
    chord.castShadow = true;
    g.add(chord);
  }

  // Diagonal Warren cross-bracing bars
  const diagCount = 12;
  const diagGeo = new THREE.BoxGeometry(0.18, 3.0, 0.18);
  geometries.push(diagGeo);
  for (let i = 0; i < diagCount; i++) {
    const dz = leftZ + (i + 0.5) * (span / diagCount);
    const tilt = i % 2 === 0 ? 0.62 : -0.62;
    for (const cx of [x - 0.85, x + 0.85]) {
      const diag = new THREE.Mesh(diagGeo, mats.steel);
      diag.position.set(cx, clearanceY + 1.3, dz);
      diag.rotation.x = tilt;
      g.add(diag);
    }
  }

  // Double-sided iconic "APEX VALLEY" banner board facing oncoming starting grid & straight
  const bannerGeo = new THREE.BoxGeometry(0.32, 2.55, span - 1.4);
  remapGeometryUvToRect(bannerGeo, tex.signageRects.gantryBanner, [0, 1]);
  const banner = new THREE.Mesh(bannerGeo, [
    mats.signage,
    mats.signage,
    mats.darkFrame,
    mats.darkFrame,
    mats.darkFrame,
    mats.darkFrame,
  ]);
  banner.position.set(x - 1.05, clearanceY + 1.35, midZ);
  banner.castShadow = true;
  g.add(banner);
  geometries.push(bannerGeo);

  // Also back banner facing Turn 1 approach
  const backBanner = banner.clone();
  backBanner.position.x = x + 1.05;
  g.add(backBanner);

  // 5-Pod FIA Starting Light Array suspended beneath the gantry over the grid!
  const barGeo = new THREE.BoxGeometry(0.28, 0.28, 8.4);
  const bar = new THREE.Mesh(barGeo, mats.darkFrame);
  bar.position.set(x - 1.1, clearanceY - 0.78, midZ);
  g.add(bar);

  const podGeo = new THREE.BoxGeometry(0.46, 1.32, 0.76);
  const lensGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12);
  lensGeo.rotateZ(Math.PI / 2);
  const visorGeo = new THREE.BoxGeometry(0.26, 0.08, 0.74);
  geometries.push(barGeo, podGeo, lensGeo, visorGeo);

  for (let p = 0; p < 5; p++) {
    const pz = midZ - 3.2 + p * 1.6;
    const pod = new THREE.Mesh(podGeo, mats.darkFrame);
    pod.position.set(x - 1.1, clearanceY - 1.18, pz);
    pod.castShadow = true;
    g.add(pod);

    // Pair of vertical red lenses per FIA light pod
    for (const ly of [-0.28, 0.28]) {
      const lens = new THREE.Mesh(lensGeo, mats.startLightRed);
      lens.position.set(x - 1.35, clearanceY - 1.18 + ly, pz);
      g.add(lens);
    }

    const visor = new THREE.Mesh(visorGeo, mats.darkFrame);
    visor.position.set(x - 1.42, clearanceY - 0.56, pz);
    g.add(visor);
  }

  return g;
}

function buildTimingStand(
  layout: ArchitectureLayout,
  mats: SharedArchMats,
  geometries: THREE.BufferGeometry[]
): THREE.Group {
  const { startX, endX, z, baseY } = layout.timingStand;
  const g = new THREE.Group();
  g.name = 'PitWallTimingStand';
  const len = endX - startX;
  const midX = (startX + endX) * 0.5;

  // Raised steel deck behind pit wall
  const deckGeo = new THREE.BoxGeometry(len, 0.55, 2.2);
  const deck = new THREE.Mesh(deckGeo, mats.darkFrame);
  deck.position.set(midX, baseY + 1.0, z - 1.1);
  deck.castShadow = true;
  g.add(deck);

  // Tinted glass shelter canopy along engineering stations
  const roofGeo = new THREE.BoxGeometry(len + 1.2, 0.24, 3.0);
  const roof = new THREE.Mesh(roofGeo, mats.cladding);
  roof.position.set(midX, baseY + 3.42, z - 0.7);
  roof.castShadow = true;
  g.add(roof);

  // Support uprights & telemetry bays
  const postGeo = new THREE.BoxGeometry(0.16, 2.45, 0.16);
  const bays = 8;
  for (let i = 0; i <= bays; i++) {
    const px = startX + (i / bays) * len;
    const p = new THREE.Mesh(postGeo, mats.steel);
    p.position.set(px, baseY + 2.25, z - 1.85);
    g.add(p);
  }
  const glassBackGeo = new THREE.BoxGeometry(len - 0.6, 1.55, 0.08);
  const glassBack = new THREE.Mesh(glassBackGeo, mats.glass);
  glassBack.position.set(midX, baseY + 2.05, z - 0.15);
  g.add(glassBack);

  geometries.push(deckGeo, roofGeo, postGeo, glassBackGeo);
  return g;
}

function buildGrandstand(
  fp: ArchFootprint,
  mats: SharedArchMats,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  rows: number
): THREE.Group {
  const g = new THREE.Group();
  g.name = fp.id;
  g.position.set(fp.centerX, fp.baseY, fp.centerZ);
  g.rotation.y = fp.rotationY;

  const W = fp.width;
  const D = fp.depth;
  const riserStepY = 0.56;
  const riserStepZ = D / (rows + 1);
  const totalRise = rows * riserStepY;

  // Rear architectural concourse support wall (slightly inset from wing walls to prevent coplanar z-fighting)
  const rearWallGeo = new THREE.BoxGeometry(W - 1.46, totalRise + 2.8, 1.2);
  const rearWall = new THREE.Mesh(rearWallGeo, mats.cladding);
  rearWall.position.set(0, (totalRise + 2.8) * 0.5, -D * 0.5 + 0.62);
  rearWall.castShadow = true;
  rearWall.receiveShadow = true;
  g.add(rearWall);
  geometries.push(rearWallGeo);

  // Side concrete wing walls (rotated -PI/2 so tall edge aligns with rear concourse!)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(-D * 0.5, 0);
  wingShape.lineTo(D * 0.5, 0);
  wingShape.lineTo(D * 0.5, 1.4);
  wingShape.lineTo(-D * 0.5, totalRise + 1.2);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.75, bevelEnabled: false });
  wingGeo.rotateY(-Math.PI / 2);
  wingGeo.translate(0.75, 0, 0);
  geometries.push(wingGeo);
  for (const sx of [-W * 0.5, W * 0.5 - 0.75]) {
    const wMesh = new THREE.Mesh(wingGeo, mats.concrete);
    wMesh.position.set(sx, 0, 0);
    wMesh.castShadow = true;
    wMesh.receiveShadow = true;
    g.add(wMesh);
  }

  // Stepped concrete seating risers
  const seatCountPerRow = Math.floor(W / 0.92);
  const totalSeatSlots = rows * seatCountPerRow;
  const seatGeo = new THREE.BoxGeometry(0.68, 0.44, 0.56);
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  materials.push(seatMat);
  const seatInst = new THREE.InstancedMesh(seatGeo, seatMat, totalSeatSlots);
  seatInst.name = `${fp.id}_Seats`;
  geometries.push(seatGeo);

  const palette = [0x58707d, 0x70828b, 0xcabca0, 0x4b6980];
  let sCursor = 0;

  for (let r = 0; r < rows; r++) {
    const ry = 0.8 + r * riserStepY;
    const rz = D * 0.5 - (r + 1.2) * riserStepZ;
    // Slightly extend step width into wing walls so ends never share coplanar faces with inner wing faces
    const stepGeo = new THREE.BoxGeometry(W - 1.42, ry, riserStepZ + 0.14);
    const step = new THREE.Mesh(stepGeo, mats.concrete);
    step.position.set(0, ry * 0.5, rz);
    step.receiveShadow = true;
    step.castShadow = r === 0 || r === rows - 1;
    g.add(step);
    geometries.push(stepGeo);

    // Populate individual colored seat clusters leaving vertical concrete stair aisles!
    for (let c = 0; c < seatCountPerRow; c++) {
      const sx = -W * 0.5 + 1.2 + (c + 0.5) * ((W - 2.4) / seatCountPerRow);
      // Carve clean stair aisles every 14m
      const distFromAisle = Math.abs(((sx + W * 0.5) % 16) - 8);
      if (distFromAisle < 0.72) continue;

      _dummy.position.set(sx, ry + 0.24, rz + 0.06);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      seatInst.setMatrixAt(sCursor, _dummy.matrix);

      // Warm terracotta accent band in center harmonizing with *The Witness* palette
      const isBand = r >= 4 && r <= 7 && Math.abs(sx) < W * 0.34;
      const colorHex = isBand ? 0xbd5638 : palette[(r + Math.floor(c / 6)) % palette.length];
      seatInst.setColorAt(sCursor, _color.setHex(colorHex));
      sCursor++;
    }
  }
  seatInst.count = sCursor;
  seatInst.instanceMatrix.needsUpdate = true;
  if (seatInst.instanceColor) seatInst.instanceColor.needsUpdate = true;
  seatInst.computeBoundingSphere();
  g.add(seatInst);

  // Sweeping cantilevered steel roof trusses & corrugated metal canopy
  const roofH = totalRise + 4.9;
  const trussCount = Math.max(5, Math.round(W / 14));
  const ribGeo = new THREE.BoxGeometry(0.45, 0.75, D + 5.2);
  const backPostGeo = new THREE.BoxGeometry(0.55, roofH + 0.8, 0.65);
  geometries.push(ribGeo, backPostGeo);

  for (let i = 0; i < trussCount; i++) {
    const tx = -W * 0.5 + 2.0 + (i / (trussCount - 1)) * (W - 4.0);
    const post = new THREE.Mesh(backPostGeo, mats.steel);
    post.position.set(tx, roofH * 0.5, -D * 0.5 + 0.4);
    post.castShadow = true;
    g.add(post);

    const rib = new THREE.Mesh(ribGeo, mats.steel);
    rib.position.set(tx, roofH + 0.55, 1.3);
    rib.rotation.x = 0.085;
    rib.castShadow = true;
    g.add(rib);
  }

  const canopyGeo = new THREE.BoxGeometry(W + 2.4, 0.36, D + 5.8);
  const canopy = new THREE.Mesh(canopyGeo, mats.roofMetal);
  canopy.position.set(0, roofH + 1.05, 1.3);
  canopy.rotation.x = 0.085;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  g.add(canopy);
  geometries.push(canopyGeo);

  // Bold crimson fascia accent along grandstand front roof lip
  const lipGeo = new THREE.BoxGeometry(W + 2.45, 0.42, 0.24);
  const lip = new THREE.Mesh(lipGeo, mats.redAccent);
  lip.position.set(0, roofH + 0.26, D * 0.5 + 4.15);
  g.add(lip);
  geometries.push(lipGeo);

  return g;
}

function buildFootbridge(
  layout: ArchitectureLayout,
  tex: ArchTextureSet,
  mats: SharedArchMats,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[]
): THREE.Group {
  const fb = layout.footbridge;
  const g = new THREE.Group();
  g.name = 'PedestrianCrossoverBridge';
  g.position.set(fb.centerX, fb.baseY, fb.centerZ);
  // Orient span length along local +Z, so rotate Y by atan2(right.x, right.z)
  g.rotation.y = fb.rotationY;

  const span = fb.spanLength;
  const deckY = Math.max(7.4, fb.deckClearanceY - fb.baseY);
  const towerH = deckY + 2.6;

  // Concrete & steel stair towers on both ends anchored cleanly down into steep slopes
  const towerGeo = new THREE.BoxGeometry(4.4, towerH, 3.8);
  const capGeo = new THREE.BoxGeometry(4.8, 0.55, 4.2);
  geometries.push(towerGeo, capGeo);

  for (const tz of [-span * 0.5, span * 0.5]) {
    const t = new THREE.Mesh(towerGeo, mats.concrete);
    t.position.set(0, towerH * 0.5, tz);
    t.castShadow = true;
    t.receiveShadow = true;
    g.add(t);

    const cap = new THREE.Mesh(capGeo, mats.cladding);
    cap.position.set(0, towerH + 0.25, tz);
    g.add(cap);
  }

  // Enclosed pedestrian walkway deck + roof + tinted side glass
  const deckGeo = new THREE.BoxGeometry(3.8, 0.55, span);
  const deck = new THREE.Mesh(deckGeo, mats.cladding);
  deck.position.set(0, deckY, 0);
  deck.castShadow = true;
  g.add(deck);

  const roofGeo = new THREE.BoxGeometry(4.2, 0.48, span + 0.6);
  const roof = new THREE.Mesh(roofGeo, mats.cladding);
  roof.position.set(0, deckY + 2.85, 0);
  roof.castShadow = true;
  g.add(roof);

  const glassSideGeo = new THREE.BoxGeometry(3.45, 2.35, span - 1.2);
  const glassSide = new THREE.Mesh(glassSideGeo, mats.glass);
  glassSide.position.set(0, deckY + 1.45, 0);
  g.add(glassSide);

  // Branded fascia plates hanging on both sides of the crossover bridge
  const fasciaGeo = new THREE.BoxGeometry(0.28, 1.55, span - 3.6);
  remapGeometryUvToRect(fasciaGeo, tex.signageRects.bridgeFascia, [0, 1]);
  for (const fx of [-2.02, 2.02]) {
    const f = new THREE.Mesh(fasciaGeo, [
      mats.signage,
      mats.signage,
      mats.darkFrame,
      mats.darkFrame,
      mats.darkFrame,
      mats.darkFrame,
    ]);
    f.position.set(fx, deckY + 1.55, 0);
    f.castShadow = true;
    g.add(f);
  }

  // Signature twin parabolic steel arch ribs over the bridge deck
  const archPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const az = (u - 0.5) * span;
    const ay = deckY + Math.sin(u * Math.PI) * 5.2;
    archPts.push(new THREE.Vector3(0, ay, az));
  }
  const archCurve = new THREE.CatmullRomCurve3(archPts);
  const archGeo = new THREE.TubeGeometry(archCurve, 24, 0.24, 8, false);
  geometries.push(deckGeo, roofGeo, glassSideGeo, fasciaGeo, archGeo);

  for (const ax of [-2.05, 2.05]) {
    const arch = new THREE.Mesh(archGeo, mats.redAccent);
    arch.position.x = ax;
    arch.castShadow = true;
    g.add(arch);
  }

  return g;
}

/**
 * Assembles the complete Step 3 Architectural Landmarks layer.
 */
export function buildStep3Architecture(
  circuit: CircuitData,
  tex: ArchTextureSet
): Step3BuildResult {
  const group = new THREE.Group();
  group.name = 'ApexValley_Step3_Architecture';

  const layout = buildArchitectureLayout(circuit);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const mats: SharedArchMats = {
    concrete: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.concretePanelMap,
      bumpMap: tex.concretePanelBump,
      bumpScale: 0.03,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.18,
    }),
    cladding: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.claddingMap,
      bumpMap: tex.claddingBump,
      bumpScale: 0.03,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.18,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x6c6e6a,
      roughness: 0.68,
      metalness: 0.28,
      envMapIntensity: 0.28,
    }),
    lightSteel: new THREE.MeshStandardMaterial({
      color: 0xc8c0ae,
      roughness: 0.78,
      metalness: 0.16,
      envMapIntensity: 0.22,
    }),
    roofMetal: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.corrugatedRoofMap,
      bumpMap: tex.corrugatedRoofBump,
      bumpScale: 0.03,
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.20,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x6ea4c4,
      map: tex.glassGridMap,
      roughness: 0.18,
      metalness: 0.12,
      clearcoat: 0.8,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.55,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    }),
    warmWindow: new THREE.MeshStandardMaterial({
      color: 0xffdea0,
      emissive: 0xffb34e,
      emissiveIntensity: 0.36,
      roughness: 0.45,
    }),
    darkFrame: new THREE.MeshStandardMaterial({
      color: 0x4b463f,
      roughness: 0.78,
      metalness: 0.18,
      envMapIntensity: 0.20,
    }),
    redAccent: new THREE.MeshStandardMaterial({
      color: 0xbd5638,
      roughness: 0.74,
      metalness: 0.06,
      envMapIntensity: 0.20,
    }),
    startLightRed: new THREE.MeshStandardMaterial({
      color: 0xd93f2b,
      emissive: 0xff3b26,
      emissiveIntensity: 1.35,
      roughness: 0.22,
    }),
    signage: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.signageAtlasMap,
      roughness: 0.76,
      metalness: 0.04,
      envMapIntensity: 0.18,
    }),
  };

  materials.push(...Object.values(mats));

  group.add(
    buildPitGarageComplex(layout.pitGarage, tex, mats, geometries, materials),
    buildRaceControlTower(layout.raceControl, tex, mats, geometries, materials),
    buildStartFinishGantry(layout, tex, mats, geometries, materials),
    buildTimingStand(layout, mats, geometries),
    buildGrandstand(layout.grandstandMain, mats, geometries, materials, 13),
    buildGrandstand(layout.grandstandT1, mats, geometries, materials, 10),
    buildFootbridge(layout, tex, mats, geometries, materials)
  );

  // Merge repeated static opaque architectural meshes while keeping glass sorted per building
  batchStaticMeshes(group, geometries);

  const setDuskGlow = (strength: number) => {
    mats.warmWindow.emissiveIntensity = strength > 0.5 ? 2.8 : strength > 0.2 ? 0.5 : 0.14;
    mats.startLightRed.emissiveIntensity = strength > 0.5 ? 2.8 : 1.3;
    mats.glass.opacity = strength > 0.5 ? 0.42 : 0.52;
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
    },
  };
}
