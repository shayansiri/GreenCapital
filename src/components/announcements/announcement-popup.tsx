"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, X } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import type { PublicAnnouncement } from "@/lib/announcements";
import { cn } from "@/lib/cn";


const SEEN_KEY = "gc:seen-ann";
const SHOW_AFTER_MS = 700;

type Seen = Record<string, number>;

function readSeen(): Seen {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Seen) : {};
  } catch {
    return {};
  }
}

function markSeen(a: Pick<PublicAnnouncement, "id" | "version">) {
  try {
    const seen = readSeen();
    seen[a.id] = a.version;
    const ids = Object.keys(seen);
    for (const id of ids.slice(0, Math.max(0, ids.length - 60))) delete seen[id];
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
  }
}

export function AnnouncementPopup({ where }: { where: "site" | "app" }) {
  const [shown, setShown] = useState<PublicAnnouncement | null>(null);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    fetch(`/api/announcements?placement=${where}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ items: PublicAnnouncement[] }>) : { items: [] }))
      .then(({ items }) => {
        const seen = readSeen();
        const next = items.find((a) => (seen[a.id] ?? 0) < a.version);
        if (!live || !next) return;
        timer = setTimeout(() => {
          setShown(next);
          void fetch(`/api/announcements/view?id=${encodeURIComponent(next.id)}`, { method: "POST", keepalive: true }).catch(() => undefined);
        }, SHOW_AFTER_MS);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [where]);

  if (!shown) return null;
  return (
    <AnnouncementDialog
      a={shown}
      onClose={() => {
        markSeen(shown);
        setShown(null);
      }}
    />
  );
}

export function AnnouncementDialog({
  a,
  onClose,
  preview = false,
}: {
  a: Pick<PublicAnnouncement, "title" | "body" | "media" | "button">;
  onClose: () => void;
  preview?: boolean;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  const media = a.media && !mediaFailed ? a.media : null;
  const external = Boolean(a.button && /^https:\/\//i.test(a.button.url));

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    d?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="ann-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "m-auto w-full max-w-lg overflow-hidden rounded-3xl border border-line bg-surface p-0 text-ink shadow-card backdrop:bg-black/65 backdrop:backdrop-blur-[3px]",
        "max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none",
      )}
    >
      <div className="relative flex max-h-[94dvh] flex-col">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 left-3 z-10 flex size-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65"
          aria-label="بستن"
          title="بستن"
        >
          <X className="size-[18px]" aria-hidden />
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {media ? (
            media.kind === "video" ? (
              <video
                key={media.url}
                src={media.url}
                className="block max-h-[55dvh] w-full bg-black"
                controls
                autoPlay
                muted
                playsInline
                preload="metadata"
                onError={() => setMediaFailed(true)}
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- uploaded files of any size, served by our own route
              <img key={media.url} src={media.url} alt="" className="block max-h-[55dvh] w-full bg-surface-2 object-contain" onError={() => setMediaFailed(true)} />
            )
          ) : null}
          <div className={media ? "px-6 pt-5 pb-2" : "px-6 pt-12 pb-2"}>
            <h2 id="ann-title" className="font-display text-xl leading-8">
              {a.title}
            </h2>
            {a.body ? <p className="mt-2 text-sm leading-7 whitespace-pre-line text-ink-2">{a.body}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 px-6 pt-4 pb-6">
          <button type="button" className={buttonClass("ghost")} onClick={onClose} data-autofocus={a.button ? undefined : true}>
            {a.button ? "بعداً" : "متوجه شدم"}
          </button>
          {a.button ? (
            external ? (
              <a
                href={preview ? undefined : a.button.url}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("primary")}
                onClick={onClose}
                data-autofocus
              >
                {a.button.label}
                <ExternalLink className="size-4" aria-hidden />
              </a>
            ) : (
              <button
                type="button"
                className={buttonClass("primary")}
                data-autofocus
                onClick={() => {
                  const url = a.button!.url;
                  onClose();
                  if (!preview) router.push(url);
                }}
              >
                {a.button.label}
              </button>
            )
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
