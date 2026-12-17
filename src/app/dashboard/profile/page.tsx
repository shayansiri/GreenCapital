import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import { requireUser } from "@/server/auth/session";
import { PageHeader } from "@/components/dashboard/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { LinkPending } from "@/components/ui/link-pending";
import { Float, ThemeArt } from "@/components/ui/art";
import shieldLight from "@/assets/landing/shield-light.webp";
import shieldDark from "@/assets/landing/shield-dark.webp";
import { faDate } from "@/lib/format";
import { KYC_STATUS_LABEL, KYC_STATUS_TONE } from "@/lib/labels";
import { PasswordForm, ProfileForm } from "./forms";

export const metadata: Metadata = { title: "پروفایل و احراز هویت" };

const KYC_TEXT = {
  none: "احراز هویت پس از پاس شدن فاز ۲ و پیش از صدور حساب واقعی لازم است. تیکت «احراز هویت» را با انتخاب حساب پاس‌شده ثبت کنید.",
  pending: "مدارک شما دریافت شده و در حال بررسی است.",
  verified: "هویت شما تأیید شده است و حساب واقعی بدون مانع صادر می‌شود.",
  rejected: "مدارک قبلی تأیید نشد. دلیل را در تیکت احراز هویت ببینید و مدارک جدید ارسال کنید.",
} as const;

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="پروفایل و احراز هویت" description={`عضو از ${faDate(user.createdAt)}`} />
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid gap-6">
          <ProfileForm name={user.name} phone={user.phone ?? ""} email={user.email} />
          <PasswordForm />
        </div>
        <aside className="card grid gap-3 p-5">
          <Float className="mx-auto -mt-1 w-24" duration={8} blend="theme">
            <ThemeArt light={shieldLight} dark={shieldDark} sizes="96px" />
          </Float>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <BadgeCheck className="size-5 text-brand" aria-hidden />
              احراز هویت
            </h2>
            <Badge tone={KYC_STATUS_TONE[user.kycStatus]}>{KYC_STATUS_LABEL[user.kycStatus]}</Badge>
          </div>
          <p className="text-sm leading-7 text-ink-2">{KYC_TEXT[user.kycStatus]}</p>
          {user.kycStatus === "none" || user.kycStatus === "rejected" ? (
            <Link href="/dashboard/tickets/new?type=kyc" className={buttonClass("secondary", "sm", "justify-self-start")}>
              <LinkPending><BadgeCheck className="size-4" aria-hidden /></LinkPending>
              ثبت تیکت احراز هویت
            </Link>
          ) : null}
        </aside>
      </div>
    </>
  );
}
