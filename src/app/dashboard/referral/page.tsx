import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Crown, Gift, Send, ShieldCheck, Trophy, Users } from "lucide-react";
import { db } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { siteOrigin } from "@/server/request";
import { myReferrals, periodLabel, type InvitationStatus } from "@/server/services/referrals";
import { PageHeader } from "@/components/dashboard/page-header";
import { CopyField } from "@/components/ui/copy-field";
import { Meter } from "@/components/ui/meter";
import { Badge } from "@/components/ui/badge";
import { faDate, faNum, sizeLabel } from "@/lib/format";
import { referralPath } from "@/lib/referral";
import { publicName } from "@/lib/tournament";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "دعوت دوستان" };

const STATUS: Record<InvitationStatus, { label: string; tone: "good" | "neutral" | "warn" | "bad" }> = {
  counted: { label: "خرید موفق ✓", tone: "good" },
  pending: { label: "هنوز خرید نکرده", tone: "neutral" },
  same_device: { label: "حساب نمی‌شود: دستگاه مشترک", tone: "warn" },
  voided: { label: "حساب نمی‌شود", tone: "bad" },
  banned: { label: "حساب نمی‌شود", tone: "bad" },
};

const PLACE = ["", "اول", "دوم", "سوم"];

export default async function ReferralPage() {
  const user = await requireUser();
  const [r, origin] = await Promise.all([myReferrals(db, user.id), siteOrigin()]);
  const link = `${origin}${referralPath(r.code)}`;
  const share = `با لینک من در گرین کپیتال ثبت‌نام کن؛ پراپ فرم تریدرهای فارسی‌زبان:\n${link}`;
  const threshold = r.thresholdSize ? sizeLabel(r.thresholdSize) : null;
  const given = r.thresholdReward;
  return (
    <>
      <PageHeader
        eyebrow="دعوت دوستان"
        title="دوستاتو دعوت کن، حساب رایگان بگیر"
        description={`هر دوستی که با لینک تو ثبت‌نام کند و چالش بخرد، یک دعوت موفق است.${threshold ? ` با ${faNum(r.threshold)} دعوت موفق، حساب ${threshold} مال توست` : ""}؛ و هر ماه سه نفری که بیشترین دعوت موفق را دارند، حساب‌های بزرگ‌تر می‌گیرند.`}
      />

      <div className="grid gap-5">
        <section className="card grid gap-4 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="gem flex size-10 items-center justify-center rounded-xl">
              <Send className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="font-semibold">لینک دعوت تو</h2>
              <p className="text-xs text-muted">
                کد دعوت: <span className="ltr font-mono">{r.code}</span>
              </p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
            <CopyField label="لینک را برای دوستانت بفرست" value={link} />
            <CopyField label="یا کدت را بده تا موقع ثبت‌نام وارد کنند" value={r.code} />
          </div>
          <div className="flex flex-wrap gap-2">
            <a className="inline-flex h-10 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-surface-2" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("با لینک من در گرین کپیتال ثبت‌نام کن")}`} target="_blank" rel="noreferrer">
              ارسال در تلگرام
            </a>
            <a className="inline-flex h-10 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-surface-2" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">
              ارسال در واتس‌اپ
            </a>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="card grid content-start gap-4 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="gem flex size-10 items-center justify-center rounded-xl">
                <Gift className="size-5" aria-hidden />
              </span>
              <h2 className="font-semibold">
                {faNum(r.threshold)} دعوت موفق = {threshold ? `حساب ${threshold}` : "جایزه"}
              </h2>
            </div>
            {given ? (
              <div className="grid gap-2">
                <Badge tone="good">جایزه‌ات صادر شد</Badge>
                <p className="text-sm leading-7 text-ink-2">
                  حساب چالش {sizeLabel(given.size)} در {faDate(given.reward.createdAt)} برایت ساخته شد.{" "}
                  {given.accountId ? (
                    <Link href="/dashboard" className="font-semibold text-brand hover:underline">
                      دیدن حساب
                    </Link>
                  ) : null}
                </p>
              </div>
            ) : (
              <Meter
                label="دعوت‌های موفق"
                valueText={`${faNum(Math.min(r.counted, r.threshold))} از ${faNum(r.threshold)}`}
                fraction={Math.min(1, r.counted / r.threshold)}
                caption={r.counted >= r.threshold ? "به‌زودی صادر می‌شود." : `${faNum(r.threshold - r.counted)} دعوت موفق دیگر تا حساب ${threshold ?? ""}`}
              />
            )}
            <p className="text-xs leading-6 text-muted">این جایزه برای هر نفر یک بار است؛ دعوت‌های بعدی در مسابقه‌ی ماهانه حساب می‌شوند.</p>
          </section>

          <section className="card grid content-start gap-4 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="gem-gold flex size-10 items-center justify-center rounded-xl">
                <Trophy className="size-5" aria-hidden />
              </span>
              <div>
                <h2 className="font-semibold">مسابقه‌ی دعوت {periodLabel(r.period)}</h2>
                <p className="flex items-center gap-1 text-xs text-muted">
                  <CalendarClock className="size-3.5" aria-hidden />
                  تا پایان {faDate(new Date(+r.periodEnd - 1))}
                </p>
              </div>
            </div>
            <ol className="grid gap-2">
              {r.prizeSizes.map((size, i) =>
                size ? (
                  <li key={i} className="flex items-center justify-between rounded-xl bg-surface-2/60 px-4 py-2.5 text-sm">
                    <span className="flex items-center gap-2 font-semibold">
                      <Crown className={cn("size-4", i === 0 ? "text-gold" : "text-muted")} aria-hidden />
                      نفر {PLACE[i + 1]}
                    </span>
                    <span className="num font-semibold">حساب {sizeLabel(size)}</span>
                  </li>
                ) : null,
              )}
            </ol>
            <p className="text-sm text-ink-2">
              {r.partner ? (
                "حساب تو به‌عنوان مجموعه همکار ثبت شده و در مسابقه‌ی ماهانه شرکت ندارد؛ دعوت‌هایت مثل قبل ثبت می‌شود."
              ) : r.myRank ? (
                <>
                  رتبه‌ی تو این ماه: <strong>{faNum(r.myRank.rank)}</strong> با {faNum(r.myRank.invites)} دعوت موفق
                </>
              ) : (
                "هنوز این ماه دعوت موفقی نداری؛ اولین دعوت، تو را وارد جدول می‌کند."
              )}
            </p>
          </section>
        </div>

        <section className="card overflow-x-auto">
          <div className="flex items-center gap-2 px-5 pt-5 font-semibold">
            <Users className="size-4 text-brand" aria-hidden />
            جدول {periodLabel(r.period)}
          </div>
          {r.ranking.length ? (
            <table className="data-table mt-2">
              <thead>
                <tr>
                  <th>رتبه</th>
                  <th>دعوت‌کننده</th>
                  <th>دعوت موفق</th>
                </tr>
              </thead>
              <tbody>
                {r.ranking.map((row) => (
                  <tr key={row.rank} className={row.me ? "bg-brand-soft/60" : undefined}>
                    <td className="num">{row.rank <= 3 ? <Crown className={cn("inline size-4", row.rank === 1 ? "text-gold" : "text-muted")} aria-label={`نفر ${PLACE[row.rank]}`} /> : faNum(row.rank)}</td>
                    <td>
                      {row.name}
                      {row.me ? <span className="ms-2 text-xs font-semibold text-brand">(تو)</span> : null}
                    </td>
                    <td className="num">{faNum(row.invites)}</td>
                  </tr>
                ))}
                {r.myRank && r.myRank.rank > 10 ? (
                  <tr className="bg-brand-soft/60">
                    <td className="num">{faNum(r.myRank.rank)}</td>
                    <td>
                      {r.myRank.publicName} <span className="ms-2 text-xs font-semibold text-brand">(تو)</span>
                    </td>
                    <td className="num">{faNum(r.myRank.invites)}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pt-3 pb-5 text-sm text-muted">این ماه هنوز کسی دعوت موفق نداشته؛ اولین نفر باش.</p>
          )}
          {r.lastWinners.length ? (
            <div className="border-t border-line px-5 py-4 text-sm">
              <div className="mb-2 font-semibold">برندگان {periodLabel(r.lastPeriod)}</div>
              <ul className="grid gap-1 text-ink-2">
                {r.lastWinners.map((w) => (
                  <li key={w.rank}>
                    نفر {PLACE[w.rank ?? 0]}: {w.name} ({faNum(w.invites)} دعوت) · حساب {sizeLabel(w.size)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="card overflow-x-auto">
          <div className="px-5 pt-5 font-semibold">دوستانی که دعوت کرده‌ای</div>
          {r.invitations.length ? (
            <table className="data-table mt-2">
              <thead>
                <tr>
                  <th>دوست</th>
                  <th>ثبت‌نام</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {r.invitations.map((i) => (
                  <tr key={i.userId}>
                    <td>{publicName(i.name)}</td>
                    <td className="text-xs whitespace-nowrap text-ink-2">{faDate(i.joinedAt)}</td>
                    <td>
                      <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Badge>
                      {i.status === "counted" && i.successAt ? <span className="ms-2 text-xs text-muted">{faDate(i.successAt)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pt-3 pb-5 text-sm text-muted">هنوز کسی با لینک تو ثبت‌نام نکرده است.</p>
          )}
        </section>

        <section className="card p-5 sm:p-6">
          <div className="mb-3 flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-4 text-brand" aria-hidden />
            قوانین دعوت دوستان
          </div>
          <ul className="grid list-disc gap-2 ps-5 text-sm leading-7 text-ink-2">
            <li>دعوت وقتی «موفق» است که دوستت با لینک تو ثبت‌نام کند و یک چالش را با پرداخت موفق بخرد. ثبت‌نام بدون خرید، ورودی تورنومنت و چالش‌های رایگان یا جایزه‌ای حساب نمی‌شوند.</li>
            <li>لینک تو تا ۳۰ روز روی دستگاه دوستت می‌ماند؛ اگر همان روز ثبت‌نام نکند، بعداً هم به نام تو ثبت می‌شود.</li>
            <li>دعوت خودت (حساب دوم) یا دوستی که از دستگاه تو وارد شده حساب نمی‌شود. خریدهای برگشت‌خورده و حساب‌های مسدودشده هم کنار گذاشته می‌شوند.</li>
            <li>دعوت هر ماه بر اساس تاریخ اولین خرید موفق دوستت (ماه شمسی، به وقت تهران) حساب می‌شود. در امتیاز برابر، کسی جلوتر است که زودتر به آن تعداد رسیده.</li>
            <li>جوایز ماهانه بعد از بررسی تیم گرین کپیتال در روزهای اول ماه بعد صادر می‌شوند. همه‌ی حساب‌های جایزه، چالش دومرحله‌ای با همان قوانین چالش‌های خریدنی‌اند.</li>
          </ul>
        </section>
      </div>
    </>
  );
}
