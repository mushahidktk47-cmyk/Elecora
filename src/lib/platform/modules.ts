/**
 * Platform module registry (Stage 1 of the Elecora platform vision).
 *
 * The ten modules of the Elecora ecosystem. This is a plain data
 * registry — no React, no fetching — so it can be rendered anywhere
 * (dashboard, navigation, search) and unit-tested directly.
 *
 * Honesty rule: a module is "live" ONLY when a real page exists
 * behind it, and only then does it carry an href. A "planned" module
 * has no href, so no UI built on this registry can link to a page
 * that does not exist. When a module ships, flip its status and add
 * its href here — every surface updates itself.
 */

export type PlatformModuleStatus = "live" | "planned";

export interface PlatformModule {
  slug: string;
  name: string;
  description: string;
  status: PlatformModuleStatus;
  /**
   * Real route, present only for live modules. Planned modules have
   * no href by design — see the honesty rule above.
   */
  href?: string;
}

export const platformModules: PlatformModule[] = [
  {
    slug: "toolbox",
    name: "Engineering Toolbox",
    description:
      "Professional engineering calculators — fundamentals, DC and AC circuits, three-phase systems, power, machines, electronics and more.",
    status: "live",
    href: "/calculators",
  },
  {
    slug: "ai-copilot",
    name: "AI Electrical Copilot",
    description:
      "An engineering assistant that explains problems, checks work against real Elecora calculators, and helps with design and troubleshooting.",
    status: "live",
    href: "/tutor",
  },
  {
    slug: "circuit-lab",
    name: "Circuit Lab",
    description:
      "A browser-based electronics laboratory — build circuits, measure with virtual instruments, and watch waveforms.",
    status: "planned",
  },
  {
    slug: "student-hub",
    name: "Student Hub",
    description:
      "A complete academic workspace — courses, notes, formula books, GPA tools, study planning, flashcards and quizzes.",
    status: "live",
    href: "/student",
  },
  {
    slug: "field-assistant",
    name: "Engineering Field Assistant",
    description:
      "Practical fieldwork tools — equipment records, inspection checklists, maintenance scheduling, fault reporting and measurement records.",
    status: "planned",
  },
  {
    slug: "design-studio",
    name: "Electrical Design Studio",
    description:
      "Preliminary design workspace — load estimation, cable sizing, voltage drop, breaker selection, transformer, motor and solar PV sizing.",
    status: "planned",
  },
  {
    slug: "knowledge-base",
    name: "Electrical Knowledge Base",
    description:
      "Structured engineering lessons — explanations, formulas, worked examples, common mistakes and practical applications.",
    status: "live",
    href: "/learn",
  },
  {
    slug: "career-center",
    name: "Career & Opportunity Center",
    description:
      "Jobs, internships, scholarships, competitions and certifications, with career roadmaps for every electrical engineering path.",
    status: "planned",
  },
  {
    slug: "project-portfolio",
    name: "Project & Portfolio Builder",
    description:
      "Document engineering projects — problem, design, calculations, results — and publish them as a professional portfolio.",
    status: "planned",
  },
  {
    slug: "community",
    name: "Engineering Community",
    description:
      "Technical questions and answers, project showcases, topic groups and mentorship from other electrical engineers.",
    status: "planned",
  },
];

export function getModuleBySlug(slug: string): PlatformModule | undefined {
  return platformModules.find((module) => module.slug === slug);
}

export function getLiveModules(): PlatformModule[] {
  return platformModules.filter((module) => module.status === "live");
}
