import Link from "next/link";
import { ProductImage } from "@/components/catalogue/product-image";
import type { ProductSummary } from "@/types/catalogue";

/** A product on a listing: photo (or icon tile), brand, name and size. No prices before Phase 4. */
export function ProductCard({ product }: { product: ProductSummary }) {
  return (
    <Link
      href={product.path}
      className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-3 transition-colors outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ProductImage image={product.image} alt={product.displayName} fallbackIcon={(product.subcategory ?? product.category).icon} />
      <span className="grid gap-0.5">
        {product.brand ? <span className="text-xs font-medium text-muted-foreground uppercase">{product.brand}</span> : null}
        <span className="font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{product.name}</span>
        <span className="text-sm text-muted-foreground">
          {product.size?.display ?? (product.soldBy === "weight" ? "Sold by weight" : "Sold by the piece")}
        </span>
      </span>
    </Link>
  );
}
