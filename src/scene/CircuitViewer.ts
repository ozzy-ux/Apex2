import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getCircuitData, getTerrainHeight } from './apexTrackMath';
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
import { buildTestCar, type TestCarRig } from './testCar';
import {
  createInitialCarState,
  stepCarPhysics,
  type CarInput,
  type CarState,
  type TrackSurface,
} from './carPhysics';

export type ViewerMode = 'drive' | 'inspect';

export interface CarHudSnapshot {
  speedKmh: number;
  gear: number;
  rpm: number;
  lap: number;
  lapTimeMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  surface: TrackSurface;
  offTrack: boolean;
}

export type CameraPresetId = 'overview' | 'grid' | 'turn1' | 'scurves' | 'pitlane' | 'asphalt';

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface CircuitStats {
  totalLengthMeters: number;
  elevationGainMeters: number;
  pitLengthMeters: number;
}

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'overview',
    label: 'Overview',
    position: [-285, 315, 520],
    target: [-8, 12, -190],
  },
  {
    id: 'grid',
    label: 'Start Grid',
    position: [-56, 7.6, 94.8],
    target: [34, 6.2, 86.5],
  },
  {
    id: 'turn1',
    label: 'Turn 1',
    position: [195, 16, 118],
    target: [255, 6.5, 42],
  },
  {
    id: 'scurves',
    label: 'S-Curves',
    position: [285, 86, -80],
    target: [120, 18, -260],
  },
  {
    id: 'pitlane',
    label: 'Pit Lane',
    position: [-94, 8.8, 69.5],
    target: [45, 7.2, 54.0],
  },
  {
    id: 'asphalt',
    label: 'Asphalt',
    position: [168, 4.8, 97],
    target: [232, 4.5, 84],
  },
];

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectMobileDevice(): boolean {
  try {
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const narrowTouch =
      Math.min(window.innerWidth, window.innerHeight) <= 900 && navigator.maxTouchPoints > 0;
    return coarsePointer || narrowTouch;
  } catch {
    return false;
  }
}

export class CircuitViewer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private lighting: ReturnType<typeof createLightingRig>;
  private textures: ReturnType<typeof createProceduralTextures>;
  private safetyTextures: ReturnType<typeof createSafetyTextures>;
  private archTextures: ReturnType<typeof createArchTextures>;
  private tracksideTextures: ReturnType<typeof createTracksideTextures>;
  private foliageTextures: ReturnType<typeof createFoliageTextures>;
  private step1: ReturnType<typeof buildStep1Circuit>;
  private step2: ReturnType<typeof buildStep2Safety>;
  private step3: ReturnType<typeof buildStep3Architecture>;
  private step4: ReturnType<typeof buildStep4Trackside>;
  private step5: ReturnType<typeof buildStep5Foliage>;
  private car: TestCarRig;
  private carState: CarState;
  private carInput: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private circuit: ReturnType<typeof getCircuitData>;
  private mode: ViewerMode = 'drive';
  private chaseCamPos = new THREE.Vector3();
  private chaseCamLook = new THREE.Vector3();
  private chaseCamReady = false;
  private hudCallback?: (hud: CarHudSnapshot) => void;
  private lastHudPush = 0;
  private envRT: THREE.WebGLRenderTarget;
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private tmpCamPos = new THREE.Vector3();
  private tmpCamLook = new THREE.Vector3();
  private stats: CircuitStats;

  private frameId = 0;
  private isTimeoutId = false;
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;

  private transitioning = false;
  private desiredPos = new THREE.Vector3();
  private desiredTarget = new THREE.Vector3();
  private lastTickTime = 0;
  private lastDriveTime = 0;
  private lastShadowX = 0;
  private lastShadowZ = -185;

  private resizeObserver: ResizeObserver;
  private onControlsStart: () => void;
  private onControlsChange: () => void;
  private onWindowResize: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate?: (hud: CarHudSnapshot) => void,
    onReady?: () => void
  ) {
    this.hudCallback = onHudUpdate;
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    const isMobile = detectMobileDevice();
    this.isMobile = isMobile;
    const maxPixelRatio = this.isSoftwareGl ? 1 : isMobile ? 1.0 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.domElement.setAttribute('data-testid', 'circuit-canvas');
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Procedural studio environment map on every device so PBR reflections look crisp
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(46, width / height, 1.0, 10000);
    const initialPreset = CAMERA_PRESETS[0];
    this.camera.position.set(...initialPreset.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...initialPreset.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 1950;
    this.controls.screenSpacePanning = false;
    this.controls.update();

    this.lighting = createLightingRig(this.scene, this.renderer, this.isSoftwareGl, this.isMobile);

    const circuit = getCircuitData();
    this.circuit = circuit;
    this.stats = {
      totalLengthMeters: Math.round(circuit.totalLength),
      elevationGainMeters: Math.round((circuit.maxElevation - circuit.minElevation) * 10) / 10,
      pitLengthMeters: Math.round(circuit.pitLength),
    };

    const rawMaxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const maxAniso = this.isMobile ? Math.min(4, rawMaxAniso) : rawMaxAniso;

    // Kick off WebP foliage downloads immediately in parallel with synchronous Steps 1-4 builds
    container.dataset.foliageReady = 'false';
    container.dataset.foliageRendered = 'false';
    this.foliageTextures = createFoliageTextures(
      maxAniso,
      () => this.requestRender(),
      () => {
        container.dataset.foliageReady = 'true';
        this.renderer.shadowMap.needsUpdate = true;
        this.requestRender();
        onReady?.();
      }
    );

    this.textures = createProceduralTextures(maxAniso);
    this.step1 = buildStep1Circuit(circuit, this.textures);
    this.scene.add(this.step1.group);

    this.safetyTextures = createSafetyTextures(maxAniso);
    this.step2 = buildStep2Safety(circuit, this.safetyTextures);
    this.scene.add(this.step2.group);

    this.archTextures = createArchTextures(maxAniso, circuit.totalLength / 1000);
    this.step3 = buildStep3Architecture(circuit, this.archTextures);
    this.scene.add(this.step3.group);

    this.tracksideTextures = createTracksideTextures(maxAniso);
    this.step4 = buildStep4Trackside(circuit, this.tracksideTextures, {
      safety: this.step2.layout,
      arch: this.step3.layout,
    });
    this.scene.add(this.step4.group);

    this.step5 = buildStep5Foliage(
      circuit,
      this.foliageTextures,
      {
        safety: this.step2.layout,
        arch: this.step3.layout,
        trackside: this.step4.layout,
      },
      this.renderer
    );
    this.syncTreeLighting();
    this.scene.add(this.step5.group);

    this.car = buildTestCar();
    this.carState = createInitialCarState(circuit);
    this.car.applyState(this.carState);
    this.car.setDuskGlow(0.35);
    this.scene.add(this.car.group);
    this.controls.enabled = this.mode === 'inspect';
    this.snapChaseCamera();
    this.lastDriveTime = performance.now();
    this.pushHud(true);

    // Pre-warm shaders on GPU devices
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.onControlsStart = () => {
      this.transitioning = false;
    };
    this.onControlsChange = () => {
      // Prevent camera dipping below terrain when orbiting close
      const ground = getTerrainHeight(this.camera.position.x, this.camera.position.z, circuit);
      if (this.camera.position.y < ground + 1.1) {
        this.camera.position.y = ground + 1.1;
      }
      this.requestRender();
    };
    this.controls.addEventListener('start', this.onControlsStart);
    this.controls.addEventListener('change', this.onControlsChange);

    this.onWindowResize = () => this.handleResize();
    window.addEventListener('resize', this.onWindowResize);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // First crisp draw
    this.requestRender();
  }

  public getStats(): CircuitStats {
    return this.stats;
  }

  public setCarInput(input: CarInput): void {
    this.carInput = input;
    if (this.mode === 'drive') {
      this.requestRender();
    }
  }

  public setMode(mode: ViewerMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.transitioning = false;
    this.controls.enabled = mode === 'inspect';
    if (mode === 'drive') {
      this.chaseCamReady = false;
      this.snapChaseCamera();
      this.lighting.setShadowFocus(this.carState.x, this.carState.z, this.isMobile ? 250 : 200);
      this.lastShadowX = this.carState.x;
      this.lastShadowZ = this.carState.z;
      this.renderer.shadowMap.needsUpdate = true;
      this.lastDriveTime = performance.now();
      this.pushHud(true);
    } else {
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.lighting.setShadowFocus(0, -185, 620);
      this.lastShadowX = 0;
      this.lastShadowZ = -185;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.requestRender();
  }

  public resetCar(): void {
    this.carState = createInitialCarState(this.circuit);
    this.car.applyState(this.carState);
    this.chaseCamReady = false;
    if (this.mode === 'drive') {
      this.snapChaseCamera();
      this.lastDriveTime = performance.now();
    }
    this.pushHud(true);
    this.requestRender();
  }

  private pushHud(force = false): void {
    if (!this.hudCallback) return;
    const now = performance.now();
    const hudInterval = this.isMobile ? 100 : 66;
    if (!force && now - this.lastHudPush < hudInterval) return;
    this.lastHudPush = now;
    this.hudCallback({
      speedKmh: Math.round(Math.abs(this.carState.speed) * 3.6),
      gear: this.carState.gear,
      rpm: this.carState.rpm,
      lap: this.carState.lap,
      lapTimeMs: this.carState.lapTimeMs,
      lastLapMs: this.carState.lastLapMs,
      bestLapMs: this.carState.bestLapMs,
      surface: this.carState.surface,
      offTrack: this.carState.offTrack,
    });
  }

  private computeChaseCameraTargets(): { pos: THREE.Vector3; look: THREE.Vector3 } {
    const fwdX = Math.sin(this.carState.heading);
    const fwdZ = Math.cos(this.carState.heading);
    const speedFactor = Math.min(1, Math.abs(this.carState.speed) / 60);
    const dist = 8.4 + speedFactor * 2.2;
    const height = 3.25 + speedFactor * 0.45;

    const camX = this.carState.x - fwdX * dist;
    const camZ = this.carState.z - fwdZ * dist;
    const groundY =
      this.carState.surface === 'asphalt' || this.carState.surface === 'kerb'
        ? this.carState.y
        : getTerrainHeight(camX, camZ, this.circuit);
    const camY = Math.max(this.carState.y + height, groundY + 1.45);

    this.tmpCamPos.set(camX, camY, camZ);
    this.tmpCamLook.set(
      this.carState.x + fwdX * 10.5,
      this.carState.y + 1.2,
      this.carState.z + fwdZ * 10.5
    );
    return { pos: this.tmpCamPos, look: this.tmpCamLook };
  }

  private snapChaseCamera(): void {
    const { pos, look } = this.computeChaseCameraTargets();
    this.chaseCamPos.copy(pos);
    this.chaseCamLook.copy(look);
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    this.controls.target.copy(look);
    this.chaseCamReady = true;
  }

  private syncTreeLighting(): void {
    const sunDir = this.lighting.sunLight.position
      .clone()
      .sub(this.lighting.sunLight.target.position)
      .normalize();
    const fog = this.scene.fog;
    const fogColor = fog ? fog.color.clone() : new THREE.Color(0x90cbeb);
    const fogDensity = fog instanceof THREE.FogExp2 ? fog.density : 0.00021;
    const sunScale = THREE.MathUtils.clamp(
      this.lighting.sunLight.intensity * 0.14 + 0.08,
      0.34,
      0.56
    );
    const hemiScale = THREE.MathUtils.clamp(
      this.lighting.hemiLight.intensity * 0.25 + 0.72,
      0.86,
      1.12
    );
    const hemiSky = this.lighting.hemiLight.color
      .clone()
      .lerp(fogColor, 0.28)
      .multiplyScalar(hemiScale);
    const hemiGround = this.lighting.hemiLight.groundColor
      .clone()
      .lerp(fogColor, 0.18)
      .multiplyScalar(hemiScale);
    this.step5.updateTreeLighting({
      sunDir,
      sunColor: this.lighting.sunLight.color.clone().multiplyScalar(sunScale),
      hemiSky,
      hemiGround,
      fogColor,
      fogDensity,
    });
  }

  public setMood(mood: LightingMood): void {
    this.lighting.applyMood(mood);
    this.syncTreeLighting();
    const glowStrength = mood === 'dusk' ? 1.0 : mood === 'golden' ? 0.35 : 0.0;
    this.step3.setDuskGlow(glowStrength);
    this.step4.setDuskGlow(glowStrength);
    this.car.setDuskGlow(glowStrength);
    this.renderer.shadowMap.needsUpdate = true;
    this.requestRender();
  }

  public setWireframe(enabled: boolean): void {
    for (const mat of [
      ...this.step1.materials,
      ...this.step2.materials,
      ...this.step3.materials,
      ...this.step4.materials,
      ...this.step5.materials,
    ]) {
      if ('wireframe' in mat) {
        (mat as THREE.MeshStandardMaterial).wireframe = enabled;
        mat.needsUpdate = true;
      }
    }
    this.step5.setTreeWireframe(enabled);
    this.car.setWireframe(enabled);
    this.requestRender();
  }

  public setCameraPreset(presetId: CameraPresetId, instant = false): void {
    if (this.mode === 'drive') {
      this.setMode('inspect');
    }
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (instant || this.isSoftwareGl) {
      this.transitioning = false;
      this.camera.position.set(...preset.position);
      this.controls.target.set(...preset.target);
      this.controls.update();
      this.requestRender();
      return;
    }
    this.desiredPos.set(...preset.position);
    this.desiredTarget.set(...preset.target);
    this.transitioning = true;
    this.lastTickTime = performance.now();
    this.requestRender();
  }

  public resetCamera(): void {
    this.setCameraPreset('overview');
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.requestRender();
  }

  private clearScheduledFrame(): void {
    if (!this.frameId) return;
    if (this.isTimeoutId) {
      window.clearTimeout(this.frameId);
    } else {
      window.cancelAnimationFrame(this.frameId);
    }
    this.frameId = 0;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.isTimeoutId = true;
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimeoutId = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimeoutId = true;
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.isTimeoutId = false;
    this.frameId = window.requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;

      if (this.mode === 'drive') {
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastDriveTime) / 1000));
        this.lastDriveTime = now;

        this.carState = stepCarPhysics(
          this.carState,
          this.carInput,
          dt,
          this.circuit,
          this.step2.layout
        );
        this.car.applyState(this.carState);

        const sdx = this.carState.x - this.lastShadowX;
        const sdz = this.carState.z - this.lastShadowZ;
        const refocusThreshold = this.isMobile ? 85 : 55;
        if (!this.isSoftwareGl && sdx * sdx + sdz * sdz > refocusThreshold * refocusThreshold) {
          this.lighting.setShadowFocus(this.carState.x, this.carState.z, this.isMobile ? 250 : 200);
          this.lastShadowX = this.carState.x;
          this.lastShadowZ = this.carState.z;
          this.renderer.shadowMap.needsUpdate = true;
        }

        if (!this.chaseCamReady) {
          this.snapChaseCamera();
        } else {
          const { pos, look } = this.computeChaseCameraTargets();
          const posAlpha = 1 - Math.exp(-7.5 * dt);
          const lookAlpha = 1 - Math.exp(-11.0 * dt);
          this.chaseCamPos.lerp(pos, posAlpha);
          this.chaseCamLook.lerp(look, lookAlpha);
          this.camera.position.copy(this.chaseCamPos);
          this.camera.lookAt(this.chaseCamLook);
        }

        const targetFov = 48 + Math.min(1, Math.abs(this.carState.speed) / 65) * 9;
        if (Math.abs(this.camera.fov - targetFov) > 0.05) {
          this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
          this.camera.updateProjectionMatrix();
        }

        this.pushHud();
        this.renderDirty = true;
      } else {
        if (this.transitioning) {
          const now = performance.now();
          const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTickTime) / 1000));
          this.lastTickTime = now;
          const lambda = 6.5;
          this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.desiredPos.x, lambda, dt);
          this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.desiredPos.y, lambda, dt);
          this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.desiredPos.z, lambda, dt);
          this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.desiredTarget.x, lambda, dt);
          this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.desiredTarget.y, lambda, dt);
          this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.desiredTarget.z, lambda, dt);

          const distPos = this.camera.position.distanceTo(this.desiredPos);
          const distTgt = this.controls.target.distanceTo(this.desiredTarget);
          if (distPos < 0.15 && distTgt < 0.1) {
            this.camera.position.copy(this.desiredPos);
            this.controls.target.copy(this.desiredTarget);
            this.transitioning = false;
          } else {
            this.renderDirty = true;
          }
        }
        this.controls.update();
      }
      this.step5.updateTrees(this.camera, performance.now() / 1000);
      this.renderer.render(this.scene, this.camera);
      if (this.container.dataset.foliageReady === 'true') {
        this.container.dataset.foliageRendered = 'true';
      }

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty && !this.disposed) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.clearScheduledFrame();
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    this.controls.removeEventListener('start', this.onControlsStart);
    this.controls.removeEventListener('change', this.onControlsChange);
    this.controls.dispose();
    this.car.dispose();
    this.step5.dispose();
    this.foliageTextures.dispose();
    this.step4.dispose();
    this.tracksideTextures.dispose();
    this.step3.dispose();
    this.archTextures.dispose();
    this.step2.dispose();
    this.safetyTextures.dispose();
    this.step1.dispose();
    this.textures.dispose();
    this.lighting.dispose();
    this.envRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
