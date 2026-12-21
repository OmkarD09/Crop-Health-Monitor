import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { WeatherDay } from '../../api'

export default function WeatherChart({
  days,
  compact = false,
}: {
  days: WeatherDay[]
  compact?: boolean
}) {
  const data = days.slice(-8).map(d => ({
    label: d.date.slice(5),
    date: d.date,
    kind: d.kind,
    maxC: d.temp_max_c,
    minC: d.temp_min_c,
    rainMm: d.precip_mm ?? 0,
  }))

  if (!data.length) return null

  return (
    <div className="chart-card" role="figure" aria-label="Temperature and rainfall chart">
      <div className="chart-card-head">
        <strong>Temperature & rainfall</strong>
        <small>°C line · mm rain bars</small>
      </div>
      <div className={`chart-wrap ${compact ? 'chart-wrap-compact' : ''}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 6, right: 8, bottom: 2, left: -18 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
            />
            <YAxis
              yAxisId="temp"
              tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
              tickLine={false}
              axisLine={false}
              unit="°"
            />
            <YAxis
              yAxisId="rain"
              orientation="right"
              tick={{ fontSize: 11, fill: 'var(--sky)' }}
              tickLine={false}
              axisLine={false}
              unit="m"
              hide={compact}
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
                const v = typeof value === 'number' ? value : '—'
                if (name === 'rainMm') return [`${v} mm`, 'Rainfall']
                if (name === 'maxC') return [`${v} °C`, 'High']
                return [`${v} °C`, 'Low']
              }}
              labelFormatter={(_label, payload) => {
                const row = payload?.[0]?.payload as { date?: string; kind?: string } | undefined
                return row?.date ? `${row.date} (${row.kind})` : ''
              }}
            />
            <Bar
              yAxisId="rain"
              dataKey="rainMm"
              fill="var(--sky)"
              fillOpacity={0.75}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
            <Line
              yAxisId="temp"
              type="monotone"
              dataKey="maxC"
              stroke="var(--danger)"
              strokeWidth={2.2}
              dot={{ r: 3, fill: 'var(--danger)' }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
            <Line
              yAxisId="temp"
              type="monotone"
              dataKey="minC"
              stroke="var(--brand)"
              strokeWidth={2}
              strokeDasharray="4 3"
              dot={{ r: 2.5, fill: 'var(--brand)' }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
