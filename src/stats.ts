// Расчёты по сессиям и задачам. Ничего из этого не хранится — всё считается из Session.
import type { Goal, NudgeEvent, Session } from './storage';

// Текущая задача: явно выбранная (currentGoalId), иначе первая невыполненная сверху.
export function activeGoalOf(s?: Session): Goal | undefined {
  if (!s) return undefined;
  const chosen = s.currentGoalId ? s.goals.find((g) => g.id === s.currentGoalId && !g.doneAt) : undefined;
  return chosen ?? s.goals.find((g) => !g.doneAt);
}

// Открытый вопрос — последний, без ответа и про текущую задачу.
export function pendingNudgeOf(s?: Session): NudgeEvent | undefined {
  const last = s?.events[s.events.length - 1];
  return last && !last.answer && last.goalId === activeGoalOf(s)?.id ? last : undefined;
}

// Время задачи: закрытые отрезки + открытый, если задача сейчас в фокусе.
export function goalTimeMs(s: Session, g: Goal, now = Date.now()) {
  const open = s.status === 'active' && s.focusStartedAt && activeGoalOf(s)?.id === g.id ? now - s.focusStartedAt : 0;
  return (g.spentMs ?? 0) + Math.max(0, open);
}

// «В работе» сессии — сумма времени всех задач.
// У сессий, сохранённых до учёта времени по задачам, — длительность от начала до конца.
export function sessionWorkMs(s: Session, now = Date.now()) {
  const tracked = s.goals.some((g) => g.spentMs !== undefined) || s.focusStartedAt !== undefined;
  if (!tracked) return (s.endedAt ?? now) - s.startedAt;
  return s.goals.reduce((n, g) => n + goalTimeMs(s, g, now), 0);
}

// Фокус задачи — доля ответов «Делаю» среди «Делаю» и «Отвлёкся» по этой задаче. null — ответов нет.
export function goalAnswers(s: Session, goalId: string) {
  const ev = s.events.filter((e) => e.goalId === goalId);
  return {
    doing: ev.filter((e) => e.answer === 'doing').length,
    distracted: ev.filter((e) => e.answer === 'distracted').length,
  };
}

export function goalFocus(s: Session, goalId: string): number | null {
  const { doing, distracted } = goalAnswers(s, goalId);
  return doing + distracted === 0 ? null : Math.round((doing / (doing + distracted)) * 100);
}

// Фокус сессии — среднее фокуса её задач (только задач, у которых были ответы).
export function sessionFocus(s: Session): number | null {
  const list = s.goals.map((g) => goalFocus(s, g.id)).filter((x): x is number => x !== null);
  return list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null;
}

// Фокус за всё время — среднее по всем задачам всех сессий.
export function overallFocus(list: Session[]): number | null {
  const all = list.flatMap((s) => s.goals.map((g) => goalFocus(s, g.id))).filter((x): x is number => x !== null);
  return all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null;
}

export const distractions = (s: Session) => s.events.filter((e) => e.answer === 'distracted').length;

// Задача на паузе: не сделана, не в фокусе, но время на неё уже шло.
export const isPaused = (s: Session, g: Goal) => !g.doneAt && activeGoalOf(s)?.id !== g.id && (g.spentMs ?? 0) > 0;
