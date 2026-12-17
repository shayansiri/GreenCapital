import { z } from "zod";


export const RULE_COLORS = ["default", "red", "amber", "green", "blue"] as const;
export type RuleColor = (typeof RULE_COLORS)[number];
export const RULE_COLOR_LABEL: Record<RuleColor, string> = { default: "عادی", red: "قرمز", amber: "نارنجی", green: "سبز", blue: "آبی" };

export const RULE_PLACES = ["both", "rules", "purchase"] as const;
export type RulePlace = (typeof RULE_PLACES)[number];
export const RULE_PLACE_LABEL: Record<RulePlace, string> = { both: "صفحه قوانین و صفحه خرید", rules: "فقط صفحه قوانین سایت", purchase: "فقط صفحه خرید چالش" };

export const RULE_SCOPES = ["all", "challenge", "target"] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];
export type ChallengeKind = Exclude<RuleScope, "all">;
export const RULE_SCOPE_LABEL: Record<RuleScope, string> = { all: "همه چالش‌ها", challenge: "چالش دو فازی", target: "چالش هدف" };

export type RuleHeading = { kind: "heading"; id: string; text: string };
export type Rule = { kind: "rule"; id: string; text: string; bold: boolean; color: RuleColor; important: boolean; place: RulePlace; scope: RuleScope };
export type RuleItem = RuleHeading | Rule;

export const MAX_RULE_ITEMS = 100;
export const MAX_RULE_LENGTH = 1500;
export const MAX_HEADING_LENGTH = 120;


export type RuleSpan = { text: string; bold?: boolean; red?: boolean; mark?: boolean };
type Style = Omit<RuleSpan, "text">;

const MARKS: Record<string, keyof Style> = { "**": "bold", "!!": "red", "==": "mark" };

export function parseRuleText(src: string, style: Style = {}): RuleSpan[] {
  const out: RuleSpan[] = [];
  let buf = "";
  let i = 0;
  while (i < src.length) {
    const kind = MARKS[src.slice(i, i + 2)];
    if (kind) {
      const end = src.indexOf(src.slice(i, i + 2), i + 2);
      if (end > i + 2) {
        if (buf) out.push({ text: buf, ...style });
        buf = "";
        out.push(...parseRuleText(src.slice(i + 2, end), { ...style, [kind]: true }));
        i = end + 2;
        continue;
      }
    }
    buf += src[i];
    i++;
  }
  if (buf) out.push({ text: buf, ...style });
  return out;
}

export const plainRuleText = (src: string) =>
  parseRuleText(src)
    .map((s) => s.text)
    .join("");

export const scopeOf = (r: Rule): RuleScope => r.scope ?? "all";

const withHeadings = (shown: RuleItem[]) => shown.filter((it, i) => it.kind === "rule" || shown[i + 1]?.kind === "rule");

export function rulesFor(items: RuleItem[], where: "rules" | "purchase" | "all", kind?: ChallengeKind): RuleItem[] {
  return withHeadings(
    items.filter(
      (it) =>
        it.kind === "heading" ||
        ((where === "all" || it.place === "both" || it.place === where) && (!kind || scopeOf(it) === "all" || scopeOf(it) === kind)),
    ),
  );
}

export function rulesOfScope(items: RuleItem[], scope: RuleScope): RuleItem[] {
  return withHeadings(items.filter((it) => it.kind === "heading" || scopeOf(it) === scope));
}


const ruleIdSchema = z.string().trim().min(1).max(64);

export const ruleItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("heading"),
    id: ruleIdSchema,
    text: z.string().trim().min(2, "تیتر بخش را بنویسید (دست‌کم ۲ حرف).").max(MAX_HEADING_LENGTH, `تیتر بخش حداکثر ${MAX_HEADING_LENGTH} حرف است.`),
  }),
  z.object({
    kind: z.literal("rule"),
    id: ruleIdSchema,
    text: z
      .string()
      .trim()
      .max(MAX_RULE_LENGTH, `هر قانون حداکثر ${MAX_RULE_LENGTH.toLocaleString("fa-IR")} حرف است.`)
      .refine((t) => plainRuleText(t).trim().length >= 3, "متن قانون را بنویسید (دست‌کم ۳ حرف)."),
    bold: z.boolean(),
    color: z.enum(RULE_COLORS),
    important: z.boolean(),
    place: z.enum(RULE_PLACES),
    scope: z.enum(RULE_SCOPES).default("all"),
  }),
]);

export type RuleItemsCheck = { ok: true; items: RuleItem[] } | { ok: false; error: string; index: number | null };

export function checkRuleItems(input: unknown): RuleItemsCheck {
  if (!Array.isArray(input)) return { ok: false, error: "فهرست قوانین معتبر نیست.", index: null };
  if (input.length > MAX_RULE_ITEMS) return { ok: false, error: `حداکثر ${MAX_RULE_ITEMS.toLocaleString("fa-IR")} قانون و تیتر مجاز است.`, index: null };
  const items: RuleItem[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < input.length; i++) {
    const r = ruleItemSchema.safeParse(input[i]);
    if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? "این مورد معتبر نیست.", index: i };
    if (ids.has(r.data.id)) return { ok: false, error: "شناسه تکراری در فهرست.", index: i };
    ids.add(r.data.id);
    items.push(r.data);
  }
  if (!items.some((it) => it.kind === "rule")) return { ok: false, error: "دست‌کم یک قانون بنویسید.", index: null };
  return { ok: true, items };
}

export function sameRules(a: RuleItem[], b: RuleItem[]): boolean {
  const key = (items: RuleItem[]) => JSON.stringify(items.map(({ id: _id, ...rest }) => rest));
  return key(a) === key(b);
}


export const SHORT_TRADE_RULE =
  "سود معاملاتی که **کمتر از ۳۰ ثانیه** پس از باز شدن بسته شوند، در فاز ۱، فاز ۲ و حساب واقعی **!!محاسبه نمی‌شود!!**، اما ضرر آن‌ها محاسبه می‌شود. این قانون برای بستن بخشی از حجم پوزیشن هم برقرار است.";
export const PAYOUT_CYCLE_RULE = "پس از اولین برداشت، **هر ۱۴ روز یک بار** می‌توانید درخواست برداشت سود ثبت کنید؛ این ۱۴ روز از تاریخ ثبت آخرین درخواست برداشت حساب می‌شود.";

export const NEW_CONDUCT_RULES = {
  "r-third-party": "معامله در حساب شما توسط شخص دیگر، استفاده از خدمات «پاس کردن چالش» و سپردن مدیریت حساب به دیگران **ممنوع** است.",
  "r-identity": "هر نفر فقط یک کاربر با اطلاعات واقعی خودش دارد و ساخت چند کاربر برای یک نفر **ممنوع** است؛ دستگاه، IP، شماره تلفن، کارت بانکی و کیف پول مشترک بین کاربران بررسی می‌شود.",
  "r-gambling": "معاملات قماری **ممنوع** است؛ مانند ریسک کل حساب روی یک معامله، حجم نامتناسب با بالانس، یا دو برابر کردن پیاپی حجم پس از ضرر (مارتینگل).",
  "r-bot": "ارسال معامله با ربات یا اسکریپت به‌جای خود پلتفرم گرین تریدر **ممنوع** است.",
  "r-penalty": "در صورت هر یک از تخلف‌های بالا، بسته به شدت آن، **سود کسر می‌شود، حساب ناموفق می‌شود یا کاربر مسدود می‌شود**.",
} as const;
export const ACCOUNT_LIMIT_RULE =
  "هر نفر هم‌زمان حداکثر **۲ حساب واقعی** فعال و در مرحله چالش (فاز ۱ و فاز ۲) حداکثر **۴ حساب** خریداری‌شده و فعال می‌تواند داشته باشد. تا وقتی ۴ حساب چالش فعال دارید خرید چالش جدید ممکن نیست و تا وقتی ۲ حساب واقعی فعال دارید حساب واقعی سوم صادر نمی‌شود؛ با پایان یکی از حساب‌ها (پاس شدن، ناموفق شدن یا تسویه) این محدودیت برداشته می‌شود.";

export const TARGET_RULES = {
  "r-t-goal":
    "هر چالش هدف دو مرحله دارد: «مرحله چالش» و «مرحله پرداخت». هدف هر مرحله **۱۰٪ بالانس اسمی** است و بالانس اسمی ۱۰ برابر جایزه است. **با رسیدن اکوییتی به هدف، همه معاملات بسته و مرحله خودکار پاس می‌شود** و حساب مرحله پرداخت همان لحظه صادر می‌شود.",
  "r-t-loss":
    "حد ضرر ثابت **۴٪ بالانس اولیه** است، با سود بالا نمی‌رود و بر اساس اکوییتی (همراه با سود و زیان پوزیشن‌های باز) لحظه‌به‌لحظه کنترل می‌شود. **با رسیدن به آن، همه معاملات بسته و مرحله !!ناموفق!! می‌شود.**",
  "r-t-risk":
    "**ریسک هم‌زمان:** ضرر شناور همه پوزیشن‌های باز (همراه با کمیسیون) نباید به **۲٪ آخرین بالانس** برسد؛ با رسیدن به آن همه پوزیشن‌های باز بسته می‌شوند، ولی حساب فعال می‌ماند.",
  "r-t-free": "چالش هدف **حد ضرر روزانه، سقف سود روزانه و حداقل روز معامله ندارد**.",
  "r-t-time": "هر مرحله از زمان صدور حساب **۹۰ روز** مهلت دارد؛ اگر تا پایان مهلت به هدف نرسید، مرحله بدون پاس بسته می‌شود.",
  "r-t-prize":
    "جایزه همان مبلغ هدف است و **فقط یک بار** پرداخت می‌شود: پس از پاس «مرحله پرداخت»، با تیکت «دریافت جایزه چالش هدف» و پس از احراز هویت، به کیف پول تتر (TRC20 یا BEP20) واریز و حساب بسته می‌شود.",
  "r-t-limit":
    "چالش آشنایی برای هر نفر فقط یک بار و هر سایز دیگر حداکثر **۵ بار در ۳۰ روز** قابل خرید است. حساب‌های چالش هدف در سقف حساب‌های چالش دو فازی شمرده نمی‌شوند.",
  "r-t-news": "در مراحلی از چالش هدف که معامله روی خبر ممنوع است (جدول قوانین هر سایز)، معاملات باز نمادهای ارز هر خبر مهم **۲ دقیقه قبل از خبر خودکار بسته می‌شوند** و تا ۲ دقیقه بعد از خبر معامله تازه‌ای روی آن‌ها باز نمی‌شود. فهرست اخبار در گرین تریدر نمایش داده می‌شود.",
  "r-t-short":
    "سود معاملاتی که **کمتر از ۳۰ ثانیه** پس از باز شدن بسته شوند، در هر دو مرحله چالش هدف **!!محاسبه نمی‌شود!!**، اما ضرر آن‌ها محاسبه می‌شود. این قانون برای بستن بخشی از حجم پوزیشن هم برقرار است.",
  "r-t-hedge": "در چالش هدف، هج بین حساب‌های خودتان یا با دیگران **ممنوع** است.",
} as const;

export const TWO_PHASE_RULE_IDS = ["r-equity", "r-daily", "r-cap", "r-pass", "r-chain", "r-kyc", "r-accounts", "r-news", "r-short", "r-payout", "r-payout-cycle", "r-refund"] as const;

const rule = (id: string, text: string, extra: Partial<Rule> = {}): Rule => ({
  kind: "rule",
  id,
  text,
  bold: false,
  color: "default",
  important: false,
  place: "both",
  scope: (TWO_PHASE_RULE_IDS as readonly string[]).includes(id) ? "challenge" : id in TARGET_RULES ? "target" : "all",
  ...extra,
});
const target = (id: keyof typeof TARGET_RULES, extra: Partial<Rule> = {}) => rule(id, TARGET_RULES[id], extra);
const heading = (id: string, text: string): RuleHeading => ({ kind: "heading", id, text });

export const DEFAULT_RULE_ITEMS: RuleItem[] = [
  heading("h-target", "هدف، حد ضرر و مهلت"),
  target("r-t-goal"),
  target("r-t-loss", { important: true }),
  target("r-t-risk"),
  target("r-t-free"),
  target("r-t-time"),
  heading("h-target-prize", "جایزه و خرید چالش هدف"),
  target("r-t-prize", { important: true }),
  target("r-t-limit"),
  heading("h-limits", "حد ضرر و حد سود روزانه"),
  rule(
    "r-equity",
    "حد ضرر روزانه و کلی بر اساس اکوییتی (همراه با سود و زیان پوزیشن‌های باز) و لحظه‌به‌لحظه کنترل می‌شود. **با رسیدن به هر کدام، پلتفرم همه پوزیشن‌ها را می‌بندد و !!حساب ناموفق می‌شود!!.**",
    { important: true },
  ),
  rule(
    "r-daily",
    "حد ضرر روزانه درصدی از بالانس پایان روز قبل است: روز معاملاتی از نیمه‌شب به وقت تهران شروع می‌شود و ضرر مجاز آن روز همان درصد از بالانس همان لحظه است؛ مثلاً با بالانس ۱۰٬۴۰۰ دلار و حد ضرر روزانه ۵٪، ضرر مجاز آن روز ۵۲۰ دلار است.",
  ),
  rule(
    "r-cap",
    "**حداکثر سود مجاز روزانه ۲٪ است:** وقتی اکوییتی حساب در یک روز نسبت به بالانس ابتدای همان روز به ۲٪ سود برسد، همه معاملات باز خودکار بسته و سفارش‌های در انتظار لغو می‌شوند، سود بیشتر از این حد کسر می‌شود و تا شروع روز معاملاتی بعد امکان معامله نیست.",
  ),
  heading("h-phases", "پاس شدن فازها و حساب واقعی"),
  rule("r-pass", "پس از رسیدن به هدف سود و تکمیل حداقل روزهای معاملاتی، همه پوزیشن‌ها را ببندید و پاس شدن فاز را از طریق تیکت و با انتخاب شماره حساب اعلام کنید."),
  rule("r-chain", "حساب فاز بعد فقط برای همان حسابی صادر می‌شود که پاس شده است و به آن متصل می‌ماند."),
  rule("r-kyc", "احراز هویت پیش از صدور حساب واقعی الزامی است و از طریق تیکت احراز هویت انجام می‌شود."),
  heading("h-accounts", "تعداد حساب‌ها"),
  rule("r-accounts", ACCOUNT_LIMIT_RULE, { important: true }),
  heading("h-trading", "معامله"),
  rule("r-abuse", "کپی‌ترید بین حساب‌های مختلف، آربیتراژ تأخیر قیمت و سوءاستفاده از خطای قیمت سرور **ممنوع** است.", { important: true }),
  rule("r-third-party", NEW_CONDUCT_RULES["r-third-party"], { important: true }),
  rule("r-identity", NEW_CONDUCT_RULES["r-identity"], { important: true }),
  rule("r-gambling", NEW_CONDUCT_RULES["r-gambling"]),
  rule("r-bot", NEW_CONDUCT_RULES["r-bot"]),
  rule("r-penalty", NEW_CONDUCT_RULES["r-penalty"], { important: true }),
  rule("r-news", "در مراحلی که معامله روی خبر ممنوع است (جدول قوانین هر چالش)، معاملات باز نمادهای ارز هر خبر مهم **۲ دقیقه قبل از خبر خودکار بسته می‌شوند** و تا ۲ دقیقه بعد از خبر معامله تازه‌ای روی آن‌ها باز نمی‌شود. فهرست اخبار در گرین تریدر نمایش داده می‌شود."),
  rule("r-short", SHORT_TRADE_RULE, { important: true }),
  target("r-t-news"),
  target("r-t-short", { important: true }),
  target("r-t-hedge"),
  heading("h-payouts", "برداشت سود"),
  rule(
    "r-payout",
    "اولین برداشت سود ۲۱ روز پس از اولین معامله در حساب واقعی امکان‌پذیر است. پیش از ثبت تیکت برداشت، پوزیشن‌های باز را ببندید. **سود فقط به کیف پول تتر (USDT) در شبکه TRC20 یا BEP20 پرداخت می‌شود.**",
  ),
  rule("r-payout-cycle", PAYOUT_CYCLE_RULE),
  rule("r-refund", "هزینه چالش همراه با اولین برداشت موفق از حساب واقعی بازگردانده می‌شود."),
];
