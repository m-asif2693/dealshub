import { SearchXIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";

export default function AdminNotFound() {
  return (
    <div className="py-10">
      <EmptyState
        icon={SearchXIcon}
        title="Record not found"
        description="It may have been deleted, or the link is incorrect."
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild variant="outline">
              <Link href="/admin/retailers">Retailers</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/stores">Stores</Link>
            </Button>
          </div>
        }
      />
    </div>
  );
}
