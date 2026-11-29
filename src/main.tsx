import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { defaults } from './config.ts';
import { compile, readGenome } from './genome.ts';
import type { Brush, Command, Frame, Reply } from './protocol.ts';
import { Settings } from './settings.tsx';
import { draw, drawWalls, modes } from './view.ts';
import './style.css';

const initial: Frame = { type: 'frame', steps: 0, alive: 0, organic: 0, pixels: new Float32Array(), walls: new Float64Array(), selected: null };
const tabs = ['Мир', 'Геном', 'Настройки'] as const;
type Tool = 'select' | 'set' | 'remove' | 'pan' | 'wall' | 'breach' | 'seed';
type Cell = [number, number];
type WallMode = 'line' | 'brush';
function alignedEnd(from: Cell, to: Cell): Cell {
  return Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1])
    ? [to[0], from[1]] : [from[0], to[1]];
}
const presets = {
  'Фотосинтетик': 'point start\npht\ngoto start',
  'Минеральщик': 'point start\nmnr\ngoto start',
  'Хищник': [
    'point scan', 'see_abs turn food hunt turn hunt', 'point turn', 'rotate 1', 'goto scan',
    'point food', 'pht', 'rotate 1', 'goto scan', 'point hunt', 'attack_abs', 'goto scan',
  ].join('\n'),
};
const tools: [Tool, string][] = [['select', 'Выбрать'], ['set', 'Поставить'], ['remove', 'Удалить'], ['pan', 'Переместить вид'], ['wall', 'Стена'], ['breach', 'Прорезать'], ['seed', 'Заселить участок']];
const toColor = (hex: string): Brush['color'] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Brush['color'];

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function App() {
  const worker = useRef<Worker | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{x: number; y: number; cell?: Cell} | null>(null);
  const [config, setConfig] = useState(defaults);
  const configRef = useRef(config);
  const [frame, setFrame] = useState(initial);
  const [running, setRunning] = useState(false);
  const [recording, setRecording] = useState(false);
  const [render, setRender] = useState(true);
  const [mode, setMode] = useState(0);
  const display = useRef({render, mode});
  display.current = {render, mode};
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(3);
  const [tool, setTool] = useState<Tool>('select');
  const [permanent, setPermanent] = useState(false);
  const [lifetime, setLifetime] = useState(300);
  const [density, setDensity] = useState(6);
  const [corner, setCorner] = useState<Cell>();
  const [wallMode, setWallMode] = useState<WallMode>('line');
  const [wallStart, setWallStart] = useState<Cell>();
  const [wallHover, setWallHover] = useState<Cell>();
  const [wallSelection, setWallSelection] = useState<Cell>();
  let wallRemaining: number | undefined;
  if (wallSelection) {
    const offset = wallSelection[1] * config.W + wallSelection[0];
    for (let i = 0; i < frame.walls.length; i += 2) {
      if (frame.walls[i] === offset) { wallRemaining = frame.walls[i + 1]; break; }
    }
  }
  const [tab, setTab] = useState<typeof tabs[number]>('Мир');
  const [status, setStatus] = useState('');
  const [error, setError] = useState(false);
  const [source, setSource] = useState('point start\npht\ngoto start');
  const [genes, setGenes] = useState<number[]>();
  const [hex, setHex] = useState('#698d46');
  const [brush, setBrush] = useState({size: 1, energy: 1000, minerals: 0, age: 1000, state: 0});
  const length = config.enable_new_genome ? 256 : 64;
  const scale = zoom * fit;
  const post = (message: Command) => worker.current?.postMessage(message);
  const notify = (message: string, failed = false) => { setStatus(message); setError(failed); };

  useEffect(() => {
    const instance = new Worker(new URL('./simulation.worker.ts', import.meta.url), {type: 'module'});
    worker.current = instance;
    let pending = false;
    let raf = 0;
    let last = 0;
    instance.onmessage = ({data}: MessageEvent<Reply>) => {
      switch (data.type) {
        case 'frame': pending = false; setFrame(data); break;
        case 'file':
          if (data.name.endsWith('.zip')) setRecording(false);
          download(data.name, data.blob);
          break;
        case 'config':
          if (configRef.current.enable_new_genome !== data.config.enable_new_genome) {
            setGenes(undefined);
            setSource(data.config.enable_new_genome ? 'data 0' : 'point start\npht\ngoto start');
          }
          configRef.current = data.config;
          setConfig(data.config);
          break;
        case 'error': setRunning(false); notify(data.message, true); break;
        case 'status': notify(data.message); break;
      }
    };
    instance.onerror = event => {setRunning(false); notify(event.message || 'Ошибка симуляции', true);};
    const request = (now: number) => {
      if (!pending && now - last >= 32) {
        instance.postMessage({type: 'frame', ...display.current} satisfies Command);
        pending = true;
        last = now;
      }
      raf = requestAnimationFrame(request);
    };
    raf = requestAnimationFrame(request);
    return () => { cancelAnimationFrame(raf); instance.terminate(); worker.current = null; };
  }, []);

  useEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(([entry]) =>
      setFit(Math.min(entry.contentRect.width / config.W, entry.contentRect.height / config.H)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [config.W, config.H]);

  useEffect(() => {
    const element = canvas.current!;
    const ctx = element.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.min(4096, Math.round(config.W * scale * dpr)));
    const h = Math.max(1, Math.min(4096, Math.round(config.H * scale * dpr)));
    if (element.width !== w) element.width = w;
    if (element.height !== h) element.height = h;
    ctx.setTransform(w / config.W, 0, 0, h / config.H, 0, 0);
    draw(ctx, render ? frame.pixels : new Float32Array(), config, scale);
    drawWalls(ctx, frame.walls, config.W);
    if (wallStart) {
      const end = alignedEnd(wallStart, wallHover ?? wallStart);
      const offset = Math.floor(brush.size / 2);
      const area = [
        Math.min(wallStart[0], end[0]) - offset,
        Math.min(wallStart[1], end[1]) - offset,
        Math.abs(wallStart[0] - end[0]) + brush.size,
        Math.abs(wallStart[1] - end[1]) + brush.size,
      ] as const;
      ctx.fillStyle = '#187ea880';
      ctx.fillRect(...area);
      ctx.strokeStyle = '#085374';
      ctx.lineWidth = 1 / scale;
      ctx.strokeRect(...area);
    }
    if (corner) {
      ctx.strokeStyle = '#bd5000';
      ctx.lineWidth = 1.5 / scale;
      ctx.strokeRect(...corner, 1, 1);
    }
    if (frame.selected) {
      ctx.strokeStyle = '#bd5000';
      ctx.lineWidth = 1.5 / scale;
      ctx.strokeRect(frame.selected.xpos, frame.selected.ypos, 1, 1);
    }
  }, [frame, config, scale, render, corner, wallStart, wallHover, brush.size]);

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWallStart(undefined);
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, []);

  function point(event: PointerEvent<HTMLCanvasElement>, start: boolean) {
    if (start) {
      if (event.button !== 0) return;
      drag.current = {x: event.clientX, y: event.clientY};
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const line = tool === 'wall' && wallMode === 'line';
    if (!drag.current && !(line && wallStart)) return;
    if (tool === 'pan') {
      if (!drag.current) return;
      viewport.current!.scrollBy(drag.current.x - event.clientX, drag.current.y - event.clientY);
      drag.current = {x: event.clientX, y: event.clientY};
      return;
    }
    if ((tool === 'select' || tool === 'seed') && !start) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.floor((event.clientX - bounds.left) / bounds.width * config.W);
    const y = Math.floor((event.clientY - bounds.top) / bounds.height * config.H);
    if (x < 0 || x >= config.W || y < 0 || y >= config.H) return;
    const cell: Cell = [x, y];
    if (line) {
      if (!start) {
        if (wallHover?.[0] !== x || wallHover[1] !== y) setWallHover(cell);
      } else if (!wallStart) {
        setWallStart(cell);
        setWallHover(cell);
      } else {
        post({type: 'wall-edit', from: wallStart, to: alignedEnd(wallStart, cell),
          size: brush.size, remove: false, lifetime: permanent ? null : lifetime});
        setWallStart(undefined);
      }
      return;
    }
    if (!drag.current) return;
    const previous = drag.current.cell;
    if (previous?.[0] === x && previous[1] === y) return;
    drag.current.cell = cell;
    const placement = {...brush, color: toColor(hex), commands: genes};
    if (tool === 'wall' || tool === 'breach') {
      post({type: 'wall-edit', from: previous ?? cell, to: cell, size: brush.size,
        remove: tool === 'breach', lifetime: permanent ? null : lifetime});
    } else if (tool === 'seed') {
      if (!corner) setCorner(cell);
      else {
        post({type: 'seed-area', from: corner, to: cell, density, brush: placement});
        setCorner(undefined); setWallStart(undefined);
      }
    } else {
      if (tool === 'select') setWallSelection(cell);
      post({type: 'edit', action: tool, x, y, brush: placement});
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>, kind: 'world' | 'genome' | 'source') {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (kind === 'world') {
        setRunning(false);
        post({type: 'pause'});
        setCorner(undefined); setWallStart(undefined);
        setWallSelection(undefined);
        post({type: 'world-load', text});
      } else if (kind === 'genome') {
        setGenes(readGenome(text, length));
        notify('Геном загружен в кисть');
      } else {
        setSource(text);
        notify('Текст программы загружен');
      }
    } catch (err) { notify((err as Error).message, true); }
  }
  function verifySource() {
    try { setGenes(compile(source, length)); notify('Геном скомпилирован и загружен в кисть'); }
    catch (err) { notify((err as Error).message, true); }
  }
  const fileButton = (label: string, kind: 'world' | 'genome' | 'source', accept: string) => (
    <label className="file-button">{label}<input aria-label={label} type="file" accept={accept} onChange={event => void importFile(event, kind)} /></label>
  );
  const selected = frame.selected;
  const numberBrush = (key: 'size' | 'energy' | 'minerals' | 'age', label: string, max: number, min = 0) => (
    <label className="setting">{label}<input type="number" step={key === 'energy' ? 'any' : 1} min={min} max={max} value={brush[key]}
      onChange={event => setBrush({...brush, [key]: Math.min(max, Math.max(min, key === 'energy' ? Number(event.target.value) : Math.trunc(Number(event.target.value))))})} /></label>
  );

  return <>
    <header className="top">
      <div><h1>CyberBiology<span>.ts</span></h1><p>Симулятор эволюции</p></div>
      <dl className="stats">
        <div><dt>Такт</dt><dd data-testid="tick">{frame.steps.toLocaleString('ru-RU')}</dd></div>
        <div><dt>Живые</dt><dd data-testid="alive">{frame.alive.toLocaleString('ru-RU')}</dd></div>
        <div><dt>Органика</dt><dd>{frame.organic.toLocaleString('ru-RU')}</dd></div>
      </dl>
      <div className="row">
        <button className="primary" onClick={() => {post({type: running ? 'pause' : 'run'}); setRunning(!running);}}>{running ? 'Пауза' : 'Запустить'}</button>
        <button disabled={running} onClick={() => post({type: 'step'})}>Шаг</button>
      </div>
    </header>
    <main>
      <section className="workspace" aria-label="Поле симуляции">
        <div className="toolbar">
          <div className="row">{tools.map(([id, label]) => <button key={id} aria-pressed={tool === id} onClick={() => {setTool(id); setCorner(undefined); setWallStart(undefined); if (id === 'wall' || id === 'breach' || id === 'seed') setTab('Мир');}}>{label}</button>)}</div>
          <div className="row zoom">
            <label>Масштаб <input type="range" min="1" max="10" step=".25" value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>
            <button onClick={() => {setZoom(1); viewport.current?.scrollTo(0, 0);}}>Вписать</button>
          </div>
        </div>
        <div className="viewport" ref={viewport}>
          <canvas aria-label="Карта мира" ref={canvas} style={{width: config.W * scale, height: config.H * scale}}
            onPointerDown={event => point(event, true)} onPointerMove={event => point(event, false)}
            onLostPointerCapture={() => {drag.current = null;}} data-tool={tool} />
        </div>
        <footer className="canvas-footer">
          <span>{config.W} × {config.H} клеток · Стены: {frame.walls.length / 2}</span>
          {mode === 0 && <div className="legend"><span>Фотосинтез</span><span>Минералы</span><span>Атака</span></div>}
        </footer>
      </section>
      <aside>
        <nav aria-label="Панели">{tabs.map(name => <button key={name} aria-pressed={tab === name}
          onClick={() => {if (name === 'Настройки') {post({type: 'pause'}); setRunning(false);} setTab(name);}}>{name}</button>)}</nav>
        {tab === 'Мир' && <>
          <section>
            <h2>Популяция</h2>
            <div className="row"><button onClick={() => {setCorner(undefined); setWallStart(undefined); post({type: 'populate'});}}>Новая популяция</button><button onClick={() => {setCorner(undefined); setWallStart(undefined); post({type: 'clear'});}}>Очистить</button></div>
            <label className="setting">Окраска<select value={mode} onChange={event => setMode(Number(event.target.value))}>{modes.map((label, i) => <option key={label} value={i}>{label}</option>)}</select></label>
            <label className="setting">Отрисовка <input type="checkbox" checked={render} onChange={event => setRender(event.target.checked)} /></label>
          </section>
          <section>
            <h2>Кисть</h2>
            {numberBrush('size', 'Размер', 15, 1)}
            <label className="setting">Цвет <input type="color" value={hex} onChange={e => setHex(e.target.value)} /></label>
            {numberBrush('energy', 'Энергия', config.max_energy)}
            {numberBrush('minerals', 'Минералы', 1000)}
            {numberBrush('age', 'Запас жизни', config.max_age)}
            <label className="setting">Объект <select value={brush.state} onChange={e => setBrush({...brush, state: Number(e.target.value)})}>
              <option value={0}>Бот</option><option value={1}>Падающая органика</option><option value={2}>Неподвижная органика</option>
            </select></label>
            <p className="hint">{genes ? `Геном из буфера · ${genes.length} ячеек` : 'При установке геном создаётся случайно.'}</p>
          </section>
          <section>
            <h2>Эксперимент</h2>
            <label className="setting">Рисование стен<select value={wallMode} onChange={e => {
              setWallMode(e.target.value as WallMode);
              setWallStart(undefined);
            }}>
              <option value="line">Прямая по двум точкам</option><option value="brush">Свободная кисть</option>
            </select></label>
            <label className="setting">Вечные стены<input type="checkbox" checked={permanent} onChange={e => setPermanent(e.target.checked)} /></label>
            <label className="setting">Срок стены, тактов<input type="number" min="1" max="1000000" disabled={permanent} value={lifetime}
              onChange={e => setLifetime(Math.max(1, Math.min(1_000_000, Math.trunc(Number(e.target.value)))))} /></label>
            <label className="setting">Плотность участка, %<input type="number" min="1" max="100" value={density}
              onChange={e => setDensity(Math.max(1, Math.min(100, Math.trunc(Number(e.target.value)))))} /></label>
            {tool === 'seed' && <p className="hint">{corner ? 'Выбери противоположный угол участка.' : 'Выбери первый угол участка. Боты получат геном и ресурсы кисти.'}</p>}
            {tool === 'wall' && wallMode === 'line' && <p className="hint">{wallStart
              ? 'Выбери конец стены. Линия привязывается к ближайшей оси.'
              : 'Щёлкни по началу прямой стены. Размер кисти задаёт её толщину.'}</p>}
            {wallStart && <button onClick={() => setWallStart(undefined)}>Отменить линию</button>}
            {(tool === 'breach' || (tool === 'wall' && wallMode === 'brush')) && <p className="hint">Веди кистью по полю. Левая и правая стороны карты соединены.</p>}
            {wallRemaining !== undefined && <p role="status">{wallRemaining < 0 ? 'Выбрана вечная стена' : `До исчезновения стены: ${wallRemaining} тактов`}</p>}
          </section>
          <section>
            <h2>Файлы мира</h2>
            <div className="row">
              <button onClick={() => post({type: 'world-save', legacy: false})}>Сохранить мир</button>
              {fileButton('Загрузить мир', 'world', '.json,.dat')}
              <button disabled={frame.walls.length > 0 || length !== 64 || config.W !== 162 || config.H !== 108} onClick={() => post({type: 'world-save', legacy: true})}>Экспорт Java .dat</button>
              <button aria-pressed={recording} onClick={() => {
                post({type: recording ? 'record-stop' : 'record-start'});
                setRecording(!recording);
              }}>{recording ? 'Скачать запись' : 'Записать кадры'}</button>
            </div>
          </section>
        </>}
        {tab === 'Геном' && <section>
          <h2>Редактор генома</h2>
          <p className="hint">{length === 64 ? 'Команды pht, move, see, goto и метки point. Комментарии начинаются с ;.' : 'Введите байткод через data, по одному или несколько чисел в строке.'}</p>
          {length === 64 && <div className="row">{Object.entries(presets).map(([name, program]) =>
            <button key={name} onClick={() => {
              setSource(program);
              setGenes(compile(program, 64));
              notify(`Геном «${name}» загружен в кисть`);
            }}>{name}</button>)}</div>}
          <textarea aria-label="Программа генома" spellCheck={false} value={source} onChange={event => setSource(event.target.value)} />
          <div className="row">
            <button className="primary" onClick={verifySource}>Компилировать</button>
            <button disabled={!genes} onClick={() => setGenes(undefined)}>Сбросить буфер</button>
            {fileButton('Загрузить геном', 'genome', '.dat,.txt')}
            <button disabled={!genes} onClick={() => download('genome.dat', new Blob([genes!.join(' ')]))}>Сохранить геном</button>
            {fileButton('Открыть программу', 'source', '.txt')}
            <button onClick={() => download('program.txt', new Blob([source]))}>Скачать программу</button>
          </div>
        </section>}
        {tab === 'Настройки' && <Settings config={config} apply={next => {
          if ((next.W !== config.W || next.H !== config.H || next.enable_new_genome !== config.enable_new_genome)
            && frame.alive + frame.organic > 0 && !window.confirm('Применить настройки и очистить текущий мир?')) return;
          setCorner(undefined); setWallStart(undefined);
          setWallSelection(undefined);
          post({type: 'config', config: next});
        }} />}
        {selected && <section aria-label="Выбранный объект">
          <h2>Клетка {selected.xpos}, {selected.ypos}</h2>
          <p>Энергия {selected.energy.toFixed(1)} · Минералы {selected.minerals} · Жизнь {selected.age}</p>
          <p>Здоровье {selected.health.toFixed(1)} · Поколение {selected.generation} · Мутации {selected.mutations} · Направление {selected.rotate}</p>
          <details onToggle={event => {if (event.currentTarget.open) {post({type: 'pause'}); setRunning(false);}}}>
            <summary>Показать геном</summary>
            <div className="genome-grid">{selected.commands.map((gene, i) => <span key={i} title={String(i)} className={i === selected.index ? 'current' : ''}>{gene}</span>)}</div>
            {length === 256 && <><h3>Память</h3><div className="genome-grid">{selected.memory.map((value, i) => <span key={i}>{value}</span>)}</div></>}
          </details>
          <div className="row">
            <button onClick={() => {setGenes(selected.commands); notify('Геном выбранного объекта загружен в кисть');}}>В кисть</button>
            <button onClick={() => download('bot.dat', new Blob([selected.commands.join(' ')]))}>Скачать геном</button>
          </div>
        </section>}
        {status && <p className={error ? 'feedback error' : 'feedback'} role={error ? 'alert' : 'status'}>{status}</p>}
      </aside>
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<App />);
