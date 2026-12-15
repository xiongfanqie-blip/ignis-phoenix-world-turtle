declare module './lib.js' {
  import * as THREE from 'three';
  export function rt(w: number, h: number, opts?: Record<string, unknown>): THREE.WebGLRenderTarget;
  export class Pass {
    uniforms: Record<string, THREE.IUniform>;
    mesh: THREE.Mesh;
    constructor(fs: string, uniforms?: Record<string, THREE.IUniform>, opts?: Record<string, unknown>);
    render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void;
  }
  export function clamp(x: number, a: number, b: number): number;
  export function smooth(a: number, b: number, x: number): number;
  export function lerp(a: number, b: number, t: number): number;
  export function loadRaw(url: string): Promise<ArrayBuffer>;
}

declare module './clock.js' {
  import * as THREE from 'three';
  export interface WorldTurtleClockSample {
    camP: THREE.Vector3;
    camQ: THREE.Quaternion;
    fov: number;
    speed: number;
    agl: number;
    spag: number;
    grip: number;
    black: number;
    shake: number;
    blink: number;
    bhr: number;
    bh: THREE.Vector3;
    wj: number;
    wd: number;
    wa: number;
    ws: number;
    wv: number;
    wl: number;
  }
  export interface WorldTurtleClock {
    B: {
      dur: number;
      fps: number;
      n: number;
      t0: number;
      hz: number;
      T: Record<string, number>;
      head: [number, number, number];
      eye: [number, number, number];
      center: [number, number, number];
      pbh: [number, number, number];
      sun: [number, number, number];
      bh0: [number, number, number];
    };
    at(t: number): WorldTurtleClockSample;
  }
  export function makeClock(): Promise<WorldTurtleClock>;
}

declare module './common.js' {
  import * as THREE from 'three';
  export const G: Record<string, THREE.IUniform>;
  export function U(extra?: Record<string, THREE.IUniform>): Record<string, THREE.IUniform>;
}

declare module './terrain.js' {
  import * as THREE from 'three';
  export function loadTerrain(): Promise<{
    meta: Record<string, unknown>;
    relief: Float32Array;
    ma: Uint8Array;
    mb: Uint8Array;
    lm: Uint8Array;
    nx: number;
    nz: number;
  }>;
  export function make(ctx: Record<string, unknown>): Promise<{
    solid?: THREE.Object3D;
    fx?: THREE.Object3D;
    update?: (t: number, s: unknown, camera: THREE.Camera, shadowCam: THREE.Camera | null) => void;
  }>;
}

declare module './veg.js' {
  import * as THREE from 'three';
  export function make(ctx: Record<string, unknown>): Promise<{
    solid?: THREE.Object3D;
    fx?: THREE.Object3D;
    update?: (t: number, s: unknown, camera: THREE.Camera, shadowCam: THREE.Camera | null) => void;
  }>;
}

declare module './turtle.js' {
  import * as THREE from 'three';
  export function make(ctx: Record<string, unknown>): Promise<{
    solid?: THREE.Object3D;
    fx?: THREE.Object3D;
    update?: (t: number, s: unknown, camera: THREE.Camera, shadowCam: THREE.Camera | null) => void;
  }>;
}

declare module './water.js' {
  import * as THREE from 'three';
  export function make(ctx: Record<string, unknown>): Promise<{
    solid?: THREE.Object3D;
    fx?: THREE.Object3D;
    update?: (t: number, s: unknown, camera: THREE.Camera, shadowCam: THREE.Camera | null) => void;
  }>;
}

declare module './fx.js' {
  import * as THREE from 'three';
  export function make(ctx: Record<string, unknown>): Promise<{
    solid?: THREE.Object3D;
    fx?: THREE.Object3D;
    update?: (t: number, s: unknown, camera: THREE.Camera, shadowCam: THREE.Camera | null) => void;
  }>;
}

declare module './sky.js' {
  import * as THREE from 'three';
  export function paintNebula(renderer: THREE.WebGLRenderer, lowRes?: boolean): void;
}

declare module './air.js' {
  import * as THREE from 'three';
  export function makeAir(w: number, h: number, lowRes?: boolean): {
    render(
      renderer: THREE.WebGLRenderer,
      rtSolid: THREE.WebGLRenderTarget,
      rtComp: THREE.WebGLRenderTarget,
      invVP: THREE.Matrix4,
      pxScale: number,
      seed: number,
    ): void;
  };
}

declare module './post.js' {
  import * as THREE from 'three';
  export function makePost(w: number, h: number): {
    uniforms: Record<string, THREE.IUniform>;
    render(
      renderer: THREE.WebGLRenderer,
      rtAcc: THREE.WebGLRenderTarget,
      opts?: { smear?: number; smearC?: THREE.Vector2 },
    ): void;
  };
}
