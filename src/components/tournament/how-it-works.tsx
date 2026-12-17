import { faNum, money, sizeLabel } from "@/lib/format";
import { earlyBonusText, ordinalFa, type TournamentRules } from "@/lib/tournament";
import type { Tournament } from "@/server/db/schema";

export function lossLimitsText(rules: TournamentRules): string | null {
  const { dailyPct, totalPct } = rules.lossLimits;
  const parts = [
    dailyPct !== null ? `روزانه ${faNum(dailyPct, 2)}٪ از بالانس ابتدای هر روز (نیمه‌شب تهران)` : null,
    totalPct !== null ? `کلی ${faNum(totalPct, 2)}٪ از بالانس اولیه` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" و ") : null;
}

export function howItWorksItems(t: Tournament, rules: TournamentRules): string[] {
  const last = rules.secondarySplits.length + 1;
  const items = [
    `هر شرکت‌کننده یک حساب جداگانه ${sizeLabel(t.startingBalance)} با اهرم ${t.leverage} در گرین تریدر می‌گیرد و فقط در بازه تورنومنت می‌تواند معامله کند؛ با پایان تورنومنت همه معاملات باز بسته می‌شود.`,
    `رتبه‌بندی بر اساس درصد سود خالص (پس از کمیسیون) است؛ در صورت تساوی، دراودان کمتر جلوتر است. حساب تورنومنت سقف سود روزانه ندارد؛ ${
      lossLimitsText(rules) ? "شروط دراودان و ریسک برای احراز جوایز سنجیده می‌شوند." : "دراودان و ریسک فقط برای احراز جوایز سنجیده می‌شود."
    }`,
    "جک‌پات فقط به نفر اول و فقط در صورت احراز همه شروط جک‌پات پرداخت می‌شود. اگر نفر اول این شروط را نداشته باشد، جک‌پات کامل به دوره بعد منتقل می‌شود. نفر اول سهمی از استخر جانبی ندارد.",
    `نفرات دوم تا ${ordinalFa(last)} صرفاً بر اساس رتبه و با احراز شروط رتبه‌های بعدی، استخر جانبی را تقسیم می‌کنند؛ حتی اگر جک‌پات برنده نداشته باشد.`,
    rules.unqualifiedPolicy === "next_rank"
      ? `اگر رتبه‌ای شروط را نداشته باشد، سهمش به رتبه بعدی می‌رسد؛ آنچه به هیچ‌کس تا نفر ${ordinalFa(last)} نرسد به دوره بعد منتقل می‌شود.`
      : "اگر رتبه‌ای شروط را نداشته باشد، سهمش به دوره بعد منتقل می‌شود.",
    "دراودان کل از بالانس اولیه، دراودان روزانه از بالانس ابتدای هر روز (نیمه‌شب تهران) و تریلینگ دراودان از بالاترین اکوییتی تا آن لحظه (که با هر سقف تازه بالا می‌رود) سنجیده می‌شود؛ هر سه روی اکوییتی و با هر تیک قیمت. ریسک هر معامله، بیشترین زیانی است که آن معامله در طول باز بودن داشته، به درصد بالانس اولیه. فقط شروطی که در جدول شروط آمده‌اند بررسی می‌شوند.",
    rules.fraudPolicy === "open"
      ? "هر هشدار تقلب تأییدشده یا بررسی‌نشده (حساب یا دستگاه مشترک، هج بین حساب‌ها، ربات و…) مانع دریافت جایزه است. مدیریت می‌تواند متقلب را رد صلاحیت کند."
      : "هر هشدار تقلب تأییدشده مانع دریافت جایزه است. مدیریت می‌تواند متقلب را رد صلاحیت کند.",
    `این شروط در ابتدای مسابقه اعلام شده‌اند و تا پایان تغییر نمی‌کنند. جوایز نقدی با تتر پرداخت می‌شود.`,
  ];
  const limits = lossLimitsText(rules);
  const retries = rules.retries
    ? ` با از دست رفتن حساب، تا پایان مسابقه ${faNum(rules.retries)} بار می‌توانید رایگان یک حساب تازه با بالانس کامل بگیرید و دوباره رقابت کنید؛ فقط آخرین حساب شما در رتبه‌بندی حساب می‌شود.`
    : "";
  if (limits) {
    items.splice(2, 0, `حد ضرر حساب تورنومنت: ${limits}. با رسیدن اکوییتی به این حد، معاملات بسته می‌شود و حساب از دست می‌رود و از رتبه‌بندی خارج می‌شود.${retries}`);
  } else if (retries) {
    items.splice(2, 0, `حسابی که اکوییتی‌اش به صفر برسد از دست می‌رود و از رتبه‌بندی خارج می‌شود.${retries}`);
  }
  const b = rules.earlyBonus;
  if (earlyBonusText(b, sizeLabel)) {
    const size = b.accountSize ? ` ${sizeLabel(b.accountSize)}ی` : "";
    items.splice(
      1,
      0,
      `${faNum(b.count)} نفر اولی که ثبت‌نامشان${t.entryFeeCents ? " (با پرداخت ورودی)" : ""} کامل شود، علاوه بر حساب تورنومنت یک حساب چالش دو مرحله‌ای${size} رایگان هم می‌گیرند که در داشبورد کنار بقیه چالش‌ها دیده می‌شود.`,
    );
  }
  if (t.entryFeeCents) {
    items.splice(
      1,
      0,
      `هزینه ورودی ${money(t.entryFeeCents)} است${t.jackpotFeePct || t.secondaryFeePct ? `؛ ${faNum(t.jackpotFeePct, 1)}٪ هر ورودی به جک‌پات و ${faNum(t.secondaryFeePct, 1)}٪ به استخر جانبی اضافه می‌شود` : ""}.`,
    );
  }
  return items;
}

export function HowItWorks({ t, rules }: { t: Tournament; rules: TournamentRules }) {
  const items = howItWorksItems(t, rules);
  return (
    <ol className="grid list-decimal gap-2 ps-5 text-sm leading-7 text-ink-2 marker:text-muted">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ol>
  );
}
