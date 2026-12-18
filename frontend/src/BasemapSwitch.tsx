import type { BasemapId } from './basemaps'

const OPTIONS: { id: BasemapId; label: string }[] = [
  { id: 'street', label: 'Street' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'hybrid', label: 'Satellite + Labels' },
]

export default function BasemapSwitch({
  basemap,
  onChange,
  ariaLabel,
}: {
  basemap: BasemapId
  onChange: (next: BasemapId) => void
  ariaLabel: string
}) {
  return (
    <div className="gmap-basemap-switch" role="group" aria-label={ariaLabel}>
      {OPTIONS.map(opt => (
        <button
          key={opt.id}
          type="button"
          className={basemap === opt.id ? 'active' : ''}
          aria-pressed={basemap === opt.id}
          onClick={() => onChange(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
