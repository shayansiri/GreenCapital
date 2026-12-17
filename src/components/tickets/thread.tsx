import { FileText, ImageIcon, Info } from "lucide-react";
import { cn } from "@/lib/cn";
import { faDateTime, faNum } from "@/lib/format";

type Message = {
  id: string;
  body: string;
  kind: "message" | "system";
  createdAt: Date;
  authorId: string | null;
  authorName: string | null;
  authorRole: "user" | "admin" | null;
};
type FileRow = { id: string; messageId: string | null; fileName: string; mimeType: string; size: number };

function fileSize(bytes: number) {
  return bytes > 1024 * 1024 ? `${faNum(bytes / 1024 / 1024, 1)} مگابایت` : `${faNum(Math.ceil(bytes / 1024))} کیلوبایت`;
}

export function Thread({ messages, files, viewerId }: { messages: Message[]; files: FileRow[]; viewerId: string }) {
  return (
    <ol className="grid gap-4">
      {messages.map((m) => {
        const attached = files.filter((f) => f.messageId === m.id);
        if (m.kind === "system") {
          return (
            <li key={m.id} className="flex gap-3 rounded-xl border border-brand/30 bg-brand-soft/60 p-4">
              <Info className="mt-1 size-5 shrink-0 text-brand" aria-hidden />
              <div className="min-w-0">
                <div className="text-xs text-muted">
                  اقدام پشتیبانی · {m.authorName ?? "سیستم"} · {faDateTime(m.createdAt)}
                </div>
                <p className="mt-1 text-sm leading-7 whitespace-pre-line">{m.body}</p>
              </div>
            </li>
          );
        }
        const mine = m.authorId === viewerId;
        const staff = m.authorRole === "admin";
        return (
          <li key={m.id} className={cn("flex", mine ? "justify-start" : "justify-end")}>
            <div
              className={cn(
                "w-full max-w-[38rem] rounded-2xl border p-4",
                mine ? "rounded-ss-sm border-line bg-surface" : "rounded-se-sm border-transparent bg-surface-2",
              )}
            >
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="font-semibold text-ink">{mine ? "شما" : m.authorName}</span>
                {staff ? <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[0.65rem] font-semibold text-brand">پشتیبانی</span> : null}
                <span>{faDateTime(m.createdAt)}</span>
              </div>
              <p className="text-sm leading-7 whitespace-pre-line">{m.body}</p>
              {attached.length ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {attached.map((f) => (
                    <li key={f.id}>
                      <a
                        href={`/api/attachments/${f.id}`}
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs hover:border-brand"
                      >
                        {f.mimeType.startsWith("image/") ? <ImageIcon className="size-4 text-brand" aria-hidden /> : <FileText className="size-4 text-brand" aria-hidden />}
                        <span className="ltr max-w-[12rem] truncate">{f.fileName}</span>
                        <span className="text-muted">{fileSize(f.size)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
