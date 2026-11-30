import { BellRingIcon, CalculatorIcon, HeartIcon, ScaleIcon, SmartphoneIcon } from "lucide-react";
import Link from "next/link";
import { Section } from "@/components/common/section";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const FEATURES = [
  {
    icon: CalculatorIcon,
    title: "Shopping lists and the cheapest basket",
    description: "Price your list at every store, or split it across a few stores to pay less. Missing prices are shown, never guessed.",
    href: "/shopping-lists",
    status: "Free account",
  },
  {
    icon: BellRingIcon,
    title: "Price alerts",
    description: "Track a product with a target price. You're alerted when a verified offer reaches it.",
    href: "/price-alerts",
    status: "Free account",
  },
  {
    icon: HeartIcon,
    title: "Favourite products and stores",
    description: "Keep the products and stores you buy from, with their current best prices.",
    href: "/favorites",
    status: "Free account",
  },
  {
    icon: ScaleIcon,
    title: "Compare products",
    description: "Put up to four products side by side with their unit prices. Use “Compare” on a product page.",
    href: null,
    status: "Available",
  },
  {
    icon: SmartphoneIcon,
    title: "Notifications and deal reminders",
    description: "Price alerts by push and email, and reminders before a saved deal ends.",
    href: null,
    status: "Coming soon",
  },
] as const;

/** What shoppers can do; only the last item is still being built (and is labelled so). */
export function FeatureRoadmap() {
  return (
    <Section title="Plan your shopping" description="Tools that use the verified prices of the stores in your city.">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, description, href, status }) => (
          <li key={title}>
            <Card className="h-full">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <Badge variant={status === "Coming soon" ? "secondary" : "outline"}>{status}</Badge>
                </div>
                <CardTitle className="mt-3 text-base">
                  {href ? (
                    <Link href={href} className="underline-offset-4 hover:underline">
                      {title}
                    </Link>
                  ) : (
                    title
                  )}
                </CardTitle>
                <CardDescription>{description}</CardDescription>
              </CardHeader>
            </Card>
          </li>
        ))}
      </ul>
    </Section>
  );
}
