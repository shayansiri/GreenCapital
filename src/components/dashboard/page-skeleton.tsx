export function PageSkeleton() {
  const bar = "animate-pulse rounded-lg bg-ink/[0.08]";
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">در حال بارگذاری…</span>
      <div aria-hidden className="mb-7 grid gap-3">
        <div className={`${bar} h-8 w-56 rounded-xl`} />
        <div className={`${bar} h-4 w-96 max-w-full`} />
      </div>
      <div aria-hidden className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card grid gap-3 p-5">
            <div className={`${bar} h-3 w-20`} />
            <div className={`${bar} h-7 w-28`} />
          </div>
        ))}
      </div>
      <div aria-hidden className="card mt-6 grid gap-4 p-5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${bar} h-4`} style={{ width: `${90 - i * 14}%` }} />
        ))}
      </div>
    </div>
  );
}
