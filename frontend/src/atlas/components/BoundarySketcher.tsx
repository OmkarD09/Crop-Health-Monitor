import { useState } from 'react'
import { RotateCcw, Undo2 } from 'lucide-react'

type Point = [number, number]

// Fixed synthetic map extent (~500m x 312m) for live acreage calculation demo
const WIDTH_M = 500
const HEIGHT_M = 312.5

function computeAreaM2(pts: Point[]): number {
  if (pts.length < 3) return 0
  let sum = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    const mx1 = (x1 / 100) * WIDTH_M
    const my1 = (y1 / 100) * HEIGHT_M
    const mx2 = (x2 / 100) * WIDTH_M
    const my2 = (y2 / 100) * HEIGHT_M
    sum += mx1 * my2 - mx2 * my1
  }
  return Math.abs(sum) / 2
}

const DEFAULT_POINTS: Point[] = [
  [22, 22],
  [76, 20],
  [82, 72],
  [28, 78],
]

export default function BoundarySketcher() {
  const [points, setPoints] = useState<Point[]>(DEFAULT_POINTS)

  const areaM2 = computeAreaM2(points)
  const acres = areaM2 / 4046.8564224
  const hectares = areaM2 / 10000

  function handleCanvasClick(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10
    setPoints(prev => [...prev, [Math.max(2, Math.min(98, x)), Math.max(2, Math.min(98, y))]])
  }

  const polygonPoints = points.map(([x, y]) => `${x * 8},${y * 5}`).join(' ')

  return (
    <div className="sketcher-grid">
      <div>
        <svg
          className="sketcher-canvas"
          viewBox="0 0 800 500"
          role="img"
          aria-label="Interactive field boundary sketch canvas. Click to add corners."
          onClick={handleCanvasClick}
        >
          {/* Subtle survey crosshairs */}
          {[160, 320, 480, 640].map(x => (
            <line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={500} stroke="rgba(242,239,231,0.08)" />
          ))}
          {[125, 250, 375].map(y => (
            <line key={`hy-${y}`} x1={0} y1={y} x2={800} y2={y} stroke="rgba(242,239,231,0.08)" />
          ))}

          {points.length >= 3 && (
            <polygon
              points={polygonPoints}
              fill="rgba(40, 86, 54, 0.42)"
              stroke="#d9e5d6"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          )}
          {points.length === 2 && (
            <polyline
              points={polygonPoints}
              fill="none"
              stroke="#d9e5d6"
              strokeWidth="2.5"
            />
          )}
          {points.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x * 8} cy={y * 5} r="11" fill="#b93d22" stroke="#f5f2eb" strokeWidth="2.5" />
              <text
                x={x * 8}
                y={y * 5 + 4}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="#ffffff"
              >
                {i + 1}
              </text>
            </g>
          ))}
        </svg>
        <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 10 }}>
          Click anywhere on the survey grid to place a new corner. Area updates immediately using planar Shoelace math.
        </p>
      </div>

      <div className="sketcher-stats">
        <div>
          <span style={{ fontSize: 13, color: 'var(--ink-soft)' }}>Calculated demo area</span>
          <div className="sketcher-area-num">{acres.toFixed(2)} acres</div>
          <div className="mono" style={{ fontSize: 14, color: 'var(--ink-muted)', marginTop: 4 }}>
            {hectares.toFixed(2)} hectares ({points.length} corners)
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className="btn-outline"
            disabled={points.length === 0}
            onClick={() => setPoints(prev => prev.slice(0, -1))}
          >
            <Undo2 size={16} aria-hidden="true" /> Undo corner
          </button>
          <button
            type="button"
            className="btn-outline"
            onClick={() => setPoints([])}
          >
            Clear
          </button>
          <button
            type="button"
            className="btn-outline"
            onClick={() => setPoints(DEFAULT_POINTS)}
          >
            <RotateCcw size={16} aria-hidden="true" /> Reset sample
          </button>
        </div>

        <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: 0 }}>
          In the connected backend, saving stores this polygon in PostGIS with version history and automatic UTM geodesic area checks.
        </p>
      </div>
    </div>
  )
}
