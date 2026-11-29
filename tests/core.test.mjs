import assert from 'node:assert/strict';
import test from 'node:test';
import { defaults } from '../src/config.ts';
import { compile, readGenome } from '../src/genome.ts';
import { loadWorld, legacyWorld, saveWorld, validateConfig } from '../src/files.ts';
import { World } from '../src/world.ts';

const world = (patch = {}, random) => new World({...structuredClone(defaults), ...patch}, random);
const code = (length, ...instructions) => [...instructions, ...Array(length - instructions.length).fill(0)];

test('classic genome compiles forward jumps and performs one action per tick', () => {
  const field = world();
  const genome = compile('goto light\npoint light\npht\ngoto light', 64);
  assert.deepEqual(genome.slice(0, 5), [49, 2, 25, 49, 2]);
  const bot = field.place(2, 0, {energy: 50, commands: genome});
  field.tick();
  field.tick();
  assert.equal(bot.energy, 68);
  assert.equal(bot.index, 3);
  assert.throws(() => compile('goto nowhere', 64), /нет метки/);
  assert.throws(() => compile('pht\n'.repeat(65), 64), /длиннее/);
  assert.throws(() => readGenome('4 1', 64), /64/);
});

test('movement wraps and the following bot sees an occupied cell in the same tick', () => {
  const field = world({W: 8, H: 8, block_auto_multiply: true});
  const left = field.place(0, 2, {commands: code(64, 26, 6)});
  const right = field.place(6, 2, {commands: code(64, 26, 2)});
  field.tick();
  assert.equal(left.xpos, 7);
  assert.equal(right.xpos, 6);
  assert.equal(field.map[7][2], left);
});

test('offspring is present immediately and skipped until the next tick', () => {
  const field = world({child_mutation_chance: 0});
  const parent = field.place(5, 5, {age: 100, energy: 801, commands: code(64, 42)});
  parent.rotate = 2;
  field.tick();
  const child = field.map[6][5];
  assert.equal(parent.energy, 325);
  assert.equal(child.energy, 325);
  assert.equal(child.age, defaults.max_age);
  assert.equal(child.generation, 1);
  assert.equal(field.bots[1], child);
  field.tick();
  assert.equal(child.age, defaults.max_age - 1);
});

test('predation removes the victim before its turn and minerals convert at depth', () => {
  const field = world({W: 8, H: 8, block_auto_multiply: true});
  const predator = field.place(3, 0, {energy: 100, commands: code(64, 28, 2)});
  const victim = field.place(4, 0, {energy: 200, commands: code(64, 25)});
  const miner = field.place(1, 7, {energy: 100, commands: code(64, 38)});
  field.tick();
  assert.equal(predator.energy, 299);
  assert.equal(victim.age, defaults.max_age);
  assert.equal(field.map[4][0], null);
  assert.equal(miner.energy, 111);
});

test('age creates falling organics and the next update moves it down', () => {
  const field = world();
  const bot = field.place(2, 3, {age: 1, commands: code(64, 25)});
  field.tick();
  assert.equal(bot.state, 1);
  field.tick();
  assert.equal(bot.ypos, 4);
});

test('extended genes handle integers and can branch above address 63', () => {
  const field = world({enable_new_genome: true, block_auto_multiply: true});
  const genome = code(256, 37, 0, 13, 42, 1, 16, 3, 14, 2, 130, 130, 130, 130, 130);
  genome[130] = 0;
  const bot = field.place(2, 0, {energy: 100, commands: genome});
  field.tick();
  assert.equal(bot.memory[16], 13);
  assert.equal(bot.memory[17], 4);
  assert.equal(bot.index, 131);
  assert.equal(bot.energy, 109);
});

test('extended offspring can mutate a high address and retain high opcodes', () => {
  const field = world({enable_new_genome: true, child_mutation_chance: 100}, () => 0.75);
  const parent = field.place(2, 0, {energy: 801, commands: code(256)});
  parent.rotate = 2;
  field.tick();
  const child = field.map[3][0];
  assert.equal(child.commands[192], 192);
  assert.equal(child.mutations, 1);
  assert.equal(parent.commands[192], 0);
});

test('zero-cost loop with experimental energy returns control', () => {
  const field = world({enable_new_energy: true, block_auto_multiply: true});
  const bot = field.place(2, 0, {energy: 50, commands: code(64, 49, 0)});
  field.tick();
  assert.equal(field.steps, 1);
  assert.equal(bot.energy, 49);
});

test('saved worlds restore memory, configuration, positions and future random updates', () => {
  const field = world({enable_new_genome: true, W: 24, H: 24, enable_new_move: true});
  field.seed = 438733;
  field.populate();
  for (let i = 0; i < 20; i++) field.tick();
  const saved = saveWorld(field);
  const resumed = loadWorld(saved);
  assert.equal(saveWorld(resumed), saved);
  for (let i = 0; i < 30; i++) {
    field.tick();
    resumed.tick();
    assert.equal(saveWorld(resumed), saveWorld(field));
  }
});

test('legacy importer handles decimal energy and exporter writes Java-readable integer energy', () => {
  const field = world();
  field.place(1, 1, {energy: 500.5, commands: code(64, 25)});
  const legacy = legacyWorld(field);
  assert.equal(loadWorld(legacy).map[1][1].energy, 500);
  assert.equal(loadWorld(legacy.replace('500:', '500.5:')).map[1][1].energy, 500.5);
  assert.throws(() => loadWorld('0;bad;'), /Повреждённая/);
  assert.throws(() => validateConfig({...defaults, W: 0}), /ширина/);
});

test('random populations keep the grid consistent under all experimental mode combinations', () => {
  for (const enable_new_genome of [false, true]) {
    for (const enable_new_move of [false, true]) {
      for (const enable_new_energy of [false, true]) {
        const field = world({W: 42, H: 48, enable_new_genome, enable_new_move, enable_new_energy,
          enable_divers: true, sea_level: 29, mud_level: 10, enable_health: true, org_fall_type: 3});
        field.seed = 123456789;
        field.populate();
        for (let step = 0; step < 500; step++) {
          field.tick();
          for (const bot of field.bots) {
            assert.equal(field.map[bot.xpos][bot.ypos], bot);
            assert.ok(Number.isFinite(bot.energy));
          }
          assert.equal(field.map.flat().filter(Boolean).length, field.bots.length, `tick ${step}`);
        }
      }
    }
  }
});
