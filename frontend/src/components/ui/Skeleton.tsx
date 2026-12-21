export function SkeletonLine({
  width = '100%',
  height = 16,
  radius = 8,
}: {
  width?: string | number
  height?: number
  radius?: number
}) {
  return (
    <div
      className="skeleton-block"
      aria-hidden="true"
      style={{ width, height, borderRadius: radius }}
    />
  )
}

export function WorkspaceSkeleton({ label = 'Loading workspace…' }: { label?: string }) {
  return (
    <div className="skeleton-workspace" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <SkeletonLine width="38%" height={28} />
      <SkeletonLine width="56%" height={15} />
      <div className="skeleton-card">
        <SkeletonLine width="26%" height={24} radius={20} />
        <SkeletonLine width="72%" height={26} />
        <SkeletonLine width="92%" height={16} />
        <div className="skeleton-grid">
          <SkeletonLine height={76} radius={12} />
          <SkeletonLine height={76} radius={12} />
        </div>
      </div>
    </div>
  )
}
