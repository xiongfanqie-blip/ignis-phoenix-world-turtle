import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import {
  CinemaPlaybackState,
  createPhoenixScene,
  PhoenixSceneController,
} from './phoenix/PhoenixScene';
import {
  CameraPresetId,
  DEFAULT_SCENE_SETTINGS,
  EnvironmentMode,
  FlamePaletteId,
  MotionMode,
  PhoenixActionType,
  PhoenixSceneSettings,
} from './phoenix/presets';
import { WORLD_TURTLE_BEATS } from './world-turtle/WorldTurtleHost';

const INITIAL_CINEMA_STATE: CinemaPlaybackState = {
  actIndex: 0,
  actLabel: WORLD_TURTLE_BEATS[0].label,
  actSubtitle: WORLD_TURTLE_BEATS[0].subtitle,
  progress: 0.09,
  playing: true,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<PhoenixSceneController | null>(null);

  const [settings, setSettings] = useState<PhoenixSceneSettings>(DEFAULT_SCENE_SETTINGS);
  const [cinemaState, setCinemaState] = useState<CinemaPlaybackState>(INITIAL_CINEMA_STATE);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [lastInteraction, setLastInteraction] = useState<PhoenixActionType | 'none'>('none');
  const [interactionCount, setInteractionCount] = useState(0);

  // Mount WebGLRenderer & World Turtle × Phoenix scene once
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let controller: PhoenixSceneController | null = null;
    try {
      controller = createPhoenixScene(
        mountEl,
        DEFAULT_SCENE_SETTINGS,
        (lost) => {
          setContextLost(lost);
        },
        (action) => {
          setLastInteraction(action);
          setInteractionCount((c) => c + 1);
        },
        (nextCinema) => {
          setCinemaState(nextCinema);
        },
      );
      controllerRef.current = controller;
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : '无法初始化 3D 渲染引擎，请检查浏览器图形加速设置。',
      );
    }

    return () => {
      controller?.dispose();
      controllerRef.current = null;
    };
  }, []);

  // Push settings updates to live Three.js controller without recreating canvas
  useEffect(() => {
    controllerRef.current?.updateSettings(settings);
  }, [settings]);

  // Keyboard shortcuts: H toggles HUD, Space freezes/soars, P pauses/resumes cinema tour, E wing gust, R cry
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setHudCollapsed((prev) => !prev);
      } else if (e.key === ' ') {
        e.preventDefault();
        setSettings((prev) => ({
          ...prev,
          motionMode: prev.motionMode === 'freeze' ? 'soaring' : 'freeze',
        }));
      } else if (e.key === 'p' || e.key === 'P') {
        setCinemaState((prev) => {
          const nextPlaying = !prev.playing;
          controllerRef.current?.setCinemaPlaying(nextPlaying);
          return { ...prev, playing: nextPlaying };
        });
      } else if (e.key === 'e' || e.key === 'E') {
        controllerRef.current?.triggerAction('wingBurst');
      } else if (e.key === 'r' || e.key === 'R') {
        controllerRef.current?.triggerAction('phoenixCry');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectCamera = useCallback((id: CameraPresetId) => {
    setSettings((prev) => ({ ...prev, cameraPreset: id }));
    controllerRef.current?.focusCameraPreset(id);
  }, []);

  const handleJumpCinemaAct = useCallback((actIndex: number) => {
    setSettings((prev) => ({ ...prev, environment: 'turtle', cameraPreset: 'cinema' }));
    controllerRef.current?.jumpToCinemaAct(actIndex);
  }, []);

  const handleToggleCinemaPlay = useCallback(() => {
    setCinemaState((prev) => {
      const nextPlaying = !prev.playing;
      controllerRef.current?.setCinemaPlaying(nextPlaying);
      return { ...prev, playing: nextPlaying };
    });
  }, []);

  const handleSelectPalette = useCallback((id: FlamePaletteId) => {
    setSettings((prev) => ({ ...prev, palette: id }));
  }, []);

  const handleToggleEnvironment = useCallback((mode: EnvironmentMode) => {
    setSettings((prev) => ({
      ...prev,
      environment: mode,
      cameraPreset: mode === 'turtle' ? 'cinema' : 'hero',
    }));
  }, []);

  const handleToggleMotion = useCallback((mode: MotionMode) => {
    setSettings((prev) => ({ ...prev, motionMode: mode }));
  }, []);

  const handleChangeFlameIntensity = useCallback((value: number) => {
    setSettings((prev) => ({ ...prev, flameIntensity: value }));
  }, []);

  const handleTriggerAction = useCallback((action: PhoenixActionType) => {
    controllerRef.current?.triggerAction(action);
  }, []);

  const handleResetView = useCallback(() => {
    const targetPreset: CameraPresetId = settings.environment === 'turtle' ? 'cinema' : 'hero';
    setSettings((prev) => ({ ...prev, cameraPreset: targetPreset }));
    if (settings.environment === 'turtle') {
      controllerRef.current?.jumpToCinemaAct(0);
    } else {
      controllerRef.current?.focusCameraPreset('hero');
    }
  }, [settings.environment]);

  const handleCapturePng = useCallback(() => {
    const dataUrl = controllerRef.current?.capturePng();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `ignis-phoenix-${settings.environment}-${settings.palette}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [settings.environment, settings.palette]);

  const isTurtle = settings.environment === 'turtle';

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#040712] select-none"
      data-camera={settings.cameraPreset}
      data-palette={settings.palette}
      data-environment={settings.environment}
      data-motion={settings.motionMode}
      data-cinema-act={cinemaState.actIndex}
      data-last-interaction={lastInteraction}
      data-interaction-count={interactionCount}
      data-hud={hudCollapsed ? 'hidden' : 'visible'}
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 h-full w-full"
        aria-label="世界龟与炽焰凤凰 3D 交互视窗"
      />

      {/* Minimal Top-Left Unboxed Editorial Title (Zero pills, zero pulsing dots) */}
      <header
        className={`pointer-events-none fixed left-5 top-5 z-10 max-w-md transition-opacity duration-300 sm:left-7 sm:top-6 ${
          hudCollapsed ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <h1 className="font-display text-xl font-semibold tracking-wider text-amber-50/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)] sm:text-2xl">
          {isTurtle ? '世界龟 · 炽焰凤凰' : '炽焰凤凰'}
        </h1>
        <p className="mt-0.5 text-xs tracking-wide text-amber-100/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
          {isTurtle
            ? cinemaState.actSubtitle
            : '实时光影渲染 · 仿生翼动与体积烈焰'}
        </p>
        <p className="mt-1 text-[11px] tracking-wide text-amber-200/55 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
          {isTurtle
            ? '拖动自由环绕 · 点击凤凰可触发羽浪与火啸 · 下方可切换八幕运镜'
            : '移动指针牵引目光与羽浪 · 点击凤首、双翼或尾翎触发交互'}
        </p>
      </header>

      {/* Graceful fallback if WebGL is unavailable or context lost */}
      {(webglError || contextLost) && (
        <div
          role="alert"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#06060a]/95 p-6 text-center"
        >
          <div className="max-w-md rounded-xl border border-amber-200/20 bg-[#120d16] p-6">
            <h2 className="font-display text-lg font-semibold text-amber-100">
              {contextLost ? '图形渲染上下文中断' : '浏览器不支持 3D 渲染'}
            </h2>
            <p className="mt-2 text-sm text-amber-100/75">
              {webglError ?? '正在尝试恢复炽焰凤凰 3D 视窗，请稍候。'}
            </p>
          </div>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      <ControlDock
        settings={settings}
        cinemaState={cinemaState}
        collapsed={hudCollapsed}
        onToggleCollapsed={() => setHudCollapsed((prev) => !prev)}
        onSelectCamera={handleSelectCamera}
        onJumpCinemaAct={handleJumpCinemaAct}
        onToggleCinemaPlay={handleToggleCinemaPlay}
        onSelectPalette={handleSelectPalette}
        onToggleEnvironment={handleToggleEnvironment}
        onToggleMotion={handleToggleMotion}
        onChangeFlameIntensity={handleChangeFlameIntensity}
        onTriggerAction={handleTriggerAction}
        onResetView={handleResetView}
        onCapturePng={handleCapturePng}
      />
    </main>
  );
}
