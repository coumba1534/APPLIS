// Rattrapage étalé (décidé le 11/12/2026) : les pages en retard et les parts des jours choisis
// sont réparties à parts égales sur 2 à 4 jours (au plus retard + 1 jours, jamais après la fin du khatm).
// Chaque jour a un objectif cumulé : si on lit moins un jour, le reste passe aux jours suivants du plan ;
// si on prend de l'avance, on finit plus tôt. La lecture reste toujours à la suite.
import { portion, type Plan } from './khatam';
import { sessionsFor, type Programme, type Session } from './programmes';

export interface SpreadPlan {
  mode: 'spread';
  /** Premier jour du rattrapage (AAAA-MM-JJ). */
  since: string;
  /** Nombre de jours du rattrapage (2 à 4). */
  days: number;
  /** Verset où reprenait la lecture au moment du choix. */
  from: number;
  /** Dernier jour du khatm couvert (sa part est comprise). */
  endDay: number;
}

export const MAX_SPREAD = 4;

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 86400000);

/** Le plan s'applique-t-il ce jour-là ? */
export function planActive(plan: SpreadPlan | null | undefined, date: string): plan is SpreadPlan {
  if (!plan || plan.mode !== 'spread') return false;
  const j = dayDiff(plan.since, date);
  return j >= 0 && j < plan.days;
}

export interface PlanStep { day: number; s: Session; cum: number }

/** Séances du plan (de `from` à la fin du jour `endDay`), avec le nombre de pages cumulé. */
export function planSteps(khatam: number | Plan, prog: Programme, plan: SpreadPlan): { steps: PlanStep[]; total: number } {
  const steps: PlanStep[] = [];
  let cum = 0;
  for (let d = 1; d <= plan.endDay; d++) {
    const [, b] = portion(khatam, d);
    if (b < plan.from) continue;
    for (const s of sessionsFor(prog, portion(khatam, d))) {
      if (s.b < plan.from) continue;
      cum += s.pages;
      steps.push({ day: d, s, cum });
    }
  }
  return { steps, total: cum };
}

/** Jour du plan (1 à days) où tombe chaque séance : la première journée dont l'objectif cumulé l'atteint. */
export function planDayOfStep(step: PlanStep, total: number, days: number) {
  for (let j = 1; j <= days; j++) if (step.cum <= (total * j) / days + 0.01) return j;
  return days;
}

/** Objectif du jour `date` : la dernière séance à lire ce jour-là (null si le plan ne s'applique pas). */
export function planGoal(khatam: number | Plan, prog: Programme, plan: SpreadPlan | null | undefined, date: string): PlanStep | null {
  if (!planActive(plan, date)) return null;
  const { steps, total } = planSteps(khatam, prog, plan);
  if (!steps.length) return null;
  const j = dayDiff(plan.since, date) + 1;
  return steps.find((st) => planDayOfStep(st, total, plan.days) >= j && st.cum >= (total * j) / plan.days - 0.01) ?? steps[steps.length - 1];
}
