import { describe, expect, test } from "bun:test"
import {
  applyFilters,
  canonicalUrl,
  classifySection,
  dedupe,
  flagRegions,
  mdLink,
  parseArgs,
  parseAwesomeList,
  parseDeadlineNote,
  parseOpenFunding,
  parserFor,
  rawUrl,
  splitEcosystemRegion,
  LISTS,
  type Grant,
} from "../src/cli.js"

const TODAY = "2026-08-26"

const g = (over: Partial<Grant>): Grant => ({
  source: "oss-funding",
  list: "awesome-maintainer-funding",
  alsoListedIn: [],
  title: "t",
  url: "https://example.invalid/x",
  section: "Currently Open",
  sectionKind: "open",
  status: "active",
  ecosystem: "agnostic",
  region: "global",
  applicationUrl: null,
  application: "(email)",
  eligibility: null,
  deadline: null,
  deadlineNote: null,
  stale: false,
  excerpt: "",
  ...over,
})

// ---------------------------------------------------------------------------
// fixtures — synthetic, personas only, no real programme is asserted on
// ---------------------------------------------------------------------------

const AWESOME_MD = `# Awesome Maintainer Funding

## Currently Open

| Program | Ecosystem, Region  | Status | Organisation | Application URL |
| --- | --- | --- | --- | --- |
| [Persona Fund](https://example.invalid/fund) | _agnostic_, global | active | [Persona Org](https://example.invalid/org) | (email) |
| [Regional Fund](https://example.invalid/regional) | Clojure, Freedonia | active (yearly cadence) | [Other Org](https://example.invalid/other) | [URL](https://example.invalid/apply) |

## Currently Closed

| Program | Ecosystem, Region  | Status | Organisation | Application URL |
| --- | --- | --- | --- | --- |
| [Retired Fund](https://example.invalid/retired) | _agnostic_, global | closed | [Third Org](https://example.invalid/third) | (n/a) |

## Donation Platforms

| Program | Ecosystem, Region  | Status | Organisation | Application URL |
| --- | --- | --- | --- | --- |
| [Tip Jar](https://example.invalid/tips) | _agnostic_, global | active | [Fourth Org](https://example.invalid/fourth) | (n/a) |
`

/** The same row, with a column inserted in front and the order shuffled. */
const AWESOME_MD_SHUFFLED = `## Currently Open

| Impact Report | Program | Status | Ecosystem, Region  | Organisation | Application URL |
| --- | --- | --- | --- | --- | --- |
| [report](https://example.invalid/r) | [Persona Fund](https://example.invalid/fund) | active | _agnostic_, global | [Persona Org](https://example.invalid/org) | (email) |
`

const OPEN_FUNDING_MD = `# Open Funding

## Grants

### [\`Persona Fund\`](https://example.invalid/fund)

#### About

Supports maintainers of small libraries.

#### Eligibility Criteria

University researchers only

#### Application

Email the committee.

#### Deadline

2024 deadline passed.

---

### [\`Nordic Fund\`](https://example.invalid/nordic) :sweden:

#### About

A regional programme.

#### Eligibility Criteria

Residents of the listed country.

#### Deadline

Feb 1 2027

---

## Currently Not Applicable

### [\`Dormant Fund\`](https://example.invalid/dormant)

#### About

No longer running.

#### Deadline

N/A
`

// ---------------------------------------------------------------------------

describe("classifySection", () => {
  test("reuses the list's own applicable/not-applicable split", () => {
    expect(classifySection("Grants")).toBe("open")
    expect(classifySection("Currently Open")).toBe("open")
    expect(classifySection("Time-bounded Opportunities")).toBe("open")
    expect(classifySection("Currently Not Applicable")).toBe("closed")
    expect(classifySection("Currently Closed")).toBe("closed")
    expect(classifySection("Not Funding Maintenance Work")).toBe("closed")
  })

  test("'Crowdfunding' is not a grant section even though it contains 'fund'", () => {
    // The substring test for grant sections would otherwise swallow these.
    expect(classifySection("Crowdfunding")).toBe("other")
    expect(classifySection("Fiscal Hosting")).toBe("other")
    expect(classifySection("Donation Platforms")).toBe("other")
    expect(classifySection("Related Lists")).toBe("other")
    expect(classifySection("Grants - Listings")).toBe("other")
  })
})

describe("parseDeadlineNote", () => {
  test("reads an unambiguous date in several written forms", () => {
    expect(parseDeadlineNote("2027-02-01", TODAY).deadline).toBe("2027-02-01")
    expect(parseDeadlineNote("Feb 1 2027", TODAY).deadline).toBe("2027-02-01")
    expect(parseDeadlineNote("February 1st, 2027", TODAY).deadline).toBe("2027-02-01")
    expect(parseDeadlineNote("1 Feb 2027", TODAY).deadline).toBe("2027-02-01")
  })

  test("a past date is stale", () => {
    expect(parseDeadlineNote("Feb 1 2025", TODAY)).toEqual({ deadline: "2025-02-01", stale: true })
  })

  test("prose naming only a past YEAR is stale even though no date parses", () => {
    // These lists keep "2024 deadline passed." indefinitely. Without this the
    // entry would carry deadline:null and stale:false, i.e. read as a live lead.
    expect(parseDeadlineNote("2024 deadline passed.", TODAY)).toEqual({
      deadline: null,
      stale: true,
    })
    expect(parseDeadlineNote("Cycle 6 closed in October 2023.", TODAY).stale).toBe(true)
  })

  test("'N/A' is not stale and not a date", () => {
    expect(parseDeadlineNote("N/A", TODAY)).toEqual({ deadline: null, stale: false })
  })

  test("null note is not stale", () => {
    expect(parseDeadlineNote(null, TODAY)).toEqual({ deadline: null, stale: false })
  })
})

describe("cell helpers", () => {
  test("mdLink strips code ticks and keeps the href", () => {
    expect(mdLink("[`Persona Fund`](https://example.invalid/fund)")).toEqual({
      text: "Persona Fund",
      url: "https://example.invalid/fund",
    })
  })

  test("mdLink keeps a plain cell as text with no url — '(email)' is how you apply", () => {
    expect(mdLink("(email)")).toEqual({ text: "(email)", url: null })
  })

  test("splitEcosystemRegion splits on the LAST comma", () => {
    expect(splitEcosystemRegion("Clojure, global")).toEqual({
      ecosystem: "Clojure",
      region: "global",
    })
    expect(splitEcosystemRegion("_agnostic_, global")).toEqual({
      ecosystem: "agnostic",
      region: "global",
    })
    expect(splitEcosystemRegion("Research, tooling, Freedonia")).toEqual({
      ecosystem: "Research, tooling",
      region: "Freedonia",
    })
  })

  test("flagRegions reads country shortcodes but ignores decoration", () => {
    expect(flagRegions("[`Nordic Fund`](https://example.invalid/n) :sweden:")).toEqual(["sweden"])
    expect(flagRegions("[`Shiny Fund`](https://example.invalid/s) :sparkles:")).toEqual([])
  })
})

describe("parseAwesomeList", () => {
  const rows = parseAwesomeList(AWESOME_MD, TODAY, "awesome-maintainer-funding")

  test("maps a table row onto the portal contract", () => {
    const fund = rows.find((r) => r.title === "Persona Fund")
    expect(fund).toBeDefined()
    expect(fund!.url).toBe("https://example.invalid/fund")
    expect(fund!.region).toBe("global")
    expect(fund!.ecosystem).toBe("agnostic")
    expect(fund!.status).toBe("active")
    expect(fund!.application).toBe("(email)")
    expect(fund!.excerpt).toBe("Funder: Persona Org")
  })

  test("carries each row's own section, including the closed one", () => {
    expect(rows.find((r) => r.title === "Retired Fund")!.sectionKind).toBe("closed")
    expect(rows.find((r) => r.title === "Tip Jar")!.sectionKind).toBe("other")
  })

  test("locates columns by header NAME, so an inserted column changes nothing", () => {
    // A positional parser passes the fixture above and then shifts every field by
    // one the day the list gains a column — and the output still looks plausible.
    const a = parseAwesomeList(AWESOME_MD, TODAY, "l")[0]!
    const b = parseAwesomeList(AWESOME_MD_SHUFFLED, TODAY, "l")[0]!
    expect(b.title).toBe(a.title)
    expect(b.region).toBe(a.region)
    expect(b.ecosystem).toBe(a.ecosystem)
    expect(b.status).toBe(a.status)
    expect(b.application).toBe(a.application)
  })

  test("a restructured document parses to zero — the condition the fetch guard trips on", () => {
    expect(parseAwesomeList("# Heading\n\nProse, no tables.\n", TODAY, "l")).toHaveLength(0)
  })
})

describe("parseOpenFunding", () => {
  const rows = parseOpenFunding(OPEN_FUNDING_MD, TODAY, "open-funding")

  test("reads one record per programme heading across sections", () => {
    expect(rows.map((r) => r.title)).toEqual(["Persona Fund", "Nordic Fund", "Dormant Fund"])
  })

  test("captures the eligibility passage — the field that decides everything", () => {
    // Four words, invisible from the programme name, and they rule out most
    // applicants. If this stops being captured the search goes blind.
    expect(rows[0]!.eligibility).toBe("University researchers only")
  })

  test("keeps the deadline prose verbatim and marks the entry stale", () => {
    expect(rows[0]!.deadlineNote).toBe("2024 deadline passed.")
    expect(rows[0]!.stale).toBe(true)
    expect(rows[0]!.deadline).toBeNull()
  })

  test("a flag shortcode in the heading becomes the region", () => {
    expect(rows[1]!.region).toBe("sweden")
    expect(rows[1]!.deadline).toBe("2027-02-01")
    expect(rows[1]!.stale).toBe(false)
  })

  test("horizontal rules between entries do not leak into the prose", () => {
    for (const r of rows) {
      expect(r.excerpt).not.toContain("---")
      expect(r.eligibility ?? "").not.toContain("---")
      expect(r.deadlineNote ?? "").not.toContain("---")
    }
  })

  test("the section a programme sits under is carried through", () => {
    expect(rows[2]!.section).toBe("Currently Not Applicable")
    expect(rows[2]!.sectionKind).toBe("closed")
  })
})

describe("dedupe", () => {
  test("merges the same programme across lists and records the agreement", () => {
    const merged = dedupe([
      g({
        list: "awesome-maintainer-funding",
        url: "https://example.invalid/fund",
        region: "global",
      }),
      g({
        list: "open-funding",
        url: "https://www.example.invalid/fund/",
        region: null,
        eligibility: "University researchers only",
        status: null,
        application: null,
      }),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0]!.alsoListedIn).toHaveLength(1)
    // The union of both records, not whichever happened to come first.
    expect(merged[0]!.eligibility).toBe("University researchers only")
    expect(merged[0]!.region).toBe("global")
    expect(merged[0]!.status).toBe("active")
  })

  test("canonicalUrl ignores www and a trailing slash but not the path", () => {
    expect(canonicalUrl("https://www.example.invalid/fund/")).toBe(
      canonicalUrl("https://example.invalid/fund"),
    )
    expect(canonicalUrl("https://example.invalid/a")).not.toBe(canonicalUrl("https://example.invalid/b"))
  })

  test("a merge never loses the stale flag", () => {
    const merged = dedupe([
      g({ list: "a", url: "https://example.invalid/f", stale: false }),
      g({ list: "b", url: "https://example.invalid/f", stale: true, eligibility: "x" }),
    ])
    expect(merged[0]!.stale).toBe(true)
  })
})

describe("applyFilters", () => {
  const rows = [
    g({ title: "open global", url: "https://example.invalid/1" }),
    g({ title: "closed", url: "https://example.invalid/2", sectionKind: "closed" }),
    g({ title: "platform", url: "https://example.invalid/3", sectionKind: "other" }),
    g({ title: "stale", url: "https://example.invalid/4", stale: true }),
    g({ title: "regional", url: "https://example.invalid/5", region: "Freedonia" }),
  ]

  test("drops closed, non-grant and stale entries by default", () => {
    const out = applyFilters(rows, { today: TODAY, limit: 50 })
    expect(out.map((r) => r.title).sort()).toEqual(["open global", "regional"])
  })

  test("each exclusion has its own escape hatch", () => {
    expect(
      applyFilters(rows, { today: TODAY, limit: 50, includeClosed: true }).map((r) => r.title),
    ).toContain("closed")
    expect(
      applyFilters(rows, { today: TODAY, limit: 50, includeOther: true }).map((r) => r.title),
    ).toContain("platform")
    expect(
      applyFilters(rows, { today: TODAY, limit: 50, includeStale: true }).map((r) => r.title),
    ).toContain("stale")
  })

  test("--region matches the field that most often disqualifies", () => {
    const out = applyFilters(rows, { today: TODAY, limit: 50, region: "global" })
    expect(out.map((r) => r.title)).toEqual(["open global"])
  })

  test("--query is OR over whitespace and reaches the eligibility text", () => {
    const withElig = [
      g({ title: "a", url: "https://example.invalid/a", eligibility: "Open to individuals" }),
      g({
        title: "b",
        url: "https://example.invalid/b",
        eligibility: "University researchers only",
      }),
    ]
    const out = applyFilters(withElig, { today: TODAY, limit: 50, query: "individuals" })
    expect(out.map((r) => r.title)).toEqual(["a"])
  })

  test("--active keeps only what the list marks active", () => {
    const mixed = [
      g({ title: "on", url: "https://example.invalid/on", status: "active" }),
      g({ title: "off", url: "https://example.invalid/off", status: "paused" }),
    ]
    expect(
      applyFilters(mixed, { today: TODAY, limit: 50, activeOnly: true }).map((r) => r.title),
    ).toEqual(["on"])
  })

  test("dated entries sort ahead of undated ones, soonest first", () => {
    const dated = [
      g({ title: "later", url: "https://example.invalid/l", deadline: "2026-12-01" }),
      g({ title: "undated", url: "https://example.invalid/u" }),
      g({ title: "sooner", url: "https://example.invalid/s", deadline: "2026-09-01" }),
    ]
    expect(applyFilters(dated, { today: TODAY, limit: 50 }).map((r) => r.title)).toEqual([
      "sooner",
      "later",
      "undated",
    ])
  })
})

describe("wiring", () => {
  test("every configured list has a parser and a pinned raw URL", () => {
    for (const src of LISTS) {
      expect(typeof parserFor(src.id)).toBe("function")
      expect(rawUrl(src)).toBe(
        `https://raw.githubusercontent.com/${src.repo}/${src.branch}/README.md`,
      )
    }
  })

  test("parseArgs handles valueless flags and the -q alias", () => {
    const { positional, flags } = parseArgs(["search", "--active", "-q", "maintenance"])
    expect(positional).toEqual(["search"])
    expect(flags.get("active")).toBe("true")
    expect(flags.get("query")).toBe("maintenance")
  })
})
