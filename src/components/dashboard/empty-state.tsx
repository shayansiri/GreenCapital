import { Float } from "@/components/ui/art";

export function EmptyState({
  icon,
  art,
  title,
  body,
  action,
}: {
  icon?: React.ReactNode;
  art?: React.ReactNode;
  title: string;
  body?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
      {art ? (
        <Float className="mb-1 w-28" blend="theme">
          {art}
        </Float>
      ) : icon ? (
        <span className="gem flex size-12 items-center justify-center rounded-2xl">{icon}</span>
      ) : null}
      <h3 className="font-display text-lg">{title}</h3>
      {body ? <p className="max-w-md text-sm leading-7 text-ink-2">{body}</p> : null}
      {action}
    </div>
  );
}
