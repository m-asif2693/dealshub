import { ShoppingBasketIcon } from "lucide-react";
import { SITE_NAME } from "@/lib/site";

export function SiteLogo() {
  return (
    <span className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <ShoppingBasketIcon className="size-4.5" aria-hidden />
      </span>
      <span className="text-lg">{SITE_NAME}</span>
    </span>
  );
}
