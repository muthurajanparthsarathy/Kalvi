/** Tiny trend line for metric bands (teal = data). */
export function Sparkline({ values, width = 96, height = 28, color = '#1D5D52', label }: { values: number[]; width?: number; height?: number; color?: string; label?: string }) {
  if (values.length < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * width).toFixed(1)},${(height - 4 - ((v - min) / span) * (height - 8)).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} fill="none" stroke={color} strokeWidth="1.6" role="img" aria-label={label ?? 'Trend'}>
      <polyline points={pts} />
    </svg>
  );
}
