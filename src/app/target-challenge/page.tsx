import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { db } from "@/server/db";
import { getCurrentUser } from "@/server/auth/session";
import { listPlans } from "@/server/services/plans";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { TargetIcon, TargetIconDefs, TargetIconTile, type TargetIconName } from "@/components/target/icons";
import { TargetSizePicker } from "@/components/target/size-picker";
import { faNum } from "@/lib/format";
import { phasesText } from "@/lib/risk-rules";
import { TARGET_MONTHLY_LIMIT, TARGET_ROUND_DAYS, targetSizeOf, usdText, type TargetSize } from "@/lib/target";
import { PLATFORM } from "@/config/business";
import twin from "@/assets/target/twin.webp";
import bars from "@/assets/target/bars.webp";
import usdt from "@/assets/target/usdt.webp";
import "@/components/target/target.css";

export const metadata: Metadata = {
  title: "چالش هدف",
  description:
    "چالش هدف گرین کپیتال: مبلغ هدف را انتخاب کن، در دو مرحله به آن برس و کل همان مبلغ را به تتر بگیر. جایزه ۵۰ تا ۲٬۰۰۰ دلار، هزینه از ۵ دلار، فقط با حد ضرر ثابت.",
};

const pctText = (v: number) => `${faNum(v, 2)}٪`;

function ruleCards(s: TargetSize): { icon: TargetIconName; label: string; value: string; detail: string }[] {
  return [
    { icon: "target", label: "هدف هر مرحله", value: pctText(s.targetPct), detail: "همون مبلغ جایزه" },
    { icon: "floor", label: "حد ضرر ثابت", value: pctText(s.lossPct), detail: "با سود بالا نمی‌ره" },
    {
      icon: "layers",
      label: "ریسک هم‌زمان",
      value: s.riskPct !== null ? pctText(s.riskPct) : "ندارد",
      detail: "ضرر شناور معاملات باز؛ رسیدن بهش فقط پوزیشن‌ها رو می‌بنده",
    },
    { icon: "ninety", label: "مهلت هر مرحله", value: `${faNum(TARGET_ROUND_DAYS)} روز`, detail: "بدون حداقل روز معامله" },
    s.news.length
      ? { icon: "news", label: "اخبار مهم", value: "±۲ دقیقه", detail: s.news.length === 2 ? "معاملات باز ارز خبر بسته می‌شن و معامله تازه باز نمی‌شه" : phasesText(s.news) }
      : { icon: "news", label: "اخبار مهم", value: "آزاد", detail: "معامله روی خبر مجازه" },
    { icon: "nohedge", label: "هج و کپی‌ترید", value: "ممنوع", detail: "بین حساب‌های خودت یا با دیگران" },
    { icon: "ticket", label: "سقف خرید", value: `${faNum(TARGET_MONTHLY_LIMIT)} در ماه`, detail: "برای هر سایز" },
    { icon: "keep100", label: "جایزه", value: "یک بار", detail: "حساب بعد از پرداخت بسته می‌شه" },
  ];
}

export default async function TargetChallengePage() {
  const [user, plans] = await Promise.all([getCurrentUser(), listPlans(db, { activeOnly: true, kind: "target" })]);
  const all = plans.map(targetSizeOf);
  const starter = all.find((s) => s.once) ?? null;
  const sizes = all.filter((s) => !s.once);
  const buy = (id: string) => {
    const path = `/dashboard/new-challenge?plan=${id}`;
    return user ? path : `/register?next=${encodeURIComponent(path)}`;
  };
  const hrefs = Object.fromEntries(all.map((s) => [s.id, buy(s.id)]));
  const popularAt = Math.max(0, sizes.findIndex((s) => s.popular));
  const example = sizes[popularAt] ?? starter;
  const minPrice = sizes.length ? Math.min(...sizes.map((s) => s.priceCents)) : null;
  const maxPrize = all.length ? Math.max(...all.map((s) => s.prizeCents)) : null;
  const span = example ? example.lossCents + example.prizeCents : 1;
  const gained = example ? Math.round(example.prizeCents * 0.68) : 0;

  return (
    <>
      <SiteHeader user={user} />
      <main className="tc">
        <TargetIconDefs />
        <section className="tc-stage">
          <div aria-hidden className="tc-glow gold" style={{ width: "44rem", height: "44rem", top: "-14rem", left: "-10rem" }} />
          <div aria-hidden className="tc-glow green" style={{ width: "40rem", height: "40rem", top: "-10rem", right: "-14rem" }} />
          <div className="tc-wrap" style={{ position: "relative" }}>
            <div className="tc-hero">
              <div className="tc-hero-text">
                <span className="tc-pill glass-dark" style={{ color: "var(--tc-gold-2)" }}>
                  <TargetIcon name="target" /> چالش هدف، مدل جدید گرین کپیتال <span className="tc-new">جدید</span>
                </span>
                <h1 className="tc-display">
                  به هدفت بزن.
                  <br />
                  دوباره بزن.
                  <br />
                  <span className="tc-gold">جایزه‌ت رو بگیر.</span>
                </h1>
                <p className="lead">مبلغ هدف رو خودت انتخاب کن، در دو مرحله بهش برس و کل همون مبلغ رو به تتر بگیر. فقط یک قانون داره: حد ضرر ثابت.</p>
                <div className="tc-row">
                  <a href="#sizes" className="tc-btn mint">
                    انتخاب چالش هدف <TargetIcon name="arrow" />
                  </a>
                  <a href="#rules" className="tc-btn ghost glass-dark">
                    قوانین در یک نگاه
                  </a>
                </div>
                <dl className="tc-facts">
                  <div className="tc-fact glass-dark">
                    <dt>شروع از</dt>
                    <dd className="tc-display">{minPrice !== null ? `${faNum(minPrice / 100)} دلار` : "—"}</dd>
                  </div>
                  <div className="tc-fact glass-dark">
                    <dt>جایزه تا</dt>
                    <dd className="tc-display tc-gold">{maxPrize !== null ? `${faNum(maxPrize / 100)} دلار` : "—"}</dd>
                  </div>
                  <div className="tc-fact glass-dark">
                    <dt>پرداخت تتر</dt>
                    <dd className="tc-display">۲۴ ساعته</dd>
                  </div>
                </dl>
              </div>
              <div className="tc-art" aria-hidden>
                <Image className="target" src={twin} alt="" sizes="(min-width: 1024px) 420px, 62vw" priority />
                <Image className="coins" src={usdt} alt="" sizes="(min-width: 1024px) 220px, 28vw" />
                {example ? (
                  <div className="tc-float f1 glass-dark" style={{ top: "6%", right: 0, width: "15rem" }}>
                    <div className="tc-float-head">
                      <span>مرحله ۱، چالش</span>
                      <span className="tc-up">+{usdText(gained)}</span>
                    </div>
                    <div className="tc-gauge" style={{ "--zero": `${(example.lossCents / span) * 100}%`, "--fill": `${(gained / span) * 100}%`, marginTop: "0.6rem" } as React.CSSProperties}>
                      <em />
                      <i />
                      <b />
                    </div>
                    <div className="tc-gauge-ends">
                      <span className="bad">−{usdText(example.lossCents)}</span>
                      <span className="good">+{usdText(example.prizeCents)}</span>
                    </div>
                  </div>
                ) : null}
                <div className="tc-float f2 glass-dark" style={{ bottom: "14%", right: "2%", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <TargetIconTile name="fast" small />
                  <span style={{ display: "grid", lineHeight: 1.35 }}>
                    <b style={{ fontSize: "0.9rem" }}>جایزه به کیف پول تترت</b>
                    <span style={{ fontSize: "0.7rem", color: "var(--tc-mut)" }}>بعد از مرحله پرداخت، ۲ از ۲</span>
                  </span>
                </div>
                <div className="tc-float f3 glass-dark" style={{ top: "44%", left: "-1rem", padding: "0.55rem 0.8rem" }}>
                  <div className="tc-mini-track">
                    <i className="on" />
                    <s className="on" />
                    <i className="on" />
                    <s />
                    <i />
                  </div>
                </div>
              </div>
            </div>
            {starter ? (
              <div className="tc-ticket-glow">
                <div className="tc-coupon">
                  <TargetIconTile name="ticket" />
                  <div>
                    <small>فقط یک بار برای هر نفر</small>
                    <h3 className="tc-display">
                      چالش آشنایی <span className="tc-gold">{faNum(starter.priceCents / 100)} دلاری</span>
                    </h3>
                    <p>
                      {faNum(starter.prizeCents / 100)} دلار بساز، دوباره بساز، {faNum(starter.prizeCents / 100)} دلار بگیر؛ بهترین راه برای شروع.
                    </p>
                  </div>
                  <div className="go">
                    <Link href={hrefs[starter.id]} className="tc-btn gold sm" style={{ height: "2.6rem", fontSize: "0.9rem" }}>
                      شروع با {faNum(starter.priceCents / 100)} دلار <TargetIcon name="arrow" />
                    </Link>
                    <span className="serial">TRY-{String(starter.priceCents / 100).padStart(3, "0")}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ height: "3rem" }} />
            )}
          </div>
        </section>

        <section className="tc-stage" style={{ padding: "5.5rem 0 4.5rem" }}>
          <div className="tc-wrap">
            <div className="tc-cards3">
              <div className="tc-card glass-dark">
                <TargetIconTile name="prize" />
                <h3>جایزه نقدی واقعی</h3>
                <p>دو بار به هدف برسی، کل مبلغ هدف مال خودته؛ به تتر و ظرف ۲۴ ساعت.</p>
              </div>
              <div className="tc-card glass-dark">
                <TargetIconTile name="onerule" />
                <h3>فقط یک قانون</h3>
                <p>حد ضرر ثابت؛ نه حد ضرر روزانه، نه قانون ثبات، نه حداقل روز معامله.</p>
              </div>
              <div className="tc-card glass-dark">
                <TargetIconTile name="platform" />
                <h3>روی {PLATFORM.name}</h3>
                <p>کامپیوتر و موبایل، بدون نصب؛ با ابزار مدیریت ریسک داخلی.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="sizes" className="tc-stage" style={{ padding: "2rem 0 5.5rem", scrollMarginTop: "4rem" }}>
          <div aria-hidden className="tc-glow gold" style={{ width: "50rem", height: "30rem", top: "6rem", left: "50%", transform: "translateX(-50%)" }} />
          <div className="tc-wrap">
            <h2 className="tc-h2 tc-display">
              چالش <span className="tc-gold">هدفت</span> رو انتخاب کن
            </h2>
            <p className="tc-sub">مبلغ هدف همون جایزه‌ست. هزینه یک‌باره، بدون تمدید و بدون هزینه پنهان.</p>
            {sizes.length ? (
              <TargetSizePicker sizes={sizes} hrefs={hrefs} initial={popularAt} />
            ) : (
              <p className="tc-sub">فعلاً چالش هدفی برای خرید فعال نیست؛ به‌زودی برمی‌گردد.</p>
            )}
          </div>
        </section>

        <section className="tc-stage" style={{ padding: "4.5rem 0 5rem", borderTop: "1px solid rgb(255 255 255 / 0.06)" }}>
          <div className="tc-wrap">
            <h2 className="tc-h2 tc-display">
              چالش هدف <span className="tc-mint">چطور</span> کار می‌کنه؟
            </h2>
            <p className="tc-sub">سه قدم تا جایزه: یک بار به هدف برس، دوباره برس، جایزه‌ت رو بگیر.</p>
            <ol className="tc-track3" style={{ listStyle: "none", padding: 0 }}>
              <li className="tc-node">
                <div className="dot">
                  <b>۱</b>
                </div>
                <div className="card">
                  <h3 className="tc-display">هدفت رو انتخاب کن</h3>
                  <p>
                    از {sizes.length ? faNum(sizes[0].prizeCents / 100) : "۱۰۰"} تا {maxPrize !== null ? faNum(maxPrize / 100) : "۲٬۰۰۰"} دلار؛ هر چقدر که می‌خوای.
                  </p>
                  <div className="art">
                    <Image src={bars} alt="" sizes="(min-width: 1024px) 300px, 80vw" />
                  </div>
                </div>
              </li>
              <li className="tc-node">
                <div className="dot">
                  <b>۲</b>
                </div>
                <div className="card">
                  <h3 className="tc-display">دو بار به هدف بزن</h3>
                  <p>مرحله چالش، بعد مرحله پرداخت در یک حساب تازه؛ هر بار همون هدف.</p>
                  <div className="art">
                    <Image src={twin} alt="" sizes="(min-width: 1024px) 200px, 50vw" />
                  </div>
                </div>
              </li>
              <li className="tc-node">
                <div className="dot g">
                  <b>۳</b>
                </div>
                <div className="card">
                  <h3 className="tc-display">جایزه‌ت رو بگیر</h3>
                  <p>کل مبلغ هدف، بدون تقسیم سود، به کیف پول تترت؛ ظرف ۲۴ ساعت.</p>
                  <div className="art">
                    <Image src={usdt} alt="" sizes="(min-width: 1024px) 200px, 50vw" />
                  </div>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className="tc-stage" style={{ padding: "4.5rem 0 5rem" }}>
          <div aria-hidden className="tc-glow green" style={{ width: "40rem", height: "40rem", bottom: "-20rem", right: "-10rem" }} />
          <div className="tc-wrap tc-why">
            <div>
              <h2 className="tc-display">
                چرا
                <br />
                <span className="tc-gold">چالش هدف؟</span>
              </h2>
              <p>
                اگه تازه‌کاری یا می‌خوای استراتژیت رو محک بزنی، چالش هدف بهترین شروعه: یک قانون، یک هدف، دو بار تکرار. هر وقت آماده‌ی سرمایه‌ی بزرگ‌تر شدی،{" "}
                <Link href="/#plans" style={{ color: "var(--tc-gold-2)" }}>
                  چالش‌های دو فازی گرین کپیتال
                </Link>{" "}
                منتظرتن.
              </p>
            </div>
            <div>
              <h3 className="tc-display tc-mint">بهتر معامله کن</h3>
              <ul className="tc-list">
                <WhyItem icon="target" title="به هدف رسیدن رو یاد بگیر" body="یک هدف مشخص و تمرکز روی همون." />
                <WhyItem icon="floor" title="به حد ضررت احترام بذار" body="بالای حد ضرر بمون، توی بازی می‌مونی." />
                <WhyItem icon="strategy" title="استراتژیت رو بساز" body="با یک قانون، ستاپ‌هات رو امتحان کن." />
                <WhyItem icon="twice" title="دو بار ثابتش کن" body="یک روز خوش‌شانس کافی نیست؛ عادت خوب کافیه." />
              </ul>
            </div>
            <div>
              <h3 className="tc-display tc-gold">بهتر پول بگیر</h3>
              <ul className="tc-list">
                <WhyItem icon="keep100" title="۱۰۰٪ هدف مال خودت" body="بدون تقسیم سود؛ کل مبلغ هدف جایزه‌ست." />
                <WhyItem icon="nodaily" title="بدون حد ضرر روزانه" body="روز بد پیش میاد؛ فقط حد ضرر ثابت تمومش می‌کنه." />
                <WhyItem icon="free" title="بدون قانون ثبات" body="روز بزرگ، روز کوچیک؛ همه حساب می‌شه." />
                <WhyItem icon="fast" title="پرداخت تتر ظرف ۲۴ ساعت" body="TRC20 یا BEP20، با یک تیکت." />
              </ul>
            </div>
          </div>
        </section>

        <section id="rules" className="tc-paper" style={{ padding: "4.5rem 0", scrollMarginTop: "4rem" }}>
          <div className="tc-wrap">
            <h2 className="tc-h2 tc-display">قوانین در یک نگاه</h2>
            <p className="tc-sub">همه درصدها نسبت به بالانس اسمی حساب هستن: ۱۰ برابر مبلغ هدف.</p>
            {example ? (
              <div className="tc-rules">
                {ruleCards(example).map((r) => (
                  <div key={r.label} className="tc-rule">
                    <TargetIconTile name={r.icon} small />
                    <small>{r.label}</small>
                    <b>{r.value}</b>
                    <span>{r.detail}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {all.length ? (
              <div style={{ overflowX: "auto" }}>
                <table className="tc-table">
                  <thead>
                    <tr>
                      <th>جایزه (هدف)</th>
                      <th>بالانس اسمی</th>
                      <th>حد ضرر ثابت</th>
                      <th>ریسک هم‌زمان</th>
                      <th>هزینه یک‌باره</th>
                    </tr>
                  </thead>
                  <tbody>
                    {all.map((s) => (
                      <tr key={s.id} className={s.popular ? "pop" : undefined}>
                        <td className="m g">{usdText(s.prizeCents)}</td>
                        <td className="m">{usdText(s.balance * 100)}</td>
                        <td className="m r">−{usdText(s.lossCents)}</td>
                        <td className="m">{s.riskCents !== null ? usdText(s.riskCents) : "—"}</td>
                        <td className="m">
                          {usdText(s.priceCents)}
                          {s.once ? <small style={{ display: "block", direction: "rtl", fontFamily: "var(--font-vazirmatn)", color: "var(--muted)" }}>یک بار برای هر نفر</small> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <p className="tc-fine">
              همه قوانین چالش هدف، همراه قوانین مشترک همه چالش‌ها (معاملات ممنوع، احراز هویت و یک کاربر برای هر نفر)، در{" "}
              <Link href="/rules/target" style={{ color: "var(--brand)" }}>
                صفحه قوانین چالش هدف
              </Link>{" "}
              آمده است. جایزه پس از احراز هویت و بررسی معاملات هر دو مرحله پرداخت می‌شود.
            </p>
          </div>
        </section>

        <section className="tc-paper" style={{ padding: "0 0 4rem" }}>
          <div className="tc-wrap">
            <div className="tc-cta">
              <Image src={twin} alt="" sizes="22rem" style={{ width: "22rem", height: "auto", left: "-4rem", top: "-3rem", transform: "rotate(-8deg)" }} />
              <Image src={usdt} alt="" sizes="18rem" style={{ width: "18rem", height: "auto", right: "-3rem", bottom: "-4rem" }} />
              <h2 className="tc-display" style={{ color: "var(--on-evergreen)", position: "relative" }}>
                آماده‌ای
                <br />
                <span className="tc-gold">به هدف بزنی؟</span>
              </h2>
              <a href="#sizes" className="tc-btn gold" style={{ position: "relative" }}>
                انتخاب چالش هدف <TargetIcon name="arrow" />
              </a>
            </div>
            <p className="tc-fine">
              چالش هدف یک ارزیابی در محیط شبیه‌سازی‌شده است؛ معاملات در بازار واقعی اجرا نمی‌شوند و جایزه طبق قوانین چالش پرداخت می‌شود. این محصول به حساب واقعی منتهی نمی‌شود.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function WhyItem({ icon, title, body }: { icon: TargetIconName; title: string; body: string }) {
  return (
    <li>
      <TargetIconTile name={icon} small />
      <div>
        <b>{title}</b>
        <span>{body}</span>
      </div>
    </li>
  );
}
