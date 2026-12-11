// Cadre orné des pages 1 et 2 du mushaf (choix B, maquette validée le 11/12/2026) :
// bordure verte à motifs dorés et une rosace à chaque coin, dessinés pour l'appli dans les couleurs du bandeau des sourates.
// Le dessin est fait à la taille réelle de la page (motifs réguliers, jamais étirés).
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

const GOLD = '#D39A35';
const GREEN = '#1F5C52';
/** Marge entre le bord de la page et la bordure, épaisseur de la bordure. */
const EDGE = 6;
const BAND = 13;
/** Place à laisser au texte à l'intérieur du cadre (px). */
export const FRAME_INSET = EDGE + BAND + 12;

function Flower({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g>
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i * Math.PI) / 3;
        const px = x + Math.cos(a) * r * 0.9, py = y + Math.sin(a) * r * 0.9;
        return <ellipse key={i} cx={px} cy={py} rx={r * 0.62} ry={r * 0.38} transform={`rotate(${i * 60} ${px} ${py})`} fill={GOLD} />;
      })}
      <circle cx={x} cy={y} r={r * 0.55} fill={GREEN} stroke={GOLD} stroke-width="1" />
      <circle cx={x} cy={y} r={r * 0.25} fill={GOLD} />
    </g>
  );
}

/** Petit motif doré (vague et perle), répété le long de la bordure. */
function Motif({ x, y, rot }: { x: number; y: number; rot: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <path d="M-6 0 Q -3 -4 0 0 T 6 0" fill="none" stroke={GOLD} stroke-width="1.1" />
      <circle cx="0" cy="0" r="1.3" fill={GOLD} />
    </g>
  );
}

/** Positions régulières d'un motif sur une longueur, centrées, en laissant la place des rosaces. */
const steps = (len: number, from: number) => {
  const usable = len - 2 * from;
  const n = Math.max(1, Math.floor(usable / 14));
  const gap = usable / n;
  return Array.from({ length: n + 1 }, (_, i) => from + i * gap);
};

export function OrnateFrame() {
  const ref = useRef<SVGSVGElement>(null);
  const [[w, h], setSize] = useState<[number, number]>([0, 0]);
  useLayoutEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const measure = () => {
      const nw = Math.round(box.clientWidth), nh = Math.round(box.clientHeight);
      setSize((old) => (old[0] === nw && old[1] === nh ? old : [nw, nh]));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  const b = EDGE, t = BAND, m = b + t / 2;
  const ok = w > 60 && h > 60;
  return (
    <svg ref={ref} class="mframe" aria-hidden="true" width={w || 1} height={h || 1} viewBox={`0 0 ${w || 1} ${h || 1}`}>
      {ok && (
        <>
          <rect x={m} y={m} width={w - 2 * m} height={h - 2 * m} rx="3" fill="none" stroke={GREEN} stroke-width={t} />
          <rect x={b + t} y={b + t} width={w - 2 * (b + t)} height={h - 2 * (b + t)} fill="none" stroke={GOLD} stroke-width="1.3" />
          <rect x={b + 2.5} y={b + 2.5} width={w - 2 * b - 5} height={h - 2 * b - 5} rx="4" fill="none" stroke={GOLD} stroke-width="0.8" />
          <rect x={b + t + 4} y={b + t + 4} width={w - 2 * (b + t + 4)} height={h - 2 * (b + t + 4)} fill="none" stroke={GOLD} stroke-width="0.5" />
          {steps(w, 34).map((x, i) => <g key={`h${i}`}><Motif x={x} y={m} rot={0} /><Motif x={x} y={h - m} rot={180} /></g>)}
          {steps(h, 34).map((y, i) => <g key={`v${i}`}><Motif x={m} y={y} rot={90} /><Motif x={w - m} y={y} rot={-90} /></g>)}
          {[[m, m], [w - m, m], [m, h - m], [w - m, h - m]].map(([x, y], i) => (
            <g key={`c${i}`}>
              <circle cx={x} cy={y} r="12" fill={GREEN} stroke={GOLD} stroke-width="1.2" />
              <Flower x={x} y={y} r={6.5} />
            </g>
          ))}
        </>
      )}
    </svg>
  );
}
