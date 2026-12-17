import { AnnouncementPopup } from "@/components/announcements/announcement-popup";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  BadgeCheck,
  ChartCandlestick,
  Check,
  Clock3,
  Coins,
  FlaskConical,
  Gauge,
  Layers,
  RotateCcw,
  Smartphone,
  Ticket,
  Wallet,
} from "lucide-react";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { listPlans } from "@/server/services/plans";
import { splitLabel, toPublicPlan } from "@/lib/public-plan";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { PlanPicker } from "@/components/marketing/plan-picker";
import { TargetTeaser } from "@/components/target/teaser";
import { targetSizeOf } from "@/lib/target";
import { SectionHeading } from "@/components/marketing/section-heading";
import { Float, StageArt, ThemeArt } from "@/components/ui/art";
import { buttonClass } from "@/components/ui/button";
import { PLATFORM } from "@/config/business";
import { DemoButton } from "@/components/marketing/demo-button";
import { DEMO_BALANCE } from "@/server/services/demo";
import { faNum, sizeLabel } from "@/lib/format";
import { cn } from "@/lib/cn";
import heroCandles from "@/assets/landing/hero-candles.webp";
import payoutCoins from "@/assets/landing/payout-coins.webp";
import platformShot from "@/assets/landing/platform.webp";
import targetLight from "@/assets/landing/target-light.webp";
import targetDark from "@/assets/landing/target-dark.webp";
import shieldLight from "@/assets/landing/shield-light.webp";
import shieldDark from "@/assets/landing/shield-dark.webp";
import trophyLight from "@/assets/landing/trophy-light.webp";
import trophyDark from "@/assets/landing/trophy-dark.webp";

const PATH = [
  {
    step: "۱",
    title: "فاز ۱ – ارزیابی",
    target: "هدف سود ۸٪",
    body: `شماره حساب و رمز فاز ۱ در داشبوردت قرار می‌گیرد و با آن در پلتفرم ${PLATFORM.name} معامله می‌کنی. به هدف که رسیدی، پاس شدن را با تیکت و انتخاب شماره حساب اعلام کن.`,
    login: "51204812",
    art: [targetLight, targetDark],
  },
  {
    step: "۲",
    title: "فاز ۲ – تأیید",
    target: "هدف سود ۵٪",
    body: "حساب فاز ۲ فقط برای همان حسابی صادر می‌شود که پاس شده و در داشبورد به آن متصل است. بعد از پاس شدن، تیکت دریافت حساب واقعی ثبت کن.",
    login: "52204813",
    art: [shieldLight, shieldDark],
  },
  {
    step: "۳",
    title: "حساب واقعی",
    target: "سهم سود",
    body: "پس از احراز هویت، حساب واقعی صادر می‌شود. برداشت سود را با تیکت و انتخاب همین حساب درخواست می‌کنی.",
    login: "70204814",
    art: [trophyLight, trophyDark],
  },
] as const;

const PLATFORM_FEATURES = [
  { icon: ChartCandlestick, text: "نمودار کندلی با ابزار رسم، اندیکاتور و تایم‌فریم ۱ دقیقه تا روزانه" },
  { icon: Gauge, text: "حد ضرر روزانه و کلی، هدف سود و روزهای معاملاتی، همیشه بالای نمودار" },
  { icon: Layers, text: "سفارش بازار، لیمیت و استاپ با حد ضرر و سود؛ حجم از درصد ریسک حساب می‌شود" },
  { icon: Smartphone, text: "تحت وب و بدون نصب، روی کامپیوتر و موبایل" },
];

const FAQ = [
  {
    q: "بعد از خرید چالش، اطلاعات حساب را کجا می‌بینم؟",
    a: "پس از پرداخت، چالش در داشبورد با وضعیت «در انتظار تخصیص حساب» ظاهر می‌شود. پشتیبانی شماره حساب و رمز عبور پلتفرم را ثبت می‌کند؛ همان‌جا نمایش داده می‌شود و با یک کلیک وارد پلتفرم معاملاتی می‌شوی.",
  },
  {
    q: "پاس شدن فاز ۱ را چطور اعلام کنم؟",
    a: "در بخش تیکت‌ها، نوع «اعلام پاس شدن فاز ۱» را انتخاب کن. فقط حساب‌های فعال فاز ۱ در فهرست کشویی دیده می‌شوند. پس از بررسی، حساب فاز ۲ به همان حساب متصل و صادر می‌شود.",
  },
  {
    q: "اگر دو چالش داشته باشم و یکی ناموفق شود چه می‌شود؟",
    a: "هر چالش زنجیره جداگانه خودش را دارد. حساب ناموفق در هیچ فهرستی برای اعلام پاس شدن ظاهر نمی‌شود و حساب فاز بعد فقط برای چالشی صادر می‌شود که پاس شده است.",
  },
  {
    q: "احراز هویت چه زمانی لازم است؟",
    a: "بعد از پاس کردن فاز ۲ و پیش از صدور حساب واقعی. تیکت احراز هویت را با انتخاب حساب پاس‌شده ثبت کن و تصویر کارت ملی یا پاسپورت را پیوست کن.",
  },
  {
    q: "برداشت سود چقدر طول می‌کشد؟",
    a: "اولین برداشت ۲۱ روز پس از اولین معامله در حساب واقعی و بعد از آن هر ۱۴ روز یک بار ممکن است. درخواست‌ها با تیکت ثبت و معمولاً ظرف ۲۴ ساعت کاری به کیف پول تتر (USDT) شما در شبکه TRC20 یا BEP20 واریز می‌شوند.",
  },
  {
    q: "روی چه پلتفرمی معامله می‌کنم؟",
    a: `روی پلتفرم اختصاصی ${PLATFORM.name}، تحت وب و بدون نصب، روی کامپیوتر و موبایل. قیمت فارکس، طلا و فلزات، نفت و کالاها و شاخص‌های آمریکا به‌صورت زنده از تأمین‌کنندگان داده بازار دریافت می‌شود. با شماره حساب و رمزی که در داشبورد می‌بینید وارد می‌شوید.`,
  },
];

const DEMO_POINTS = [
  { icon: Wallet, title: `${faNum(DEMO_BALANCE)} دلار موجودی آزمایشی`, body: "بدون ثبت‌نام و بدون پرداخت؛ همین حالا وارد پلتفرم شو." },
  { icon: Gauge, title: "اسپرد و کمیسیون واقعی", body: "همان قیمت‌ها، اسپرد و کمیسیون هر لات حساب‌های چالش را از نزدیک ببین." },
  { icon: RotateCcw, title: "شارژ خودکار", body: "وقتی موجودی به صفر برسد، حساب دوباره شارژ می‌شود و از اول شروع می‌کنی." },
  { icon: Coins, title: "بدون قوانین چالش", body: "حد ضرر و هدف سود ندارد؛ فقط برای آشنایی با پلتفرم و سفارش‌گذاری است." },
];

export default async function HomePage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams;
  const [user, plans, targetPlans] = await Promise.all([getCurrentUser(), listPlans(db, { activeOnly: true }), listPlans(db, { activeOnly: true, kind: "target" })]);
  const targetSizes = targetPlans.map(targetSizeOf);
  const maxSize = plans.length ? Math.max(...plans.map((p) => p.accountSize)) : 25_000;
  const minPrice = plans.length ? Math.min(...plans.map((p) => p.priceCents)) / 100 : 15;
  const split = splitLabel(plans);
  const startHref = user ? "/dashboard/new-challenge" : "/register";

  return (
    <>
      <SiteHeader user={user} />
      <main>
        <section className="relative isolate overflow-hidden bg-stage text-on-evergreen">
          <div aria-hidden className="pointer-events-none absolute -top-48 -right-40 -z-10 size-[36rem] rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.14),transparent)]" />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-l from-transparent via-mint/35 to-transparent" />
          <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[1.06fr_1fr] lg:gap-4 lg:pt-14 lg:pb-16">
            <div className="relative z-10 grid gap-6">
              <p className="glass-dark inline-flex w-fit items-center gap-2 rounded-full px-3.5 py-1.5 text-sm text-mint">
                <BadgeCheck className="size-4" aria-hidden />
                حساب تا {sizeLabel(maxSize)} · سهم سود {split}
              </p>
              <h1 className="font-display text-[2.3rem] leading-[1.3] font-extrabold sm:text-5xl sm:leading-[1.25] xl:text-[3.4rem]">
                با سرمایه ما معامله کن،
                <br />
                <span className="text-glass-gradient">سود مال خودت.</span>
              </h1>
              <p className="max-w-xl text-lg leading-9 text-on-evergreen-muted">
                در دو فاز ارزیابی نشان بده سود می‌سازی و ریسک را کنترل می‌کنی. بعد از پاس شدن، حساب واقعی تحویل بگیر و سودت را با یک تیکت برداشت کن.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href={startHref} className={buttonClass("mint", "lg", "btn-glow")}>
                  خرید چالش از {faNum(minPrice)} دلار
                  <ArrowLeft className="size-4" aria-hidden />
                </Link>
                <Link href="/rules" className={buttonClass("ghost", "lg", "glass-dark text-on-evergreen hover:bg-white/10 hover:text-on-evergreen")}>
                  قوانین چالش
                </Link>
              </div>
              <dl className="grid max-w-xl grid-cols-3 gap-2.5">
                {[
                  ["هدف فاز ۱ / ۲", "۸٪ / ۵٪"],
                  ["حد ضرر روزانه / کلی", "۵٪ / ۱۰٪"],
                  ["پلتفرم", PLATFORM.name],
                ].map(([k, v]) => (
                  <div key={k} className="glass-dark min-w-0 rounded-2xl px-3 py-3 sm:px-4">
                    <dt className="truncate text-[0.7rem] text-on-evergreen-muted sm:text-xs">{k}</dt>
                    <dd className="mt-1 font-display text-base whitespace-nowrap text-on-evergreen sm:text-xl">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="relative mx-auto w-full max-w-[36rem] lg:max-w-none">
              <Image
                src={heroCandles}
                alt="شمع‌های شیشه‌ای سبز در یک روند صعودی"
                sizes="(min-width: 1152px) 600px, (min-width: 1024px) 52vw, 92vw"
                quality={90}
                loading="eager"
                fetchPriority="high"
                className="h-auto w-full select-none [mask-image:radial-gradient(ellipse_72%_70%_at_50%_50%,#000_55%,transparent_98%)]"
                draggable={false}
              />
              <Float className="absolute top-[10%] start-0 w-44 sm:w-52" duration={8}>
                <div className="glass-dark rounded-2xl p-3.5">
                  <div className="flex items-center justify-between text-xs text-on-evergreen-muted">
                    <span>هدف سود فاز ۱</span>
                    <span className="font-semibold text-mint">۸٪</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full w-[72%] rounded-full bg-gradient-to-l from-[#7dffc0] to-[#17b866]" />
                  </div>
                  <div className="mt-2 text-[0.68rem] text-on-evergreen-muted">حد ضرر روزانه ۵٪، کلی ۱۰٪</div>
                </div>
              </Float>
              <Float className="absolute bottom-[12%] end-0 sm:end-[2%]" duration={9} delay={1.2}>
                <div className="glass-dark flex items-center gap-3 rounded-2xl p-3 pe-4">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-b from-[#ffe58a] to-[#d39a16] text-[#2a1c02]">
                    <Wallet className="size-4" aria-hidden />
                  </span>
                  <span className="grid leading-tight">
                    <span className="text-sm font-semibold text-on-evergreen">سهم سود {split}</span>
                    <span className="text-[0.68rem] text-on-evergreen-muted">برداشت با تتر (USDT)</span>
                  </span>
                </div>
              </Float>
              <Float className="absolute top-[52%] end-[4%] hidden sm:block" duration={7.5} delay={0.6}>
                <div className="glass-dark flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-on-evergreen">
                  <span className="relative flex size-2">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-mint opacity-60" />
                    <span className="relative inline-flex size-2 rounded-full bg-mint" />
                  </span>
                  قیمت زنده · فارکس، طلا، شاخص‌ها
                </div>
              </Float>
            </div>
          </div>
        </section>

        <TargetTeaser sizes={targetSizes.filter((s) => !s.once)} starter={targetSizes.find((s) => s.once) ?? null} />

        <section id="path" className="relative isolate scroll-mt-20 overflow-hidden bg-paper">
          <div aria-hidden className="glow-spot -top-32 right-[10%] -z-10 size-[36rem]" />
          <div aria-hidden className="glow-spot bottom-0 -left-40 -z-10 size-[30rem]" />
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <div className="mb-6 grid gap-3 md:grid-cols-[1fr_1fr] md:items-end">
              <SectionHeading eyebrow="مسیر تأمین سرمایه" title="سه حساب، یک زنجیره" />
              <p className="leading-8 text-ink-2">
                هر چالشی که می‌خری یک زنجیره جدا می‌سازد. حساب هر مرحله به حساب پاس‌شده مرحله قبل متصل است؛ پس همیشه می‌دانی کدام حساب واقعی از کدام فاز ۱ آمده است.
              </p>
            </div>
            <ol className="grid gap-x-5 gap-y-24 pt-24 md:grid-cols-3 md:gap-y-5">
              {PATH.map((p, i) => {
                const funded = i === PATH.length - 1;
                return (
                  <li key={p.step} className="relative">
                    <div className={cn("glass relative h-full rounded-3xl p-6 pt-24", funded && "ring-1 ring-gold/45")}>
                      <div className="mb-4 flex items-center justify-between">
                        <span
                          className={cn(
                            "flex size-10 items-center justify-center rounded-2xl font-display text-lg shadow-[0_1px_0_rgb(255_255_255/0.4)_inset]",
                            funded ? "bg-gradient-to-b from-[#ffe58a] to-[#d39a16] text-[#2a1c02]" : "bg-gradient-to-b from-[#4ff0a0] to-[#14995a] text-[#03140b]",
                          )}
                        >
                          {p.step}
                        </span>
                        <span className="ltr rounded-lg border border-line bg-surface/70 px-2 py-1 font-mono text-xs text-ink-2">#{p.login}</span>
                      </div>
                      <h3 className="font-display text-xl">{p.title}</h3>
                      <p className={cn("mt-1 text-sm font-semibold", funded ? "text-gold" : "text-brand")}>{funded ? `${p.target} ${split}` : p.target}</p>
                      <p className="mt-3 text-sm leading-7 text-ink-2">{p.body}</p>
                    </div>
                    <Float className="absolute inset-x-0 -top-20 mx-auto w-36" duration={7 + i} delay={i * 0.8} blend="theme">
                      <ThemeArt light={p.art[0]} dark={p.art[1]} sizes="160px" />
                    </Float>
                    {i < PATH.length - 1 ? (
                      <span
                        aria-hidden
                        className="glass absolute top-1/2 -left-4 z-10 hidden size-8 -translate-y-1/2 items-center justify-center rounded-full text-brand md:flex"
                      >
                        <ArrowLeft className="size-4" />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        <section id="plans" className="relative isolate scroll-mt-20 overflow-hidden border-y border-line/70 bg-[color-mix(in_oklab,var(--surface-2)_45%,var(--paper))]">
          <div aria-hidden className="glow-spot top-10 -right-32 -z-10 size-[34rem]" />
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <SectionHeading eyebrow="چالش‌ها" title="سایز حسابت را انتخاب کن" className="mb-9">
              قوانین همه سایزها یکسان است؛ اعداد زیر برای حسابی که انتخاب می‌کنی به دلار حساب شده‌اند. پیش از پرداخت، همین قوانین را می‌بینی و تأیید می‌کنی.
            </SectionHeading>
            <PlanPicker isAuthed={Boolean(user)} plans={plans.map((p) => toPublicPlan(p))} />
          </div>
        </section>

        <section id="platform" className="relative isolate scroll-mt-20 overflow-hidden bg-stage text-on-evergreen">
          <div aria-hidden className="pointer-events-none absolute top-1/2 left-[20%] -z-10 size-[44rem] -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.2),transparent)]" />
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[0.85fr_1.15fr]">
            <div>
              <SectionHeading eyebrow="پلتفرم اختصاصی" title={`${PLATFORM.name}؛ بدون متاتریدر`} tone="stage">
                همه چیز داخل خود سایت است: قیمت زنده فارکس، طلا و فلزات، نفت و کالاها و شاخص‌ها، سفارش‌گذاری و کنترل لحظه‌ای قوانین چالش.
              </SectionHeading>
              <ul className="mt-7 grid gap-3">
                {PLATFORM_FEATURES.map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-start gap-3 text-sm leading-7">
                    <span className="glass-dark mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl text-mint">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="text-on-evergreen">{text}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="[perspective:1800px]">
              <div className="glass-dark rounded-[1.4rem] p-2 transition-transform duration-700 lg:[transform:rotateY(12deg)_rotateX(4deg)] lg:hover:[transform:rotateY(4deg)_rotateX(2deg)]">
                <Image
                  src={platformShot}
                  alt={`نمای پلتفرم ${PLATFORM.name}: نمودار طلا، سفارش خرید با حد ضرر و حد سود، دیده‌بان بازار و قوانین حساب`}
                  sizes="(min-width: 1152px) 640px, (min-width: 1024px) 55vw, 92vw"
                  className="h-auto w-full rounded-[1rem]"
                />
              </div>
            </div>
          </div>
        </section>

        <section id="demo" className="relative isolate scroll-mt-20 overflow-hidden bg-paper">
          <div aria-hidden className="glow-spot -top-24 right-[10%] -z-10 size-[30rem]" />
          <div className="mx-auto max-w-6xl px-4 pt-20 sm:px-6">
            <div className="glass grid items-center gap-10 rounded-[1.75rem] p-6 sm:p-10 lg:grid-cols-[1fr_1.1fr]">
              <div>
                <SectionHeading eyebrow="حساب دمو" title={`${PLATFORM.name} را رایگان امتحان کن`}>
                  قبل از خرید چالش، با حساب دمو وارد پلتفرم شو، معامله باز و بسته کن و اسپرد و کمیسیون هر نماد را خودت بررسی کن.
                </SectionHeading>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <DemoButton />
                  <span className="inline-flex items-center gap-1.5 text-sm text-muted">
                    <FlaskConical className="size-4" aria-hidden />
                    {user ? "حساب دمو مخصوص خودت" : "بدون ثبت‌نام"}
                  </span>
                </div>
                {demo === "busy" ? (
                  <p role="alert" className="mt-4 rounded-xl bg-warn-soft px-4 py-2.5 text-sm text-warn">
                    از این شبکه حساب‌های دموی زیادی ساخته شده است؛ کمی بعد دوباره امتحان کنید یا ثبت‌نام کنید.
                  </p>
                ) : null}
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {DEMO_POINTS.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="rounded-2xl border border-line/70 bg-surface/60 p-4">
                    <span className="mb-3 flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <h3 className="font-semibold">{title}</h3>
                    <p className="mt-1 text-sm leading-7 text-ink-2">{body}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="payouts" className="relative isolate scroll-mt-20 overflow-hidden bg-stage text-on-evergreen">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
            <div>
              <SectionHeading eyebrow="برداشت سود" title="سودت را با یک تیکت برداشت کن" tone="stage">
                در داشبورد نوع درخواست «برداشت سود» را انتخاب کن؛ فقط حساب‌های واقعی فعال در فهرست می‌آیند. مبلغ و آدرس کیف پول تترت را بنویس و وضعیت را در همان تیکت دنبال کن.
              </SectionHeading>
              <ul className="mt-6 grid gap-3 text-sm">
                {[
                  [Ticket, "درخواست با انتخاب شماره حساب واقعی از فهرست"],
                  [Wallet, "پرداخت سود فقط با تتر (USDT)، شبکه TRC20 یا BEP20"],
                  [Clock3, "اولین برداشت ۲۱ روز پس از اولین معامله در حساب واقعی، سپس هر ۱۴ روز"],
                ].map(([Icon, text]) => {
                  const I = Icon as typeof Ticket;
                  return (
                    <li key={text as string} className="flex items-center gap-3">
                      <span className="glass-dark flex size-8 items-center justify-center rounded-xl text-gold">
                        <I className="size-4" aria-hidden />
                      </span>
                      <span className="text-on-evergreen">{text as string}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="relative mx-auto w-full max-w-lg">
              <StageArt
                src={payoutCoins}
                sizes="(min-width: 1024px) 512px, 92vw"
                className="[mask-image:radial-gradient(ellipse_70%_70%_at_50%_50%,#000_58%,transparent_100%)]"
              />
              <div className="glass-dark relative z-10 mx-4 -mt-16 rounded-2xl p-5 sm:absolute sm:start-[-1.5rem] sm:-bottom-8 sm:mx-0 sm:mt-0 sm:w-80">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-on-evergreen-muted">رسید برداشت سود · نمونه</span>
                  <span className="flex items-center gap-1 rounded-full bg-mint/15 px-2 py-0.5 text-[0.7rem] font-semibold text-mint">
                    <Check className="size-3" aria-hidden />
                    پرداخت شد
                  </span>
                </div>
                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="font-display text-4xl text-gold">۷۳۶</span>
                  <span className="text-sm text-on-evergreen-muted">دلار</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-xs">
                  <div>
                    <dt className="text-on-evergreen-muted">حساب واقعی</dt>
                    <dd className="ltr mt-0.5 text-end font-mono text-on-evergreen">#70204814</dd>
                  </div>
                  <div>
                    <dt className="text-on-evergreen-muted">سهم معامله‌گر</dt>
                    <dd className="mt-0.5 text-on-evergreen">۸۰٪ از ۹۲۰ دلار</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className="relative isolate scroll-mt-20 overflow-hidden bg-paper">
          <div aria-hidden className="glow-spot top-20 -left-40 -z-10 size-[30rem]" />
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[20rem_1fr]">
            <div>
              <SectionHeading eyebrow="سؤالات متداول" title="پیش از شروع بدان" />
              <p className="mt-3 text-sm leading-7 text-ink-2">جواب سؤالت اینجا نیست؟ بعد از ثبت‌نام، از بخش تیکت‌ها با پشتیبانی در ارتباط باش.</p>
            </div>
            <div className="glass divide-y divide-line/80 rounded-3xl px-5 sm:px-6">
              {FAQ.map((f) => (
                <details key={f.q} className="group py-1">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#4ff0a0] to-[#14995a] text-[#03140b] transition group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="pb-5 text-sm leading-8 text-ink-2">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-4 pb-20 sm:px-6">
          <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-stage px-6 py-14 text-on-evergreen sm:px-12">
            <div aria-hidden className="pointer-events-none absolute -top-24 left-1/3 -z-10 size-[30rem] rounded-full bg-[radial-gradient(closest-side,rgb(31_191_114/0.3),transparent)]" />
            <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[2rem] border border-white/10" />
            <div className="relative flex flex-wrap items-center justify-between gap-6">
              <div>
                <h2 className="font-display text-3xl sm:text-4xl">اولین چالشت را امروز شروع کن</h2>
                <p className="mt-3 text-on-evergreen-muted">پرداخت، دریافت حساب فاز ۱ در داشبورد، و شروع معامله در {PLATFORM.name}.</p>
              </div>
              <Link href={startHref} className={buttonClass("mint", "lg", "btn-glow")}>
                انتخاب چالش
                <ArrowLeft className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      </main>
      <AnnouncementPopup where="site" />
      <SiteFooter />
    </>
  );
}
