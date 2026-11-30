import { cn } from "@/lib/utils";

/**
 * A retailer's logo when we have recorded permission to display it, otherwise a neutral
 * monogram (never an imitation of the brand).
 */
export function RetailerMark({ name, logoUrl, className }: { name: string; logoUrl: string | null; className?: string }) {
  if (logoUrl) {
    return (
      // Logos are re-encoded and resized by the API when uploaded.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={`${name} logo`}
        loading="lazy"
        className={cn("size-12 shrink-0 rounded-lg border bg-white object-contain p-1", className)}
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span
      aria-hidden
      className={cn("flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-semibold text-muted-foreground", className)}
    >
      {initials}
    </span>
  );
}
