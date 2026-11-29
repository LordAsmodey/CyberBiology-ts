import { defaults, type Config } from './config.ts';
import { type Bot, type RGB } from './bot.ts';
import { World } from './world.ts';

const numbers = [
  'xpos', 'ypos', 'x', 'y', 'vx', 'vy', 'energy', 'health', 'minerals', 'index',
  'age', 'state', 'rotate', 'c_red', 'c_green', 'c_blue', 'mutations', 'generation', 'move_y_timer',
] as const satisfies readonly (keyof Bot)[];

type RecordData = { [key: string]: unknown };
function object(value: unknown): RecordData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ожидался объект');
  return value as RecordData;
}
function number(value: unknown, key: string, min = -Infinity, max = Infinity, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max ||
      (integer && !Number.isInteger(value))) throw new Error(`Некорректное значение: ${key}`);
  return value;
}
function array(value: unknown, key: string, length: number, min = 0, max = 255): number[] {
  if (!Array.isArray(value) || value.length !== length) throw new Error(`Некорректная длина: ${key}`);
  return value.map(v => number(v, key, min, max, true));
}

export function validateConfig(value: unknown): Config {
  const input = object(value);
  const config = structuredClone(defaults);
  for (const key of Object.keys(defaults) as (keyof Config)[]) {
    const initial = defaults[key];
    const next = input[key];
    if (typeof initial === 'boolean') {
      if (typeof next !== 'boolean') throw new Error(`Некорректное значение: ${key}`);
    } else if (Array.isArray(initial)) {
      if (!Array.isArray(next) || next.length < 1 || next.length > 256) {
        throw new Error(`Введите от 1 до 256 значений: ${key}`);
      }
      array(next, key, next.length, 0, 1_000_000);
    } else {
      number(next, key, 0, 1_000_000);
    }
  }
  for (const key of Object.keys(defaults)) {
    Object.defineProperty(config, key, {value: input[key], writable: true, enumerable: true, configurable: true});
  }
  number(config.W, 'ширина', 1, 2048, true);
  number(config.H, 'высота', 1, 2048, true);
  if (config.W * config.H > 300_000) throw new Error('Поле должно содержать до 300 000 клеток');
  number(config.max_energy, 'запас энергии', 1);
  number(config.max_age, 'срок жизни', 1, 1_000_000, true);
  number(config.energy_coeff, 'множитель стоимости', 0.01, 100);
  number(config.air_resistance, 'сопротивление', 0, 1);
  number(config.elasticity_coeff, 'упругость', 0, 1);
  number(config.org_fall_type, 'падение органики', 0, 3, true);
  for (const key of ['child_mutation_chance', 'parent_mutation_chance'] as const) number(config[key], key, 0, 100);
  for (const key of ['no_multiply_in_surface', 'no_multiply_in_sea', 'no_pht_in_sea', 'no_pht_in_mud', 'on_land', 'force_move_y'] as const) {
    number(config[key], key, 0, 1000);
  }
  return config;
}

export function saveWorld(world: World) {
  return JSON.stringify({
    version: 1, config: world.config, steps: world.steps, seed: world.seed,
    walls: [...world.walls],
    bots: world.bots.map(bot => ({
      ...Object.fromEntries(numbers.map(key => [key, bot[key]])),
      color: bot.color, commands: bot.commands, memory: bot.memory,
      pred_colors: bot.pred_colors, on_land: bot.on_land,
    })),
  });
}

function restoreBot(world: World, value: unknown) {
  const bot = object(value);
  const {W, H, enable_new_genome} = world.config;
  const length = enable_new_genome ? 256 : 64;
  const x = number(bot.xpos, 'x', 0, W - 1, true);
  const y = number(bot.ypos, 'y', 0, H - 1, true);
  const created = world.place(x, y, {
    color: array(bot.color, 'цвет', 3) as RGB,
    commands: array(bot.commands, 'геном', length, 0, length - 1),
  });
  if (!created) throw new Error('В сохранении два объекта в одной клетке');
  for (const key of numbers) created[key] = number(bot[key], key);
  number(created.state, 'тип бота', 0, 2, true);
  number(created.index, 'указатель', 0, length - 1, true);
  number(created.rotate, 'направление', 0, 63, true);
  if (Math.trunc(created.x) !== x || Math.trunc(created.y) !== y) throw new Error('Позиции объекта расходятся');
  created.memory = array(bot.memory, 'память', 32, -1_000_000_000, 1_000_000_000);
  if (!Array.isArray(bot.pred_colors) || bot.pred_colors.length !== 10) throw new Error('Некорректная история цвета');
  created.pred_colors = bot.pred_colors.map(rgb => array(rgb, 'цвет питания', 3, -1, 255));
  if (typeof bot.on_land !== 'boolean') throw new Error('Некорректный признак суши');
  created.on_land = bot.on_land;
}

export function loadWorld(text: string) {
  if (!text.trimStart().startsWith('{')) return loadLegacy(text);
  const {version, config, steps, seed, bots, walls = []} = object(JSON.parse(text));
  if (version !== 1 || !Array.isArray(bots)) throw new Error('Неизвестный формат мира');
  const world = new World(validateConfig(config));
  if (bots.length > world.config.W * world.config.H) throw new Error('Слишком много объектов');
  world.steps = number(steps, 'номер шага', 0, Number.MAX_SAFE_INTEGER, true);
  for (const bot of bots) restoreBot(world, bot);
  if (!Array.isArray(walls) || walls.length > world.config.W * world.config.H) throw new Error('Некорректный список стен');
  for (const entry of walls) {
    if (!Array.isArray(entry) || entry.length !== 2) throw new Error('Некорректная запись стены');
    const cell = number(entry[0], 'клетка стены', 0, world.config.W * world.config.H - 1, true);
    const x = cell % world.config.W;
    const y = Math.floor(cell / world.config.W);
    if (world.map[x][y] || world.walls.has(cell)) throw new Error('Стена пересекается с другим объектом');
    world.walls.set(cell, entry[1] === null ? null : number(entry[1], 'такт исчезновения', world.steps + 1, Number.MAX_SAFE_INTEGER, true));
  }
  world.seed = number(seed, 'состояние генератора', 0, 4294967295, true);
  return world;
}

function loadLegacy(text: string) {
  const [steps, ...records] = text.trim().split(';');
  if (!steps.trim()) throw new Error('Пустой файл мира');
  const world = new World();
  world.steps = number(Number(steps), 'номер шага', 0, Number.MAX_SAFE_INTEGER, true);
  for (const record of records) {
    if (!record.trim()) continue;
    const fields = record.replace(/:$/, '').split(':');
    if (fields.length !== 78 || fields.some(field => !field.trim())) throw new Error('Повреждённая запись бота');
    const [energy, age, minerals, x, y, rotate, state, red, green, blue, r, g, b, index, ...commands] = fields.map(Number);
    restoreBot(world, {
      xpos: x, ypos: y, x, y, vx: 0, vy: 0, energy, health: 100, age, minerals, index, rotate, state,
      c_red: red, c_green: green, c_blue: blue, color: [r, g, b], commands, mutations: 0, generation: 0,
      move_y_timer: 0, on_land: false, memory: Array(32).fill(0),
      pred_colors: Array.from({length: 10}, () => [-1, -1, -1]),
    });
  }
  return world;
}

export function legacyWorld(world: World) {
  if (world.walls.size) throw new Error('Формат Java .dat не поддерживает стены. Используйте JSON.');
  if (world.config.enable_new_genome || world.config.W !== 162 || world.config.H !== 108) {
    throw new Error('Формат Java требует геном из 64 ячеек и поле 162 × 108');
  }
  const bots = world.bots.map(bot => [
    Math.trunc(bot.energy), bot.age, bot.minerals, bot.xpos, bot.ypos, bot.rotate, bot.state,
    bot.c_red, bot.c_green, bot.c_blue, ...bot.color, bot.index, ...bot.commands,
  ].join(':') + ':;');
  return `${world.steps};${bots.join('')}`;
}
