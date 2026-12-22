import { useEffect, useState } from 'react'
import { ExternalLink, FileCheck2 } from 'lucide-react'
import { api, type Farm, type LandRecordApi, type Lang } from '../../api'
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

const COPY: Record<
  Lang,
  {
    heading: string
    descLocal: string
    descLive: string
    district: string
    taluka: string
    village: string
    gatNo: string
    khataNo: string
    ferfarNo: string
    areaUnit: string
    unitHaR: string
    unitGuntha: string
    unitAcre: string
    hectares: string
    guntha: string
    acres: string
    are: string
    mappedPlot: string
    recorded712: string
    saveBtn: string
    saving: string
    savedLocal: string
    savedLive: string
    portalsLabel: string
  }
> = {
  en: {
    heading: 'Land record reference (7/12 · 8A · Ferfar)',
    descLocal:
      'Saved locally in your browser. Mahabhulekh & Maha Bhunaksha use CAPTCHAs and have no open public polygon API — enter your Gat/Survey details and 7/12 area to verify against your mapped plot.',
    descLive:
      'Synced to your PostgreSQL farm record. Mahabhulekh & Maha Bhunaksha use CAPTCHAs and have no open public polygon API — enter your Gat/Survey details and 7/12 area to verify against your mapped plot.',
    district: 'District',
    taluka: 'Taluka',
    village: 'Village',
    gatNo: 'Gat / Survey No.',
    khataNo: '8A Khata No.',
    ferfarNo: 'Latest Ferfar No.',
    areaUnit: '7/12 Area unit',
    unitHaR: 'Hectare – R (Are)',
    unitGuntha: 'Guntha',
    unitAcre: 'Acres',
    hectares: 'Hectares',
    guntha: 'Guntha',
    acres: 'Acres',
    are: 'R / Are (0–99)',
    mappedPlot: 'Mapped plot',
    recorded712: 'Recorded 7/12',
    saveBtn: 'Save land record reference',
    saving: 'Saving…',
    savedLocal: 'Saved on this device.',
    savedLive: 'Saved to your account.',
    portalsLabel: 'Official Maharashtra portals (manual lookup)',
  },
  mr: {
    heading: 'जमीन कागदपत्र संदर्भ (७/१२ · ८अ · फेरफार)',
    descLocal:
      'तुमच्या ब्राउझरमध्ये जतन. महाभूलेख व महाभू-नकाशावर CAPTCHA असल्यामुळे थेट API नाही — गट क्रमांक व ७/१२ क्षेत्र भरून नकाशावरील क्षेत्राशी जुळणी तपासा.',
    descLive:
      'तुमच्या खात्यात (PostgreSQL) जतन होते. महाभूलेख व महाभू-नकाशावर CAPTCHA असल्यामुळे थेट API नाही — गट क्रमांक व ७/१२ क्षेत्र भरून नकाशावरील क्षेत्राशी जुळणी तपासा.',
    district: 'जिल्हा',
    taluka: 'तालुका',
    village: 'गाव',
    gatNo: 'गट / सर्वे क्रमांक',
    khataNo: '८अ खाते क्रमांक',
    ferfarNo: 'शेवटचा फेरफार क्र.',
    areaUnit: '७/१२ एकक',
    unitHaR: 'हेक्टर – आर',
    unitGuntha: 'गुंठा',
    unitAcre: 'एकर',
    hectares: 'हेक्टर',
    guntha: 'गुंठा',
    acres: 'एकर',
    are: 'आर (०–९९)',
    mappedPlot: 'मोजलेले शेत',
    recorded712: 'नोंदवलेले ७/१२',
    saveBtn: 'जमीन संदर्भ जतन करा',
    saving: 'जतन होत आहे…',
    savedLocal: 'या डिव्हाइसवर जतन केले.',
    savedLive: 'तुमच्या खात्यात जतन केले.',
    portalsLabel: 'अधिकृत महाराष्ट्र पोर्टल (थेट पहा)',
  },
  hi: {
    heading: 'भूमि अभिलेख संदर्भ (7/12 · 8A · फेरफार)',
    descLocal:
      'आपके ब्राउज़र में सहेजा जाता है। महाभूलेख और महाभू-नक्शा पर CAPTCHA होने से खुला API नहीं है — गट नंबर व 7/12 रकबा भरकर नक्शे से मिलान करें।',
    descLive:
      'आपके खाते (PostgreSQL) में सिंक होता है। महाभूलेख और महाभू-नक्शा पर CAPTCHA होने से खुला API नहीं है — गट नंबर व 7/12 रकबा भरकर नक्शे से मिलान करें।',
    district: 'ज़िला',
    taluka: 'तालुका',
    village: 'गाँव',
    gatNo: 'गट / सर्वे नंबर',
    khataNo: '8A खाता नंबर',
    ferfarNo: 'नवीनतम फेरफार नं.',
    areaUnit: '7/12 इकाई',
    unitHaR: 'हेक्टेयर – आर',
    unitGuntha: 'गुंठा',
    unitAcre: 'एकड़',
    hectares: 'हेक्टेयर',
    guntha: 'गुंठा',
    acres: 'एकड़',
    are: 'आर (0–99)',
    mappedPlot: 'नक्शे का क्षेत्र',
    recorded712: 'दर्ज 7/12 क्षेत्र',
    saveBtn: 'भूमि संदर्भ सहेजें',
    saving: 'सहेज रहे हैं…',
    savedLocal: 'इस डिवाइस पर सहेजा गया।',
    savedLive: 'आपके खाते में सहेजा गया।',
    portalsLabel: 'आधिकारिक महाराष्ट्र पोर्टल (मैनुअल जाँच)',
  },
}

export default function LandRecordPanel({
  farmKey,
  drawnAreaM2,
  compact = false,
  remoteMode = false,
  initialRemoteRecord = null,
  onSavedRemote,
}: {
  farmKey: string
  drawnAreaM2: number
  compact?: boolean
  remoteMode?: boolean
  initialRemoteRecord?: LandRecordApi | null
  onSavedRemote?: (farm: Farm) => void
}) {
  const { lang, getLandRecord, saveLandRecord } = useAtlas()
  const t = COPY[lang]
  const [draft, setDraft] = useState<LandRecordMeta>(() =>
    remoteMode && initialRemoteRecord
      ? initialRemoteRecord
      : getLandRecord(farmKey) || EMPTY_LAND_RECORD
  )
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setDraft(
      remoteMode && initialRemoteRecord
        ? initialRemoteRecord
        : getLandRecord(farmKey) || EMPTY_LAND_RECORD
    )
    setSavedNotice('')
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmKey, remoteMode])

  const declaredM2 = declaredAreaToM2(draft)
  const comparison =
    declaredM2 && drawnAreaM2 > 0 ? compareDeclaredArea(drawnAreaM2, declaredM2, lang) : null
  const drawnFormatted = formatMaharashtraArea(drawnAreaM2)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSavedNotice('')
    const payload: LandRecordMeta = {
      ...draft,
      updatedAt: new Date().toISOString().slice(0, 10),
    }

    if (remoteMode) {
      setSaving(true)
      try {
        const updated = await api<Farm>(`/farms/${farmKey}/land-record`, 'PATCH', payload)
        onSavedRemote?.(updated)
        setSavedNotice(t.savedLive)
        window.setTimeout(() => setSavedNotice(''), 3200)
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setSaving(false)
      }
      return
    }

    saveLandRecord(farmKey, payload)
    setSavedNotice(t.savedLocal)
    window.setTimeout(() => setSavedNotice(''), 3200)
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
          <span>{t.heading}</span>
        </h2>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
          {remoteMode ? t.descLive : t.descLocal}
        </p>
      </div>

      <form className="atlas-form" onSubmit={e => void handleSave(e)}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))',
            gap: 12,
          }}
        >
          <label>
            <span>{t.district}</span>
            <input
              type="text"
              placeholder="e.g. Chhatrapati Sambhajinagar"
              value={draft.district}
              onChange={e => setDraft(d => ({ ...d, district: e.target.value }))}
            />
          </label>
          <label>
            <span>{t.taluka}</span>
            <input
              type="text"
              placeholder="e.g. Paithan"
              value={draft.taluka}
              onChange={e => setDraft(d => ({ ...d, taluka: e.target.value }))}
            />
          </label>
          <label>
            <span>{t.village}</span>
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
            <span>{t.gatNo}</span>
            <input
              type="text"
              placeholder="e.g. 142/2A"
              value={draft.gatSurveyNo}
              onChange={e => setDraft(d => ({ ...d, gatSurveyNo: e.target.value }))}
            />
          </label>
          <label>
            <span>{t.khataNo}</span>
            <input
              type="text"
              placeholder="e.g. 584"
              value={draft.khata8aNo}
              onChange={e => setDraft(d => ({ ...d, khata8aNo: e.target.value }))}
            />
          </label>
          <label>
            <span>{t.ferfarNo}</span>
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
            <span>{t.areaUnit}</span>
            <select
              value={draft.areaUnit}
              onChange={e => setDraft(d => ({ ...d, areaUnit: e.target.value as LandAreaUnit }))}
            >
              <option value="hectare_are">{t.unitHaR}</option>
              <option value="guntha">{t.unitGuntha}</option>
              <option value="acre">{t.unitAcre}</option>
            </select>
          </label>

          <label>
            <span>
              {draft.areaUnit === 'hectare_are'
                ? t.hectares
                : draft.areaUnit === 'guntha'
                  ? t.guntha
                  : t.acres}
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
              <span>{t.are}</span>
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
            <strong>{t.mappedPlot}:</strong> {drawnFormatted.hectareAre} ({drawnFormatted.acres} ac / {drawnFormatted.guntha} guntha)
          </div>
          {declaredM2 !== null && (
            <div>
              <strong>{t.recorded712}:</strong> {formatMaharashtraArea(declaredM2).hectareAre} ({formatMaharashtraArea(declaredM2).acres} ac)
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

        {error && (
          <p className="draw-error" role="alert">
            {error}
          </p>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <button type="submit" className="btn-outline" disabled={saving}>
            {saving ? t.saving : t.saveBtn}
          </button>
          {savedNotice && (
            <span role="status" style={{ fontSize: 13, color: 'var(--moss)', fontWeight: 600 }}>
              {savedNotice}
            </span>
          )}
        </div>
      </form>

      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12, display: 'grid', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-soft)' }}>
          {t.portalsLabel}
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
