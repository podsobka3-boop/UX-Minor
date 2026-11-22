import { useCallback, useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, Dropdown, Popover } from 'antd';
import { BellOutlined, LogoutOutlined } from '@ant-design/icons';
import {
  GUEST, Answer, Session, Settings, User, loadCurrentUserId, loadSessions, loadSettings, loadUsers,
  saveCurrentUserId, saveSessions, saveSettings, saveUsers, uid,
} from './storage';
import { minutesText, nextDelayMs, pickNudge } from './nudges';
import { askPermission, closeSystemNudges, showSystemNudge } from './notify';
import { activeGoalOf, pendingNudgeOf } from './stats';
import LoginModal from './LoginModal';
import { googleSignOut } from './google';
import { NotifySettings, useNotifyPermission } from './NotifyStatus';
import { HistoryScreen, NewGoalScreen, SessionScreen } from './screens';

// Любая смена текущей задачи проходит здесь: время открытого отрезка
// записывается прежней задаче, а новый отрезок начинается с момента t.
function transition(s: Session, t: number, change: (s: Session) => Session): Session {
  const cur = activeGoalOf(s);
  const settled =
    cur && s.focusStartedAt
      ? { ...s, goals: s.goals.map((g) => (g.id === cur.id ? { ...g, spentMs: (g.spentMs ?? 0) + Math.max(0, t - s.focusStartedAt!) } : g)) }
      : s;
  const next = change(settled);
  return { ...next, focusStartedAt: activeGoalOf(next) ? t : null };
}

export default function App() {
  const { message, notification } = AntApp.useApp();
  const [userId, setUserId] = useState(loadCurrentUserId);
  const [users, setUsers] = useState<User[]>(loadUsers);
  const [settings, setSettings] = useState<Settings>(() => loadSettings(userId));
  const [sessions, setSessions] = useState<Session[]>(() => loadSessions(userId));
  const [now, setNow] = useState(Date.now());
  const [view, setView] = useState<'main' | 'history'>('main');
  const [justFinishedId, setJustFinishedId] = useState<string | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const perm = useNotifyPermission();

  // Сохраняем всё в localStorage при каждом изменении.
  useEffect(() => saveSessions(userId, sessions), [userId, sessions]);
  useEffect(() => saveSettings(userId, settings), [userId, settings]);
  useEffect(() => saveCurrentUserId(userId), [userId]);
  useEffect(() => saveUsers(users), [users]);

  const active = sessions.find((s) => s.status === 'active');
  const activeGoal = activeGoalOf(active);
  const pending = pendingNudgeOf(active);
  const user = users.find((u) => u.id === userId);

  const updateActive = useCallback((fn: (s: Session) => Session) => {
    setSessions((prev) => prev.map((s) => (s.status === 'active' ? fn(s) : s)));
  }, []);

  // Часы: раз в секунду. В фоновой вкладке браузер может тикать реже,
  // поэтому время вопроса сравниваем с сохранённой отметкой, а не считаем тики.
  useEffect(() => {
    try {
      const w = new Worker(new URL('./tickWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = () => setNow(Date.now());
      return () => w.terminate();
    } catch {
      const t = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(t);
    }
  }, []);

  // Пора тыкать?
  const firedFor = useRef<number | null>(null);
  useEffect(() => {
    // Нет задачи в работе (задачи закончились) — не тыкаем.
    if (!active || !activeGoal || !active.nextNudgeAt) return;
    if (now < active.nextNudgeAt || firedFor.current === active.nextNudgeAt) return;
    firedFor.current = active.nextNudgeAt;
    const { message: text, kind } = pickNudge(activeGoal.text);
    const ev = { at: Date.now(), goalId: activeGoal.id, message: text, kind };
    updateActive((s) => ({ ...s, events: [...s.events, ev], nextNudgeAt: Date.now() + nextDelayMs(settings) }));
    // В окне вопрос появляется в главной плитке; системное уведомление — для тех, кто в другой программе.
    showSystemNudge(ev, `В работе ${minutesText(Date.now() - active.startedAt)}`);
  }, [now, active, activeGoal, settings, updateActive]);

  // Мигающий заголовок окна, пока вопрос без ответа.
  useEffect(() => {
    if (!pending || !activeGoal) {
      document.title = 'Делаешь?';
      return;
    }
    let flip = false;
    const t = setInterval(() => {
      flip = !flip;
      document.title = flip ? `● Делаешь «${activeGoal.text}»?` : 'Делаешь?';
    }, 1500);
    return () => {
      clearInterval(t);
      document.title = 'Делаешь?';
    };
  }, [pending, activeGoal]);

  const clearNudgeUi = useCallback(() => {
    closeSystemNudges();
    notification.destroy('nudge');
  }, [notification]);

  // Ответ на тыкалку или «Сделал»: из главной плитки, с клавиатуры или из системного уведомления.
  const answer = useCallback(
    (a: Answer) => {
      const s = sessions.find((x) => x.status === 'active');
      const goal = activeGoalOf(s);
      if (!s || !goal) return;
      const t = Date.now();
      const markAnswer = (x: Session): Session => {
        const events = [...x.events];
        const last = events[events.length - 1];
        if (last && !last.answer && last.goalId === goal.id) events[events.length - 1] = { ...last, answer: a };
        return { ...x, events };
      };
      if (a === 'done') {
        // Следующая — первая невыполненная сверху.
        const next = s.goals.find((g) => !g.doneAt && g.id !== goal.id);
        updateActive((x) =>
          transition(markAnswer(x), t, (y) => ({
            ...y,
            goals: y.goals.map((g) => (g.id === goal.id ? { ...g, doneAt: t } : g)),
            currentGoalId: next?.id ?? null,
          })),
        );
        // последняя задача: фокус переходит на список задач, там и вопрос о завершении
        if (next) message.success(`Готово. Дальше — «${next.text}».`);
      } else {
        updateActive(markAnswer);
        if (a === 'distracted') message.info(`Бывает. Назад к «${goal.text}».`);
      }
      clearNudgeUi();
    },
    [sessions, updateActive, message, clearNudgeUi],
  );

  // Ответы из системного уведомления приходят от Service Worker.
  const answerRef = useRef(answer);
  answerRef.current = answer;
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== 'nudge-answer') return;
      setView('main');
      if (e.data.answer) answerRef.current(e.data.answer as Answer);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);

  // Начать сессию или добавить задачу в список.
  const addGoal = async (text: string) => {
    const t = Date.now();
    const goal = { id: uid(), text: text.trim(), createdAt: t, spentMs: 0 };
    if (!active) {
      await askPermission();
      const session: Session = {
        id: uid(), userId, startedAt: t, nextNudgeAt: t + nextDelayMs(settings),
        status: 'active', goals: [goal], events: [], currentGoalId: goal.id, focusStartedAt: t,
      };
      setSessions((prev) => [...prev, session]);
      setJustFinishedId(null);
    } else if (!activeGoal) {
      // невыполненных задач не было — новая сразу становится текущей, вопросы запускаются заново
      updateActive((s) => transition(s, t, (x) => ({ ...x, goals: [...x.goals, goal], currentGoalId: goal.id, nextNudgeAt: t + nextDelayMs(settings) })));
    } else {
      updateActive((s) => ({ ...s, goals: [...s.goals, goal] }));
    }
  };

  /* ---------- Список задач: порядок, фокус, удаление ---------- */

  // Порядок меняет только пользователь. Текущая задача от перестановки не меняется.
  const moveGoal = (id: string, dir: -1 | 1) => {
    updateActive((s) => {
      const i = s.goals.findIndex((g) => g.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= s.goals.length) return s;
      const goals = [...s.goals];
      [goals[i], goals[j]] = [goals[j], goals[i]];
      return { ...s, goals, currentGoalId: activeGoalOf(s)?.id ?? null };
    });
  };

  // Клик по задаче: она в фокусе, прежняя — на паузе. Порядок не меняется.
  const focusGoal = (id: string) => {
    if (!active || id === activeGoal?.id) return;
    const target = active.goals.find((g) => g.id === id);
    if (!target || target.doneAt) return;
    updateActive((s) => transition(s, Date.now(), (x) => ({ ...x, currentGoalId: id })));
    clearNudgeUi();
    if (activeGoal) message.info(`«${activeGoal.text}» на паузе. Теперь — «${target.text}».`);
  };

  const removeGoal = (id: string) => {
    const wasCurrent = id === activeGoal?.id;
    updateActive((s) =>
      transition(s, Date.now(), (x) => {
        const goals = x.goals.filter((g) => g.id !== id || g.doneAt);
        const keep = wasCurrent ? goals.find((g) => !g.doneAt)?.id : activeGoalOf(x)?.id;
        return { ...x, goals, currentGoalId: keep ?? null };
      }),
    );
    if (wasCurrent) clearNudgeUi();
  };

  const finishSession = () => {
    if (!active) return;
    clearNudgeUi();
    const t = Date.now();
    updateActive((s) => ({ ...transition(s, t, (x) => ({ ...x, currentGoalId: null })), status: 'finished', endedAt: t, nextNudgeAt: null, focusStartedAt: null }));
    setJustFinishedId(active.id);
    setView('history');
  };

  // Вход и выход.
  const switchUser = (id: string) => {
    setUserId(id);
    setSessions(loadSessions(id));
    setSettings(loadSettings(id));
    setJustFinishedId(null);
    setView('main');
  };

  const onLogin = (u: User, isNew: boolean) => {
    if (isNew) {
      // первый вход: гостевые сессии переезжают в аккаунт
      const moved = loadSessions(GUEST).map((s) => ({ ...s, userId: u.id }));
      saveSessions(u.id, moved);
      saveSettings(u.id, loadSettings(GUEST));
      saveSessions(GUEST, []);
      setUsers((prev) => [...prev, u]);
    }
    switchUser(u.id);
    setLoginOpen(false);
    message.success(`Привет, ${u.name}`);
  };

  const finished = sessions.filter((s) => s.status === 'finished');

  let content;
  if (view === 'history') {
    content = <HistoryScreen sessions={finished} justFinishedId={justFinishedId} onNew={() => setView('main')} />;
  } else if (!active) {
    content = <NewGoalScreen settings={settings} onSettings={setSettings} onStart={addGoal} />;
  } else {
    content = (
      <SessionScreen
        session={active}
        goal={activeGoal}
        pending={pending}
        now={now}
        onAnswer={answer}
        onAddGoal={addGoal}
        onFocus={focusGoal}
        onMove={moveGoal}
        onRemove={removeGoal}
        onFinish={finishSession}
      />
    );
  }

  const notifyOn = perm === 'granted';

  return (
    <div className={`page ${view === 'main' && active ? 'fixed' : ''}`}>
      <main className="frame">
        <header className="board-head">
          <span className="brand-name">ДЕЛАЕШЬ?</span>
          <div className="head-right">
            <Button type="text" onClick={() => setView(view === 'history' ? 'main' : 'history')}>
              {view === 'history' ? (active ? '← К сессии' : '← Назад') : 'История'}
            </Button>
            <Popover content={<NotifySettings settings={settings} onSettings={setSettings} />} title="УВЕДОМЛЕНИЯ" trigger="click" placement="bottomRight">
              <Button type="text" icon={<BellOutlined />}>
                <span className={`dot ${notifyOn ? 'on' : ''}`} aria-hidden />
                <span className="hide-narrow">Уведомления</span>
              </Button>
            </Popover>
            {user ? (
              <Dropdown trigger={['click']} menu={{ items: [{ key: 'out', icon: <LogoutOutlined />, label: 'Выйти', onClick: () => { googleSignOut(); switchUser(GUEST); } }] }}>
                <button className="user">
                  <span className="user-ava">{user.name.slice(0, 1).toUpperCase()}</span>
                  <span className="user-name">{user.name}<em>{user.provider === 'google' ? 'Google' : `#${user.id.slice(0, 4)}`}</em></span>
                </button>
              </Dropdown>
            ) : (
              <button className="user" onClick={() => setLoginOpen(true)}>
                <span className="user-ava">?</span>
                <span className="user-name">Войти<em>#гость</em></span>
              </button>
            )}
          </div>
        </header>
        {content}
      </main>

      <LoginModal open={loginOpen} users={users} onCancel={() => setLoginOpen(false)} onLogin={onLogin} />
    </div>
  );
}
