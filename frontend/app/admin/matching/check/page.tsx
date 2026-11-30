import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { MatchCandidateList } from "@/components/admin/match-candidates";
import { MatchingNav } from "@/components/admin/matching-nav";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { previewMatch } from "@/services/server/admin-service";
import type { MatchPreview } from "@/types/admin";

export const metadata: Metadata = { title: "Match checker" };

type SearchParams = PageProps<"/admin/matching/check">["searchParams"];

const DECISIONS: Record<MatchPreview["decision"], { title: string; text: string }> = {
  matched: { title: "Matched", text: "This listing is the same as a catalogue product. Offers for it would be linked automatically." },
  needs_review: { title: "Needs a person", text: "Similar products exist but identity is not certain. A reviewer would decide." },
  no_match: { title: "No match", text: "Nothing in the catalogue is the same product. It would be added as a new product." },
};

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 200) ?? "";
}

export default function MatchCheckPage({ searchParams }: PageProps<"/admin/matching/check">) {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Match checker"
        description="Type a product the way a retailer or flyer lists it to see how DealsHub reads it and which catalogue products it matches. Nothing is saved."
      />
      <MatchingNav />
      <Suspense fallback={<AdminContentSkeleton />}>
        <MatchCheck searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function MatchCheck({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const input = { name: one(params.name), brand: one(params.brand), size: one(params.size), barcode: one(params.barcode) };
  const preview = input.name.length >= 2 ? await previewMatch({ name: input.name, ...(input.brand ? { brand: input.brand } : {}), ...(input.size ? { size: input.size } : {}), ...(input.barcode ? { barcode: input.barcode } : {}) }) : null;

  return (
    <div className="grid gap-6">
      <form method="get" className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2" role="search">
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="check-name">Product as listed</Label>
          <Input id="check-name" name="name" required minLength={2} maxLength={200} defaultValue={input.name} placeholder="e.g. Dairy Milk 2 Litres" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="check-brand">Brand (if listed separately)</Label>
          <Input id="check-brand" name="brand" maxLength={80} defaultValue={input.brand} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="check-size">Size (if listed separately)</Label>
          <Input id="check-size" name="size" maxLength={40} defaultValue={input.size} placeholder="e.g. 2 L" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="check-barcode">Barcode</Label>
          <Input id="check-barcode" name="barcode" maxLength={32} defaultValue={input.barcode} inputMode="numeric" />
        </div>
        <div className="flex items-end">
          <Button type="submit">Check</Button>
        </div>
      </form>

      {preview ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{DECISIONS[preview.decision].title}</h2>
              </CardTitle>
              <CardDescription>{DECISIONS[preview.decision].text}</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">Brand</dt>
                <dd>
                  {preview.input.brand ?? "None"}
                  {preview.input.brandDetected ? <span className="text-muted-foreground"> (recognised in the name)</span> : null}
                </dd>
                <dt className="text-muted-foreground">Size</dt>
                <dd>
                  {preview.input.size ? preview.input.size.display : preview.input.sizeProblem ?? "Not found"}
                  {preview.input.sizeSource === "name" ? <span className="text-muted-foreground"> (read from the name)</span> : null}
                </dd>
                <dt className="text-muted-foreground">Barcode</dt>
                <dd>{preview.input.barcode ? `${preview.input.barcode.code} (${preview.input.barcode.format})` : preview.input.barcodeProblem ?? "None"}</dd>
                <dt className="text-muted-foreground">Compared words</dt>
                <dd>{preview.input.identity.tokens.join(" ") || "None"}</dd>
                {preview.input.identity.flags.length > 0 ? (
                  <>
                    <dt className="text-muted-foreground">Variant markers</dt>
                    <dd>{preview.input.identity.flags.map((flag) => (flag.startsWith("pct:") ? `${flag.slice(4)}%` : flag.replace(/_/g, " "))).join(", ")}</dd>
                  </>
                ) : null}
              </dl>
            </CardContent>
          </Card>
          {preview.matches.length > 0 ? (
            <section aria-labelledby="matches-heading" className="grid gap-3">
              <h2 id="matches-heading" className="text-lg font-semibold">
                Catalogue products compared
              </h2>
              <MatchCandidateList candidates={preview.matches} />
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
