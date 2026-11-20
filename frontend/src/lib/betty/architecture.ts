// Static content for the About Betty page, transcribed verbatim from
// betty-next `components/betty/about-betty-architecture-data.ts` (main @ 65386ff7).
// Betty Next has no i18n; this wording is the source document's own copy.
// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const ABOUT_CHALLENGES = [
  {
    n: "Step 1",
    title: "Read where the market is heading",
    description:
      "A diagnostic on external change, brand strength and market positioning, so you see what the future will ask of your talent.",
  },
  {
    n: "Step 2",
    title: "Understand what the workforce needs now",
    description:
      "An evaluation of current skills, potential and capability gaps against today's business needs and tomorrow's signals.",
  },
  {
    n: "Step 3",
    title: "Create future-ready talent",
    description:
      "Strategy recommendations to build, buy, borrow or rent the capabilities that deliver your business ambition.",
  },
] as const;

// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const ABOUT_JOINED_VIEWS = [
  { label: "External intelligence", value: "Shows where the market is heading" },
  { label: "Internal workforce data", value: "Shows the organisation as it is today" },
  { label: "Betty connects the two", value: "Future-ready talent that meets your ambition" },
] as const;

// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const ABOUT_PROBLEM = [
  {
    title: "Today",
    description:
      "Headcount, skills, training and account data sit in disconnected systems. Teams read strategy papers and synthesise them by hand, with no systematic way to connect the dots. Market intelligence arrives ad hoc, usually when someone remembers to look. By the time a gap or an opportunity surfaces, it is already late.",
  },
  {
    title: "With Betty",
    description:
      "Betty watches the market continuously and tests every shift against your workforce. She surfaces the handful of insights that matter, and each one carries visible provenance. Leaders trust it and act at once, moving from reactive reporting to proactive, evidence-backed workforce strategy that prepares talent for what comes next.",
  },
] as const;

// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const NARRATIVE_STEPS = [
  {
    n: "1",
    beat: "So what",
    title: "Executive insights",
    description:
      "Puts the headline up front: what is changing in the market this week and why it matters to your workforce.",
  },
  {
    n: "2",
    beat: "Current reality",
    title: "Landscape and skills readiness",
    description:
      "Shows where your workforce stands today, grounded in data and measured against where the market is heading.",
  },
  {
    n: "3",
    beat: "What we can do",
    title: "Market intelligence and talent planning",
    description:
      "Combines external signals with affordable headcount options to show what future-ready talent looks like.",
  },
  {
    n: "4",
    beat: "What it looks like",
    title: "Scenario planning", // i18n-exempt: source-transcribed beat title; matches the planning titles key by design.
    description:
      "Models build, buy, borrow, rent or bot options to a future talent pyramid so you can compare the paths.",
  },
  {
    n: "5",
    beat: "Who does what, by when",
    title: "Jobs to be done",
    description:
      "Names the growth themes, the deals behind them, and the sponsors and teams who own each one.",
  },
] as const;

// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const NARRATIVE_NOTE =
  'Every insight carries a visible "Why?" that traces it back to its sources, so nothing Betty surfaces is a black box.';

// Hero and section copy, transcribed verbatim from betty-next
// `components/betty/about-betty-architecture.tsx` (main @ 65386ff7).
// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const ABOUT_HERO = {
  eyebrow: "About Betty", // i18n-exempt: source-transcribed hero eyebrow; matches the shell nav key by design.
  titleLead: "The ",
  titleAccent: "AI workforce futurist",
  crystalNote: "Build the workforce your ambition needs before the market asks for it.",
  ledeStart:
    "Markets change faster than traditional workforce planning can keep up. Betty is an AI workforce futurist. She reads external change as it happens: industry shifts, emerging technologies, talent supply and demand, and evolving skills requirements. Then she tests those signals against your internal workforce data and business priorities. ",
  ledeStrong:
    "Betty shows what your workforce needs today, which capability gaps will matter next, and where talent risks are building.",
  ledeEnd:
    " She recommends how to create future-ready talent, whether to build, buy, borrow or rent, with the evidence attached.",
  sectionSub:
    "Betty is not a dashboard. Each country has its own futurist, and a human team reviews and owns every plan. One narrative flow replaces fragmented HR reporting, manual strategy synthesis and ad hoc market research, so leaders move from reactive reporting to proactive workforce strategy.",
} as const;

// i18n-exempt: source-transcribed editorial; catalog keys are listed in betty-docs/port-notes-a.md.
export const ABOUT_SECTIONS = {
  challenges: {
    title: "Betty's three challenge statements",
    pill: "What Betty is here to answer",
    sub: "Betty works from the outside in. She starts with the market, grounds it in the workforce you have, and ends with a plan to meet your business ambition.",
    note: "Evidence attached at every step. Each insight shows where it came from, so leaders can trust it and act.",
  },
  joined: {
    title: "Two views of the future, joined",
    sub: "Most workforce calls rest on half the picture: what you have inside, or what the market says outside. Betty brings the views together and turns them into decisions.",
    note: "Neither half answers the question alone.",
  },
  problem: {
    title: "The problem Betty solves",
    pill: "Why this exists",
    sub: "Leaders make workforce calls with inputs scattered across systems, documents and people's heads. Betty fuses them into one place and looks ahead.",
  },
  built: {
    title: "How Betty is built",
    pill: "Plain English throughout",
    sub: "One deliberate narrative flow, the same everywhere. Betty filters it by country as new geographies come online, and moves from the headline to the plan in five steps.",
  },
  footer: "Let there be change.",
} as const;

/**
 * Where the source "Take the guided tour" / "Explore the 3D model" buttons point:
 * `/data-flow?view=guided` and `/data-flow?view=three`. BettyOS has no `/data-flow`
 * page yet, so the component links the tour at the Executive page and the model at
 * the "How Betty is built" section below, and this is recorded as a divergence in
 * the port notes until the data-flow port lands.
 */
export const HOW_BETTY_WORKS_LINKS = {
  tour: "/betty",
  model: "#built",
} as const;
