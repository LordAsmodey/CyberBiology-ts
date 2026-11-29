import { zipSync } from 'fflate';
import type { Bot } from './bot.ts';
import { defaults } from './config.ts';
import { legacyWorld, loadWorld, saveWorld, validateConfig } from './files.ts';
import type { Command, Reply } from './protocol.ts';
import { draw, drawingData, drawWalls, wallData } from './view.ts';
import { World } from './world.ts';

let world = new World();
let running = false;
let selected: Bot | undefined;
let recording: { pending: Promise<void>; files: Record<string, Uint8Array>; count: number; bytes: number } | undefined;
let exporting = false;
const send = (message: Reply, transfer?: Transferable[]) => self.postMessage(message, {transfer});

function tick() {
  if (recording && world.steps % 25 === 0) recordFrame();
  world.tick();
  if (selected?.killed) selected = undefined;
}

setInterval(() => {
  if (running) {
    try { tick(); }
    catch (error) { fail(error); }
  }
}, 10);

function fail(error: unknown) {
  running = false;
  send({type: 'error', message: (error as Error).message});
}

function recordFrame() {
  const session = recording!;
  if (session.count >= 500 || session.bytes >= 128 * 1024 * 1024) {
    void stopRecording();
    return;
  }
  const scale = Math.max(1, Math.min(10, Math.floor(1920 / world.config.W), Math.floor(1080 / world.config.H)));
  const canvas = new OffscreenCanvas(world.config.W * scale, world.config.H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  draw(ctx, drawingData(world.bots, world.config, 0), world.config, scale);
  drawWalls(ctx, wallData(world.walls, world.steps), world.config.W);
  const frame = `frame-${String(++session.count).padStart(4, '0')}-tick-${world.steps}.png`;
  const png = canvas.convertToBlob({type: 'image/png'});
  session.pending = Promise.all([session.pending, png]).then(async ([, blob]) => {
    session.files[frame] = new Uint8Array(await blob.arrayBuffer());
    session.bytes += blob.size;
  });
  void session.pending.catch(() => {});
}
async function stopRecording() {
  if (!recording) return;
  const session = recording;
  recording = undefined;
  exporting = true;
  try {
    await session.pending;
    const zip = zipSync(session.files, {level: 0});
    send({type: 'file', name: 'cyberbiology-frames.zip', blob: new Blob([new Uint8Array(zip)])});
    send({type: 'status', message: `Сохранено кадров: ${session.count}`});
  } catch (error) { fail(error); }
  finally { exporting = false; }
}

self.onmessage = (event: MessageEvent<Command>) => {
  try {
    const message = event.data;
    switch (message.type) {
      case 'run': running = true; break;
      case 'pause': running = false; break;
      case 'step': tick(); break;
      case 'populate': selected = undefined; world.populate(); break;
      case 'clear': selected = undefined; world.clear(); break;
      case 'config': {
        const config = validateConfig(message.config);
        if (config.W !== world.config.W || config.H !== world.config.H || config.enable_new_genome !== world.config.enable_new_genome) {
          world = new World(config);
          selected = undefined;
        } else {
          world.config = config;
        }
        send({type: 'config', config: world.config});
        break;
      }
      case 'edit': {
        if (message.action === 'select') {
          selected = world.map[message.x]?.[message.y] ?? undefined;
          break;
        }
        const {size, ...options} = message.brush;
        const x0 = message.x - Math.floor(size / 2);
        const y0 = message.y - Math.floor(size / 2);
        for (let x = Math.max(0, x0); x < Math.min(x0 + size, world.config.W); x++) {
          for (let y = Math.max(0, y0); y < Math.min(y0 + size, world.config.H); y++) {
            if (message.action === 'remove') {
              if (selected && selected === world.map[x][y]) selected = undefined;
              world.remove(x, y);
            } else world.place(x, y, options);
          }
        }
        break;
      }
      case 'wall-edit': {
        const [x0, y0] = message.from;
        const [x1, y1] = message.to;
        const distance = Math.max(1, Math.abs(x1 - x0), Math.abs(y1 - y0));
        const offset = Math.floor(message.size / 2);
        const paint = (centerX: number, centerY: number) => {
          for (let x = centerX - offset; x < centerX - offset + message.size; x++) {
            for (let y = centerY - offset; y < centerY - offset + message.size; y++) {
              if (message.remove) world.removeWall(x, y);
              else world.setWall(x, y, message.lifetime);
            }
          }
        };
        let previousX = x0;
        let previousY = y0;
        paint(x0, y0);
        for (let i = 1; i <= distance; i++) {
          const x = Math.round(x0 + (x1 - x0) * i / distance);
          const y = Math.round(y0 + (y1 - y0) * i / distance);
          // Seal diagonal corners against the simulation's diagonal moves.
          if (!message.remove && x !== previousX && y !== previousY) paint(x, previousY);
          paint(x, y);
          previousX = x;
          previousY = y;
        }
        break;
      }
      case 'seed-area': {
        const count = world.seedArea(...message.from, ...message.to, message.density, {...message.brush, state: 0});
        send({type: 'status', message: `Заселено ботов: ${count}`});
        break;
      }
      case 'frame': {
        const pixels = message.render ? drawingData(world.bots, world.config, message.mode) : new Float32Array();
        const alive = world.bots.reduce((count, bot) => count + Number(bot.state === 0), 0);
        const bot = selected;
        const inspection = bot ? {
          xpos: bot.xpos, ypos: bot.ypos, energy: bot.energy, minerals: bot.minerals, age: bot.age,
          rotate: bot.rotate, index: bot.index, health: bot.health, state: bot.state,
          generation: bot.generation, mutations: bot.mutations, commands: bot.commands, memory: bot.memory,
        } : null;
        const walls = wallData(world.walls, world.steps);
        send({type: 'frame', pixels, walls, steps: world.steps, alive, organic: world.bots.length - alive, selected: inspection}, [pixels.buffer, walls.buffer]);
        break;
      }
      case 'world-save': {
        const text = message.legacy ? legacyWorld(world) : saveWorld(world);
        send({type: 'file', name: message.legacy ? 'world.dat' : 'world.cb2.json', blob: new Blob([text])});
        break;
      }
      case 'world-load':
        world = loadWorld(message.text);
        selected = undefined;
        running = false;
        send({type: 'config', config: world.config});
        send({type: 'status', message: 'Мир загружен'});
        break;
      case 'record-start':
        if (!recording && !exporting) recording = {pending: Promise.resolve(), files: {}, count: 0, bytes: 0};
        break;
      case 'record-stop': void stopRecording(); break;
    }
  } catch (error) { fail(error); }
};
send({type: 'config', config: defaults});
