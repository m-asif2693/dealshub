"use client";

import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";

/** Route-level error boundary. Details are logged; visitors see a friendly message. */
export default function RouteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
      <EmptyState
        icon={TriangleAlertIcon}
        title="Something went wrong"
        description="We couldn't load this page. Please try again in a moment."
        action={
          <Button onClick={() => retry()}>
            <RotateCwIcon aria-hidden /> Try again
          </Button>
        }
      />
    </div>
  );
}
