import { activeTrackId, getTrack, currentDay, todayISO, UPTO_KEY } from '../store';
import type { State } from '../store';
import { programmeOf, sessionsFor } from './programmes';
import { planActive, planGoal } from './catchup';
import type { CatchPlan } from '../store';
import { portion } from './khatam';

/**
 * Ce qu'il reste à lire aujourd'hui (versets absolus), comme sur l'écran Aujourd'hui :
 * de là où la lecture reprend jusqu'à la fin de la part du jour (ou de l'objectif du rattrapage).
 * null s'il n'y a rien à lire aujourd'hui (pas de khatm, pause, pas commencé, part déjà lue).
 */
export function todayPart(s: State): { from: number; to: number } | null {
  const id = activeTrackId(s);
  if (!id) return null;
  const t = getTrack(s, id);
  const k = t?.khatam;
  if (!t || !k || k.finishedOn) return null;
  const N = k.days, day = currentDay(s, id);
  if (day < 1 || t.done.length >= N) return null;
  const over = day > N, cur = Math.min(day, N);
  const prog = programmeOf(s, id);
  const missed = Array.from({ length: over ? N : cur - 1 }, (_, i) => i + 1).filter((d) => !t.done.includes(d));
  const days = over ? missed : [...missed, cur];
  const queue: { day: number; index: number; a: number; b: number; ok: boolean }[] = [];
  for (const d of days) {
    const checked = new Set(t.sessions[d] ?? []);
    for (const x of sessionsFor(prog, portion(k, d))) queue.push({ day: d, index: x.index, a: x.a, b: x.b, ok: t.done.includes(d) || checked.has(x.index) });
  }
  const pointer = queue.findIndex((q) => !q.ok);
  if (pointer < 0) return null;
  const raw = t.catchPlan as CatchPlan | null;
  const plan = missed.length > 0 && raw && planActive(raw, todayISO()) ? raw : null;
  const goal = plan ? planGoal(k, prog, plan, todayISO()) : null;
  const gi = goal ? queue.findIndex((q) => q.day === goal.day && q.index === goal.s.index) : -1;
  const goalAt = gi >= 0 ? gi : queue.length - 1;
  if (pointer > goalAt) return null;
  const next = queue[pointer];
  const upTo = t.sessions[UPTO_KEY]?.[0] ?? null;
  const from = upTo !== null && upTo >= next.a && upTo < next.b ? upTo + 1 : next.a;
  return { from, to: queue[goalAt].b };
}
