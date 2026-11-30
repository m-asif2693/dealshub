"use client";

import { type KeyboardEvent, type PointerEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/format";
import { type DealScope, type PriceHistory, PROMOTION_LABELS, type PromotionType } from "@/types/deals";

const DAY_MS = 86_400_000;
/** Checks further apart than this are not joined: a live deal must be re-verified within 7 days. */
export const GAP_DAYS = 8;
/** Categorical colour slots (globals.css --series-1..8); more series than this go to the table only. */
const MAX_SERIES = 8;
const PLOT_HEIGHT = 220;
const MARGIN = { top: 28, right: 16, bottom: 28, left: 64 };
/** Secondary encoding, so a series is never told apart by colour alone. */
const SHAPES = ["circle", "square", "diamond", "triangle"] as const;
type Shape = (typeof SHAPES)[number];

const SCOPE_SUFFIX: Record<Exclude<DealScope, "store">, string> = { city: "city-wide", region: "region-wide", national: "nationwide" };

export interface ChartPoint {
  t: number;
  price: number;
  regular: number | null;
  promotionType: PromotionType;
}

export interface ChartSeries {
  key: string;
  label: string;
  /** Colour and shape slot, fixed by the series' identity (never by rank). */
  slot: number;
  points: ChartPoint[];
}

export function seriesLabel(series: PriceHistory["series"][number]): string {
  if (series.store) return `${series.retailer.name}, ${series.store.name}`;
  if (series.scope === "store") return `${series.retailer.name} (a store no longer listed)`;
  return `${series.retailer.name} (${SCOPE_SUFFIX[series.scope]})`;
}

/** Runs of points whose neighbours are at most `gapDays` apart; a longer gap starts a new run. */
export function splitAtGaps(points: ChartPoint[], gapDays = GAP_DAYS): ChartPoint[][] {
  const runs: ChartPoint[][] = [];
  for (const point of points) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (run && last && point.t - last.t <= gapDays * DAY_MS) run.push(point);
    else runs.push([point]);
  }
  return runs;
}

const TICK_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 50_000, 100_000];

/** Round price ticks (minor units) around [min, max], with some air above and below. */
export function priceTicks(min: number, max: number, intervals = 4): number[] {
  const pad = Math.max((max - min) * 0.1, max * 0.05, 1);
  const low = Math.max(0, min - pad);
  const high = max + pad;
  const step = TICK_STEPS.find((candidate) => (high - low) / candidate <= intervals) ?? TICK_STEPS.at(-1)!;
  const ticks: number[] = [];
  for (let value = Math.floor(low / step) * step; value <= Math.ceil(high / step) * step; value += step) ticks.push(value);
  return ticks;
}

/** Chart-ready series: identity-sorted, capped at MAX_SERIES (the most recently checked are kept). */
export function chartSeries(history: PriceHistory): { shown: ChartSeries[]; total: number } {
  const all = history.series.map((series) => ({
    key: `${series.retailer.id}:${series.store?.id ?? series.scope}`,
    label: seriesLabel(series),
    points: series.points
      .map((point) => ({
        t: Date.parse(point.observedAt),
        price: point.comparablePriceMinor,
        regular: point.regularPriceMinor,
        promotionType: point.promotionType,
      }))
      .sort((a, b) => a.t - b.t),
  }));
  const kept = [...all].sort((a, b) => (b.points.at(-1)?.t ?? 0) - (a.points.at(-1)?.t ?? 0)).slice(0, MAX_SERIES);
  const shown = kept.sort((a, b) => a.label.localeCompare(b.label)).map((series, slot) => ({ ...series, slot }));
  return { shown, total: all.length };
}

function Marker({ shape, x, y, color }: { shape: Shape; x: number; y: number; color: string }) {
  // A 2px ring in the surface colour keeps overlapping markers legible.
  const common = { fill: color, stroke: "var(--card)", strokeWidth: 4, paintOrder: "stroke" as const };
  switch (shape) {
    case "circle":
      return <circle cx={x} cy={y} r={4} {...common} />;
    case "square":
      return <rect x={x - 3.5} y={y - 3.5} width={7} height={7} rx={1} {...common} />;
    case "diamond":
      return <path d={`M${x} ${y - 5}L${x + 5} ${y}L${x} ${y + 5}L${x - 5} ${y}Z`} {...common} />;
    case "triangle":
      return <path d={`M${x} ${y - 5}L${x + 5} ${y + 4}L${x - 5} ${y + 4}Z`} {...common} />;
  }
}

function LegendKey({ slot }: { slot: number }) {
  const color = `var(--series-${slot + 1})`;
  return (
    <svg width={24} height={12} viewBox="0 0 24 12" aria-hidden className="shrink-0">
      <line x1={1} x2={23} y1={6} y2={6} stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Marker shape={SHAPES[slot % SHAPES.length]!} x={12} y={6} color={color} />
    </svg>
  );
}

interface Readout {
  t: number;
  rows: { series: ChartSeries; point: ChartPoint }[];
}

/**
 * Verified price history (spec 12.2). Each marker is a price staff checked against the retailer's
 * source; checks more than GAP_DAYS apart are not joined, so missing weeks stay visible. Hover,
 * touch or the arrow keys read the prices at a date; the table lists every observation.
 */
export function PriceHistoryChart({ history, timeZone, locale = "en-CA" }: { history: PriceHistory; timeZone: string; locale?: string }) {
  const { shown, total } = useMemo(() => chartSeries(history), [history]);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const tableId = useId();

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const dayFormat = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone }), [locale, timeZone]);
  const longDayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone }),
    [locale, timeZone],
  );
  const money = (minor: number) => formatMoney(minor, history.currencyCode, locale);
  const per = history.comparedPer === "kg" ? "per kg" : "per item";

  const points = shown.flatMap((series) => series.points);
  const times = [...new Set(points.map((point) => point.t))].sort((a, b) => a - b);
  const prices = points.map((point) => point.price);
  const yTicks = prices.length > 0 ? priceTicks(Math.min(...prices), Math.max(...prices)) : [0, 100];
  const yMin = yTicks[0]!;
  const yMax = yTicks.at(-1)!;
  const tMin = times[0] ?? 0;
  const tMax = times.at(-1) ?? 0;
  const tPad = Math.max((tMax - tMin) * 0.04, DAY_MS / 4);
  const domain = [tMin - tPad, tMax + tPad] as const;

  const plotLeft = MARGIN.left;
  const plotRight = Math.max(plotLeft + 80, width - MARGIN.right);
  const plotTop = MARGIN.top;
  const plotBottom = MARGIN.top + PLOT_HEIGHT;
  const height = plotBottom + MARGIN.bottom;
  const x = (t: number) => plotLeft + ((t - domain[0]) / (domain[1] - domain[0])) * (plotRight - plotLeft);
  const y = (price: number) => plotBottom - ((price - yMin) / (yMax - yMin || 1)) * (plotBottom - plotTop);

  const tickCount = Math.min(6, Math.max(2, Math.floor((plotRight - plotLeft) / 96)));
  const xTicks: { t: number; label: string }[] = [];
  for (let index = 0; index < tickCount; index += 1) {
    const t = tMin + ((tMax - tMin) * index) / (tickCount - 1);
    const label = dayFormat.format(t);
    if (!xTicks.some((tick) => tick.label === label)) xTicks.push({ t, label });
  }

  /** Each series' latest check at or before `t` (within GAP_DAYS): what was known on that date. */
  const readoutAt = (t: number): Readout => ({
    t,
    rows: shown
      .map((series) => ({ series, point: series.points.filter((point) => point.t <= t && t - point.t <= GAP_DAYS * DAY_MS).at(-1) }))
      .filter((row): row is Readout["rows"][number] => !!row.point),
  });
  const readout = active === null ? null : readoutAt(times[active]!);
  const describe = (value: Readout) =>
    `${longDayFormat.format(value.t)}: ${value.rows.map((row) => `${row.series.label} ${money(row.point.price)}`).join("; ")}`;

  const select = (index: number | null, announce: boolean) => {
    setActive(index);
    if (announce && index !== null) setAnnouncement(describe(readoutAt(times[index]!)));
  };

  const onPointer = (event: PointerEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg || times.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) * width) / (rect.width || width);
    let nearest = 0;
    times.forEach((t, index) => {
      if (Math.abs(x(t) - px) < Math.abs(x(times[nearest]!) - px)) nearest = index;
    });
    select(nearest, false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (times.length === 0) return;
    const last = times.length - 1;
    const current = active ?? last;
    const next =
      event.key === "ArrowLeft" ? Math.max(0, current - 1)
      : event.key === "ArrowRight" ? Math.min(last, current + 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : undefined;
    if (event.key === "Escape") {
      select(null, false);
      return;
    }
    if (next === undefined) return;
    event.preventDefault();
    select(next, true);
  };

  if (!history.coverage.sufficient) {
    return (
      <div className="grid gap-3 text-sm text-muted-foreground">
        <p>
          {history.coverage.observations === 0
            ? "No price history yet."
            : `Not enough history for a chart yet: ${history.coverage.observations} verified price${history.coverage.observations === 1 ? "" : "s"} on ${history.coverage.distinctDays} day${history.coverage.distinctDays === 1 ? "" : "s"}.`}{" "}
          A chart appears once prices have been checked on at least two different days. Gaps in coverage are always shown, never
          filled in.
        </p>
        {history.coverage.observations > 0 ? <HistoryTable history={history} id={tableId} dayFormat={longDayFormat} money={money} per={per} /> : null}
      </div>
    );
  }

  const coverage = history.coverage;
  const summary = `${coverage.observations} verified prices ${per}, ${coverage.from ? dayFormat.format(Date.parse(coverage.from)) : ""} to ${coverage.to ? dayFormat.format(Date.parse(coverage.to)) : ""}, from ${shown.length === 1 ? shown[0]!.label : `${total} sources`}.`;
  const tooltipLeft = readout ? x(readout.t) : 0;

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {summary} Each marker is a price our team checked against the retailer&apos;s own source; checks more than {GAP_DAYS} days
        apart are not joined, so gaps stay visible.
        {total > shown.length ? ` The chart shows the ${shown.length} most recently checked; the table lists all ${total}.` : ""}
      </p>
      {shown.length > 1 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Legend">
          {shown.map((series) => (
            <li key={series.key} className="flex items-center gap-1.5">
              <LegendKey slot={series.slot} />
              {series.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div
        ref={wrapperRef}
        className="relative rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        tabIndex={0}
        role="group"
        aria-label={`Price history chart. ${summary} Use the left and right arrow keys to read the prices at each date.`}
        onKeyDown={onKeyDown}
        onBlur={() => select(null, false)}
      >
        <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full touch-pan-y select-none" aria-hidden>
          <text x={0} y={11} className="fill-muted-foreground text-[11px]">
            Price {per}
          </text>
          {yTicks.map((tick) => (
            <g key={tick}>
              <line x1={plotLeft} x2={plotRight} y1={y(tick)} y2={y(tick)} stroke="var(--border)" strokeWidth={1} />
              <text x={plotLeft - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                {money(tick)}
              </text>
            </g>
          ))}
          {xTicks.map((tick, index) => (
            <text
              key={tick.label}
              x={x(tick.t)}
              y={plotBottom + 18}
              textAnchor={index === 0 && xTicks.length > 1 ? "start" : index === xTicks.length - 1 && xTicks.length > 1 ? "end" : "middle"}
              className="fill-muted-foreground text-[11px] tabular-nums"
            >
              {tick.label}
            </text>
          ))}
          {readout ? (
            <line x1={x(readout.t)} x2={x(readout.t)} y1={plotTop} y2={plotBottom} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.6} />
          ) : null}
          {shown.map((series) => {
            const color = `var(--series-${series.slot + 1})`;
            return (
              <g key={series.key}>
                {splitAtGaps(series.points).map((run) =>
                  run.length > 1 ? (
                    <polyline
                      key={run[0]!.t}
                      points={run.map((point) => `${x(point.t)},${y(point.price)}`).join(" ")}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ) : null,
                )}
                {series.points.map((point) => (
                  <Marker key={point.t} shape={SHAPES[series.slot % SHAPES.length]!} x={x(point.t)} y={y(point.price)} color={color} />
                ))}
              </g>
            );
          })}
          <rect
            x={plotLeft}
            y={plotTop}
            width={plotRight - plotLeft}
            height={plotBottom - plotTop}
            fill="transparent"
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            onPointerLeave={() => select(null, false)}
          />
        </svg>
        {readout && readout.rows.length > 0 ? (
          <div
            className="pointer-events-none absolute top-2 z-10 grid max-w-[16rem] gap-1 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
            style={
              tooltipLeft > width / 2
                ? { right: `${Math.max(0, ((width - tooltipLeft + 12) / width) * 100)}%` }
                : { left: `${((tooltipLeft + 12) / width) * 100}%` }
            }
          >
            <p className="font-medium">{longDayFormat.format(readout.t)}</p>
            {readout.rows.map(({ series, point }) => (
              <p key={series.key} className="flex items-center gap-2">
                <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: `var(--series-${series.slot + 1})` }} aria-hidden />
                <span className="font-semibold tabular-nums">{money(point.price)}</span>
                <span className="min-w-0 truncate text-muted-foreground">
                  {series.label}
                  {dayFormat.format(point.t) !== dayFormat.format(readout.t) ? ` (checked ${dayFormat.format(point.t)})` : ""}
                </span>
              </p>
            ))}
          </div>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
      <HistoryTable history={history} id={tableId} dayFormat={longDayFormat} money={money} per={per} />
    </div>
  );
}

/** The chart's data as a table: every verified observation, newest first. */
function HistoryTable({
  history,
  id,
  dayFormat,
  money,
  per,
}: {
  history: PriceHistory;
  id: string;
  dayFormat: Intl.DateTimeFormat;
  money: (minor: number) => string;
  per: string;
}) {
  const rows = history.series
    .flatMap((series) => series.points.map((point) => ({ label: seriesLabel(series), point })))
    .sort((a, b) => Date.parse(b.point.observedAt) - Date.parse(a.point.observedAt));
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium text-primary underline-offset-4 hover:underline">
        Show the verified prices as a table
      </summary>
      <Table id={id} className="mt-2">
        <TableCaption className="sr-only">Verified prices {per}, newest first</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Checked</TableHead>
            <TableHead>Where</TableHead>
            <TableHead className="text-right">Price {per}</TableHead>
            <TableHead className="text-right">Regular price</TableHead>
            <TableHead>Offer</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ label, point }, index) => (
            <TableRow key={`${label}-${point.observedAt}-${index}`}>
              <TableCell>{dayFormat.format(Date.parse(point.observedAt))}</TableCell>
              <TableCell>{label}</TableCell>
              <TableCell className="text-right tabular-nums">{money(point.comparablePriceMinor)}</TableCell>
              <TableCell className="text-right tabular-nums">{point.regularPriceMinor === null ? "Not stated" : money(point.regularPriceMinor)}</TableCell>
              <TableCell>{PROMOTION_LABELS[point.promotionType]}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  );
}
