import { BRAND } from "@/config/business";

export type Mail = { to: string; subject: string; text: string; html?: string };

export async function sendMail(mail: Mail): Promise<"sent" | "logged"> {
  const url = process.env.SMTP_URL?.trim();
  if (!url) {
    console.warn(`[mail] SMTP_URL is not set, so this email was not sent.\n  to: ${mail.to}\n  subject: ${mail.subject}\n${mail.text}`);
    return "logged";
  }
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport(url);
  await transport.sendMail({ from: process.env.MAIL_FROM?.trim() || `${BRAND.name} <${BRAND.supportEmail}>`, ...mail });
  return "sent";
}
