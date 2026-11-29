import { Bot, randomColor, type RGB } from './bot.ts';
import { defaults, type Config } from './config.ts';
export type Placement = {
  color?: RGB; energy?: number; minerals?: number; age?: number; state?: number; commands?: number[];
};

export class World {
  map: (Bot | null)[][] = [];
  bots: Bot[] = [];
  steps = 0;
  // Cell offset -> expiry tick. Null denotes a permanent wall.
  walls = new Map<number, number | null>();

  wallAt(x: number, y: number) {
    return x >= 0 && x < this.config.W && y >= 0 && y < this.config.H
      && this.walls.has(y * this.config.W + x);
  }

  setWall(x: number, y: number, lifetime: number | null) {
    if (this.map[x]?.[y] !== null) return;
    this.walls.set(y * this.config.W + x, lifetime === null ? null : this.steps + lifetime);
  }

  removeWall(x: number, y: number) {
    if (this.map[x]?.[y] !== undefined) this.walls.delete(y * this.config.W + x);
  }

  seedArea(x1: number, y1: number, x2: number, y2: number, density: number, options: Placement) {
    const cells: [number, number][] = [];
    for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) {
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        if (this.map[x]?.[y] === null && !this.wallAt(x, y)) cells.push([x, y]);
      }
    }
    const count = Math.ceil(cells.length * density / 100);
    for (let i = 0; i < count; i++) {
      const chosen = i + this.randomizer.nextInt(cells.length - i);
      [cells[i], cells[chosen]] = [cells[chosen], cells[i]];
      this.place(...cells[i], options);
    }
    return count;
  }
  seed = Math.floor(Math.random() * 4294967296);

  private nextRandom() {
    if (this.random) return this.random();
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  randomizer = {
    nextInt: (first: number, end?: number) => end === undefined
      ? Math.floor(this.nextRandom() * first)
      : first + Math.floor(this.nextRandom() * (end - first)),
  };

  constructor(public config: Config = structuredClone(defaults), private random?: () => number) {
    this.clear();
  }

  clear() {
    this.map = Array.from({length: this.config.W}, () => Array<Bot | null>(this.config.H).fill(null));
    this.bots = [];
    this.steps = 0;
    this.walls.clear();
  }

  place(x: number, y: number, options: Placement = {}) {
    if (this.map[x]?.[y] !== null || this.wallAt(x, y)) return;
    const bot = new Bot(x, y, options.color ?? randomColor(this.randomizer), options.energy ?? this.config.max_energy, this);
    if (options.commands) {
      if (options.commands.length !== bot.genome_length) throw new Error('Размер генома не совпадает с режимом мира');
      bot.commands = [...options.commands];
    }
    bot.minerals = options.minerals ?? 0;
    bot.age = options.age ?? this.config.max_age;
    bot.state = options.state ?? 0;
    this.map[x][y] = bot;
    this.bots.push(bot);
    return bot;
  }

  remove(x: number, y: number) {
    const bot = this.map[x]?.[y];
    if (!bot) return;
    this.map[x][y] = null;
    this.bots.splice(this.bots.indexOf(bot), 1);
  }

  populate() {
    this.clear();
    const {W, H} = this.config;
    for (let i = 0; i < Math.floor(W * H / 17); i++) {
      while (!this.place(this.randomizer.nextInt(W), this.randomizer.nextInt(H))) {
        // Try another cell if occupied.
      }
    }
  }

  tick() {
    const next: Bot[] = [];
    for (const bot of this.bots) {
      next.push(bot);
      bot.update(child => next.push(child));
    }
    this.bots = next.filter(bot => !bot.killed);
    this.steps++;
    for (const [cell, expiry] of this.walls) {
      if (expiry !== null && expiry <= this.steps) this.walls.delete(cell);
    }
  }
}
