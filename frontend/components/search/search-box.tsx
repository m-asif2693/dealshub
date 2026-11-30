"use client";

import { ClockIcon, LayoutGridIcon, PackageIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FocusEvent, type FormEvent, type KeyboardEvent, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearRecentSearches, readRecentSearches, rememberSearch } from "@/features/search/recent-searches";
import { cn } from "@/lib/utils";
import { type CitySlugs, fetchSuggestions } from "@/services/client/search-client";
import type { Suggestion } from "@/types/deals";

const DEBOUNCE_MS = 200;
const MIN_QUERY_LENGTH = 2;

interface Option {
  id: string;
  label: string;
  detail: string | null;
  icon: typeof SearchIcon;
  /** A suggestion opens its page; a recent search runs again. */
  path?: string;
  query?: string;
}

/**
 * Search with autocomplete (spec 14): products and categories as you type, recent searches
 * (kept in this browser only), arrow keys and Enter to choose, Escape to close. Without
 * JavaScript it is a plain GET form to the city's search page.
 */
export function SearchBox({
  searchPath,
  location,
  defaultValue = "",
  variant = "header",
  className,
}: {
  searchPath: string;
  location: CitySlugs;
  defaultValue?: string;
  variant?: "header" | "hero";
  className?: string;
}) {
  const router = useRouter();
  const baseId = useId();
  const inputId = `${baseId}-input`;
  const listId = `${baseId}-list`;
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<{ query: string; items: Suggestion[] }>({ query: "", items: [] });
  const [recent, setRecent] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const query = value.trim();
  const typing = query.length >= MIN_QUERY_LENGTH;
  const { country, region, city } = location;

  useEffect(() => {
    if (query.length < MIN_QUERY_LENGTH) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchSuggestions({ country, region, city }, query, controller.signal)
        .then((items) => setSuggestions({ query, items }))
        .catch(() => {
          // Suggestions are a convenience: on failure the form still searches.
          if (!controller.signal.aborted) setSuggestions({ query, items: [] });
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, country, region, city]);

  const options: Option[] = typing
    ? suggestions.items.map((item, index) => ({
        id: `${baseId}-option-${index}`,
        label: item.label,
        detail: item.detail,
        icon: item.type === "category" ? LayoutGridIcon : PackageIcon,
        path: item.path,
      }))
    : recent.map((item, index) => ({ id: `${baseId}-recent-${index}`, label: item, detail: null, icon: ClockIcon, query: item }));
  const expanded = open && options.length > 0;
  const activeOption = expanded && activeIndex >= 0 ? options[activeIndex] : undefined;

  function search(raw: string) {
    const trimmed = raw.trim().slice(0, 100);
    if (!trimmed) return;
    setRecent(rememberSearch(trimmed));
    setOpen(false);
    setActiveIndex(-1);
    router.push(`${searchPath}?q=${encodeURIComponent(trimmed)}`);
  }

  function choose(option: Option) {
    if (option.path) {
      setOpen(false);
      setActiveIndex(-1);
      router.push(option.path);
    } else if (option.query) {
      setValue(option.query);
      search(option.query);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeOption) choose(activeOption);
    else search(value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setOpen(true);
        if (options.length > 0) setActiveIndex((index) => (index + 1) % options.length);
        break;
      case "ArrowUp":
        event.preventDefault();
        setOpen(true);
        if (options.length > 0) setActiveIndex((index) => (index <= 0 ? options.length - 1 : index - 1));
        break;
      case "Escape":
        if (expanded) {
          event.preventDefault();
          setOpen(false);
          setActiveIndex(-1);
        } else if (value) {
          event.preventDefault();
          setValue("");
        }
        break;
    }
  }

  function onBlur(event: FocusEvent<HTMLFormElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  const hero = variant === "hero";
  return (
    <form role="search" action={searchPath} method="get" onSubmit={onSubmit} onBlur={onBlur} className={cn("relative w-full", className)}>
      <label htmlFor={inputId} className="sr-only">
        Search products, brands and stores
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground", hero ? "left-3.5 size-5" : "left-2.5 size-4")}
            aria-hidden
          />
          <input
            id={inputId}
            name="q"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={activeOption?.id}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
            placeholder={hero ? "Search milk, eggs, a brand or a store" : "Search products, brands, stores"}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setOpen(true);
              setActiveIndex(-1);
            }}
            onFocus={() => {
              setRecent(readRecentSearches());
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            className={cn(
              "w-full min-w-0 rounded-lg border border-input bg-background text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30",
              hero ? "h-12 pr-3 pl-11 md:text-base" : "h-9 pr-2 pl-8",
            )}
          />
        </div>
        {hero ? (
          <Button type="submit" size="lg" className="h-12 px-5">
            Search
          </Button>
        ) : null}
      </div>

      <div
        className={cn(
          "absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg",
          !expanded && "hidden",
        )}
      >
        {!typing && options.length > 0 ? (
          <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs text-muted-foreground">
            <span>Recent searches</span>
            <button
              type="button"
              className="rounded font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                clearRecentSearches();
                setRecent([]);
              }}
            >
              Clear
            </button>
          </div>
        ) : null}
        <ul id={listId} role="listbox" aria-label={typing ? "Suggestions" : "Recent searches"} className="max-h-80 overflow-y-auto py-1">
          {options.map((option, index) => (
            <li
              key={option.id}
              id={option.id}
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(option)}
              className={cn("flex cursor-pointer items-center gap-2 px-3 py-2 text-sm", index === activeIndex && "bg-accent text-accent-foreground")}
            >
              <option.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.detail ? <span className="shrink-0 text-xs text-muted-foreground">{option.detail}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </form>
  );
}
