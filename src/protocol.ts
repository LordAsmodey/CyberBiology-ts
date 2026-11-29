import type { RGB } from './bot.ts';
import type { Config } from './config.ts';

export type Brush = { size: number; color: RGB; energy: number; minerals: number; age: number; state: number; commands?: number[] };
export type Command =
  | { type: 'run' | 'pause' | 'step' | 'populate' | 'clear' | 'record-start' | 'record-stop' }
  | { type: 'frame'; mode: number; render: boolean }
  | { type: 'edit'; action: 'select' | 'set' | 'remove'; x: number; y: number; brush: Brush }
  | { type: 'wall-edit'; from: [number, number]; to: [number, number]; size: number; lifetime: number | null; remove: boolean }
  | { type: 'seed-area'; from: [number, number]; to: [number, number]; density: number; brush: Brush }
  | { type: 'config'; config: Config }
  | { type: 'world-load'; text: string }
  | { type: 'world-save'; legacy: boolean };

export type Inspection = {
  xpos: number; ypos: number; energy: number; minerals: number; age: number; rotate: number;
  index: number; health: number; state: number; generation: number; mutations: number;
  commands: number[]; memory: number[];
};

export type Frame = {
  type: 'frame'; pixels: Float32Array; walls: Float64Array; steps: number; alive: number; organic: number;
  selected: Inspection | null;
};
export type Reply = Frame
  | { type: 'config'; config: Config }
  | { type: 'file'; name: string; blob: Blob }
  | { type: 'error' | 'status'; message: string };
