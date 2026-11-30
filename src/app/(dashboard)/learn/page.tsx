import { getLearnTopicSummaries } from "@/content/learn/topics";
import { LearnSearch } from "@/components/learn/learn-search";

export default function LearnPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Learn</h1>
        <p className="text-muted-foreground">
          Electrical engineering, explained clearly — concepts, formulas, worked examples,
          common mistakes, and practical applications. Every worked example is verified
          against its own formula.
        </p>
      </div>

      <LearnSearch topics={getLearnTopicSummaries()} />
    </div>
  );
}
