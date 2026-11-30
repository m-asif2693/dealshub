"use client";

import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";

/**
 * A GET form that leaves empty and default fields out of the URL (`?retailer=x` rather than
 * `?q=&sort=discount_desc&retailer=x…`), so filtered views have short, shareable links. Without
 * JavaScript it submits like any GET form, and the page ignores the empty fields.
 */
export function CleanQueryForm({
  action,
  defaults = {},
  className,
  children,
}: {
  action: string;
  defaults?: Record<string, string>;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key, raw] of new FormData(event.currentTarget)) {
      if (typeof raw !== "string") continue;
      const value = raw.trim();
      if (value && defaults[key] !== value) params.set(key, value);
    }
    const query = params.toString();
    router.push(query ? `${action}?${query}` : action);
  }
  return (
    <form method="get" action={action} className={className} onSubmit={onSubmit}>
      {children}
    </form>
  );
}
