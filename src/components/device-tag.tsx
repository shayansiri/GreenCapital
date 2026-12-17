"use client";

import { useEffect } from "react";
import { DEVICE_COOKIE, FINGERPRINT_COOKIE, HARDWARE_COOKIE, cleanDeviceId } from "@/lib/device";
import { collectFingerprint } from "@/lib/fingerprint";

export function DeviceTag() {
  useEffect(() => {
    const t = window.setTimeout(() => {
      tag().catch(() => {
      });
    }, 300);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}

const TWO_YEARS = 2 * 365 * 24 * 3600;
const SENT = "gc_profile_sent";

function readCookie(name: string) {
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=${TWO_YEARS}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}

function randomId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function storage(get: true): string | null;
function storage(get: false, value: string): void;
function storage(get: boolean, value?: string) {
  try {
    if (get) return localStorage.getItem(DEVICE_COOKIE);
    localStorage.setItem(DEVICE_COOKIE, value!);
  } catch {
  }
  return null;
}

async function tag() {
  const id = cleanDeviceId(readCookie(DEVICE_COOKIE)) ?? cleanDeviceId(storage(true)) ?? randomId();
  writeCookie(DEVICE_COOKIE, id);
  storage(false, id);

  const { fingerprint, hardware, profile } = await collectFingerprint();
  writeCookie(FINGERPRINT_COOKIE, fingerprint);
  writeCookie(HARDWARE_COOKIE, hardware);

  let sent: string | null = null;
  try {
    sent = sessionStorage.getItem(SENT);
  } catch {
  }
  if (sent === fingerprint) return;
  const res = await fetch("/api/device", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fingerprint, hardware, profile }),
    keepalive: true,
  });
  if (res.ok) {
    try {
      sessionStorage.setItem(SENT, fingerprint);
    } catch {
    }
  }
}
