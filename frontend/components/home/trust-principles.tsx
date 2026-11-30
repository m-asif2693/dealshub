import { BadgeCheckIcon, CalendarClockIcon, CoinsIcon, ShieldCheckIcon } from "lucide-react";
import { Section } from "@/components/common/section";

const PRINCIPLES = [
  {
    icon: BadgeCheckIcon,
    title: "Verified, never invented",
    description: "We don't guess prices or expiry dates. If something is unknown, we say so.",
  },
  {
    icon: CalendarClockIcon,
    title: "Always dated",
    description: "Every deal shows when it was last verified, so you know how fresh it is.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Authorized sources only",
    description: "Deals come from official retailer sources and partners that permit their use.",
  },
  {
    icon: CoinsIcon,
    title: "The right currency",
    description: "Canadian and US prices are never mixed. Every price carries its currency.",
  },
] as const;

export function TrustPrinciples() {
  return (
    <Section title="Data you can trust" className="border-t">
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {PRINCIPLES.map(({ icon: Icon, title, description }) => (
          <li key={title} className="flex gap-3">
            <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <div>
              <h3 className="font-medium">{title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
