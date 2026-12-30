// Petites fonctions de calendrier (dates au format AAAA-MM-JJ, sans fuseau horaire).

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};

export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** Mon fuseau horaire, en minutes à l'est de l'heure universelle (Paris l'hiver : 60, Montréal : -300). */
// `|| 0` : au Sénégal, au Mali… (heure universelle), « -0 » partait comme un nombre à virgule, refusé par les règles (30/12/2026).
export const myTz = () => -new Date().getTimezoneOffset() || 0;
/** La date (AAAA-MM-JJ) d'un instant, vue dans un fuseau donné. */
export const isoAtTz = (t: number, tz: number) => new Date(t + tz * 60000).toISOString().slice(0, 10);

/** Nombre de jours entre deux dates (b - a). */
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

export const isISODate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
