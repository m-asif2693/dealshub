import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface SectionProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  headingLevel?: "h2" | "h3";
}

/** Consistent page section: heading, optional description, content. */
export function Section({ title, description, children, className, headingLevel: Heading = "h2" }: SectionProps) {
  return (
    <section className={cn("mx-auto w-full max-w-6xl px-4 py-12 sm:px-6", className)}>
      <div className="mb-6 max-w-2xl">
        <Heading className="text-2xl font-semibold tracking-tight">{title}</Heading>
        {description ? <p className="mt-2 text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}
