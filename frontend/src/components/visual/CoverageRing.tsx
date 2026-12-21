/* Clean circular SVG coverage ring for Home bento card */
export default function CoverageRing({
  percent,
  size = 56,
}: {
  percent: number | null
  size?: number
}) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent))
  const stroke = 5
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const offset = c * (1 - clamped / 100)

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="coverage-ring"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--border-strong)"
        strokeWidth={stroke}
      />
      {percent !== null && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={clamped >= 70 ? 'var(--ok)' : clamped >= 35 ? 'var(--warn)' : 'var(--danger)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 520ms cubic-bezier(0.23, 1, 0.32, 1)' }}
        />
      )}
      <text
        x="50%"
        y="50%"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="12"
        fontWeight="700"
        fill="var(--ink-primary)"
        fontFamily="var(--font-mono)"
      >
        {percent === null ? '—' : `${clamped}%`}
      </text>
    </svg>
  )
}
