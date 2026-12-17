"use client";

import { useLinkStatus } from "next/link";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/cn";

export function LinkPending({ children, className = "size-4" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle className={cn("shrink-0 animate-spin", className)} aria-hidden /> : children;
}
