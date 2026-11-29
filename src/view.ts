import type { RGB, Bot } from './bot.ts';
import type { Config } from './config.ts';

export const modes = ['Питание', 'Наследуемый цвет', 'Энергия', 'Минералы', 'Возраст', 'Здоровье'];
const blend = (a: RGB, b: RGB, fraction: number): RGB => {
  const t = Math.max(0, Math.min(fraction, 1));
  return a.map((c, i) => Math.trunc(c * (1 - t) + b[i] * t)) as RGB;
};
const energyColors: [RGB, RGB] = [[255,255,0],[255,0,0]];

export function color(bot: Bot, mode: number, config: Config): RGB {
  if (bot.state && mode !== 2) return [100, 100, 100];
  switch (mode) {
    case 1: return bot.color;
    case 2: return blend(...energyColors, bot.energy / config.max_energy);
    case 3: return blend([0,255,0], [0,255,255], bot.minerals / 1000);
    case 4: return blend([0,0,255], [255,255,0], bot.age / config.max_age);
    case 5: return blend([255,0,0], [0,255,0], bot.health / 100);
    default: return bot.c_red < 0 ? [128,128,128] : [bot.c_red, bot.c_green, bot.c_blue];
  }
}

export function drawingData(bots: Bot[], config: Config, mode: number) {
  const pixels = new Float32Array(bots.length * 8);
  for (const [i, bot] of bots.entries()) {
    const [r, g, b] = color(bot, mode, config);
    const at = i * 8;
    pixels[at] = config.enable_new_move ? bot.x : bot.xpos;
    pixels[at + 1] = config.enable_new_move ? bot.y : bot.ypos;
    pixels[at + 2] = r;
    pixels[at + 3] = g;
    pixels[at + 4] = b;
    pixels[at + 5] = bot.state;
    pixels[at + 6] = config.enable_new_move ? bot.rotate / 63 * Math.PI * 2 : (bot.rotate - 2) * Math.PI / 4;
    pixels[at + 7] = Math.atan2(bot.vy, bot.vx);
  }
  return pixels;
}

export function draw(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  pixels: Float32Array, config: Config, scale: number,
) {
  ctx.fillStyle = '#f3f5ed';
  ctx.fillRect(0, 0, config.W, config.H);
  if (config.enable_divers) {
    ctx.fillStyle = '#17647c';
    ctx.fillRect(0, Math.max(0, config.H - config.sea_level), config.W, config.sea_level);
    ctx.fillStyle = '#80502b';
    ctx.fillRect(0, Math.max(0, config.H - config.mud_level), config.W, config.mud_level);
  }
  for (let i = 0; i < pixels.length; i += 8) {
    const x = pixels[i], y = pixels[i + 1];
    ctx.fillStyle = `rgb(${pixels[i + 2]},${pixels[i + 3]},${pixels[i + 4]})`;
    ctx.fillRect(x, y, 1, 1);
    if (scale < 3) continue;
    if (config.draw_frame && pixels[i + 5] === 0) {
      ctx.strokeStyle = '#15231955';
      ctx.lineWidth = 0.8 / scale;
      ctx.strokeRect(x, y, 1, 1);
    }
    if (pixels[i + 5] !== 0) continue;
    for (const [enabled, angle, ink] of [
      [config.draw_rotate, pixels[i + 6], '#171b18'],
      [config.draw_move_rotate, pixels[i + 7], '#f5fff5'],
    ] as const) {
      if (!enabled) continue;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1 / scale;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y + 0.5);
      ctx.lineTo(x + 0.5 + Math.cos(angle) * 0.48, y + 0.5 + Math.sin(angle) * 0.48);
      ctx.stroke();
    }
  }
}

export function wallData(walls: Map<number, number | null>, tick: number) {
  const cells = new Float64Array(walls.size * 2);
  let i = 0;
  for (const [cell, expiry] of walls) {
    cells[i++] = cell;
    cells[i++] = expiry === null ? -1 : expiry - tick;
  }
  return cells;
}

export function drawWalls(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, cells: Float64Array, width: number) {
  for (let i = 0; i < cells.length; i += 2) {
    ctx.fillStyle = cells[i + 1] < 0 ? '#283143' : '#76513d';
    ctx.fillRect(cells[i] % width, Math.floor(cells[i] / width), 1, 1);
  }
}
