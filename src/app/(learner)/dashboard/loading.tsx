/** Dashboard skeleton: mirrors the real layout so nothing jumps or shows fake values. */
export default function DashboardLoading() {
  return (
    <div className="site-container py-12" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading your dashboard…</span>
      <div className="skeleton mb-3 h-4 w-24" />
      <div className="skeleton mb-3 h-10 w-80 max-w-full" />
      <div className="skeleton mb-8 h-5 w-64 max-w-full" />
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="skeleton h-52" />
        <div className="skeleton h-52" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="skeleton h-96" />
        <div className="grid content-start gap-6">
          <div className="skeleton h-40" />
          <div className="skeleton h-40" />
        </div>
      </div>
    </div>
  );
}
