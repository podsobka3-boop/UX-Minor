import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Empty, Input, InputRef, Progress, Slider, Tooltip } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined, PauseOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import 'dayjs/locale/ru';
import type { Answer, Goal, NudgeEvent, Session, Settings } from './storage';
import { formatDuration, minutesText, plural, timesText } from './nudges';
import { distractions, goalAnswers, goalFocus, goalTimeMs, isPaused, overallFocus, sessionFocus, sessionWorkMs } from './stats';
import { C } from './Root';

dayjs.locale('ru');

// Подсказки в пустом поле задачи — одна случайная.
const PLACEHOLDERS = [
  'Разгрести почту',
  'Доделать домашку',
  'Ответить на сообщения',
  'Написать отчёт',
  'Прочитать статью',
  'Разобрать задачи на неделю',
  'Оплатить счета',
  'Подготовить презентацию',
];
const usePlaceholder = () => useState(() => PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)])[0];

/* ---------- Плитки ---------- */

type Tone = 'dark' | 'blue' | 'stone';

function Tile(props: { label?: ReactNode; extra?: ReactNode; tone?: Tone; className?: string; children?: ReactNode }) {
  const { label, extra, tone = 'dark', className = '', children } = props;
  return (
    <section className={`tile ${tone !== 'dark' ? tone : ''} ${className}`}>
      {(label || extra) && (
        <div className="tile-head">
          <span className="label">{label}</span>
          {extra}
        </div>
      )}
      <div className="tile-body">{children}</div>
    </section>
  );
}

function Big({ value, of }: { value: ReactNode; of?: ReactNode }) {
  const long = typeof value === 'string' && value.length > 5; // «1:02:03» и длиннее — помельче, чтобы влезло
  return (
    <div className="big">
      <span className={`big-num ${long ? 'long' : ''}`}>{value}</span>
      {of && <span className="of">{of}</span>}
    </div>
  );
}

function Ring({ percent, label, size = 112 }: { percent: number | null; label: string; size?: number }) {
  return (
    <Progress
      type="circle"
      percent={percent ?? 0}
      size={size}
      strokeWidth={3}
      strokeLinecap="butt"
      strokeColor={C.accent}
      trailColor={C.tile2}
      format={() => (
        <span className="ring-inner">
          <span className="ring-num">{percent === null ? '—' : `${percent}%`}</span>
          <span className="ring-label">{label}</span>
        </span>
      )}
    />
  );
}

/* ---------- Новая сессия: задача и время к ней ---------- */

export function NewGoalScreen(props: { settings: Settings; onSettings: (s: Settings) => void; onStart: (text: string) => void }) {
  const { settings, onSettings, onStart } = props;
  const [text, setText] = useState('');
  const placeholder = usePlaceholder();
  const submit = () => {
    if (!text.trim()) return;
    onStart(text);
    setText('');
  };

  return (
    <div className="grid fill">
      <Tile className="s4 start">
        <div className="start-wrap">
          <label className="label" htmlFor="goal">Зачем ты сел за компьютер?</label>
          <Input.TextArea
            id="goal"
            className="goal-input field"
            variant="borderless"
            autoSize={{ minRows: 1, maxRows: 3 }}
            placeholder={placeholder}
            value={text}
            autoFocus
            maxLength={120}
            onChange={(e) => setText(e.target.value)}
            onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); submit(); } }}
          />

          <div className="interval">
            <span className="label">Спрашивать через</span>
            <div className="interval-row">
              <Big
                value={settings.demo ? '5–15' : `${settings.minIntervalMin}–${settings.maxIntervalMin}`}
                of={settings.demo ? 'сек · демо' : 'мин'}
              />
              <Slider
                range
                min={1}
                max={60}
                marks={{ 1: '1', 60: '60' }}
                disabled={settings.demo}
                value={[settings.minIntervalMin, settings.maxIntervalMin]}
                onChange={([a, b]) => onSettings({ ...settings, minIntervalMin: a, maxIntervalMin: b })}
                className="interval-slider"
              />
            </div>
          </div>

          <div className="start-foot">
            <span className="hint">Вопрос «Делаешь?» придёт в случайный момент внутри диапазона</span>
            <Button color="default" variant="solid" size="large" className="cta" disabled={!text.trim()} onClick={submit}>
              Начать ↗
            </Button>
          </div>
        </div>
      </Tile>
    </div>
  );
}

/* ---------- Идёт сессия ---------- */

export function SessionScreen(props: {
  session: Session;
  goal?: Goal;
  pending?: NudgeEvent;
  now: number;
  onAnswer: (a: Answer) => void;
  onAddGoal: (text: string) => void;
  onFocus: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onRemove: (id: string) => void;
  onFinish: () => void;
}) {
  const { session, goal, pending, now, onAnswer, onAddGoal, onFocus, onMove, onRemove, onFinish } = props;

  // Клавиши: 1 — делаю, 2 — отвлёкся (если есть вопрос), 3 — сделал.
  useEffect(() => {
    if (!goal) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      let a: Answer | null = null;
      if (e.key === '3') a = 'done';
      if (pending && e.key === '1') a = 'doing';
      if (pending && e.key === '2') a = 'distracted';
      if (!a) return;
      e.preventDefault(); // иначе цифра попадёт в поле, которое получит фокус после ответа
      onAnswer(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goal, pending, onAnswer]);

  // Задач в работе нет — фокус (синий) переходит на список задач.
  const listFocus = !goal;
  const lastDone = [...session.goals].filter((g) => g.doneAt).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))[0];
  // «В работе» и «Фокус» — по задаче в работе (или только что сделанной).
  const shown = goal ?? lastDone;
  const ans = shown ? goalAnswers(session, shown.id) : { doing: 0, distracted: 0 };
  const answered = ans.doing + ans.distracted;

  return (
    <div className="session">
      <div className="session-left">
        <Tile className="main-tile" tone={listFocus ? 'dark' : 'blue'} label={listFocus ? 'Готово' : 'Сейчас ты делаешь'}>
          {goal ? (
            <>
              <h1 className="goal-big">{goal.text}</h1>
              <div className="action-area">
                <div className="nudge-slot">
                  {pending ? (
                    <div className="nudge" key={pending.at}>
                      <p className="action-q">{pending.message}</p>
                      <div className="btns">
                        <Button size="large" className="cta" onClick={() => onAnswer('doing')}>Делаю</Button>
                        <Button size="large" className="cta" onClick={() => onAnswer('distracted')}>Отвлёкся</Button>
                      </div>
                    </div>
                  ) : (
                    <span className="hint on-blue">Сверни окно и работай. Я спрошу, как дела, в случайный момент.</span>
                  )}
                </div>
                <div>
                  <Button color="default" variant="solid" size="large" className="cta big-cta" onClick={() => onAnswer('done')}>
                    Сделал ✓
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <h1 className="goal-big goal-done-big">{lastDone ? `✓ ${lastDone.text}` : 'Задач нет'}</h1>
          )}
        </Tile>

        <div className="session-stats">
          <Tile label="В работе" extra={<span className="of">эта задача</span>}>
            <Big value={shown ? formatDuration(goalTimeMs(session, shown, now)) : '—'} />
          </Tile>
          <Tile label="Фокус" extra={<span className="of">эта задача</span>}>
            <div className="focus">
              <Ring percent={shown ? goalFocus(session, shown.id) : null} label="Делаю" size={96} />
              <span className="of focus-of">
                отвлёкся {ans.distracted}
                <br />из {answered} {plural(answered, 'ответа', 'ответов', 'ответов')}
              </span>
            </div>
          </Tile>
        </div>
      </div>

      <Tasks
        session={session}
        currentId={goal?.id}
        focus={listFocus}
        now={now}
        onFocus={onFocus}
        onMove={onMove}
        onRemove={onRemove}
        onAdd={onAddGoal}
        onFinish={onFinish}
      />
    </div>
  );
}

/* ---------- Список задач ---------- */

function Tasks(props: {
  session: Session;
  currentId?: string;
  focus: boolean; // задачи закончились — список в фокусе (синий)
  now: number;
  onFocus: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onRemove: (id: string) => void;
  onAdd: (text: string) => void;
  onFinish: () => void;
}) {
  const { session, currentId, focus, now, onFocus, onMove, onRemove, onAdd, onFinish } = props;
  const [adding, setAdding] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const addRef = useRef<InputRef>(null);
  const goals = session.goals;
  const done = goals.filter((g) => g.doneAt).length;

  // Когда список получает фокус, курсор сразу в поле добавления.
  useEffect(() => {
    if (focus) addRef.current?.focus();
  }, [focus]);

  const add = () => {
    if (!adding.trim()) return;
    onAdd(adding);
    setAdding('');
    setConfirmEnd(false);
    // новая задача внизу — прокрутим к ней
    setTimeout(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }), 50);
  };

  // Вопрос о завершении — один и тот же блок: после последней задачи и по кнопке «Завершить сессию».
  const asking = focus || confirmEnd;

  // Подтверждение по кнопке отменяется кликом или Esc где угодно, кроме самой кнопки.
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!confirmEnd) return;
    const onDown = (e: MouseEvent) => {
      if (!endRef.current?.contains(e.target as Node)) setConfirmEnd(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmEnd(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [confirmEnd]);

  return (
    <section className={`tile tasks-tile ${focus ? 'blue' : ''}`}>
      <div className="tile-head">
        <span className="label">Задачи</span>
        <span className="of">{done} из {goals.length} сделано</span>
      </div>

      <ol className="plan-list" ref={listRef}>
        {goals.map((g, i) => {
          const current = g.id === currentId;
          const paused = isPaused(session, g);
          const time = goalTimeMs(session, g, now);
          const canFocus = !g.doneAt && !current;
          return (
            <li key={g.id} className={`plan-item ${current ? 'current' : ''} ${g.doneAt ? 'done' : ''} ${paused ? 'paused' : ''}`}>
              <span className="plan-mark">{g.doneAt ? '✓' : current ? '▶' : String(i + 1).padStart(2, '0')}</span>
              {canFocus ? (
                <Tooltip title={paused ? 'Вернуться к этой задаче' : 'Взять в работу — текущая встанет на паузу'} mouseEnterDelay={0.6}>
                  <button className="plan-text link" onClick={() => onFocus(g.id)}>{g.text}</button>
                </Tooltip>
              ) : (
                <span className="plan-text">{g.text}</span>
              )}
              <span className="plan-time">
                {paused && <PauseOutlined className="pause-ico" aria-label="на паузе" />}
                {time > 0 ? formatDuration(time) : ''}
              </span>
              <span className="plan-ctl">
                {!g.doneAt && (
                  <>
                    <Button type="text" size="small" icon={<ArrowUpOutlined />} aria-label="Выше" disabled={i === 0} onClick={() => onMove(g.id, -1)} />
                    <Button type="text" size="small" icon={<ArrowDownOutlined />} aria-label="Ниже" disabled={i === goals.length - 1} onClick={() => onMove(g.id, 1)} />
                    <Button type="text" size="small" icon={<CloseOutlined />} aria-label="Убрать из списка" onClick={() => onRemove(g.id)} />
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="plan-add">
        <Input ref={addRef} placeholder="+ Добавить задачу" value={adding} maxLength={120} variant="borderless"
          onChange={(e) => setAdding(e.target.value)} onPressEnter={add} />
        <Button className={adding.trim() ? '' : 'invisible'} onClick={add} tabIndex={adding.trim() ? 0 : -1}>Добавить</Button>
      </div>

      {/* Одна строка одной высоты в обоих состояниях — без скачка при подтверждении */}
      <div className="tasks-foot">
        {asking ? (
          <span className="foot-q">Завершить сессию?</span>
        ) : (
          <span className="of foot-meta">сессия с {dayjs(session.startedAt).format('HH:mm')} · в работе {formatDuration(sessionWorkMs(session, now))}</span>
        )}
        {/* Одна кнопка на одном месте: «Завершить сессию» → «Да, завершить». Клик в любое другое место — отмена. */}
        <div className="btns" ref={endRef}>
          {asking ? (
            <Button color="default" variant="solid" size="large" className="cta" onClick={() => { setConfirmEnd(false); onFinish(); }}>Да, завершить ↗</Button>
          ) : (
            <Button color="default" variant="filled" size="large" className="cta" onClick={() => setConfirmEnd(true)}>Завершить сессию</Button>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------- Статистика ---------- */

const BARS = 12;

export function HistoryScreen({ sessions, justFinishedId, onNew }: { sessions: Session[]; justFinishedId: string | null; onNew: () => void }) {
  const list = useMemo(() => [...sessions].sort((a, b) => b.startedAt - a.startedAt), [sessions]); // новые сверху
  const chrono = useMemo(() => [...list].reverse(), [list]); // для графика — слева направо по времени
  const [hover, setHover] = useState<string | null>(null);
  const [winStart, setWinStart] = useState(() => Math.max(0, chrono.length - BARS));
  const rowsRef = useRef<HTMLDivElement>(null);

  const selected = hover ?? justFinishedId ?? list[0]?.id ?? null;
  const just = justFinishedId ? list.find((s) => s.id === justFinishedId) : undefined;
  const hovered = hover ? list.find((s) => s.id === hover) : undefined;
  const windowed = chrono.slice(winStart, winStart + BARS);
  const maxMs = Math.max(1, ...windowed.map((s) => sessionWorkMs(s)));
  const totalMs = list.reduce((n, s) => n + sessionWorkMs(s), 0);

  // Наведение на строку, которой нет на графике, сдвигает график до неё.
  const hoverRow = (id: string) => {
    setHover(id);
    const idx = chrono.findIndex((s) => s.id === id);
    if (idx < winStart) setWinStart(idx);
    else if (idx >= winStart + BARS) setWinStart(idx - BARS + 1);
  };
  // Наведение на столбик прокручивает список к строке.
  const hoverBar = (id: string) => {
    setHover(id);
    rowsRef.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  if (list.length === 0) {
    return (
      <div className="grid">
        <Tile className="s4" label="Статистика" extra={<Button type="text" onClick={onNew}>Начать сессию ↗</Button>}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Тут будут твои сессии" />
        </Tile>
      </div>
    );
  }

  const scope = hovered ? dayjs(hovered.startedAt).format('D MMM, HH:mm') : 'все сессии';

  return (
    <div className="grid">
      {just && (
        <Tile className="s4 compact" tone="blue" label={`Сессия завершена · ${dayjs(just.startedAt).format('D MMMM, HH:mm')}`}>
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <p className="statement">
              {minutesText(sessionWorkMs(just))} в работе, {just.goals.filter((g) => g.doneAt).length} {plural(just.goals.filter((g) => g.doneAt).length, 'задача', 'задачи', 'задач')}, отвлёкся {timesText(distractions(just))}.
            </p>
            <Button color="default" variant="solid" size="large" className="cta" onClick={onNew}>Новая сессия ↗</Button>
          </div>
        </Tile>
      )}

      <Tile label="В работе" extra={<span className={`of ${hovered ? 'live' : ''}`}>{scope}</span>}>
        <Big value={formatDuration(hovered ? sessionWorkMs(hovered) : totalMs)} />
      </Tile>
      <Tile label="Фокус" extra={<span className={`of ${hovered ? 'live' : ''}`}>{scope}</span>}>
        <div className="ring-wrap"><Ring percent={hovered ? sessionFocus(hovered) : overallFocus(list)} label="Делаю" /></div>
      </Tile>
      <Tile className="s2" label="В работе по сессиям">
        <div className="bars" onMouseLeave={() => setHover(null)}>
          {windowed.map((s) => {
            const sel = s.id === selected;
            return (
              <div key={s.id} className={`bar-slot ${sel ? 'sel' : ''}`} onMouseEnter={() => hoverBar(s.id)}>
                <div className="bar-area">
                  {sel && <span className="bar-tip">{formatDuration(sessionWorkMs(s))}</span>}
                  <div className={`bar ${sel ? 'hi' : ''}`} style={{ height: `${Math.max(3, (sessionWorkMs(s) / maxMs) * 100)}%` }} />
                </div>
                <span className="bar-date">{dayjs(s.startedAt).format('DD.MM')}<br />{dayjs(s.startedAt).format('HH:mm')}</span>
              </div>
            );
          })}
          {Array.from({ length: BARS - windowed.length }, (_, i) => (
            <div key={`e${i}`} className="bar-slot"><div className="bar-area"><div className="bar empty" /></div><span className="bar-date" /></div>
          ))}
        </div>
      </Tile>

      <Tile className="s4 top" label="Все сессии" extra={<span className="of">{list.length} {plural(list.length, 'сессия', 'сессии', 'сессий')}</span>}>
        <div className="hist-rows" ref={rowsRef} onMouseLeave={() => setHover(null)}>
          {list.map((s) => (
            <div key={s.id} data-id={s.id} className={`hist-row ${s.id === selected ? 'sel' : ''}`} onMouseEnter={() => hoverRow(s.id)}>
              <span className="muted">{dayjs(s.startedAt).format('D MMM, HH:mm')}</span>
              <span className="hist-goals">
                {s.goals.map((g, i) => (
                  <span key={g.id} className={g.doneAt ? '' : 'muted'}>{i > 0 && ' · '}{g.doneAt ? '✓ ' : ''}{g.text}</span>
                ))}
              </span>
              <span>{formatDuration(sessionWorkMs(s))}</span>
              <span className="muted">отвлёкся {timesText(distractions(s))}</span>
            </div>
          ))}
        </div>
      </Tile>
    </div>
  );
}
