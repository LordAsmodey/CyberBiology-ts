import type { World } from './world.ts';
export type RGB = [number, number, number];
export const PHOTO: RGB = [0, 170, 60];
export const MINERAL: RGB = [0, 110, 240];
export const ATTACK: RGB = [235, 30, 35];
export const mod = (value: number, divisor: number) => ((value % divisor) + divisor) % divisor;
type Random = World['randomizer'];
export const randomColor = (random: Random): RGB => [
  random.nextInt(256), random.nextInt(256), random.nextInt(256),
];

// The two interpreters retain the instruction numbers and execution order of the Java source.
export class Bot {
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  health = 100;
  minerals = 0;
  killed = 0;
  commands: number[];
  memory = Array<number>(32).fill(0);
  readonly genome_length: number;
  index = 0;
  age: number;
  state = 0;
  rotate: number;
  private readonly movelist = [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]];
  c_red = -1;
  c_green = -1;
  c_blue = -1;
  pred_colors = Array.from({length: 10}, () => [-1, -1, -1]);
  mutations = 0;
  generation = 0;
  on_land = false;
  move_y_timer = 0;

  constructor(public xpos: number, public ypos: number, public color: RGB,
              public energy: number, public readonly world: World) {
    this.x = xpos;
    this.y = ypos;
    this.age = world.config.max_age;
    this.genome_length = world.config.enable_new_genome ? 256 : 64;
    this.rotate = this.rand.nextInt(world.config.enable_new_move ? 64 : 8);
    this.commands = Array.from({length: this.genome_length}, () => this.rand.nextInt(this.genome_length));
  }

  get map() { return this.world.map; }
  get rand() { return this.world.randomizer; }

	update(addChild: (child: Bot) => void): number {
		if (this.killed == 0) {
			if (this.world.config.enable_new_move) {
				let nx = this.x + this.vx;
				let ny = this.y + this.vy;
				//
				if (nx < 0) {
					nx = mod(nx, this.world.config.W);
					if (nx > this.world.config.W - 1) {
						nx = this.world.config.W - 1;
					}
				}else if (nx >= this.world.config.W) {
					nx = mod(nx, this.world.config.W);
				}
				if (ny < 0 || ny > this.world.config.H - 1) {
					this.vy = 0;
				}
				ny = Math.min(Math.max(ny, 0), this.world.config.H - 1);
				//
				if (this.world.walls.size && this.hitsWall(this.x + this.vx, ny)) {
          this.vx = 0;
          this.vy = 0;
        } else if (this.map[Math.trunc(nx)][Math.trunc(ny)] == null || this.map[Math.trunc(nx)][Math.trunc(ny)] == this) {
					this.map[this.xpos][this.ypos] = null;
					this.x = nx;
					this.y = ny;
					this.xpos = Math.trunc(this.x);
					this.ypos = Math.trunc(this.y);
					//
					this.vx *= this.world.config.air_resistance;
					this.vy *= this.world.config.air_resistance;
					this.map[this.xpos][this.ypos] = this;
				}else {
					this.map[Math.trunc(nx)][Math.trunc(ny)]!.vx += this.vx * this.world.config.elasticity_coeff;
					this.map[Math.trunc(nx)][Math.trunc(ny)]!.vy += this.vy * this.world.config.elasticity_coeff;
					this.vx = 0;
					this.vy = 0;
				}
			}
			//
			if (this.state == 0) {//бот
				if (this.world.config.enable_divers && this.waterZone() == 0) this.on_land = true;
				if (this.world.config.enable_new_genome) this.updateSensors();
				//
				this.energy -= this.world.config.energy_for_life;
				if (this.world.config.allow_age) this.age--;
				this.minerals += this.world.config.minerals_list[this.sector(this.world.config.minerals_list.length)];
				//
				if (!this.world.config.enable_new_genome) {
					this.runClassicGenome(addChild);
				}else {
					this.runExtendedGenome(addChild);
				}
				//
				if (this.world.config.enable_divers) {
					if (this.move_y_timer < 2) {
						this.move_y_timer++;
					}else if (this.move_y_timer >= 2) {
						this.move_y_timer = 0;
						if (this.rand.nextInt(0, 1000) < this.world.config.force_move_y) {
							this.killed = 1;
							this.map[this.xpos][this.ypos] = null;
							return(0);
						}
					}
				}
				//
				if (this.killed) return 0;
				if (this.health <= 0 && this.world.config.enable_health) {
					this.killed = 1;
					this.map[this.xpos][this.ypos] = null;
					return(0);
				}
				if (this.energy <= 0) {
					this.killed = 1;
					this.map[this.xpos][this.ypos] = null;
					return(0);
				}else if (this.energy > this.world.config.max_energy) {
					this.energy = this.world.config.max_energy;
				}
				if (this.energy >= this.world.config.energy_for_auto_multiply && !this.world.config.block_auto_multiply) {//автоматическое деление
					this.reproduce(this.rotate, addChild);
				}
				if (this.age <= 0) {
					if (this.world.config.allow_organics) {
						this.state = 1;
					}else {
						this.killed = 1;
						this.map[this.xpos][this.ypos] = null;
					}
					return(0);
				}
				if (this.minerals > 1000) {
					this.minerals = 1000;
				}
			}else if (this.state == 1) {//падающая органика
				if (this.world.config.org_fall_type != 0 && !this.world.config.enable_new_move) {
					this.move(4);
				}
				if (this.world.config.org_fall_type == 1) {
					let pos = this.neighbor(4);
					if (pos[1] > 0 && pos[1] < this.world.config.H) {
						if (this.map[pos[0]][pos[1]] != null || this.world.wallAt(pos[0], pos[1])) {
							this.state = 2;
						}
					}
				}
				if (this.world.config.org_fall_type == 3) {
					let pos = this.neighbor(4);
					if (pos[1] > 0 && pos[1] < this.world.config.H && (this.map[pos[0]][pos[1]] != null || this.world.wallAt(pos[0], pos[1]))) {
						let pos_left = this.neighbor(5);//клетка слева снизу
						let pos_right = this.neighbor(3);//клетка справа снизу
						const leftOpen = this.map[pos_left[0]]?.[pos_left[1]] === null && !this.world.wallAt(pos_left[0], pos_left[1]);
						const rightOpen = this.map[pos_right[0]]?.[pos_right[1]] === null && !this.world.wallAt(pos_right[0], pos_right[1]);
						if (leftOpen && !rightOpen) {//сыпаться влево
							this.move(5);
						}else if (!leftOpen && rightOpen) {//сыпаться вправо
							this.move(3);
						}else if (leftOpen && rightOpen) {//сыпаться в случайную сторону
							this.move(3 + this.rand.nextInt(2) * 2);
						}
					}
				}
				this.vy += this.world.config.gravitation;
			}else {//стоящая органика
				//
			}
		}
		return(0);
	}
	runClassicGenome(addChild: (child: Bot) => void): number {//мозг
		let ret = false;
		let fret = false;
		let i = 0;
		let coeff = 1;
		while (i++ < (this.world.config.enable_new_energy ? 256 : 5)) {
			let command = this.commands[this.index];
			switch (command) {
				case (23)://повернуться
					this.energy -= this.world.config.energy_for_rotate * coeff;
					if (!this.world.config.enable_new_move) {
						this.rotate += this.commands[(this.index + 1) % 64] % 8;
						this.rotate %= 8;
					}else {
						this.rotate += this.commands[(this.index + 1) % 64];
						this.rotate %= 64;
					}
					this.index += 2;
					this.index %= 64;
					break;
				case (24)://сменить направление
					this.energy -= this.world.config.energy_for_rotate * coeff;
					if (!this.world.config.enable_new_move) {
						this.rotate = this.commands[(this.index + 1) % 64] % 8;
					}else {
						this.rotate = this.commands[(this.index + 1) % 64];
					}
					this.index += 2;
					this.index %= 64;
					break;
				case (25)://фотосинтез
					this.photosynthesis();
					this.index += 1;
					this.index %= 64;
					ret = true;
					fret = true;
					break;
				case (26)://походить относительно
					this.energy -= this.world.config.energy_for_move * coeff;
					if (!this.world.config.enable_new_move) {
						this.move(this.commands[(this.index + 1) % 64]);
					}else {
						this.vx += this.world.config.move_speed * Math.cos(this.commands[(this.index + 1) % 64] / 63.0 * 2 * Math.PI);
						this.vy += this.world.config.move_speed * Math.sin(this.commands[(this.index + 1) % 64] / 63.0 * 2 * Math.PI);
					}
					this.index += 2;
					this.index %= 64;
					ret = true;
					break;
				case (27)://походить абсолютно
					this.energy -= this.world.config.energy_for_move * coeff;
					if (!this.world.config.enable_new_move) {
						this.move(this.rotate);
					}else {
						this.vx += this.world.config.move_speed * Math.cos(this.rotate / 63.0 * 2 * Math.PI);
						this.vy += this.world.config.move_speed * Math.sin(this.rotate / 63.0 * 2 * Math.PI);
					}
					this.index += 1;
					this.index %= 64;
					ret = true;
					break;
				case (28)://атаковать относительно
					this.energy -= this.world.config.energy_for_attack * coeff;
					this.attack(this.commands[(this.index + 1) % 64], this.world.config.attack_strength);
					this.index += 2;
					this.index %= 64;
					ret = true;
					break;
				case (29)://атаковать абсолютно
					this.energy -= this.world.config.energy_for_attack * coeff;
					this.attack(this.rotate, this.world.config.attack_strength);
					this.index += 1;
					this.index %= 64;
					ret = true;
					break;
				case (30): {//посмотреть относительно
					this.energy -= this.world.config.energy_for_sensors * coeff;
					const rot = this.commands[(this.index + 1) % 64];
					this.index = this.commands[(this.index + 2 + this.see(rot)) % this.genome_length];
					break;
				}
				case (31)://посмотреть абсолютно
					this.energy -= this.world.config.energy_for_sensors * coeff;
					this.index = this.commands[(this.index + 1 + this.see(this.rotate)) % 64];
					break;
				case (34)://отдать ресурсы относительно
				case (50):
					this.energy -= this.world.config.energy_for_trans_res * coeff;
					this.give(this.commands[(this.index + 1) % 64]);
					this.index += 2;
					this.index %= 64;
					ret = true;
					break;
				case (35)://отдать ресурсы абсолютно
				case (52):
					this.energy -= this.world.config.energy_for_trans_res * coeff;
					this.give(this.rotate);
					this.index += 1;
					this.index %= 64;
					ret = true;
					break;
				case (36): {//сколько у меня энергии
					this.energy -= this.world.config.energy_for_sensors * coeff;
					const ind = this.commands[(this.index + 1) % 64] * 15;
					if (this.energy >= ind) {
						this.index = this.commands[(this.index + 2) % 64];
					}else {
						this.index = this.commands[(this.index + 3) % 64];
					}
					break;
				}
				case (37): {//сколько у меня минералов
					this.energy -= this.world.config.energy_for_sensors * coeff;
					const ind = this.commands[(this.index + 1) % 64] * 15;
					if (this.minerals >= ind) {
						this.index = this.commands[(this.index + 2) % 64];
					}else {
						this.index = this.commands[(this.index + 3) % 64];
					}
					break;
				}
				case (38)://преобразовать минералы в энергию
					if (this.minerals > 0) {
						this.recordFood(MINERAL);
					}
					this.energy += this.minerals * 4;
					this.minerals = 0;
					this.index += 1;
					this.index %= 64;
					ret = true;
					fret = true;
					break;
				case (39)://есть ли фотосинтез
					this.energy -= this.world.config.energy_for_sensors * coeff;
					if (!this.world.config.enable_divers) {
						if (this.world.config.photo_list[this.sector(this.world.config.photo_list.length)] > 0) {
							this.index = this.commands[(this.index + 1) % 64];
						}else {
							this.index = this.commands[(this.index + 2) % 64];
						}
					}else {
						if (this.waterZone() == 0) {
							this.index = this.commands[(this.index + 1) % 64];
						}else {
							this.index = this.commands[(this.index + 2) % 64];
						}
					}
					break;
				case (40)://есть ли приход минералов
					this.energy -= this.world.config.energy_for_sensors * coeff;
					if (this.world.config.minerals_list[this.sector(this.world.config.minerals_list.length)] > 0) {
						this.index = this.commands[(this.index + 1) % 64];
					}else {
						this.index = this.commands[(this.index + 2) % 64];
					}
					break;
				case (41)://поделиться относительно
					this.reproduce(this.commands[(this.index + 1) % 64], addChild);
					this.index += 2;
					this.index %= 64;
					ret = true;
					break;
				case (42)://поделиться абсолютно
					this.reproduce(this.rotate, addChild);
					this.index += 1;
					this.index %= 64;
					ret = true;
					break;
				case (43)://какая моя позиция this.x
					this.energy -= this.world.config.energy_for_sensors * coeff;
					if (this.xpos * 1.0 / this.world.config.W >= this.commands[(this.index + 1) % 64] / 63.0) {
						this.index = this.commands[(this.index + 2) % 64];
					}else {
						this.index = this.commands[(this.index + 3) % 64];
					}
					break;
				case (44)://какая моя позиция this.y
					this.energy -= this.world.config.energy_for_sensors * coeff;
					if (this.ypos * 1.0 / this.world.config.H >= this.commands[(this.index + 1) % 64] / 63.0) {
						this.index = this.commands[(this.index + 2) % 64];
					}else {
						this.index = this.commands[(this.index + 3) % 64];
					}
					break;
				case (45)://какой мой возраст
					this.energy -= this.world.config.energy_for_sensors * coeff;
					if (this.age >= this.commands[(this.index + 1) % 64] * 15) {
						this.index = this.commands[(this.index + 2) % 64];
					}else {
						this.index = this.commands[(this.index + 3) % 64];
					}
					break;
				case (46)://равномерное распределение ресурсов относительно
					this.energy -= this.world.config.energy_for_trans_res * coeff;
					this.give2(this.commands[(this.index + 1) % 64]);
					this.index += 2;
					this.index %= 64;
					ret = true;
					break;
				case (48)://равномерное распределение ресурсов абсолютно
					this.energy -= this.world.config.energy_for_trans_res * coeff;
					this.give2(this.rotate);
					this.index += 1;
					this.index %= 64;
					ret = true;
					break;
				case (49)://безусловный переход
					this.energy -= this.world.config.energy_for_transitions * coeff;
					this.index = this.commands[(this.index + 1) % 64];
					break;
				case (51):
					if (this.world.config.enable_new_energy) {
						fret = true;
						this.index += 1;
						this.index %= 64;
					}else {
						this.energy -= this.world.config.energy_for_transitions * coeff;
						this.index = (this.index + command) % 64;
					}
					break;
				case (53): {//сколько у меня жизни
					if (this.world.config.enable_health) {
						this.energy -= this.world.config.energy_for_sensors * coeff;
						const ind = this.commands[(this.index + 1) % 64] * 15;
						if (this.health >= ind / 255.0 * 100) {
							this.index = this.commands[(this.index + 2) % 64];
						}else {
							this.index = this.commands[(this.index + 3) % 64];
						}
					}else {
						this.energy -= this.world.config.energy_for_transitions * coeff;
						this.index = (this.index + command) % 64;
					}
					break;
				}
				case (54)://восстановить хп
					if (this.world.config.enable_health) {
						this.energy -= this.world.config.health_cost * coeff;
						this.health = Math.min(100, this.health + 1);
					}else {
						this.energy -= this.world.config.energy_for_transitions * coeff;
						this.index = (this.index + command) % 64;
					}
					break;
				default:
					this.energy -= this.world.config.energy_for_transitions * coeff;
					this.index = (this.index + command) % 64;
					break;
			}
			//
			if (this.world.config.enable_new_energy) {
				coeff = Math.min(Number.MAX_VALUE, coeff * this.world.config.energy_coeff);
			}
			//
			if (this.energy <= 0 && this.world.config.enable_new_energy) {
				return(1);
			}
			//
			if (ret && !this.world.config.enable_new_energy || fret) {
				break;
			}
		}
		return(0);
	}
	runExtendedGenome(addChild: (child: Bot) => void): void {//мозг v2
		for (let i = 0; i < 5; i++) {
			let ret = false;
			let command = this.commands[this.index] % 128;
			switch (command) {
				case (0)://фотосинтез
					this.photosynthesis();
					this.index += 1;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (1)://повернуться по направлению
					this.rotate = this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8;
					this.index += 2;
					this.index %= this.genome_length;
					break;
				case (2)://повернуть на ...
					this.rotate += this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]);
					this.rotate %= 8;
					this.index += 2;
					this.index %= this.genome_length;
					break;
				case (3): {//перемещение относительно
					const sens = this.move((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8);
					if (sens == 1) {
						this.energy -= 1;
					}
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				}
				case (4): {//перемещение абсолютно
					const sens = this.move(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8);
					if (sens == 1) {
						this.energy -= 1;
					}
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				}
				case (5)://атаковать относительно
					this.attack((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8, this.world.config.attack_strength);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (6)://атаковать абсолютно
					this.attack(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8, this.world.config.attack_strength);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (7)://отдать ресурсы относительно
					this.give((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (8)://отдать ресурсы абсолютно
					this.give(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (9)://равномерное распределение ресурсов относительно
					this.give2((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (10)://равномерное распределение ресурсов абсолютно
					this.give2(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (11)://поделиться относительно
					this.reproduce((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8, addChild);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (12)://поделиться абсолютно
					this.reproduce(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8, addChild);
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (13)://преобразовать минералы в энергию
					if (this.minerals > 0) {
						this.recordFood(MINERAL);
					}
					this.energy += this.minerals * 4;
					this.minerals = 0;
					this.index += 1;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (14): {//посмотреть относительно
					const rot = (this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8;
					this.index = this.commands[(this.index + 2 + this.see(rot)) % this.genome_length];
					break;
				}
				case (15)://посмотреть абсолютно
					this.index = this.commands[(this.index + 2 + this.see(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8)) % this.genome_length];
					break;
				case (16)://сколько у меня энергии
					if (this.energy >= this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) * 1.0 / this.genome_length * this.world.config.max_energy) {
						this.index = this.commands[(this.index + 2) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}
					break;
				case (17)://сколько у меня минералов
					if (this.minerals >= this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) * 1.0 / this.genome_length * 1000) {
						this.index = this.commands[(this.index + 2) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}
					break;
				case (18)://какой у меня возраст
					if (this.age >= this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) * 1.0 / this.genome_length * this.world.config.max_age) {
						this.index = this.commands[(this.index + 2) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}
					break;
				case (19)://какая позиция this.x
					if (this.xpos >= this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) * 1.0 / this.genome_length * this.world.config.W) {
						this.index = this.commands[(this.index + 2) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}
					break;
				case (20)://какая позиция this.y
					if (this.ypos >= this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) * 1.0 / this.genome_length * this.world.config.H) {
						this.index = this.commands[(this.index + 2) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}
					break;
				case (21)://есть ли фотосинтез
					if (!this.world.config.enable_divers) {
						if (this.world.config.photo_list[this.sector(this.world.config.photo_list.length)] > 0) {
							this.index = this.commands[(this.index + 1) % this.genome_length];
						}else {
							this.index = this.commands[(this.index + 2) % this.genome_length];
						}
					}else {
						if (this.waterZone() == 0) {
							this.index = this.commands[(this.index + 1) % this.genome_length];
						}else {
							this.index = this.commands[(this.index + 2) % this.genome_length];
						}
					}
					break;
				case (22)://есть ли приход минералов
					if (this.world.config.minerals_list[this.sector(this.world.config.minerals_list.length)] > 0) {
						this.index = this.commands[(this.index + 1) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 2) % this.genome_length];
					}
					break;
				case (23): {//толкнуть относительно
					const sens = this.push((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8);
					if (sens == 1) {
						this.energy -= 1;
					}
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				}
				case (24): {//толкнуть абсолютно
					const sens = this.push(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8);
					if (sens == 1) {
						this.energy -= 1;
					}
					this.index += 2;
					this.index %= this.genome_length;
					ret = true;
					break;
				}
				case (25)://значение ячейки == параметр
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] == this.commands[(this.index + 2) % this.genome_length]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (26)://значение ячейки != параметр
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] != this.commands[(this.index + 2) % this.genome_length]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (27)://значение ячейки > параметр
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] > this.commands[(this.index + 2) % this.genome_length]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (28)://значение ячейки < параметр
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] < this.commands[(this.index + 2) % this.genome_length]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (29)://значение ячейки >= параметр
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] >= this.commands[(this.index + 2) % this.genome_length]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (30)://значение ячейки <= параметр
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] <= this.commands[(this.index + 2) % this.genome_length]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (31)://значение ячейки == значение другой ячейки
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] == this.memory[this.commands[(this.index + 2) % this.genome_length] % 32]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (32)://значение ячейки != значение другой ячейки
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] != this.memory[this.commands[(this.index + 2) % this.genome_length] % 32]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (33)://значение ячейки > значение другой ячейки
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] > this.memory[this.commands[(this.index + 2) % this.genome_length] % 32]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (34)://значение ячейки < значение другой ячейки
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] < this.memory[this.commands[(this.index + 2) % this.genome_length] % 32]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (35)://значение ячейки >= значение другой ячейки
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] >= this.memory[this.commands[(this.index + 2) % this.genome_length] % 32]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (36)://значение ячейки == значение другой ячейки
					if (this.memory[this.commands[(this.index + 1) % this.genome_length] % 32] <= this.memory[this.commands[(this.index + 2) % this.genome_length] % 32]) {
						this.index = this.commands[(this.index + 3) % this.genome_length];
					}else {
						this.index = this.commands[(this.index + 4) % this.genome_length];
					}
					break;
				case (37)://записать параметр в ячейку
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.commands[(this.index + 2) % this.genome_length];
					this.index += 3;
					this.index %= this.genome_length;
					break;
				case (38)://mov
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32];
					this.index += 3;
					this.index %= this.genome_length;
					break;
				case (39)://прибавить параметр к ячейке и записать в другую ячейку
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] + this.commands[(this.index + 3) % this.genome_length];
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (40)://вычесть ячейку из параметра и записать в другую ячейку
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] - this.commands[(this.index + 3) % this.genome_length];
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = mod(this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16], 256);
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (41)://умножить ячейку на параметр и записать в другую ячейку
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] * this.commands[(this.index + 3) % this.genome_length];
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (42)://разделить ячейку на параметр и записать в другую ячейку
					if (this.commands[(this.index + 3) % this.genome_length] != 0) {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = Math.trunc(this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] / this.commands[(this.index + 3) % this.genome_length]);
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					}else {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = 0;
					}
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (43)://остаток от деления ячейки на параметр записать в другую ячейку
					if (this.commands[(this.index + 3) % this.genome_length] != 0) {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] % this.commands[(this.index + 3) % this.genome_length];
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					}else {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32];
					}
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (44)://прибавить ячейку 2 к ячейке 3 и записать в ячейку 1
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] + this.memory[this.commands[(this.index + 3) % this.genome_length] % 32];
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (45)://вычесть ячейку 2 из ячейки 3 и записать в ячейку 1
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] - this.memory[this.commands[(this.index + 3) % this.genome_length] % 32];
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = mod(this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16], 256);
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (46)://умножить ячейку 2 на ячейку 3 и записать в ячейку 1
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] * this.memory[this.commands[(this.index + 3) % this.genome_length] % 32];
					this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (47)://разделить ячейку 2 на ячейку 3 и записать в ячейку 1
					if (this.memory[this.commands[(this.index + 3) % this.genome_length] % 32] != 0) {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = Math.trunc(this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] / this.memory[this.commands[(this.index + 3) % this.genome_length] % 32]);
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					}else {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = 0;
					}
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (48)://остаток от деления ячейки 2 на ячейку 3 и записать в ячейку 1
					if (this.memory[this.commands[(this.index + 3) % this.genome_length] % 32] != 0) {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32] % this.memory[this.commands[(this.index + 3) % this.genome_length] % 32];
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] %= 256;
					}else {
						this.memory[this.commands[(this.index + 1) % this.genome_length] % 16 + 16] = this.memory[this.commands[(this.index + 2) % this.genome_length] % 32];
					}
					this.index += 4;
					this.index %= this.genome_length;
					break;
				case (49)://записать параметр в ячейку соседа относительно
					this.write((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8, this.resolveOperand(this.commands[(this.index + 2) % this.genome_length]) % 8, this.resolveOperand(this.commands[(this.index + 3) % this.genome_length]));
					this.index += 4;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (50)://записать параметр в ячейку соседа абсолютно
					this.write(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8, this.resolveOperand(this.commands[(this.index + 2) % this.genome_length]) % 8, this.resolveOperand(this.commands[(this.index + 3) % this.genome_length]));
					this.index += 4;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (51)://прочитать ячейку соседа относительно
					this.read((this.rotate + this.resolveOperand(this.commands[(this.index + 1) % this.genome_length])) % 8, this.resolveOperand(this.commands[(this.index + 2) % this.genome_length]) % 24, this.resolveOperand(this.commands[(this.index + 3) % this.genome_length]) % 16);
					this.index += 4;
					this.index %= this.genome_length;
					ret = true;
					break;
				case (52)://прочитать ячейку соседа абсолютно
					this.read(this.resolveOperand(this.commands[(this.index + 1) % this.genome_length]) % 8, this.resolveOperand(this.commands[(this.index + 2) % this.genome_length]) % 24, this.resolveOperand(this.commands[(this.index + 3) % this.genome_length]) % 16);
					this.index += 4;
					this.index %= this.genome_length;
					ret = true;
					break;
				default:
					this.index = this.commands[(this.index + 1) % this.genome_length];
					break;
			}
			if (ret) {
				break;
			}
		}
	}
	resolveOperand(param: number): number {
		if (param >= 224) {
			return(mod(this.memory[param - 224], 256));
		}else {
			return(Math.trunc(param * 1.0 / 223 * 255));
		}
	}
	updateSensors(): void {
		this.memory[0] = Math.trunc(this.energy / this.world.config.max_energy * 255);    //энергия
		this.memory[1] = Math.trunc(this.minerals / 1000.0 * 255);               //минералы
		this.memory[2] = Math.trunc(this.age * 1.0 / this.world.config.max_age * 255);    //возраст
		this.memory[3] = Math.trunc(this.xpos * 1.0 / this.world.config.W * 255);         //x position
		this.memory[4] = Math.trunc(this.ypos * 1.0 / this.world.config.H * 255);         //y position
		this.memory[5] = this.rotate * 36;                                  //направление
		this.memory[6] = this.index;                                        //this.index
	}
	write(rot: number, cell: number, value: number): void {
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] != null && this.map[pos[0]][pos[1]]!.state == 0) {
				const b = this.map[pos[0]][pos[1]]!;
				b.memory[cell + 16] = value;
			}
		}
	}
	read(rot: number, rcell: number, wcell: number): void {
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] != null && this.map[pos[0]][pos[1]]!.state == 0) {
				const b = this.map[pos[0]][pos[1]]!;
				this.memory[wcell + 16] = b.memory[rcell];
			}
		}
	}
	photosynthesis(): void {
		if (this.world.config.photo_list[this.sector(this.world.config.photo_list.length)] > 0) {
			if (this.world.config.enable_divers) {
				let p = false;
				let sec = this.waterZone();
				if (sec == 0) {
					p = true;
				}else if (sec == 1 && this.rand.nextInt(0, 1000) < this.world.config.no_pht_in_sea) {
					p = true;
				}else if (sec == 2 && this.rand.nextInt(0, 1000) < this.world.config.no_pht_in_mud) {
					p = true;
				}
				if (p) {
					this.energy += this.world.config.photo_list[this.sector(this.world.config.photo_list.length)];
					this.recordFood(PHOTO);
				}
			}else {
				this.energy += this.world.config.photo_list[this.sector(this.world.config.photo_list.length)];
				this.recordFood(PHOTO);
			}
		}
	}
	push(rot: number): number {
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] != null) {
				if (this.map[pos[0]][pos[1]]!.move(rot) == 1) {
					return(1);
				}
			}
		}
		return(0);
	}
	see(rot: number): number {
		let pos = this.neighbor(rot);
    if (pos[1] >= 0 && pos[1] < this.world.config.H && this.world.wallAt(pos[0], pos[1])) return 0;
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] == null) {
				return(1);//если ничего
			}else if (this.map[pos[0]][pos[1]]!.state == 0) {
				if (this.isRelative(this.commands, this.map[pos[0]][pos[1]]!.commands)) {
					return(3);//если родственник
				}else {
					return(2);//если враг
				}
			}else {
				return(4);
			}
		}else {
			return(0);//если граница
		}
	}
	give(rot: number): void {
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] != null) {
				if (this.map[pos[0]][pos[1]]!.state == 0) {
					const relative = this.map[pos[0]][pos[1]]!;
					if (relative.killed == 0) {
						relative.energy += this.energy / 4;
						relative.minerals += Math.trunc(this.minerals / 4);
						this.energy -= this.energy / 4;
						this.minerals -= Math.trunc(this.minerals / 4);
					}
				}
			}
		}
	}
	give2(rot: number): void {
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] != null) {
				if (this.map[pos[0]][pos[1]]!.state == 0) {
					const relative = this.map[pos[0]][pos[1]]!;
					if (relative.killed == 0) {
						let enr = relative.energy + this.energy;
						let mnr = relative.minerals + this.minerals;
						relative.energy = enr / 2;
						relative.minerals = Math.trunc(mnr / 2);
						this.energy = enr / 2;
						this.minerals = Math.trunc(mnr / 2);
					}
				}
			}
		}
	}
	attack(rot: number, strength: number): void {
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] != null) {
				let victim = this.map[pos[0]][pos[1]];
				if (victim != null && victim.killed == 0) {
					victim.health -= strength / 4;
					if (victim.energy >= strength) {
						this.energy += strength;
						victim.energy -= strength;
					}else {
						this.energy += victim.energy;
						victim.energy = 0;
						victim.killed = 1;
						this.map[pos[0]][pos[1]] = null;
					}
					this.recordFood(ATTACK);
				}
			}
		}
	}
	move(rot: number): number {
		if (this.world.config.enable_divers && rot != 2 && rot != 6) {
			this.move_y_timer = 0;
		}
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] == null && !this.world.wallAt(pos[0], pos[1])) {
				let self = this.map[this.xpos][this.ypos];
				this.map[this.xpos][this.ypos] = null;
				this.xpos = this.x = pos[0];
				this.ypos = this.y = pos[1];
				this.map[this.xpos][this.ypos] = self;
				return(1);
			}
		}
		return(0);
	}
	reproduce(rot: number, addChild: (child: Bot) => void): number {
		if (this.world.config.enable_divers) {
			let sec = this.waterZone();
			if (sec == 0) {
				if (!(this.rand.nextInt(0, 1000) < this.world.config.no_multiply_in_surface)) {
					return(0);
				}
			}else if (sec == 1) {
				if (!(this.rand.nextInt(0, 1000) < this.world.config.no_multiply_in_sea)) {
					return(0);
				}
			}else {
				if (!this.on_land && !(this.rand.nextInt(0, 1000) < this.world.config.on_land)) {
					return(0);
				}
			}
		}
		let pos = this.neighbor(rot);
		if (pos[1] >= 0 && pos[1] < this.world.config.H) {
			if (this.map[pos[0]][pos[1]] == null && !this.world.wallAt(pos[0], pos[1])) {
				this.energy -= this.world.config.energy_for_multiply;
				if (this.energy <= 0) {
					this.killed = 1;
					this.map[this.xpos][this.ypos] = null;
				}else {
					let new_color = this.color;
					let new_genr = this.generation + 1;
					let new_mut = this.mutations;
					let new_brain = Array<number>(this.genome_length);
					let new_memory = Array<number>(32);
					for (let i = 0; i < this.genome_length; i++) {
						new_brain[i] = this.commands[i];
					}
					for (let i = 0; i < 32; i++) {
						new_memory[i] = this.memory[i];
					}
					if (this.rand.nextInt(100) < this.world.config.child_mutation_chance) {//мутация
						new_color = randomColor(this.rand);
						new_brain[this.rand.nextInt(this.genome_length)] = this.rand.nextInt(this.genome_length);
						new_mut++;
					}
					if (this.rand.nextInt(100) < this.world.config.parent_mutation_chance) {//мутация родителя
						this.color = randomColor(this.rand);
						this.commands[this.rand.nextInt(this.genome_length)] = this.rand.nextInt(this.genome_length);
					}
					if (this.world.config.upd_parent_index) this.index = 0;
					if (this.world.config.upd_parent_age) this.age = this.world.config.max_age;
					let new_bot = new Bot(pos[0], pos[1], new_color, this.energy / 2, this.world);
					new_bot.minerals = Math.trunc(this.minerals / 2);
					this.energy /= 2;
					this.minerals = Math.trunc(this.minerals / 2);
					new_bot.generation = new_genr;
					new_bot.mutations = new_mut;
					new_bot.commands = new_brain;
					new_bot.vx = this.vx;
					new_bot.vy = this.vy;
					if (this.world.config.inherit_memory) new_bot.memory = new_memory;
					this.map[pos[0]][pos[1]] = new_bot;
					addChild(new_bot);
				}
			}
		}
		return(0);
	}
	recordFood(c: RGB): void {//цвет режима отрисовки хищников
		let red_count = 0;         //есть буфер на 10 цветов. При выполнении функции цвет "с" добавляется в начало буфера, сдвигая остальные. Самый поздний исчезает
		let green_count = 0;       //Для получения цвета просто усредняем буфер(кроме тех, где стоит -1. Это начальное значение, обозначающее, что цвета там нет)
		let blue_count = 0;        //бот с цветом(-1, -1, -1), рисуется серым.
		let count = 1;
		for (let i = 8; i >= 0; i--) {
			this.pred_colors[i + 1][0] = this.pred_colors[i][0];
			this.pred_colors[i + 1][1] = this.pred_colors[i][1];
			this.pred_colors[i + 1][2] = this.pred_colors[i][2];
			if (this.pred_colors[i][0] != -1) {
				red_count += this.pred_colors[i][0];
				green_count += this.pred_colors[i][1];
				blue_count += this.pred_colors[i][2];
				count++;
			}
		}
		this.pred_colors[0][0] = c[0];
		this.pred_colors[0][1] = c[1];
		this.pred_colors[0][2] = c[2];
		red_count += c[0];
		green_count += c[1];
		blue_count += c[2];
		if (this.c_red != -1 && this.c_green != -1 && this.c_blue != -1) {
			this.c_red = Math.trunc(red_count / count);
			this.c_green = Math.trunc(green_count / count);
			this.c_blue = Math.trunc(blue_count / count);
		}else {
			this.c_red = c[0];
			this.c_green = c[1];
			this.c_blue = c[2];
		}
	}
	isRelative(brain1: number[], brain2: number[]): boolean {
		let errors = 0;
		for (let i = 0; i < this.genome_length; i++) {
			if (brain1[i] != brain2[i]) {
				errors += 1;
			}
			if (errors > 1) {
				return(false);
			}
		}
		return(errors < 2);
	}
  private hitsWall(endX: number, endY: number): boolean {
    const width = this.world.config.W;
    let x = Math.floor(this.x);
    let y = Math.floor(this.y);
    const targetX = Math.floor(endX);
    const targetY = Math.floor(endY);
    const dx = endX - this.x;
    const dy = endY - this.y;
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const stepX = dx ? 1 / Math.abs(dx) : Infinity;
    const stepY = dy ? 1 / Math.abs(dy) : Infinity;
    let crossX = dx ? Math.abs((sx > 0 ? x + 1 : x) - this.x) * stepX : Infinity;
    let crossY = dy ? Math.abs((sy > 0 ? y + 1 : y) - this.y) * stepY : Infinity;
    while (x !== targetX || y !== targetY) {
      const tx = x === targetX ? Infinity : crossX;
      const ty = y === targetY ? Infinity : crossY;
      if (tx <= ty) { x += sx; crossX += stepX; }
      if (ty <= tx) { y += sy; crossY += stepY; }
      if (this.world.wallAt(mod(x, width), y)) return true;
    }
    return false;
  }

	neighbor(rot: number): number[] {
		const pos = [0, 0];
		if (!this.world.config.enable_new_move) {
			pos[0] = (this.xpos + this.movelist[mod(rot, 8)][0]) % this.world.config.W;
			pos[1] = this.ypos + this.movelist[mod(rot, 8)][1];
		}else {
			pos[0] = Math.trunc(this.x + 0.5 + Math.cos(rot / 63 * 2 * Math.PI));
			pos[1] = Math.trunc(this.y + 0.5 + Math.sin(rot / 63 * 2 * Math.PI));
		}
		if (pos[0] < 0) {
			pos[0] = this.world.config.W - 1;
		}else if(pos[0] >= this.world.config.W) {
			pos[0] = 0;
		}
		return(pos);
	}
	sector(num: number): number {
		let sec = Math.trunc(this.ypos / Math.max(1, Math.trunc(this.world.config.H / num)));
		if (sec > num - 1) {
			sec = num - 1;
		}
		return(sec);
	}
	waterZone(): number {
		if (this.ypos < this.world.config.H - this.world.config.sea_level) {
			return(0);//land
		}else if (this.ypos < this.world.config.H - this.world.config.mud_level) {
			return(1);//sea
		}else {
			return(2);//mud
		}
	}
}
