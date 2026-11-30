import { SITE_NAME } from "@/lib/site";
import { SiteLogo } from "./site-logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t bg-muted/40">
      <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-8 text-sm text-muted-foreground sm:px-6 md:grid-cols-[auto_1fr] md:items-start md:gap-10">
        <SiteLogo />
        <div className="space-y-2">
          <p>
            {SITE_NAME} shows grocery prices and deals collected only from authorized sources. Every offer shows when it was
            last verified. Prices can change, so please confirm them with the store before you shop.
          </p>
          <p>Prices are always shown in the currency of the selected country.</p>
        </div>
      </div>
    </footer>
  );
}
