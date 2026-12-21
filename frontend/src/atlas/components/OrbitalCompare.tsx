import { useCallback, useRef, useState } from 'react'
import { MoveHorizontal } from 'lucide-react'
import fieldNadir from '../../assets/field-nadir.jpg'
import type { DemoFarm, Lang } from '../../data/demoFarms'
import { SITE_COPY } from '../../data/demoFarms'

type Lens = 'stress' | 'radar'

export default function OrbitalCompare({ farm, lang }: { farm: DemoFarm; lang: Lang }) {
  const copy = SITE_COPY[lang]
  const [divider, setDivider] = useState(52)
  const [lens, setLens] = useState<Lens>('stress')
  const zones = farm.zones
  const [selectedId, setSelectedId] = useState(zones[0]?.id ?? '')
  const stageRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)

  const selected = zones.find(z => z.id === selectedId) || zones[0]
  if (!selected) return null

  const updateFromClientX = useCallback((clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const pct = ((clientX - rect.left) / rect.width) * 100
    setDivider(Math.max(4, Math.min(96, pct)))
  }, [])

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    updateFromClientX(e.clientX)
  }

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!draggingRef.current) return
    updateFromClientX(e.clientX)
  }

  function onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    draggingRef.current = false
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setDivider(v => Math.max(4, v - 5))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      setDivider(v => Math.min(96, v + 5))
    } else if (e.key === 'Home') {
      e.preventDefault()
      setDivider(4)
    } else if (e.key === 'End') {
      e.preventDefault()
      setDivider(96)
    }
  }

  const rightLabel = lens === 'stress' ? copy.compareModes.stress : copy.compareModes.radar

  return (
    <div className="compare-grid">
      <div>
        <div className="compare-controls" role="group" aria-label="Comparison layer">
          <button
            type="button"
            className="lens-btn"
            aria-pressed={lens === 'stress'}
            onClick={() => setLens('stress')}
          >
            {copy.compareModes.stress}
          </button>
          <button
            type="button"
            className="lens-btn"
            aria-pressed={lens === 'radar'}
            onClick={() => setLens('radar')}
          >
            {copy.compareModes.radar}
          </button>
        </div>

        <div className="compare-stage" ref={stageRef}>
          {/* Base comparison lens (right side visible across whole stage) */}
          <div className={`compare-layer ${lens === 'stress' ? 'layer-stress' : 'layer-radar'}`}>
            <img
              src={fieldNadir}
              alt="Top-down agricultural field with stressed patch highlighted in the eastern corner"
              width={1280}
              height={720}
            />
            <span
              className={lens === 'stress' ? 'layer-stress-tint' : 'layer-radar-tint'}
              aria-hidden="true"
            />
          </div>

          {/* Clipped natural colour image (left side) */}
          <div
            className="compare-clip"
            style={{ clipPath: `inset(0 ${100 - divider}% 0 0)` }}
          >
            <div className="compare-layer">
              <img
                src={fieldNadir}
                alt=""
                aria-hidden="true"
                width={1280}
                height={720}
              />
            </div>
          </div>

          <span className="compare-label compare-label-left">{copy.compareModes.visible}</span>
          <span className="compare-label compare-label-right">{rightLabel}</span>

          {farm.zones.map(z => (
            <button
              key={z.id}
              type="button"
              className={`field-pin pin-${z.severity}`}
              style={{ left: `${z.xPct}%`, top: `${z.yPct}%` }}
              aria-pressed={selected.id === z.id}
              aria-label={`Zone ${z.number}: ${z.label[lang]}`}
              onClick={() => setSelectedId(z.id)}
            >
              {z.number}
            </button>
          ))}

          <button
            type="button"
            role="slider"
            className="compare-handle"
            style={{ left: `${divider}%` }}
            aria-label="Drag to compare natural colour and overlay layer"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(divider)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onKeyDown={onKeyDown}
          >
            <span className="compare-knob" aria-hidden="true">
              <MoveHorizontal size={18} />
            </span>
          </button>
        </div>
      </div>

      <aside className="compare-sidebar" aria-live="polite">
        <span className={`reading-kicker tone-${selected.severity}`}>
          Patch #{selected.number} — {selected.label[lang]}
        </span>
        <h3>{selected.acres} acres to inspect first</h3>
        <p>{selected.action[lang]}</p>

        <dl className="compare-metrics">
          <div>
            <dt>Greenness shift</dt>
            <dd>{selected.deltaNdvi > 0 ? `+${selected.deltaNdvi}` : selected.deltaNdvi}</dd>
          </div>
          <div>
            <dt>Image clarity</dt>
            <dd>{farm.clearPct}%</dd>
          </div>
        </dl>

        <p style={{ fontSize: 13 }}>{selected.evidence[lang]}</p>

        <div className="pin-list" role="group" aria-label="Select inspection zone">
          {farm.zones.map(z => (
            <button
              key={z.id}
              type="button"
              className="pin-row"
              aria-pressed={selected.id === z.id}
              onClick={() => setSelectedId(z.id)}
            >
              <span>
                <strong>#{z.number}</strong> {z.label[lang]}
              </span>
              <span className="mono">{z.acres} ac</span>
            </button>
          ))}
        </div>
      </aside>
    </div>
  )
}
