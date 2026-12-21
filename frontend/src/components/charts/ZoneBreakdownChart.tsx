import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { Lang, ZoneClass } from '../../api'
import { ZONE_CLASS_NAMES, ZONE_SYMBOLS } from '../../i18n'

const ZONE_BAR_COLORS: Record<ZoneClass, string> = {
  check_first: '#fb7185',
  moderate_decline: '#f59e0b',
  watch: '#eab308',
  stable: '#34d399',
  insufficient_data: '#64748b',
  possible_water: '#38bdf8',
}

export default function ZoneBreakdownChart({
  totalsM2,
  lang,
}: {
  totalsM2: Record<string, number>
  lang: Lang
}) {
  const order: ZoneClass[] = [
    'check_first',
    'moderate_decline',
    'watch',
    'stable',
    'insufficient_data',
  ]
  const data = order
    .map(cls => {
      const m2 = totalsM2[cls] ?? 0
      return {
        zoneClass: cls,
        label: `${ZONE_SYMBOLS[cls]} ${ZONE_CLASS_NAMES[lang][cls]}`,
        acres: Number((m2 / 4046.8564224).toFixed(3)),
        color: ZONE_BAR_COLORS[cls],
      }
    })
    .filter(item => item.acres > 0)

  if (!data.length) return null

  return (
    <div className="chart-card" role="figure" aria-label="Reconciled field area breakdown by zone">
      <div className="chart-card-head">
        <strong>Area breakdown (acres)</strong>
        <small>Non-overlapping priority classes</small>
      </div>
      <div className="chart-wrap chart-wrap-compact">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 18, bottom: 4, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              unit=" ac"
            />
            <YAxis
              type="category"
              dataKey="label"
              width={138}
              tick={{ fontSize: 12, fill: 'var(--ink-primary)', fontWeight: 500 }}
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
              formatter={(value: unknown) => [`${value} acres`, 'Area']}
            />
            <Bar dataKey="acres" radius={[0, 6, 6, 0]} maxBarSize={24}>
              {data.map(entry => (
                <Cell key={entry.zoneClass} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
