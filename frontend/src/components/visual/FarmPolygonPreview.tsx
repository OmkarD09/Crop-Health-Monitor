import { motion } from 'framer-motion'
import type { Boundary } from '../../api'

/**
 * Renders a farm's real PostGIS polygon boundary over a subtle coordinate grid.
 * Unique per farm — zero clip-art!
 */
export default function FarmPolygonPreview({
  boundary,
  accent = 'emerald',
}: {
  boundary: Boundary
  accent?: 'emerald' | 'sky' | 'amber'
}) {
  const ring = boundary?.coordinates?.[0] || []
  const pts = ring.filter(p => Array.isArray(p) && p.length >= 2)
  const palette = {
    emerald: { stroke: '#34d399', fill: 'rgba(52, 211, 153, 0.2)', node: '#6ee7b7' },
    sky: { stroke: '#38bdf8', fill: 'rgba(56, 189, 248, 0.2)', node: '#7dd3fc' },
    amber: { stroke: '#fbbf24', fill: 'rgba(251, 191, 36, 0.2)', node: '#fde68a' },
  }[accent]

  if (pts.length < 3) {
    return (
      <div className="poly-preview-empty" aria-hidden="true">
        <span className="poly-grid-overlay" />
      </div>
    )
  }

  const lons = pts.map(p => p[0])
  const lats = pts.map(p => p[1])
  const minX = Math.min(...lons)
  const maxX = Math.max(...lons)
  const minY = Math.min(...lats)
  const maxY = Math.max(...lats)
  const spanX = Math.max(maxX - minX, 1e-6)
  const spanY = Math.max(maxY - minY, 1e-6)

  const W = 280
  const H = 132
  const pad = 22
  const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY)
  const cx = (W - spanX * scale) / 2
  const cy = (H - spanY * scale) / 2

  const projected = pts.map(([lon, lat]) => ({
    x: cx + (lon - minX) * scale,
    y: H - (cy + (lat - minY) * scale),
  }))

  const d =
    projected
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ') + ' Z'

  const centerLon = ((minX + maxX) / 2).toFixed(3)
  const centerLat = ((minY + maxY) / 2).toFixed(3)

  return (
    <div className="poly-preview" aria-hidden="true">
      <span className="poly-grid-overlay" />
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
        <motion.path
          d={d}
          fill={palette.fill}
          stroke={palette.stroke}
          strokeWidth={2.4}
          strokeLinejoin="round"
          initial={{ pathLength: 0.35, opacity: 0.8 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.65, ease: [0.23, 1, 0.32, 1] }}
        />
        {projected.slice(0, -1).map((p, idx) => (
          <circle key={idx} cx={p.x} cy={p.y} r={3} fill={palette.node} stroke="#0b0f14" strokeWidth={1.2} />
        ))}
      </svg>
      <span className="poly-coords mono">
        {centerLat}°N, {centerLon}°E
      </span>
    </div>
  )
}
