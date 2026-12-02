// Skeleton loading layout: shown while the first data fetch is in flight.
// Mirrors the real page shape (hero band, KPI row, two chart panels) so the
// swap to content feels calm instead of jumpy.

export function SkeletonPage({ label }: { label: string }) {
  return (
    <div className="space-y-4" role="status" aria-busy="true" aria-label={label}>
      <div className="page-hero rounded-card p-5">
        <div className="skel h-5 w-56 rounded" />
        <div className="skel mt-2 h-3.5 w-80 rounded" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skel h-20 rounded-card" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="panel p-4">
            <div className="skel h-4 w-32 rounded" />
            <div className="skel mt-3 h-48 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
