import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { Analysis } from '../../api'

export default function SceneTrendChart({ analyses }: { analyses: Analysis[] }) {
  const usable = analyses
    .filter(a => a.state === 'ready' || a.state === 'partial')
    .map(a => {
      const obsDate =
        (a.comparison_summary?.latest_date as string | undefined)?.slice(0, 10) ||
        a.sources?.find(s => s.observed_at)?.observed_at?.slice(0, 10) ||
        a.end_date
      return {
        id: a.id,
        date: obsDate,
        label: obsDate.slice(5),
        coveragePct: Math.round(a.coverage_fraction * 100),
        medianNdvi:
          a.ndvi_stats?.median != null ? Number(a.ndvi_stats.median.toFixed(3)) : null,
      }
    })
    .sort((a, b) => a.date.localeCompare(b.date))

  if (usable.length < 2) return null

  return (
    <div className="chart-card" role="figure" aria-label="Satellite history trend chart">
      <div className="chart-card-head">
        <strong>Observation history</strong>
        <small>Clear field coverage % and median greenness across saved dates</small>
      </div>
      <div className="chart-wrap">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={usable} margin={{ top: 8, right: 10, bottom: 2, left: -12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
            />
            <YAxis
              yAxisId="cov"
              domain={[0, 100]}
              tick={{ fontSize: 11, fill: 'var(--sky)' }}
              tickLine={false}
              axisLine={false}
              unit="%"
            />
            <YAxis
              yAxisId="ndvi"
              orientation="right"
              domain={[-0.2, 1]}
              tick={{ fontSize: 11, fill: 'var(--brand)' }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 10,
                fontSize: 12,
                color: 'var(--ink-primary)',
              }}
              labelStyle={{ color: 'var(--ink-primary)', fontWeight: 600 }}
              formatter={(value: unknown, name: unknown) => {
                if (name === 'coveragePct') return [`${value}%`, 'Clear coverage']
                return [value === null ? '—' : String(value), 'Median NDVI']
              }}
              labelFormatter={(_l, payload) =>
                (payload?.[0]?.payload as { date?: string } | undefined)?.date || ''
              }
            />
            <Area
              yAxisId="cov"
              type="monotone"
              dataKey="coveragePct"
              fill="var(--sky-soft)"
              stroke="var(--sky)"
              strokeWidth={1.8}
            />
            <Line
              yAxisId="ndvi"
              type="monotone"
              dataKey="medianNdvi"
              stroke="var(--brand)"
              strokeWidth={2.4}
              dot={{ r: 4, fill: 'var(--brand)' }}
              activeDot={{ r: 6 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
