"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { LearnTopicSummary } from "@/content/learn/topics";

/**
 * Client-side search + list for /learn. Filters the real topics by
 * title, description and category — no backend call at this scale.
 * Topics are passed in as props from the server page, so the list
 * and the search always agree on the same data.
 */
export function LearnSearch({ topics }: { topics: LearnTopicSummary[] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (trimmed === "") return topics;
    return topics.filter(
      (topic) =>
        topic.title.toLowerCase().includes(trimmed) ||
        topic.description.toLowerCase().includes(trimmed) ||
        topic.category.toLowerCase().includes(trimmed)
    );
  }, [query, topics]);

  return (
    <div className="flex flex-col gap-6">
      <div className="relative w-full max-w-xl">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          placeholder="Search lessons…"
          aria-label="Search lessons"
          className="h-12 pl-10"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No lessons match &quot;{query}&quot;.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {filtered.map((topic) => (
            <Link key={topic.slug} href={`/learn/${topic.slug}`} className="group block">
              <Card className="h-full transition-colors group-hover:border-primary/50">
                <CardHeader className="gap-2">
                  <Badge variant="outline" className="w-fit">
                    {topic.category}
                  </Badge>
                  <CardTitle className="text-base">{topic.title}</CardTitle>
                  <CardDescription>{topic.description}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
