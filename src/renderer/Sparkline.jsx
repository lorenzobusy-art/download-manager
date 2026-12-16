export const SAMPLES = 60;

/** Velocità dell'ultimo minuto: il valore più recente è a destra. */
export default function Sparkline({ values, className }) {
  const max = Math.max(1, ...values);
  const step = 100 / (SAMPLES - 1);
  const start = SAMPLES - values.length;
  const points = values.map((value, index) => `${((start + index) * step).toFixed(2)},${(29 - (value / max) * 27).toFixed(2)}`);
  return (
    <svg className={className} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      {points.length > 1 && (
        <>
          <polygon points={`${start * step},30 ${points.join(' ')} 100,30`} fill="currentColor" opacity="0.14" />
          <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </>
      )}
    </svg>
  );
}
