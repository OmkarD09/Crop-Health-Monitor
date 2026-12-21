import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { HyperspectralLabResult } from '../../api'

export default function SpectralProfileChart({
  profile,
}: {
  profile: HyperspectralLabResult['spectral_profile']
}) {
  if (!profile.length) return null
  const data = profile.map(item => ({
    x: item.wavelength_nm ? `${Math.round(item.wavelength_nm)} nm` : `B${item.band}`,
    reflectance: Number(item.mean_reflectance.toFixed(4)),
    band: item.band,
  }))

  return (
    <div className="chart-card" role="figure" aria-label="Spectral reflectance curve">
      <div className="chart-card-head">
        <strong>Mean spectral reflectance curve</strong>
        <small>Across {profile.length} uploaded bands</small>
      </div>
      <div className="chart-wrap chart-wrap-compact">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 2, left: -12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="x"
              tick={{ fontSize: 10, fill: 'var(--ink-muted)' }}
              interval="preserveStartEnd"
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
            />
            <YAxis
              tick={{ fontSize: 11, fill: 'var(--ink-muted)' }}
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
            />
            <Area
              type="monotone"
              dataKey="reflectance"
              stroke="var(--brand)"
              fill="var(--brand-soft)"
              strokeWidth={2}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
