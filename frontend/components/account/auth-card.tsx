import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** The frame of the sign-in, registration and password pages. */
export function AuthCard({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-12 sm:py-16">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">{title}</h1>
          </CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  );
}

/** "Continue with Google" (only when the API has a Google client configured). */
export function GoogleButton({ next }: { next?: string | undefined }) {
  return (
    <a
      href={`/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      className="inline-flex h-10 w-full items-center justify-center rounded-md border bg-background px-4 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      Continue with Google
    </a>
  );
}
