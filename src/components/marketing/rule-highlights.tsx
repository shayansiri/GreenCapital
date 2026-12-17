import { CalendarClock, Clock3, Cpu, Gauge, Newspaper, RotateCcw, ShieldCheck, Wallet } from "lucide-react";
import { RISK_PHASES, phasesText, riskPctText, type FloatingRiskAction, type PlanRiskLimits, type RiskPhase } from "@/lib/risk-rules";
import { NEWS_WINDOW_TEXT } from "@/lib/news";

type Highlight = { icon: typeof Gauge; title: string; body: string };

export const RULE_HIGHLIGHTS: Highlight[] = [
  { icon: CalendarClock, title: "بدون محدودیت زمانی", body: "هر فاز با حداقل ۴ روز معاملاتی تمام می‌شود؛ برای پایان فاز ضرب‌الاجل نداری." },
  { icon: Cpu, title: "معامله فقط از خود پلتفرم", body: "معامله با ربات یا اسکریپت، کپی‌ترید بین حساب‌ها و آربیتراژ تأخیر قیمت مجاز نیست. سود معاملاتی که زیر ۳۰ ثانیه بسته شوند محاسبه نمی‌شود، ولی ضررشان محاسبه می‌شود." },
  { icon: Clock3, title: "نگهداری در آخر هفته", body: "در فازهای ارزیابی می‌توانی پوزیشن را در تعطیلات آخر هفته باز نگه داری." },
  { icon: RotateCcw, title: "بازگشت هزینه چالش", body: "هزینه چالش همراه با اولین برداشت سود از حساب واقعی به تو برمی‌گردد." },
  { icon: ShieldCheck, title: "دو حد ضرر روشن", body: "حد ضرر روزانه ۵٪ از بالانس روز قبل و حد ضرر کلی ۱۰٪ از سرمایه اولیه، لحظه‌به‌لحظه روی اکوییتی. پلتفرم میزان مصرف هر دو را همیشه نشانت می‌دهد." },
  { icon: Wallet, title: "برداشت سود هر ۱۴ روز", body: "اولین برداشت سود ۲۱ روز پس از اولین معامله در حساب واقعی و بعد از آن هر ۱۴ روز یک بار ممکن است؛ با تیکت ثبت و به کیف پول تتر (USDT) پرداخت می‌شود." },
];

type Limit = { pct: number; phases: RiskPhase[]; action?: FloatingRiskAction };

function across(limits: (Limit | null)[]) {
  const on = limits.filter((l): l is Limit => l !== null);
  if (!on.length) return null;
  const pcts = on.map((l) => l.pct);
  const lo = Math.min(...pcts);
  const hi = Math.max(...pcts);
  const pct = lo === hi ? riskPctText(lo) : `${riskPctText(lo)} تا ${riskPctText(hi)}`;
  const phases = on[0].phases;
  const samePhases = on.every((l) => l.phases.join() === phases.join());
  let where = "";
  if (on.length < limits.length || !samePhases) where = " (بسته به سایز حساب؛ جدول پایین)";
  else if (phases.length < RISK_PHASES.length) where = ` (${phasesText(phases)})`;
  const failing = on.filter((l) => l.action === "fail").length;
  return { pct, where, fails: failing === 0 ? ("none" as const) : failing === on.length && on.length === limits.length ? ("all" as const) : ("some" as const) };
}

export function riskHighlight(limits: PlanRiskLimits[]): Highlight | null {
  const cap = across(limits.map((l) => l.profitCap));
  const floating = across(limits.map((l) => l.floatingRisk));
  const capText = cap ? `وقتی اکوییتی در یک روز به ${cap.pct} سود نسبت به بالانس ابتدای همان روز برسد${cap.where}، همه معاملات خودکار بسته و سود بیشتر از آن کسر می‌شود.` : "";
  const floatingText = floating
    ? `ضرر شناور معاملات باز نباید به ${floating.pct} آخرین بالانس برسد${floating.where}؛ با رسیدن به آن ${
        floating.fails === "all" ? "همه پوزیشن‌ها بسته و حساب ناموفق می‌شود" : floating.fails === "some" ? "همه پوزیشن‌های باز بسته می‌شوند و در بعضی سایزها حساب هم ناموفق می‌شود" : "همه پوزیشن‌های باز بسته می‌شوند"
      }.`
    : "";
  if (cap && floating) return { icon: Gauge, title: `ریسک شناور ${floating.pct} و سقف سود ${cap.pct}`, body: `${floatingText} ${capText}` };
  if (floating) return { icon: Gauge, title: `ریسک شناور ${floating.pct}`, body: floatingText };
  if (cap) return { icon: Gauge, title: `حداکثر سود روزانه ${cap.pct}`, body: capText };
  return null;
}

export function newsHighlight(limits: PlanRiskLimits[]): Highlight {
  const title = "معامله در اخبار";
  const banned = limits[0]?.news ?? [];
  if (!limits.every((l) => l.news.join() === banned.join())) {
    return { icon: Newspaper, title, body: `در بعضی مراحل، از ${NEWS_WINDOW_TEXT} مهم معاملات باز نمادهای ارز آن خبر خودکار بسته می‌شوند و معامله تازه‌ای باز نمی‌شود؛ مراحل هر سایز در جدول پایین آمده است.` };
  }
  if (!banned.length) return { icon: Newspaper, title, body: "معامله روی اخبار مهم در همه مراحل آزاد است." };
  const rest = banned.length < RISK_PHASES.length ? " در بقیه مراحل آزاد است." : "";
  return {
    icon: Newspaper,
    title,
    body: `${phasesText(banned)}، از ${NEWS_WINDOW_TEXT} مهم، معاملات باز نمادهای ارز آن خبر خودکار بسته می‌شوند و معامله تازه‌ای باز نمی‌شود. فهرست اخبار هفته در پلتفرم نمایش داده می‌شود.${rest}`,
  };
}

export function RuleHighlights({ limits }: { limits: PlanRiskLimits[] }) {
  const risky = riskHighlight(limits);
  const base = [RULE_HIGHLIGHTS[0], newsHighlight(limits), ...RULE_HIGHLIGHTS.slice(1)];
  const cards = risky ? [...base.slice(0, -1), risky, base.at(-1)!] : base;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((r) => (
        <div key={r.title} className="glass flex gap-4 rounded-2xl p-5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-[#4ff0a0] to-[#14995a] text-[#03140b] shadow-[0_1px_0_rgb(255_255_255/0.45)_inset,0_8px_18px_-8px_rgb(20_153_90/0.6)]">
            <r.icon className="size-5" aria-hidden />
          </span>
          <div>
            <h3 className="font-semibold">{r.title}</h3>
            <p className="mt-1 text-sm leading-7 text-ink-2">{r.body}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
