"use client";

import { ChevronDownIcon, CircleUserRoundIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

/** A disclosure menu that closes on navigation, on Escape and when focus or a click leaves it. */
export function AccountMenuPopover({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const close = (event: MouseEvent | KeyboardEvent) => {
      const details = ref.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") {
          details.open = false;
          details.querySelector("summary")?.focus();
        }
        return;
      }
      if (!details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details ref={ref} className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <CircleUserRoundIcon className="size-4" aria-hidden />
        <span className="max-w-32 truncate">{label}</span>
        <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
      </summary>
      <div className="absolute right-0 z-50 mt-1 w-56 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg">{children}</div>
    </details>
  );
}
