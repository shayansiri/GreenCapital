import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { NewBadge } from "@/components/ui/new-badge";
import { db } from "@/server/db";
import { getJackpotVisibility } from "@/server/services/jackpot-visibility";

export async function SiteFooter() {
  const { comingSoon } = await getJackpotVisibility(db);
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="grid gap-4">
          <Logo />
          <p className="max-w-md text-sm leading-7 text-muted">
            گرین کپیتال به معامله‌گرانی که در دو فاز ارزیابی مهارت و مدیریت ریسک خود را نشان می‌دهند، حساب معاملاتی با سرمایه شرکت می‌دهد.
          </p>
        </div>
        <div>
          <div className="eyebrow mb-3">دسترسی سریع</div>
          <ul className="grid gap-2 text-sm">
            <li><Link className="text-ink-2 hover:text-brand" href="/#plans">خرید چالش</Link></li>
            <li>
              <Link className="inline-flex items-center gap-1.5 text-ink-2 hover:text-brand" href="/target-challenge">
                چالش هدف
                <NewBadge />
              </Link>
            </li>
            <li><Link className="text-ink-2 hover:text-brand" href="/rules">قوانین چالش دو فازی</Link></li>
            <li><Link className="text-ink-2 hover:text-brand" href="/rules/target">قوانین چالش هدف</Link></li>
            {comingSoon ? null : (
              <li>
                <Link className="text-ink-2 hover:text-brand" href="/tournaments">تورنومنت ترید جک‌پات</Link>
              </li>
            )}
            <li><Link className="text-ink-2 hover:text-brand" href="/blog">بلاگ</Link></li>
            <li><Link className="text-ink-2 hover:text-brand" href="/terms">قوانین و شرایط</Link></li>
            <li><Link className="text-ink-2 hover:text-brand" href="/login">ورود به داشبورد</Link></li>
          </ul>
        </div>
        <div>
          <div className="eyebrow mb-3">پشتیبانی</div>
          <p className="text-sm leading-7 text-ink-2">
            پاسخ‌گویی از طریق تیکت در داشبورد، هر روز ۹ تا ۲۱
          </p>
        </div>
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs leading-6 text-muted sm:px-6">
          هشدار ریسک: معامله در بازارهای مالی با ریسک بالا همراه است. حساب‌های فاز ارزیابی حساب آزمایشی هستند و هزینه چالش بابت خدمات ارزیابی دریافت می‌شود. عملکرد گذشته تضمینی برای نتایج آینده نیست.
        </p>
      </div>
    </footer>
  );
}
