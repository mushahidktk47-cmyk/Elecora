"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { calculatorRegistry } from "@/calculations/registry";
import { learnTopics } from "@/content/learn/topics";
import { cn } from "@/lib/utils";

interface SearchResult {
  kind: "Calculator" | "Lesson";
  title: string;
  description: string;
  href: string;
}

/**
 * Universal engineering search for the dashboard: one box over the
 * real calculator registry AND the real Learn topics — name/title and
 * description substring match, no backend call at this scale. Only
 * content the visitor can actually open is searched: calculators and
 * published lessons. Saved calculations and blocks are the user's own
 * data and are listed separately on the dashboard, not searched here.
 *
 * Same accessible dropdown pattern as the homepage SearchBar
 * (combobox + listbox + arrow-key navigation).
 */
export function UniversalSearch() {
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listboxId = useId();

  const results = useMemo<SearchResult[]>(() => {
    const trimmed = query.trim().toLowerCase();
    if (trimmed === "") return [];
    const calculators: SearchResult[] = calculatorRegistry
      .filter(
        (calculator) =>
          calculator.name.toLowerCase().includes(trimmed) ||
          calculator.description.toLowerCase().includes(trimmed)
      )
      .map((calculator) => ({
        kind: "Calculator" as const,
        title: calculator.name,
        description: calculator.description,
        href: `/calculators/${calculator.slug}`,
      }));
    const lessons: SearchResult[] = learnTopics
      .filter(
        (topic) =>
          topic.title.toLowerCase().includes(trimmed) ||
          topic.description.toLowerCase().includes(trimmed)
      )
      .map((topic) => ({
        kind: "Lesson" as const,
        title: topic.title,
        description: topic.description,
        href: `/learn/${topic.slug}`,
      }));
    return [...calculators, ...lessons].slice(0, 8);
  }, [query]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <div className="relative w-full max-w-xl">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        placeholder="Search calculators and lessons…"
        aria-label="Search calculators and lessons"
        role="combobox"
        aria-expanded={isOpen && results.length > 0}
        aria-controls={listboxId}
        aria-autocomplete="list"
        className="h-12 pl-10"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIsOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => {
          // Delay so a click on a result registers before the dropdown closes.
          setTimeout(() => setIsOpen(false), 150);
        }}
        onKeyDown={handleKeyDown}
      />

      {isOpen && results.length > 0 ? (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Search results"
          className="absolute z-10 mt-2 w-full overflow-hidden rounded-lg border border-border bg-card text-left shadow-md"
        >
          {results.map((result, index) => (
            <li key={`${result.kind}-${result.href}`} role="option" aria-selected={index === activeIndex}>
              <Link
                href={result.href}
                className={cn(
                  "flex flex-col gap-0.5 px-4 py-2.5 text-sm hover:bg-muted",
                  index === activeIndex ? "bg-muted" : ""
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  {result.title}
                  <span className="text-xs font-normal text-muted-foreground">
                    {result.kind}
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">{result.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : isOpen && query.trim() !== "" ? (
        <div className="absolute z-10 mt-2 w-full rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground shadow-md">
          Nothing matches &quot;{query}&quot;.
        </div>
      ) : null}
    </div>
  );
}
