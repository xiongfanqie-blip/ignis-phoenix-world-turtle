import React from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Flame,
  Globe,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Wind,
} from 'lucide-react';
import {
  CAMERA_PRESET_LIST,
  CameraPresetId,
  EnvironmentMode,
  FLAME_PALETTE_LIST,
  FlamePaletteId,
  MOTION_MODE_LIST,
  MotionMode,
  PhoenixActionType,
  PhoenixSceneSettings,
  TURTLE_CAMERA_PRESET_LIST,
} from '../phoenix/presets';
import { WORLD_TURTLE_BEATS } from '../world-turtle/WorldTurtleHost';
import { CinemaPlaybackState } from '../phoenix/PhoenixScene';

interface ControlDockProps {
  settings: PhoenixSceneSettings;
  cinemaState: CinemaPlaybackState;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSelectCamera: (id: CameraPresetId) => void;
  onJumpCinemaAct: (actIndex: number) => void;
  onToggleCinemaPlay: () => void;
  onSelectPalette: (id: FlamePaletteId) => void;
  onToggleEnvironment: (mode: EnvironmentMode) => void;
  onToggleMotion: (mode: MotionMode) => void;
  onChangeFlameIntensity: (value: number) => void;
  onTriggerAction: (action: PhoenixActionType) => void;
  onResetView: () => void;
  onCapturePng: () => void;
}

const NEXT_ENV: Record<EnvironmentMode, EnvironmentMode> = {
  turtle: 'peaks',
  peaks: 'void',
  void: 'turtle',
};

const ENV_LABEL: Record<EnvironmentMode, string> = {
  turtle: '世界龟',
  peaks: '孤峰',
  void: '虚空',
};

export const ControlDock: React.FC<ControlDockProps> = ({
  settings,
  cinemaState,
  collapsed,
  onToggleCollapsed,
  onSelectCamera,
  onJumpCinemaAct,
  onToggleCinemaPlay,
  onSelectPalette,
  onToggleEnvironment,
  onToggleMotion,
  onChangeFlameIntensity,
  onTriggerAction,
  onResetView,
  onCapturePng,
}) => {
  const isTurtle = settings.environment === 'turtle';
  const cameraList = isTurtle ? TURTLE_CAMERA_PRESET_LIST : CAMERA_PRESET_LIST;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center px-3 pb-3 sm:px-5 sm:pb-4"
      aria-label="场景控制栏"
    >
      <div
        className={`pointer-events-auto flex flex-col items-center transition-transform duration-300 ease-out ${
          collapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
        }`}
      >
        {/* Collapse / Expand Tab */}
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开控制栏' : '收起控制栏'}
          className="mb-1 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-amber-200/15 bg-[#0d0a10]/94 px-3.5 py-1 text-xs font-medium text-amber-100/85 transition-colors hover:bg-[#18121d] hover:text-amber-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0"
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>展开控制栏</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>收起控制栏</span>
            </>
          )}
        </button>

        {/* Unified Bottom Dock Surface (Solid RGBA — zero backdrop-filter over WebGL) */}
        <div
          className="w-fit max-w-[min(1360px,96vw)] rounded-xl border border-amber-200/15 bg-[#0b0a12]/94 px-3 py-2 shadow-2xl sm:px-4"
          aria-hidden={collapsed}
        >
          {/* 7-Act Cinematic Shot Strip (Visible in World Turtle Realm) */}
          {isTurtle && (
            <div className="mb-2 border-b border-amber-100/10 pb-2">
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:flex-nowrap">
                <button
                  type="button"
                  onClick={onToggleCinemaPlay}
                  aria-label={cinemaState.playing ? '暂停运镜巡游' : '继续运镜巡游'}
                  title={cinemaState.playing ? '暂停运镜（快捷键 P）' : '继续运镜（快捷键 P）'}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/18 px-2.5 py-1 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/30 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                >
                  {cinemaState.playing ? (
                    <>
                      <Pause className="h-3 w-3 text-amber-300" aria-hidden="true" />
                      <span>暂停运镜</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 text-amber-300" aria-hidden="true" />
                      <span>继续运镜</span>
                    </>
                  )}
                </button>

                <div
                  className="flex flex-wrap items-center justify-center gap-1 sm:flex-nowrap"
                  role="group"
                  aria-label="运镜幕次切换"
                >
                  {WORLD_TURTLE_BEATS.map((act) => {
                    const active =
                      settings.cameraPreset === 'cinema' && cinemaState.actIndex === act.index;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => onJumpCinemaAct(act.index)}
                        aria-pressed={active}
                        data-act-index={act.index}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                          active
                            ? 'bg-amber-400/90 text-[#120905]'
                            : 'bg-white/[0.04] text-amber-50/75 hover:bg-white/[0.11] hover:text-white'
                        }`}
                      >
                        {act.index + 1}·{act.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean continuous timeline progress bar */}
              <div
                className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-white/10"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-amber-400/85 transition-[width] duration-200"
                  style={{ width: `${Math.round(cinemaState.progress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Main Controls Row */}
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:gap-3">
            {/* Camera Presets */}
            <div
              className="flex flex-wrap items-center justify-center gap-1 xl:flex-nowrap"
              role="group"
              aria-label="视角预设"
            >
              {cameraList.map((preset) => {
                const active = settings.cameraPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectCamera(preset.id)}
                    aria-pressed={active}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                      active
                        ? 'bg-amber-500/90 text-[#120905]'
                        : 'bg-white/[0.05] text-amber-50/85 hover:bg-white/[0.12] hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="hidden h-5 w-px bg-amber-100/12 xl:block shrink-0" aria-hidden="true" />

            {/* Flight Aerodynamics Mode & Interactive Wing Gust */}
            <div className="flex flex-wrap items-center justify-center gap-2 sm:flex-nowrap">
              <div
                className="flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] p-0.5 shrink-0"
                role="group"
                aria-label="飞行姿态"
              >
                {MOTION_MODE_LIST.map((mode) => {
                  const active = settings.motionMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onToggleMotion(mode.id)}
                      aria-pressed={active}
                      className={`rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                        active
                          ? 'bg-amber-500/85 text-[#120905]'
                          : 'text-amber-50/80 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onTriggerAction('wingBurst')}
                aria-label="触发振翼热浪"
                title="触发强力振翼热浪（快捷键 E）"
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/30 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
              >
                <Wind className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>羽浪</span>
              </button>
            </div>

            <div className="hidden h-5 w-px bg-amber-100/12 xl:block shrink-0" aria-hidden="true" />

            {/* Flame Intensity, Palette & Utilities */}
            <div className="flex flex-wrap items-center justify-center gap-2 sm:flex-nowrap xl:justify-end">
              {/* Flame Intensity Slider */}
              <div className="flex items-center gap-1.5 shrink-0">
                <label
                  htmlFor="flame-intensity-slider"
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-100/75 whitespace-nowrap"
                >
                  <Flame className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span className="hidden sm:inline">焰度</span>
                </label>
                <input
                  id="flame-intensity-slider"
                  type="range"
                  min={0.4}
                  max={1.8}
                  step={0.05}
                  value={settings.flameIntensity}
                  onChange={(e) => onChangeFlameIntensity(parseFloat(e.target.value))}
                  aria-label="火焰强度"
                  className="phoenix-slider w-16 sm:w-20"
                />
                <span className="w-8 text-right font-mono text-xs tabular-nums text-amber-200/80">
                  {Math.round(settings.flameIntensity * 100)}%
                </span>
              </div>

              {/* Palette Swatch Selector */}
              <div className="flex items-center gap-1 shrink-0" role="group" aria-label="火焰配色">
                {FLAME_PALETTE_LIST.map((pal) => {
                  const active = settings.palette === pal.id;
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => onSelectPalette(pal.id)}
                      aria-pressed={active}
                      aria-label={pal.label}
                      title={pal.label}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                        active
                          ? 'border-amber-400/80 bg-white/[0.1] text-white'
                          : 'border-white/10 bg-white/[0.03] text-amber-50/75 hover:bg-white/[0.08]'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: pal.swatchHex }}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>

              {/* Environment Switcher & Utilities */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleEnvironment(NEXT_ENV[settings.environment])}
                  aria-label={`切换场景：当前${ENV_LABEL[settings.environment]}`}
                  title="切换场景：世界龟 / 孤峰 / 虚空"
                  className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs font-medium text-amber-50/85 transition-colors hover:bg-white/[0.1] hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                >
                  {settings.environment === 'turtle' ? (
                    <Globe className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  ) : settings.environment === 'peaks' ? (
                    <Mountain className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">{ENV_LABEL[settings.environment]}</span>
                </button>

                <button
                  type="button"
                  onClick={onResetView}
                  aria-label="重置视角"
                  title="重置视角"
                  className="inline-flex items-center justify-center rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-amber-50/80 transition-colors hover:bg-white/[0.1] hover:text-white shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onCapturePng}
                  aria-label="保存高清截图"
                  title="保存高清截图"
                  className="inline-flex items-center justify-center rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-amber-50/80 transition-colors hover:bg-white/[0.1] hover:text-white shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
