import Link from "next/link";
import { CategoryIcon } from "@/components/catalogue/category-icon";
import type { Subcategory } from "@/types/catalogue";

/** A category tile (spec 9.5): its permitted image, or its icon, with the number of products. */
export function CategoryCard({ category }: { category: Subcategory }) {
  return (
    <Link
      href={category.path}
      className="flex h-full items-center gap-3 rounded-xl border bg-card p-4 transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {category.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={category.image.thumbnailUrl} alt="" className="size-12 shrink-0 rounded-lg bg-white object-cover" loading="lazy" />
      ) : (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <CategoryIcon icon={category.icon} />
        </span>
      )}
      <span>
        <span className="block font-medium">{category.name}</span>
        <span className="text-sm text-muted-foreground">
          {category.productCount} product{category.productCount === 1 ? "" : "s"}
        </span>
      </span>
    </Link>
  );
}
