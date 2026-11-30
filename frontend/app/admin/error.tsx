"use client";

import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";

/** Admin error boundary: the API may be unreachable or the request was not allowed. */
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="py-10">
      <EmptyState
        icon={TriangleAlertIcon}
        title="This admin page could not be loaded"
        description="The API may be unavailable, or your account may not have permission for this page. Try again in a moment."
        action={
          <Button onClick={() => retry()}>
            <RotateCwIcon aria-hidden /> Try again
          </Button>
        }
      />
    </div>
  );
}
