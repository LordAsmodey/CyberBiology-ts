// Mnemonics from Compilator.java, mapped to their actual interpreter opcodes.
const classic: Record<string, [opcode: number, operands: number, branches: number]> = {
  rotate: [23, 1, 0], change_rotate: [24, 1, 0], pht: [25, 0, 0], move: [26, 1, 0],
  move_abs: [27, 0, 0], attack: [28, 1, 0], attack_abs: [29, 0, 0], see: [30, 1, 5],
  see_abs: [31, 0, 5], give: [34, 1, 0], give_abs: [35, 0, 0], my_enr: [36, 1, 2],
  my_mnr: [37, 1, 2], mnr: [38, 0, 0], 'pht+': [39, 0, 2], 'mnr+': [40, 0, 2],
  multiply: [41, 1, 0], multiply_abs: [42, 0, 0], my_xpos: [43, 1, 2], my_ypos: [44, 1, 2],
  my_age: [45, 1, 2], unif_distrib: [46, 1, 0], unif_distrib_abs: [48, 0, 0], goto: [49, 0, 1],
};

function integer(token: string, limit: number) {
  const value = Number(token);
  if (!/^\d+$/.test(token) || !Number.isInteger(value) || value >= limit) {
    throw new Error(`Ожидалось целое число от 0 до ${limit - 1}, получено «${token}»`);
  }
  return value;
}

export function readGenome(text: string, length: number) {
  const words = text.trim().split(/\s+/);
  if (words.length !== length) throw new Error(`В файле должно быть ${length} чисел`);
  return words.map(word => integer(word, length));
}

export function compile(text: string, length: number) {
  const labels = new Map<string, number>();
  const tokens: {line: number; code: number[]; targets: string[]}[] = [];
  let address = 0;
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = index + 1;
    const source = raw.split(';')[0].trim();
    if (!source) continue;
    const [name, ...args] = source.split(/\s+/);
    if (name === 'point') {
      if (args.length !== 1 || labels.has(args[0]) || address >= length) {
        throw new Error(`Строка ${line}: неверная или повторяющаяся метка`);
      }
      labels.set(args[0], address);
      continue;
    }
    try {
      let code: number[];
      let targets: string[] = [];
      if (name === 'data') {
        if (!args.length) throw new Error('После data нужны числа');
        code = args.map(word => integer(word, length));
      } else {
        if (length !== 64 || !Object.hasOwn(classic, name)) throw new Error(`Неизвестная команда «${name}»`);
        const [opcode, operands, branches] = classic[name];
        if (args.length !== operands + branches) throw new Error(`Ожидалось аргументов: ${operands + branches}`);
        code = [opcode, ...args.slice(0, operands).map(word => integer(word, length))];
        targets = args.slice(operands);
      }
      address += code.length + targets.length;
      if (address > length) throw new Error(`Геном длиннее ${length} ячеек`);
      tokens.push({line, code, targets});
    } catch (error) {
      throw new Error(`Строка ${line}: ${(error as Error).message}`);
    }
  }
  if (!address) throw new Error('Введите команды генома');
  const genome = tokens.flatMap(({line, code, targets}) => [
    ...code,
    ...targets.map(target => {
      const value = labels.get(target);
      if (value === undefined) throw new Error(`Строка ${line}: нет метки «${target}»`);
      return value;
    }),
  ]);
  return genome.concat(Array<number>(length - genome.length).fill(0));
}
