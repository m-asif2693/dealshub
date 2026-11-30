"use client";

import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { catchError, type ErrorInfo } from "next/error";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

interface FallbackProps {
  title?: string;
  description?: string;
}

function SectionErrorFallback({ title, description }: FallbackProps, { retry }: ErrorInfo) {
  return (
    <Alert variant="destructive" role="alert">
      <TriangleAlertIcon aria-hidden />
      <AlertTitle>{title ?? "Something went wrong"}</AlertTitle>
      <AlertDescription>
        <p>{description ?? "This section couldn't be loaded. Please try again in a moment."}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => retry()}>
          <RotateCwIcon aria-hidden /> Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/**
 * Error boundary for one section of a page, so a failing data source (e.g. the API being
 * unreachable) degrades that section instead of the whole page. Error details are logged,
 * never shown to visitors.
 */
export const SectionErrorBoundary = catchError(SectionErrorFallback);
