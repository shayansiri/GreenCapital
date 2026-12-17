export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <div className="eyebrow mb-2 inline-flex items-center gap-2 text-brand">
            <span aria-hidden className="h-px w-6 bg-brand/60" />
            {eyebrow}
          </div>
        ) : null}
        <h1 className="font-display text-2xl sm:text-[2rem] sm:leading-tight">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm leading-7 text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
