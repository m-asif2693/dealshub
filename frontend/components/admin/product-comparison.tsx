import Link from "next/link";
import type { ReactNode } from "react";
import { ProductStatusBadge } from "@/components/admin/status-badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AdminProduct } from "@/types/admin";
import { SOLD_BY_LABELS } from "@/types/catalogue";

interface Row {
  label: string;
  /** Comparable text of each side (null = missing). */
  values: [string | null, string | null];
  render?: (product: AdminProduct) => ReactNode;
}

function rowsFor(a: AdminProduct, b: AdminProduct): Row[] {
  const text = (fn: (product: AdminProduct) => string | null): [string | null, string | null] => [fn(a), fn(b)];
  return [
    { label: "Brand", values: text((p) => p.brand) },
    { label: "Name", values: text((p) => p.name) },
    { label: "Size", values: text((p) => p.size?.display ?? null) },
    { label: "Net quantity", values: text((p) => p.size?.net.display ?? null) },
    { label: "Sold", values: text((p) => SOLD_BY_LABELS[p.soldBy]) },
    { label: "Barcodes", values: text((p) => p.barcodes.map((barcode) => barcode.code).join(", ") || null) },
    { label: "Category", values: text((p) => [p.category.name, p.subcategory?.name].filter(Boolean).join(" › ")) },
    { label: "Sold in", values: text((p) => p.countryCodes.join(", ")) },
    {
      label: "Attributes",
      values: text((p) =>
        Object.entries(p.attributes)
          .map(([key, value]) => `${key}: ${value}`)
          .join("; ") || null,
      ),
    },
    { label: "Normalised words", values: text((p) => p.identity.tokens.join(" ") || null) },
    { label: "Added", values: text((p) => formatDate(p.createdAt)) },
  ];
}

/** Two products side by side; rows that differ are highlighted. */
export function ProductComparison({ products, headings }: { products: [AdminProduct | null, AdminProduct | null]; headings: [string, string] }) {
  const [a, b] = products;
  if (!a || !b) {
    return <p className="text-sm text-muted-foreground">One of these products no longer exists.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-36" />
            {[a, b].map((product, index) => (
              <TableHead key={product.id} className="min-w-56 align-top">
                <span className="block text-xs font-normal text-muted-foreground">{headings[index]}</span>
                <Link href={`/admin/products/${product.id}`} className="font-semibold text-primary underline-offset-4 hover:underline">
                  {product.displayName}
                </Link>
                <span className="mt-1 flex">
                  <ProductStatusBadge product={product} />
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell className="text-muted-foreground">Image</TableCell>
            {[a, b].map((product) => (
              <TableCell key={product.id}>
                {product.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={product.image.thumbnailUrl} alt={product.displayName} className="size-20 rounded-md border bg-white object-contain" />
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </TableCell>
            ))}
          </TableRow>
          {rowsFor(a, b).map((row) => {
            const differs = (row.values[0] ?? "").toLowerCase() !== (row.values[1] ?? "").toLowerCase();
            return (
              <TableRow key={row.label} className={cn(differs && "bg-amber-50 dark:bg-amber-950/20")}>
                <TableCell className="text-muted-foreground">
                  {row.label}
                  {differs ? <span className="sr-only"> (differs)</span> : null}
                </TableCell>
                {row.values.map((value, index) => (
                  <TableCell key={index} className="whitespace-normal">
                    {value ?? <span className="text-muted-foreground">—</span>}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
