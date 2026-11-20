// The Singapore "Early Insights" page Jun sent on 5 Nov 2026 (Early Insights.html),
// transcribed as written from betty-next `lib/betty/early-insights.ts`
// (main @ 65386ff7): wording and figures are hers, so nothing here is computed.
// Betty Next keeps this server-only so it stays behind sign-in; in BettyOS the
// page sits behind the Betty access gate (tables:view, non-personal workspace),
// which is the same boundary. Validation state is the "To be tested" chip, the
// per-finding as-of dates and the four open questions below — there are no
// evidence links in the source document to preserve.

/** A run of text whose optional opening words are set in bold, as in the document. */
export type EarlyInsightsText = { lead?: string; text: string };

export type EarlyInsightsFinding = {
  id: string;
  number: string;
  /** Short name used in the contents links. */
  short: string;
  lead: string;
  text: string;
  asOf?: string;
  /** One entry per line of the highlighted metric. */
  metric: string[];
};

export type EarlyInsights = {
  eyebrow: string;
  title: string;
  titleAccent: string;
  lede: EarlyInsightsText[];
  meta: string[];
  stats: Array<{ value: string; label: string }>;
  note: string;
  findings: {
    number: string;
    title: string;
    chip: string;
    verdict: string;
    rows: EarlyInsightsFinding[];
  };
  open: {
    number: string;
    title: string;
    chip: string;
    subtitle: string;
    cards: Array<{ label: string; title: string; text: string }>;
  };
  usage: { label: string; quote: string; points: string[] };
  footer: string[];
};

// i18n-exempt: source-transcribed editorial (Jun's document); catalog keys are listed in betty-docs/port-notes-a.md.
export const EARLY_INSIGHTS: EarlyInsights = {
  eyebrow: "Chapter · Early Insights · Singapore",
  title: "Ten findings worth testing.",
  titleAccent: "None of them settled yet.",
  lede: [
    {
      text: "Singapore's FY27 data gives a clear early read: the targets need a bigger, deeper bench, and the plan funds neither. These are the ten findings behind that read, kept in one place so they can be ",
    },
    {
      lead: "confirmed, corrected or killed",
      text: " before any of them becomes a headline.",
    },
  ],
  meta: [
    "Singapore",
    "FY27 planning cycle",
    "Data as of latest refresh",
    "Client-shared · confidential",
  ],
  stats: [
    { value: "+25% vs +0.5%", label: "H&PS revenue target against planned FTE growth" },
    { value: "73.9%", label: "of 1,670 AI-skilled people are beginners; 4.9% are expert" },
    { value: "<30%", label: "of the MNC bench hold certifications" },
    { value: "SGD 62k", label: "median engineer pay against 202k at Grab, 346k at Meta" },
  ],
  note: "Early reads, not conclusions — each one carries the number and the date behind it.",
  findings: {
    number: "01",
    title: "The ten findings that matter",
    chip: "To be tested",
    verdict: "“The targets need a bigger, deeper bench, and the plan funds neither.”",
    rows: [
      {
        id: "f1",
        number: "01",
        short: "Targets vs headcount",
        lead: "The growth targets and the headcount plan don't match.",
        text: "H&PS aims to grow from $400M to $500M by FY28 (+25%) and Banking 3× by FY28, yet planned FTE rises only from 2,539 in FY26 to 2,551 in FY27. Revenue per person has to rise sharply.",
        metric: ["+25% target", "+0.5% FTE"],
      },
      {
        id: "f2",
        number: "02",
        short: "AI depth",
        lead: "AI skills are wide but shallow.",
        text: "Of 1,670 people with AI adoption skills, 73.9% are beginners and only 4.9% are expert or master.",
        asOf: "As of 4 Nov 2026.",
        metric: ["73.9% beginners"],
      },
      {
        id: "f3",
        number: "03",
        short: "MNC credibility",
        lead: "The MNC business has a credibility gap.",
        text: "It wins at proposal stage on technical credibility alone, yet fewer than 30% of the bench hold certifications.",
        metric: ["<30% certified"],
      },
      {
        id: "f4",
        number: "04",
        short: "Pay gap",
        lead: "Pay is a fraction of rivals'.",
        text: "Median software engineer total pay is SGD 62,000, against SGD 202,000 at Grab, 218,000 at Amazon and 346,000 at Meta — under a third of Grab and under a fifth of Meta.",
        asOf: "Last checked 3 Oct 2026.",
        metric: ["62k vs 202k"],
      },
      {
        id: "f5",
        number: "05",
        short: "Employer brand",
        lead: "The employer brand doesn't make up for pay.",
        text: "Accenture rates 3.7 out of 5, level with Amazon and behind Microsoft at 4.3 and Meta at 4.0.",
        metric: ["3.7 / 5"],
      },
      {
        id: "f6",
        number: "06",
        short: "Key-talent exits",
        lead: "Key talent is leaving fast in some teams.",
        text: "Key-talent voluntary attrition is 13.0% over three months, reaching 55.8% in Supply Chain & Engineering and 56.7% among Client Groups consultants.",
        asOf: "As of 9 Jun 2026.",
        metric: ["13.0% in 3 months"],
      },
      {
        id: "f7",
        number: "07",
        short: "Who we win and lose",
        lead: "We win people from consulting firms and lose more to technology, banking and telecom employers.",
        text: "Net gains from KPMG, Deloitte and EY total +14. Net losses to NCS, Temus, IBM, DBS and Singtel total −15, with a further −15 to SimplifyNext and Synapxe still to be confirmed. NCS is a two-way flow: the Executive Summary counts hires won from it, and the net across both directions is a loss.",
        asOf: "As of 14 Sep 2026.",
        metric: ["+14 in", "−15 out"],
      },
      {
        id: "f8",
        number: "08",
        short: "Pool shrinking",
        lead: "The wider talent pool is shrinking.",
        text: "433 hires against 518 departures — a net loss of 85 and −2.0% growth over a year.",
        asOf: "As of 14 Sep 2026.",
        metric: ["−85 net"],
      },
      {
        id: "f9",
        number: "09",
        short: "Contractor fill time",
        lead: "Contractors are the slowest way to fill roles.",
        text: "Contractor-filled roles stay open 128.8 days on average, against 65.1 days for internal fills.",
        asOf: "As of 14 Sep 2026.",
        metric: ["128.8 days"],
      },
      {
        id: "f10",
        number: "10",
        short: "Stuck in level",
        lead: "Many people are stuck in level.",
        text: "32.6% have been at their level for 3+ years, matching the known weakness on promotion speed.",
        asOf: "As of 1 Oct 2026.",
        metric: ["32.6% stalled"],
      },
    ],
  },
  open: {
    number: "02",
    title: "What still has to be settled",
    chip: "Open",
    subtitle:
      "Four things stand between these reads and the executive summary chapter. None of them changes the overall direction; all of them change what can be quoted.",
    cards: [
      {
        label: "Confirm",
        title: "The manager-span figure",
        text: "Records show 97.2% of employees under 32 managers with 16+ reports each. That needs confirming before it is used as a manager-span finding.",
      },
      {
        label: "Confirm",
        title: "The −15 to SimplifyNext and Synapxe",
        text: "Still to be confirmed as of 14 Sep 2026. Until then, the net-loss figure in finding 07 is a floor, not a total.",
      },
      {
        label: "Refresh",
        title: "The data timestamp",
        text: '"Data as of latest refresh" gets replaced with a real timestamp once Sherman refreshes from the data files. Every finding then carries a date it can be defended against.',
      },
      {
        label: "Check",
        title: "What the AO audience can see",
        text: "The outside-view figures — pay, employer brand, competitor flows — need clearance before they are shown to the AO audience as-is.",
      },
    ],
  },
  usage: {
    label: "How to use this page",
    quote: "“Confirm it, correct it, or kill it.”",
    points: [
      "Each finding stands on its own, with the number and the date behind it.",
      "Nothing here is a recommendation yet. The five strategic findings and their implications stay in the Executive Summary.",
      "Anything that survives this page becomes a headline; anything that doesn't gets dropped.",
    ],
  },
  footer: [
    "BETTY · EARLY INSIGHTS · SINGAPORE",
    "BETTY WORKFORCE DATA AS OF THE DATES SHOWN · CLIENT-SHARED · CONFIDENTIAL",
  ],
};
