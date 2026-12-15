import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildPhoenix, PhoenixRig } from './buildPhoenix';
import { createPhoenixEnvironment, PhoenixEnvironment } from './environment';
import {
  DEFAULT_INTERACTION_INPUT,
  PhoenixInteractionInput,
  TAIL_PLUME_SPECS,
  evaluatePhoenixPose,
} from './kinematics';
import {
  CAMERA_PRESETS,
  CameraPresetId,
  FLAME_PALETTES,
  PhoenixActionType,
  PhoenixSceneSettings,
  clampFlameIntensity,
  computeLightingScale,
} from './presets';
import {
  SharedPhoenixUniforms,
  applyPaletteToUniforms,
  createSharedPhoenixUniforms,
} from './shaders';
import { createPhoenixTextureBundle, PhoenixTextureBundle } from './textures';
import {
  WORLD_TURTLE_BEATS,
  WORLD_TURTLE_LOOP_END,
  WORLD_TURTLE_LOOP_START,
  WorldTurtleHost,
  getBeatAtTime,
} from '../world-turtle/WorldTurtleHost';

export interface CinemaPlaybackState {
  actIndex: number;
  actLabel: string;
  actSubtitle: string;
  progress: number;
  playing: boolean;
}

export interface PhoenixSceneController {
  updateSettings: (next: PhoenixSceneSettings) => void;
  focusCameraPreset: (presetId: CameraPresetId) => void;
  jumpToCinemaAct: (actIndex: number) => void;
  setCinemaPlaying: (playing: boolean) => void;
  triggerAction: (action: PhoenixActionType) => void;
  capturePng: () => string | null;
  dispose: () => void;
  isSoftwareGl: boolean;
}

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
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

export function createPhoenixScene(
  container: HTMLElement,
  initialSettings: PhoenixSceneSettings,
  onContextLost?: (lost: boolean) => void,
  onInteraction?: (action: PhoenixActionType) => void,
  onCinemaState?: (state: CinemaPlaybackState) => void,
): PhoenixSceneController {
  const isSoftwareGl = detectSoftwareGl();

  // reversedDepthBuffer: true matches crossps/world-turtle-3js's exact WebGL2 depth precision
  // (2m..220km range) while also working natively with Three.js r187 solo scenes!
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
    alpha: false,
    reversedDepthBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const initWidth = Math.max(1, container.clientWidth);
  const initHeight = Math.max(1, container.clientHeight);
  renderer.setSize(initWidth, initHeight);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.setAttribute('data-testid', 'phoenix-canvas');
  container.appendChild(renderer.domElement);

  // Studio environment reflections via PMREM RoomEnvironment (shared by solo & World Turtle Phoenix)
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
  pmremGenerator.dispose();

  // =========================================================================
  // SOLO STUDIO SCENE ('peaks' / 'void')
  // =========================================================================
  const soloScene = new THREE.Scene();
  soloScene.background = new THREE.Color(0x040712);
  soloScene.fog = new THREE.FogExp2(0x090a14, 0.015);
  soloScene.environment = envRenderTarget.texture;
  soloScene.environmentIntensity = 0.45;

  const initialPreset = CAMERA_PRESETS[initialSettings.cameraPreset] ?? CAMERA_PRESETS.hero;
  const soloCamera = new THREE.PerspectiveCamera(
    initialPreset.fov,
    initWidth / initHeight,
    0.25,
    180,
  );
  (soloCamera as any)._reversedDepth = true;
  soloCamera.position.set(
    CAMERA_PRESETS.hero.position.x,
    CAMERA_PRESETS.hero.position.y,
    CAMERA_PRESETS.hero.position.z,
  );
  soloCamera.updateProjectionMatrix();

  const soloControls = new OrbitControls(soloCamera, renderer.domElement);
  soloControls.target.set(
    CAMERA_PRESETS.hero.target.x,
    CAMERA_PRESETS.hero.target.y,
    CAMERA_PRESETS.hero.target.z,
  );
  soloControls.enableDamping = !isSoftwareGl;
  soloControls.dampingFactor = 0.06;
  soloControls.minDistance = 2.4;
  soloControls.maxDistance = 26.0;
  soloControls.maxPolarAngle = Math.PI * 0.92;
  soloControls.minPolarAngle = Math.PI * 0.08;
  soloControls.autoRotate = !isSoftwareGl && initialPreset.autoOrbit;
  soloControls.autoRotateSpeed = 0.7;
  soloControls.update();

  // Solo post-processing (GPU only; skipped on software WebGL)
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (!isSoftwareGl) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(soloScene, soloCamera));
    const initLight = computeLightingScale(initialSettings.flameIntensity);
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initWidth, initHeight),
      initLight.bloomStrength,
      0.56,
      0.58,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  // Settings & shared shader uniforms
  const settings: PhoenixSceneSettings = {
    ...initialSettings,
    flameIntensity: clampFlameIntensity(initialSettings.flameIntensity),
  };
  let activePalette = FLAME_PALETTES[settings.palette] ?? FLAME_PALETTES.solar;
  let targetEnvMix = settings.environment === 'peaks' ? 1.0 : 0.0;
  let currentEnvMix = targetEnvMix;

  const sharedUniforms: SharedPhoenixUniforms = createSharedPhoenixUniforms(
    activePalette,
    settings.flameIntensity,
    currentEnvMix,
  );

  const maxAniso = isSoftwareGl ? 1 : Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const textures: PhoenixTextureBundle = createPhoenixTextureBundle(maxAniso);
  const soloPhoenix: PhoenixRig = buildPhoenix(textures, sharedUniforms, activePalette);
  soloScene.add(soloPhoenix.root);

  const env: PhoenixEnvironment = createPhoenixEnvironment(
    soloScene,
    sharedUniforms,
    activePalette,
    settings.flameIntensity,
    isSoftwareGl,
  );
  env.emberMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();

  // Smooth camera transition & World Turtle cinema state
  let cameraTransitionActive = false;
  let manualCameraOverride = false;
  let cinemaPlaying = true;
  let cinemaTime = WORLD_TURTLE_BEATS[0].heroTime; // Start on Beat 1: Jungle Gorge & Waterfall!
  let lastNotifiedActIdx = -1;
  let lastNotifiedPlaying = true;
  let lastProgressEmitMs = 0;
  let frameCounter = 0;

  const desiredCamPos = new THREE.Vector3(
    CAMERA_PRESETS.hero.position.x,
    CAMERA_PRESETS.hero.position.y,
    CAMERA_PRESETS.hero.position.z,
  );
  const desiredTarget = new THREE.Vector3(
    CAMERA_PRESETS.hero.target.x,
    CAMERA_PRESETS.hero.target.y,
    CAMERA_PRESETS.hero.target.z,
  );
  let desiredFov = CAMERA_PRESETS.hero.fov;

  const onControlStart = () => {
    cameraTransitionActive = false;
    if (
      settings.environment === 'turtle' &&
      (settings.cameraPreset === 'cinema' ||
        settings.cameraPreset === 'follow' ||
        settings.cameraPreset === 'arch' ||
        settings.cameraPreset === 'turtleEye' ||
        settings.cameraPreset === 'world')
    ) {
      manualCameraOverride = true;
    }
  };
  soloControls.addEventListener('start', onControlStart);

  // =========================================================================
  // REAL crossps/world-turtle-3js ENGINE HOST ('turtle')
  // =========================================================================
  const worldTurtleHost = new WorldTurtleHost(
    renderer,
    envRenderTarget.texture,
    textures,
    sharedUniforms,
    activePalette,
    initWidth,
    initHeight,
    isSoftwareGl,
    onControlStart,
    () => {
      if (!disposed && settings.environment === 'turtle') {
        drawFrame();
      }
    },
  );

  const syncControlOwnership = () => {
    const isTurtle = settings.environment === 'turtle';
    soloControls.enabled = !isTurtle;
    worldTurtleHost.controls.enabled = isTurtle;
    env.peaksGroup.visible = settings.environment === 'peaks';
  };
  syncControlOwnership();

  // Pre-allocated scratch vectors for solo particle anchors
  const tailTips = TAIL_PLUME_SPECS.map(() => new THREE.Vector3());
  const leftWingTip = new THREE.Vector3();
  const rightWingTip = new THREE.Vector3();
  const headWorldPos = new THREE.Vector3();

  // Live 3D Interaction State: cursor gaze, feather-ruffle, and impulse bursts
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let targetGazeX = 0;
  let targetGazeY = 0;
  const interaction: PhoenixInteractionInput = { ...DEFAULT_INTERACTION_INPUT };
  let lastHoverCheckMs = 0;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownMs = 0;

  const findPhoenixHitRegion = (
    obj: THREE.Object3D | null,
  ): { region: string | null; spanU: number | null } => {
    let cur: THREE.Object3D | null = obj;
    let spanU: number | null = null;
    while (cur) {
      if (spanU === null && typeof cur.userData?.wingSpanU === 'number') {
        spanU = cur.userData.wingSpanU;
      }
      if (typeof cur.userData?.phoenixRegion === 'string') {
        return { region: cur.userData.phoenixRegion, spanU };
      }
      cur = cur.parent;
    }
    return { region: null, spanU };
  };

  const findFirstTaggedHit = (
    hits: THREE.Intersection[],
  ): { region: string | null; spanU: number | null } => {
    for (const hit of hits) {
      const found = findPhoenixHitRegion(hit.object);
      if (found.region) return found;
    }
    return { region: null, spanU: null };
  };

  const getActiveRaycastTarget = (): {
    cam: THREE.PerspectiveCamera;
    root: THREE.Group;
  } => {
    if (settings.environment === 'turtle' && worldTurtleHost.isReady) {
      return { cam: worldTurtleHost.camera, root: worldTurtleHost.phoenix.root };
    }
    return { cam: soloCamera, root: soloPhoenix.root };
  };

  const triggerAction = (action: PhoenixActionType) => {
    if (action === 'wingBurst') {
      interaction.wingBurst = 1.0;
    } else if (action === 'phoenixCry') {
      interaction.cryPulse = 1.0;
    } else {
      interaction.tailWhip = 1.0;
    }

    if (settings.environment !== 'turtle') {
      soloPhoenix.getWorldTailTipPositions(tailTips);
      soloPhoenix.getWorldWingTipPositions(leftWingTip, rightWingTip);
      soloPhoenix.getWorldHeadPosition(headWorldPos);
      env.triggerBurst(action, headWorldPos, leftWingTip, rightWingTip, tailTips);
    }
    onInteraction?.(action);

    if (isSoftwareGl) {
      stepScene(0.04);
      drawFrame();
    }
  };

  const updatePointerNdc = (e: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  };

  const onPointerMove = (e: PointerEvent) => {
    updatePointerNdc(e);
    targetGazeX = pointerNdc.x;
    targetGazeY = pointerNdc.y;

    const now = performance.now();
    if (now - lastHoverCheckMs < (isSoftwareGl ? 140 : 45)) return;
    lastHoverCheckMs = now;

    const { cam, root } = getActiveRaycastTarget();
    raycaster.setFromCamera(pointerNdc, cam);
    const hits = raycaster.intersectObject(root, true);
    const { region, spanU } = findFirstTaggedHit(hits);
    if (region) {
      renderer.domElement.style.cursor = 'pointer';
      if (region === 'leftWing' || region === 'rightWing') {
        interaction.ruffleSide = region === 'leftWing' ? 1 : -1;
        interaction.ruffleSpanU = spanU ?? 0.55;
        interaction.ruffleStrength = Math.min(1.0, interaction.ruffleStrength + 0.55);
      }
    } else {
      renderer.domElement.style.cursor = 'grab';
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    pointerDownMs = performance.now();
    updatePointerNdc(e);
  };

  const onPointerUp = (e: PointerEvent) => {
    const dx = e.clientX - pointerDownX;
    const dy = e.clientY - pointerDownY;
    const elapsedClick = performance.now() - pointerDownMs;
    if (dx * dx + dy * dy > 49 || elapsedClick > 1200) return;

    updatePointerNdc(e);
    const { cam, root } = getActiveRaycastTarget();
    raycaster.setFromCamera(pointerNdc, cam);
    const hits = raycaster.intersectObject(root, true);
    const { region } = findFirstTaggedHit(hits);
    if (!region) return;

    if (region === 'head') {
      triggerAction('phoenixCry');
    } else if (region === 'leftWing' || region === 'rightWing') {
      triggerAction('wingBurst');
    } else if (region === 'tail' || region === 'body') {
      triggerAction('tailWhip');
    }
  };

  const onPointerLeave = () => {
    targetGazeX = 0;
    targetGazeY = 0;
    renderer.domElement.style.cursor = 'default';
  };

  renderer.domElement.style.cursor = 'grab';
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);

  // Context loss resilience
  let contextLost = false;
  const handleContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    onContextLost?.(true);
  };
  const handleContextRestored = () => {
    contextLost = false;
    onContextLost?.(false);
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

  // Resize observer
  const handleResize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    soloCamera.aspect = w / h;
    soloCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (composer) {
      composer.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.resolution.set(w, h);
    }
    worldTurtleHost.resize(w, h);
    env.emberMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
    drawFrame();
  };
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  // Animation loop with software-WebGL afterDraw pacing
  let disposed = false;
  let frameId = 0;
  let timerId = 0;
  let lastNow = performance.now();
  let elapsed = 0;
  let lastDt = 0.016;

  const afterDraw = (cb: () => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      timerId = window.setTimeout(cb, 85);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        timerId = window.setTimeout(poll, 10);
      } else {
        if (sync) gl.deleteSync(sync);
        timerId = window.setTimeout(cb, settings.environment === 'turtle' ? 680 : 90);
      }
    };
    timerId = window.setTimeout(poll, 10);
  };

  const notifyCinemaState = (force = false) => {
    if (!onCinemaState) return;
    const beat = getBeatAtTime(cinemaTime);
    const span = WORLD_TURTLE_LOOP_END - WORLD_TURTLE_LOOP_START;
    const progress = THREE.MathUtils.clamp((cinemaTime - WORLD_TURTLE_LOOP_START) / span, 0, 1);
    const now = performance.now();
    if (
      force ||
      beat.index !== lastNotifiedActIdx ||
      cinemaPlaying !== lastNotifiedPlaying ||
      now - lastProgressEmitMs > 240
    ) {
      lastNotifiedActIdx = beat.index;
      lastNotifiedPlaying = cinemaPlaying;
      lastProgressEmitMs = now;
      onCinemaState({
        actIndex: beat.index,
        actLabel: beat.label,
        actSubtitle: beat.subtitle,
        progress,
        playing: cinemaPlaying,
      });
    }
  };

  const stepScene = (dt: number) => {
    lastDt = dt;
    elapsed += dt;
    sharedUniforms.uTime.value = elapsed;
    sharedUniforms.uFlameIntensity.value = THREE.MathUtils.damp(
      sharedUniforms.uFlameIntensity.value,
      settings.flameIntensity,
      6.0,
      dt,
    );

    const isTurtle = settings.environment === 'turtle';
    currentEnvMix = THREE.MathUtils.damp(currentEnvMix, targetEnvMix, 4.5, dt);
    sharedUniforms.uEnvironmentMix.value = currentEnvMix;

    // Smoothly damp live gaze tracking & decay interactive impulses
    interaction.gazeX = THREE.MathUtils.damp(interaction.gazeX, targetGazeX, 5.5, dt);
    interaction.gazeY = THREE.MathUtils.damp(interaction.gazeY, targetGazeY, 5.5, dt);
    interaction.wingBurst = Math.max(0, interaction.wingBurst - dt * 1.15);
    interaction.cryPulse = Math.max(0, interaction.cryPulse - dt * 1.05);
    interaction.tailWhip = Math.max(0, interaction.tailWhip - dt * 0.95);
    interaction.ruffleStrength = Math.max(0, interaction.ruffleStrength - dt * 2.2);
    if (interaction.ruffleStrength <= 0.001) {
      interaction.ruffleSide = 0;
    }

    const frozen = settings.motionMode === 'freeze';

    if (isTurtle) {
      // Advance real beats.json cinema timeline smoothly when playing (unless paused or frozen)
      const isStaticBeatPreset =
        settings.cameraPreset === 'arch' ||
        settings.cameraPreset === 'turtleEye' ||
        settings.cameraPreset === 'world';
      if (cinemaPlaying && !frozen && !isStaticBeatPreset) {
        cinemaTime += dt * 0.78;
        if (cinemaTime >= WORLD_TURTLE_LOOP_END) {
          cinemaTime = WORLD_TURTLE_LOOP_START;
        }
      }
      notifyCinemaState(false);
    }

    // Always step solo Phoenix when in solo mode OR while worldTurtleHost is still loading assets
    if (!isTurtle || !worldTurtleHost.isReady) {
      if (soloScene.fog instanceof THREE.FogExp2) {
        soloScene.fog.color.setHex(0x090a14);
        soloScene.fog.density = THREE.MathUtils.lerp(0.011, 0.018, currentEnvMix);
      }
      const pose = evaluatePhoenixPose(elapsed, settings.motionMode, interaction);
      soloPhoenix.updatePose(pose, elapsed, frozen, sharedUniforms.uFlameIntensity.value);
      soloPhoenix.root.updateMatrixWorld(true);

      soloPhoenix.getWorldTailTipPositions(tailTips);
      soloPhoenix.getWorldWingTipPositions(leftWingTip, rightWingTip);
      env.update(
        dt,
        elapsed,
        sharedUniforms.uFlameIntensity.value,
        pose.heartPulse,
        tailTips,
        leftWingTip,
        rightWingTip,
        currentEnvMix,
        pose.leftWing.downstrokeLoad,
        soloPhoenix.root.position,
        1.0,
      );

      if (cameraTransitionActive) {
        const k = isSoftwareGl ? 12.0 : 4.8;
        soloCamera.position.x = THREE.MathUtils.damp(soloCamera.position.x, desiredCamPos.x, k, dt);
        soloCamera.position.y = THREE.MathUtils.damp(soloCamera.position.y, desiredCamPos.y, k, dt);
        soloCamera.position.z = THREE.MathUtils.damp(soloCamera.position.z, desiredCamPos.z, k, dt);
        soloControls.target.x = THREE.MathUtils.damp(soloControls.target.x, desiredTarget.x, k, dt);
        soloControls.target.y = THREE.MathUtils.damp(soloControls.target.y, desiredTarget.y, k, dt);
        soloControls.target.z = THREE.MathUtils.damp(soloControls.target.z, desiredTarget.z, k, dt);
        if (Math.abs(soloCamera.fov - desiredFov) > 0.05) {
          soloCamera.fov = THREE.MathUtils.damp(soloCamera.fov, desiredFov, k, dt);
          soloCamera.updateProjectionMatrix();
        }
        if (
          soloCamera.position.distanceToSquared(desiredCamPos) < 0.004 &&
          soloControls.target.distanceToSquared(desiredTarget) < 0.004
        ) {
          soloCamera.position.copy(desiredCamPos);
          soloControls.target.copy(desiredTarget);
          soloCamera.fov = desiredFov;
          soloCamera.updateProjectionMatrix();
          cameraTransitionActive = false;
        }
      } else if (settings.cameraPreset === 'orbit' && isSoftwareGl) {
        const angleStep = 0.22 * dt;
        const offsetX = soloCamera.position.x - soloControls.target.x;
        const offsetZ = soloCamera.position.z - soloControls.target.z;
        const cosA = Math.cos(angleStep);
        const sinA = Math.sin(angleStep);
        soloCamera.position.x = soloControls.target.x + offsetX * cosA - offsetZ * sinA;
        soloCamera.position.z = soloControls.target.z + offsetX * sinA + offsetZ * cosA;
      }
      soloControls.update();
    }
  };

  // Render helper: seamlessly runs REAL crossps/world-turtle-3js pipeline in 'turtle' mode
  // and solo studio pipeline in 'peaks'/'void' modes on the exact same WebGL2 canvas!
  const drawFrame = () => {
    if (contextLost) return;
    frameCounter++;

    if (settings.environment === 'turtle' && worldTurtleHost.isReady) {
      worldTurtleHost.renderFrame({
        tc: cinemaTime,
        elapsed,
        dt: lastDt,
        cameraPreset: settings.cameraPreset,
        manualOverride: manualCameraOverride,
        userMotionMode: settings.motionMode,
        interaction,
        flameIntensity: sharedUniforms.uFlameIntensity.value,
        frameCounter,
      });
      return;
    }

    // Restore solo studio WebGLRenderer state cleanly before rendering solo Phoenix
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;

    if (composer && !isSoftwareGl) {
      composer.render();
    } else {
      renderer.render(soloScene, soloCamera);
    }
  };

  // Render initial frame immediately while world-turtle assets finish loading asynchronously
  stepScene(0.016);
  drawFrame();

  const tick = () => {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.004, (now - lastNow) / 1000));
    lastNow = now;

    stepScene(dt);
    drawFrame();

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  };

  if (isSoftwareGl) {
    afterDraw(tick);
  } else {
    frameId = requestAnimationFrame(tick);
  }

  const redrawInteractive = () => {
    if (isSoftwareGl) {
      window.clearTimeout(timerId);
      drawFrame();
      afterDraw(tick);
    } else {
      drawFrame();
    }
  };

  const jumpToCinemaAct = (actIndex: number) => {
    const clampedIdx = Math.max(0, Math.min(WORLD_TURTLE_BEATS.length - 1, actIndex));
    cinemaTime = WORLD_TURTLE_BEATS[clampedIdx].heroTime;
    manualCameraOverride = false;
    settings.cameraPreset = 'cinema';
    soloControls.autoRotate = false;
    cameraTransitionActive = false;
    notifyCinemaState(true);
    redrawInteractive();
  };

  const setCinemaPlaying = (playing: boolean) => {
    cinemaPlaying = playing;
    notifyCinemaState(true);
  };

  const focusCameraPreset = (presetId: CameraPresetId) => {
    const preset = CAMERA_PRESETS[presetId] ?? CAMERA_PRESETS.cinema;
    settings.cameraPreset = preset.id;
    manualCameraOverride = false;

    if (settings.environment === 'turtle') {
      if (preset.id === 'arch') {
        cinemaTime = WORLD_TURTLE_BEATS[1].heroTime;
      } else if (preset.id === 'turtleEye') {
        cinemaTime = WORLD_TURTLE_BEATS[6].heroTime;
      } else if (preset.id === 'world') {
        cinemaTime = WORLD_TURTLE_BEATS[7].heroTime;
      } else if (preset.id === 'orbit') {
        manualCameraOverride = true;
        worldTurtleHost.syncOrbitTargetToPhoenix('orbit');
      }
      notifyCinemaState(true);
      redrawInteractive();
      return;
    }

    soloControls.autoRotate = !isSoftwareGl && preset.autoOrbit;
    desiredCamPos.set(preset.position.x, preset.position.y, preset.position.z);
    desiredTarget.set(preset.target.x, preset.target.y, preset.target.z);
    desiredFov = preset.fov;

    if (isSoftwareGl) {
      soloCamera.position.copy(desiredCamPos);
      soloControls.target.copy(desiredTarget);
      soloCamera.fov = desiredFov;
      soloCamera.updateProjectionMatrix();
      cameraTransitionActive = false;
      soloControls.update();
      redrawInteractive();
    } else {
      cameraTransitionActive = true;
    }
  };

  const updateSettings = (next: PhoenixSceneSettings) => {
    const prevCamera = settings.cameraPreset;
    const prevPalette = settings.palette;
    const prevEnvironment = settings.environment;

    settings.flameIntensity = clampFlameIntensity(next.flameIntensity);
    settings.motionMode = next.motionMode;
    settings.environment = next.environment;
    targetEnvMix = next.environment === 'peaks' ? 1.0 : 0.0;

    if (next.environment !== prevEnvironment) {
      syncControlOwnership();
      manualCameraOverride = false;
      const targetPreset =
        next.environment === 'turtle'
          ? next.cameraPreset === 'hero' ||
            next.cameraPreset === 'crown' ||
            next.cameraPreset === 'wings' ||
            next.cameraPreset === 'tail'
            ? 'cinema'
            : next.cameraPreset
          : next.cameraPreset === 'cinema' ||
              next.cameraPreset === 'follow' ||
              next.cameraPreset === 'arch' ||
              next.cameraPreset === 'turtleEye' ||
              next.cameraPreset === 'world'
            ? 'hero'
            : next.cameraPreset;
      focusCameraPreset(targetPreset);
    }

    if (next.palette !== prevPalette) {
      settings.palette = next.palette;
      activePalette = FLAME_PALETTES[next.palette] ?? FLAME_PALETTES.solar;
      applyPaletteToUniforms(sharedUniforms, activePalette);
      soloPhoenix.applyPalette(activePalette);
      worldTurtleHost.applyPalette(activePalette);
      env.applyPalette(activePalette, settings.flameIntensity);
    }

    if (bloomPass) {
      const lScale = computeLightingScale(settings.flameIntensity);
      bloomPass.strength = lScale.bloomStrength;
    }

    if (next.cameraPreset !== prevCamera) {
      focusCameraPreset(next.cameraPreset);
    } else if (isSoftwareGl) {
      currentEnvMix = targetEnvMix;
      sharedUniforms.uEnvironmentMix.value = currentEnvMix;
      sharedUniforms.uFlameIntensity.value = settings.flameIntensity;
      stepScene(0.016);
      drawFrame();
    }
  };

  const capturePng = (): string | null => {
    if (contextLost) return null;
    drawFrame();
    return renderer.domElement.toDataURL('image/png');
  };

  const dispose = () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    window.clearTimeout(timerId);
    resizeObserver.disconnect();
    soloControls.removeEventListener('start', onControlStart);
    soloControls.dispose();
    renderer.domElement.removeEventListener('pointermove', onPointerMove);
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
    renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
    worldTurtleHost.dispose();
    soloPhoenix.dispose();
    env.dispose();
    textures.disposeAll();
    envRenderTarget.dispose();
    composer?.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return {
    updateSettings,
    focusCameraPreset,
    jumpToCinemaAct,
    setCinemaPlaying,
    triggerAction,
    capturePng,
    dispose,
    isSoftwareGl,
  };
}
