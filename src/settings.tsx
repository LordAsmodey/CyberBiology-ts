import type { Config } from './config.ts';
import { defaults } from './config.ts';

const groups: [string, Partial<Record<keyof Config, string>>][] = [
  ['Мир и жизненный цикл', {
    W: 'Ширина', H: 'Высота', energy_for_life: 'Расход за такт',
    max_energy: 'Максимальная энергия', allow_age: 'Старение', max_age: 'Продолжительность жизни',
    allow_organics: 'Органика', org_fall_type: 'Падение органики', photo_list: 'Фотосинтез по полосам',
    minerals_list: 'Минералы по полосам', attack_strength: 'Сила атаки',
  }],
  ['Размножение и геном', {
    energy_for_multiply: 'Стоимость деления', energy_for_auto_multiply: 'Порог автоделения',
    block_auto_multiply: 'Отключить автоделение', child_mutation_chance: 'Мутация потомка, %',
    parent_mutation_chance: 'Мутация родителя, %', upd_parent_index: 'Сбросить указатель родителя',
    upd_parent_age: 'Омолодить родителя', enable_new_genome: 'Геном из 256 ячеек', inherit_memory: 'Наследовать память',
  }],
  ['Вода и ил', {
    enable_divers: 'Включить зоны воды и ила', sea_level: 'Высота воды', mud_level: 'Высота ила',
    no_multiply_in_surface: 'Деление на суше, ‰', no_multiply_in_sea: 'Деление в воде, ‰',
    no_pht_in_sea: 'Фотосинтез в воде, ‰', no_pht_in_mud: 'Фотосинтез в иле, ‰',
    on_land: 'Деление в иле без выхода на сушу, ‰', force_move_y: 'Шанс гибели без вертикального движения, ‰',
  }],
  ['Энергия и здоровье', {
    enable_new_energy: 'Растущая стоимость команд', energy_coeff: 'Множитель стоимости',
    energy_for_move: 'Движение', energy_for_push: 'Толчок', energy_for_attack: 'Атака',
    energy_for_rotate: 'Поворот', energy_for_trans_res: 'Передача ресурсов',
    energy_for_sensors: 'Сенсоры', energy_for_transitions: 'Переходы',
    enable_health: 'Учитывать здоровье', health_cost: 'Стоимость восстановления здоровья',
  }],
  ['Движение и отрисовка', {
    enable_new_move: 'Движение с инерцией', move_speed: 'Импульс', air_resistance: 'Коэффициент сохранения скорости',
    gravitation: 'Гравитация органики', elasticity_coeff: 'Передача импульса при столкновении',
    draw_frame: 'Контур клетки', draw_rotate: 'Показывать направление', draw_move_rotate: 'Показывать направление скорости',
  }],
];

export function Settings({config, apply}: {config: Config; apply: (config: Config) => void}) {
  return <form key={JSON.stringify(config)} onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = Object.fromEntries(Object.entries(defaults).map(([key, original]) => {
      const field = fields.get(key);
      const value = typeof original === 'boolean' ? field === 'on'
        : Array.isArray(original) ? String(field).trim().split(/[;,\s]+/).filter(Boolean).map(Number)
        : field === '' || field === null ? NaN : Number(field);
      return [key, value];
    })) as Config;
    apply(next);
  }}>
    <p className="hint">Изменение размера поля или длины генома очищает мир.</p>
    {groups.map(([group, labels], index) => <details key={group} open={index === 0}>
      <summary>{group}</summary>
      {Object.entries(labels).map(([key, label]) => {
        const value = config[key as keyof Config];
        return <label className="setting" key={key}>
          <span>{label}</span>
          {typeof value === 'boolean' ? <input name={key} type="checkbox" defaultChecked={value} />
            : key === 'org_fall_type' ? <select name={key} defaultValue={value.toString()}>
              {['Стоит', 'До преграды', 'Всегда', 'Как песок'].map((text, index) => <option key={text} value={index}>{text}</option>)}
            </select>
              : <input name={key} type={Array.isArray(value) ? 'text' : 'number'} step="any" required
                  defaultValue={Array.isArray(value) ? value.join('; ') : value} />}
        </label>;
      })}
    </details>)}
    <button className="primary" type="submit">Применить настройки</button>
  </form>;
}
