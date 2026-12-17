import { Award, Download, Maximize2 } from "lucide-react";
import type { Certificate } from "@/server/db/schema";
import { CERTIFICATE_LABEL, certificateText } from "@/server/services/certificates";
import { buttonClass } from "@/components/ui/button";
import { CERT_DESIGN_VERSION } from "@/lib/certificate-design";

export function CertificateCard({ certificate, children }: { certificate: Certificate; children?: React.ReactNode }) {
  const src = `/api/certificates/${certificate.id}?v=${certificate.version}.${CERT_DESIGN_VERSION}`;
  const text = certificateText(certificate);
  return (
    <section className="card grid gap-4 border-brand/40 p-5" aria-labelledby="certificate-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="certificate-title" className="flex items-center gap-2 font-semibold">
          <Award className="size-4 text-brand" aria-hidden />
          {CERTIFICATE_LABEL[certificate.kind]}
        </h2>
        <span dir="ltr" className="font-mono text-xs text-muted">
          {text.number}
        </span>
      </div>
      <a href={src} target="_blank" rel="noopener" className="block overflow-hidden rounded-xl border border-line bg-surface-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn per trader, served by our own route */}
        <img src={src} alt={`${CERTIFICATE_LABEL[certificate.kind]} — ${text.name}`} width={1600} height={1131} loading="lazy" className="block h-auto w-full" />
      </a>
      <div className="flex flex-wrap items-center gap-2">
        <a href={`${src}&download=1`} download className={buttonClass("primary", "sm", "gap-1.5")}>
          <Download className="size-4" aria-hidden />
          دانلود گواهی
        </a>
        <a href={src} target="_blank" rel="noopener" className={buttonClass("secondary", "sm", "gap-1.5")}>
          <Maximize2 className="size-4" aria-hidden />
          نمایش در اندازه کامل
        </a>
        <span className="text-xs text-muted">
          به نام <b dir="ltr">{text.name}</b> · <span dir="ltr">{text.date}</span>
        </span>
      </div>
      {children}
    </section>
  );
}
