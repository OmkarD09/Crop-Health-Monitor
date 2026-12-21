import { useEffect, useState } from 'react'
import { ExternalLink, FileCheck2 } from 'lucide-react'
import {
  compareDeclaredArea,
  declaredAreaToM2,
  EMPTY_LAND_RECORD,
  formatMaharashtraArea,
  OFFICIAL_PORTALS,
  type LandAreaUnit,
  type LandRecordMeta,
} from '../landRecords'
import { useAtlas } from '../AtlasContext'

export default function LandRecordPanel({
  farmKey,
  drawnAreaM2,
  compact = false,
}: {
  farmKey: string
  drawnAreaM2: number
  compact?: boolean
}) {
  const { getLandRecord, saveLandRecord } = useAtlas()
  const [draft, setDraft] = useState<LandRecordMeta>(() => getLandRecord(farmKey) || EMPTY_LAND_RECORD)
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setDraft(getLandRecord(farmKey) || EMPTY_LAND_RECORD)
    setSavedNotice(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmKey])

  const declaredM2 = declaredAreaToM2(draft)
  const comparison =
    declaredM2 && drawnAreaM2 > 0 ? compareDeclaredArea(drawnAreaM2, declaredM2) : null
  const drawnFormatted = formatMaharashtraArea(drawnAreaM2)

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    saveLandRecord(farmKey, {
      ...draft,
      updatedAt: new Date().toISOString().slice(0, 10),
    })
    setSavedNotice(true)
    window.setTimeout(() => setSavedNotice(false), 3000)
  }

  return (
    <section
      className="draw-form-card"
      style={{ gap: compact ? 14 : 18 }}
      aria-labelledby={`lr-heading-${farmKey}`}
    >
      <div>
        <h2
          id={`lr-heading-${farmKey}`}
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: compact ? 20 : 24,
            margin: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <FileCheck2 size={20} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span>Land record reference (7/12 · 8A · Ferfar)</span>
        </h2>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
          Optional local reference saved in your browser. Mahabhulekh & Maha Bhunaksha use CAPTCHAs and have no open public polygon API — enter your Gat/Survey details and 7/12 area to verify against your mapped plot.
        </p>
      </div>

      <form className="atlas-form" onSubmit={handleSave}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))',
            gap: 12,
          }}
        >
          <label>
            <span>District</span>
            <input
              type="text"
              placeholder="e.g. Chhatrapati Sambhajinagar"
              value={draft.district}
              onChange={e => setDraft(d => ({ ...d, district: e.target.value }))}
            />
          </label>
          <label>
            <span>Taluka</span>
            <input
              type="text"
              placeholder="e.g. Paithan"
              value={draft.taluka}
              onChange={e => setDraft(d => ({ ...d, taluka: e.target.value }))}
            />
          </label>
          <label>
            <span>Village</span>
            <input
              type="text"
              placeholder="e.g. Dhangaon"
              value={draft.village}
              onChange={e => setDraft(d => ({ ...d, village: e.target.value }))}
            />
          </label>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
            gap: 12,
          }}
        >
          <label>
            <span>Gat / Survey No.</span>
            <input
              type="text"
              placeholder="e.g. 142/2A"
              value={draft.gatSurveyNo}
              onChange={e => setDraft(d => ({ ...d, gatSurveyNo: e.target.value }))}
            />
          </label>
          <label>
            <span>8A Khata No.</span>
            <input
              type="text"
              placeholder="e.g. 584"
              value={draft.khata8aNo}
              onChange={e => setDraft(d => ({ ...d, khata8aNo: e.target.value }))}
            />
          </label>
          <label>
            <span>Latest Ferfar No.</span>
            <input
              type="text"
              placeholder="e.g. 2914"
              value={draft.ferfarNo}
              onChange={e => setDraft(d => ({ ...d, ferfarNo: e.target.value }))}
            />
          </label>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
            gap: 12,
          }}
        >
          <label>
            <span>7/12 Area unit</span>
            <select
              value={draft.areaUnit}
              onChange={e => setDraft(d => ({ ...d, areaUnit: e.target.value as LandAreaUnit }))}
            >
              <option value="hectare_are">Hectare – R (Are)</option>
              <option value="guntha">Guntha</option>
              <option value="acre">Acres</option>
            </select>
          </label>

          <label>
            <span>
              {draft.areaUnit === 'hectare_are'
                ? 'Hectares'
                : draft.areaUnit === 'guntha'
                  ? 'Guntha'
                  : 'Acres'}
            </span>
            <input
              type="number"
              min="0"
              step={draft.areaUnit === 'hectare_are' ? '1' : '0.01'}
              placeholder={draft.areaUnit === 'hectare_are' ? '4' : '11.5'}
              value={draft.declaredPrimary}
              onChange={e => setDraft(d => ({ ...d, declaredPrimary: e.target.value }))}
            />
          </label>

          {draft.areaUnit === 'hectare_are' && (
            <label>
              <span>R / Are (0–99)</span>
              <input
                type="number"
                min="0"
                max="99"
                step="1"
                placeholder="66"
                value={draft.declaredAre}
                onChange={e => setDraft(d => ({ ...d, declaredAre: e.target.value }))}
              />
            </label>
          )}
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--paper)',
            border: '1px solid var(--line)',
            fontSize: 13,
            display: 'grid',
            gap: 6,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div>
            <strong>Mapped plot:</strong> {drawnFormatted.hectareAre} ({drawnFormatted.acres} ac / {drawnFormatted.guntha} guntha)
          </div>
          {declaredM2 !== null && (
            <div>
              <strong>Recorded 7/12:</strong> {formatMaharashtraArea(declaredM2).hectareAre} ({formatMaharashtraArea(declaredM2).acres} ac)
            </div>
          )}
          {comparison && (
            <div
              role="status"
              style={{
                fontWeight: 600,
                color:
                  comparison.status === 'match'
                    ? 'var(--moss)'
                    : comparison.status === 'warn'
                      ? 'var(--ochre-ink)'
                      : 'var(--vermilion)',
              }}
            >
              {comparison.message}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <button type="submit" className="btn-outline">
            Save land record reference
          </button>
          {savedNotice && (
            <span role="status" style={{ fontSize: 13, color: 'var(--moss)', fontWeight: 600 }}>
              Saved on this device.
            </span>
          )}
        </div>
      </form>

      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12, display: 'grid', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-soft)' }}>
          Official Maharashtra portals (manual lookup)
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {OFFICIAL_PORTALS.map(portal => (
            <a
              key={portal.url}
              href={portal.url}
              target="_blank"
              rel="noreferrer"
              className="btn-outline"
              style={{ fontSize: 12, minHeight: 36, padding: '6px 12px', textDecoration: 'none' }}
              title={portal.note}
            >
              {portal.label} <ExternalLink size={12} aria-hidden="true" />
            </a>
          ))}
        </div>
      </div>
    </section>
  )
}
