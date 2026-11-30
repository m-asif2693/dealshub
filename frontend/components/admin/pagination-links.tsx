import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { PaginationMeta } from "@/types/store";

/** Previous/next links that keep the current filters. */
export function PaginationLinks({ meta, basePath, query }: { meta: PaginationMeta; basePath: string; query: Record<string, string | undefined> }) {
  if (meta.totalPages <= 1) return null;
  const href = (page: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
    params.set("page", String(page));
    return `${basePath}?${params.toString()}`;
  };
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 text-sm">
      <span className="text-muted-foreground">
        Page {meta.page} of {meta.totalPages} · {meta.totalItems} total
      </span>
      <div className="flex gap-2">
        {meta.hasPreviousPage ? (
          <Button asChild variant="outline" size="sm">
            <Link href={href(meta.page - 1)}>Previous</Link>
          </Button>
        ) : null}
        {meta.hasNextPage ? (
          <Button asChild variant="outline" size="sm">
            <Link href={href(meta.page + 1)}>Next</Link>
          </Button>
        ) : null}
      </div>
    </nav>
  );
}
