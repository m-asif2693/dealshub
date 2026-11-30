import { CategoryIcon } from "@/components/catalogue/category-icon";
import { cn } from "@/lib/utils";
import type { CategoryIcon as CategoryIconName, PublicImage } from "@/types/catalogue";

/**
 * A product photo when one was uploaded with a recorded permission, otherwise a neutral tile with
 * the category's icon (never a stand-in photo of a real product).
 */
export function ProductImage({
  image,
  alt,
  fallbackIcon,
  size = "thumbnail",
  className,
}: {
  image: PublicImage | null;
  alt: string;
  fallbackIcon: CategoryIconName;
  size?: "thumbnail" | "full";
  className?: string;
}) {
  if (image) {
    const thumbnail = size === "thumbnail";
    return (
      // Re-encoded and resized by the API (two renditions); served from our own storage.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={thumbnail ? image.thumbnailUrl : image.url}
        alt={alt}
        width={thumbnail ? image.thumbnailWidth : image.width}
        height={thumbnail ? image.thumbnailHeight : image.height}
        loading={thumbnail ? "lazy" : "eager"}
        className={cn("aspect-square w-full rounded-lg bg-white object-contain", className)}
      />
    );
  }
  return (
    <div
      role="img"
      aria-label={`${alt}: no photo yet`}
      className={cn("flex aspect-square w-full items-center justify-center rounded-lg bg-muted text-muted-foreground", className)}
    >
      <CategoryIcon icon={fallbackIcon} className={size === "full" ? "size-16" : "size-10"} />
    </div>
  );
}
