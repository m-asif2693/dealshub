"use client";

import { useId } from "react";

/**
 * Element ids unique to one form instance. Next.js keeps previously visited pages mounted (but
 * hidden), so two forms of the same kind can be in the document at once; fixed ids would make
 * their labels point at the hidden form's controls.
 */
export function useFieldIds(prefix: string): (name: string) => string {
  const suffix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (name) => `${prefix}-${name}-${suffix}`;
}
