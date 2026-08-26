#!/usr/bin/env bun
/**
 * oss-funding-grants-cli — search curated lists of open-source funding programmes.
 *
 * Individual funders publish one call a year, so scraping them one by one is not
 * worth a CLI. Curated lists are: two maintained GitHub repositories between them
 * track ~70 programmes, in markdown, over plain HTTP, with no API key.
 *
 * What these lists are NOT is a live call database. Entries carry prose like
 * "2024 deadline passed" long after the fact, so every record here is a LEAD TO
 * VERIFY against the funder's own page — never a confirmed open call. `stale`
 * marks the ones the list itself has already dated.
 *
 * Zero runtime dependencies — `bun` only.
 */

const UA = "ai-job-search-jp/oss-funding-grants (+https://github.com/sotashimozono/ai-job-search-jp)"

/** Politeness floor between the (few) requests. Not configurable — see SKILL.md. */
export const REQUEST_INTERVAL_MS = 1200

export interface ListSource {
  id: string
  repo: string
  /** Pinned. A rename must fail loudly rather than silently yield nothing. */
  branch: string
  license: string
}

export const LISTS: ListSource[] = [
  {
    id: "awesome-maintainer-funding",
    repo: "mechko/awesome-maintainer-funding",
    branch: "main",
    license: "CC0-1.0",
  },
  {
    id: "open-funding",
    repo: "ralphtheninja/open-funding",
    branch: "master",
    license: "unspecified",
  },
]

export interface Grant {
  source: "oss-funding"
  /** Which curated list this came from. */
  list: string
  /** Other lists carrying the same programme — independent agreement is a mild quality signal. */
  alsoListedIn: string[]
  title: string
  url: string
  /** The list's own heading, verbatim. */
  section: string
  /** open = the list presents it as applicable; closed = the list has ruled it out. */
  sectionKind: SectionKind
  /** e.g. "active", when the list states one. */
  status: string | null
  /** e.g. "Clojure", "Research", "agnostic". */
  ecosystem: string | null
  /** e.g. "global", "India". The wall that disqualifies most applicants. */
  region: string | null
  applicationUrl: string | null
  /** How to apply, as the list describes it — "(email)", "via funding.json", … */
  application: string | null
  /** The eligibility passage, verbatim. Read this before anything else. */
  eligibility: string | null
  /** ISO `YYYY-MM-DD` only when the prose stated an unambiguous date, else null. */
  deadline: string | null
  /** The deadline prose verbatim, including "N/A". */
  deadlineNote: string | null
  /** The list's own text dates this entry to a past cycle. */
  stale: boolean
  excerpt: string
}

const HELP = `oss-funding-grants-cli — search curated lists of open-source funding programmes

Usage
  bun run src/cli.ts search [options]

Options
  -q, --query <text>       keyword filter over title + eligibility + excerpt (OR over spaces)
      --region <text>      substring match on the region field, e.g. global, India
      --list <id>          restrict to one list (${LISTS.map((l) => l.id).join(" | ")})
      --active             keep only entries the list marks with an active status
      --include-closed     include sections the list has ruled out                [dropped]
      --include-other      include non-grant sections (donation platforms, …)     [dropped]
      --include-stale      include entries the list dates to a past cycle         [dropped]
      --today <YYYY-MM-DD> override "today" (testing)
      --limit <n>          cap results after filtering                            [50]
      --format <fmt>       json | table | plain                                  [json]

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart and that is not configurable.

  Every record is a LEAD, not a confirmed open call. These lists are curated by
  hand and entries go stale between edits — one carried "2024 deadline passed"
  months later. Open the URL and read the funder's own page before writing
  anything.

  \`eligibility\` is the passage that decides it, verbatim where the list has one.
  "University researchers only" is four words that rule out most applicants and
  it is invisible from the programme name.

  \`region\` is the other wall. "global" is the value worth filtering for; a
  country name usually means residency or incorporation there.

Examples
  bun run src/cli.ts search --region global --format table
  bun run src/cli.ts search -q "maintenance sustainability" --active
  bun run src/cli.ts search --list awesome-maintainer-funding --format json
`

// ---------------------------------------------------------------------------
// parsing helpers
// ---------------------------------------------------------------------------

const squash = (s: string) => s.replace(/\s+/g, " ").trim()

/** Markdown emphasis and code ticks are presentation, not content. */
const unwrap = (s: string) => squash(s.replace(/[`*_]/g, ""))

export function mdLink(cell: string): { text: string; url: string | null } {
  const m = cell.match(/\[([^\]]*)\]\(([^)\s]+)/)
  if (!m) return { text: unwrap(cell), url: null }
  return { text: unwrap(m[1] ?? ""), url: m[2] ?? null }
}

/** Emoji shortcodes that are decoration rather than a country. */
const NON_COUNTRY = new Set(["sparkles", "star", "warning", "tada", "rocket", "fire"])

/** A flag shortcode in a heading — `:denmark:` — encodes a regional restriction. */
export function flagRegions(heading: string): string[] {
  return [...heading.matchAll(/:([a-z_]{3,}):/g)]
    .map((m) => m[1] ?? "")
    .filter((f) => f && !NON_COUNTRY.has(f))
}

/**
 * "Clojure, global" → ecosystem Clojure, region global.
 * Split on the LAST comma: the ecosystem half may itself contain one.
 */
export function splitEcosystemRegion(cell: string): {
  ecosystem: string | null
  region: string | null
} {
  const clean = unwrap(cell)
  if (!clean) return { ecosystem: null, region: null }
  const i = clean.lastIndexOf(",")
  if (i < 0) return { ecosystem: clean, region: null }
  return {
    ecosystem: clean.slice(0, i).trim() || null,
    region: clean.slice(i + 1).trim() || null,
  }
}

export type SectionKind = "open" | "closed" | "other"

/**
 * Classify a list's own heading. The lists already separate what they consider
 * applicable from what they do not, and that judgement is worth reusing rather
 * than re-deriving.
 *
 * The "other" patterns are tested first because several of them contain the word
 * "fund" — "Crowdfunding" is not a grant programme.
 */
export function classifySection(section: string): SectionKind {
  const s = section.toLowerCase()
  if (
    /crowdfund|fiscal host|donation|market ?place|related list|listing|notable project|other organisation|links|licen[cs]e|introduction|table of contents|criteria/.test(
      s,
    )
  ) {
    return "other"
  }
  if (/not applicable|currently closed|no longer|not funding|inactive|archived/.test(s)) {
    return "closed"
  }
  if (/grant|fund|fellowship|opportunit|currently open|program/.test(s)) return "open"
  return "other"
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

const ISO = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`

/**
 * Read a deadline out of the list's prose, and decide whether the entry is stale.
 *
 * Staleness matters more than the date here. These lists carry text like
 * "2024 deadline passed." indefinitely, so an entry naming only a past year is
 * dated even though no date parsed. Returning `deadline: null` for it and
 * leaving `stale` false would present a years-dead call as a live lead.
 */
export function parseDeadlineNote(
  note: string | null,
  today: string,
): { deadline: string | null; stale: boolean } {
  if (!note) return { deadline: null, stale: false }
  const text = squash(note)
  let deadline: string | null = null

  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (iso) deadline = `${iso[1]}-${iso[2]}-${iso[3]}`

  if (!deadline) {
    const mdy = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/)
    const mon = mdy ? MONTHS[(mdy[1] ?? "").slice(0, 3).toLowerCase()] : undefined
    if (mdy && mon) deadline = ISO(Number(mdy[3]), mon, Number(mdy[2]))
  }
  if (!deadline) {
    const dmy = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}),?\s+(\d{4})\b/)
    const mon = dmy ? MONTHS[(dmy[2] ?? "").slice(0, 3).toLowerCase()] : undefined
    if (dmy && mon) deadline = ISO(Number(dmy[3]), mon, Number(dmy[1]))
  }

  if (deadline) return { deadline, stale: deadline < today }

  const years = [...text.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]))
  const stale = years.length > 0 && Math.max(...years) < Number(today.slice(0, 4))
  return { deadline: null, stale }
}

type GrantBase = Pick<Grant, "source" | "list" | "alsoListedIn" | "section" | "sectionKind">

const base = (list: string, section: string): GrantBase => ({
  source: "oss-funding",
  list,
  alsoListedIn: [],
  section,
  sectionKind: classifySection(section),
})

// ---------------------------------------------------------------------------
// list parsers
// ---------------------------------------------------------------------------

/**
 * `ralphtheninja/open-funding` — one `###` heading per programme, with
 * `#### About` / `#### Eligibility Criteria` / `#### Application` / `#### Deadline`
 * beneath it.
 */
export function parseOpenFunding(md: string, today: string, listId: string): Grant[] {
  const out: Grant[] = []
  let section = ""
  let heading: string | null = null
  let field: string | null = null
  let buf: string[] = []
  let fields = new Map<string, string>()

  const flushField = () => {
    if (field && buf.length) fields.set(field.toLowerCase(), squash(buf.join(" ")))
    buf = []
  }
  const commit = () => {
    flushField()
    if (heading) {
      const { text, url } = mdLink(heading)
      const note = fields.get("deadline") ?? null
      const { deadline, stale } = parseDeadlineNote(note, today)
      const regions = flagRegions(heading)
      if (text && url) {
        out.push({
          ...base(listId, section),
          title: text,
          url,
          status: null,
          ecosystem: null,
          region: regions.length ? regions.join(", ") : null,
          applicationUrl: null,
          application: fields.get("application") ?? null,
          eligibility: fields.get("eligibility criteria") ?? null,
          deadline,
          deadlineNote: note,
          stale,
          excerpt: (fields.get("about") ?? "").slice(0, 300),
        })
      }
    }
    heading = null
    field = null
    fields = new Map()
  }

  for (const line of md.split("\n")) {
    const h = line.match(/^(#{2,4})\s+(.+?)\s*$/)
    if (h) {
      const level = (h[1] ?? "").length
      const title = h[2] ?? ""
      if (level === 2) {
        commit()
        section = title
      } else if (level === 3) {
        commit()
        heading = title
      } else {
        flushField()
        field = title
      }
      continue
    }
    // Horizontal rules separate entries and would otherwise land inside the prose.
    if (/^[-*_]{3,}$/.test(line.trim())) continue
    if (field && line.trim()) buf.push(line.trim())
  }
  commit()
  return out
}

/**
 * `mechko/awesome-maintainer-funding` — a markdown table per section.
 *
 * Columns are located by HEADER NAME, never by position. A list that gains a
 * column would otherwise shift every field silently by one, and the output would
 * still look plausible.
 */
export function parseAwesomeList(md: string, _today: string, listId: string): Grant[] {
  const out: Grant[] = []
  let section = ""
  let header: string[] | null = null

  for (const line of md.split("\n")) {
    const h = line.match(/^#{1,4}\s+(.+?)\s*$/)
    if (h) {
      section = h[1] ?? ""
      header = null
      continue
    }
    const t = line.trim()
    if (!t.startsWith("|")) {
      header = null
      continue
    }
    const cells = t
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim())
    if (cells.every((c) => c === "" || /^:?-{2,}:?$/.test(c))) continue
    if (!header) {
      header = cells.map((c) => c.toLowerCase())
      continue
    }
    const cols = header
    const col = (name: string): string => {
      const i = cols.findIndex((hh) => hh.includes(name))
      return i >= 0 ? (cells[i] ?? "") : ""
    }

    const prog = mdLink(col("program"))
    if (!prog.text || !prog.url) continue
    const { ecosystem, region } = splitEcosystemRegion(col("ecosystem"))
    const appCell = col("application")
    const app = mdLink(appCell)
    const org = mdLink(col("organisation"))

    out.push({
      ...base(listId, section),
      title: prog.text,
      url: prog.url,
      status: unwrap(col("status")) || null,
      ecosystem,
      region,
      applicationUrl: app.url,
      application: unwrap(appCell) || null,
      eligibility: null,
      deadline: null,
      deadlineNote: null,
      // This table states no dates; only its Status column and section can date it.
      stale: false,
      excerpt: org.text ? `Funder: ${org.text}` : "",
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// merge + filter
// ---------------------------------------------------------------------------

/** Host + path, lowercased, no `www.`, no trailing slash — enough to spot the same programme twice. */
export function canonicalUrl(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase()
  } catch {
    return url.trim().toLowerCase()
  }
}

/**
 * Two lists carrying the same programme is agreement, not noise. Keep the richer
 * record and note the other list on it rather than printing both.
 */
export function dedupe(grants: Grant[]): Grant[] {
  const byUrl = new Map<string, Grant>()
  for (const g of grants) {
    const k = canonicalUrl(g.url)
    const prev = byUrl.get(k)
    if (!prev) {
      byUrl.set(k, { ...g, alsoListedIn: [...g.alsoListedIn] })
      continue
    }
    const score = (x: Grant) => (x.eligibility ? 2 : 0) + (x.region ? 1 : 0)
    const richer = score(g) > score(prev)
    const keep = richer ? { ...g, alsoListedIn: [...g.alsoListedIn] } : prev
    const drop = richer ? prev : g
    keep.eligibility ??= drop.eligibility
    keep.region ??= drop.region
    keep.ecosystem ??= drop.ecosystem
    keep.status ??= drop.status
    keep.application ??= drop.application
    keep.applicationUrl ??= drop.applicationUrl
    keep.deadline ??= drop.deadline
    keep.deadlineNote ??= drop.deadlineNote
    keep.stale = keep.stale || drop.stale
    if (drop.list !== keep.list && !keep.alsoListedIn.includes(drop.list)) {
      keep.alsoListedIn.push(drop.list)
    }
    byUrl.set(k, keep)
  }
  return [...byUrl.values()]
}

export function applyFilters(
  grants: Grant[],
  opts: {
    query?: string
    region?: string
    list?: string
    activeOnly?: boolean
    includeClosed?: boolean
    includeOther?: boolean
    includeStale?: boolean
    today: string
    limit: number
  },
): Grant[] {
  let out = grants
  const listId = opts.list
  if (listId) out = out.filter((g) => g.list === listId || g.alsoListedIn.includes(listId))
  if (!opts.includeClosed) out = out.filter((g) => g.sectionKind !== "closed")
  if (!opts.includeOther) out = out.filter((g) => g.sectionKind !== "other")
  // A programme the list itself dates to a past cycle is not a lead.
  if (!opts.includeStale) out = out.filter((g) => !g.stale)
  if (opts.activeOnly) out = out.filter((g) => /active|open/i.test(g.status ?? ""))
  if (opts.region) {
    const r = opts.region.toLowerCase()
    out = out.filter((g) => (g.region ?? "").toLowerCase().includes(r))
  }
  if (opts.query) {
    const terms = opts.query.split(/\s+/).filter(Boolean)
    out = out.filter((g) => {
      const hay =
        `${g.title} ${g.excerpt} ${g.eligibility ?? ""} ${g.ecosystem ?? ""} ${g.application ?? ""}`.toLowerCase()
      return terms.some((t) => hay.includes(t.toLowerCase()))
    })
  }
  // Soonest real deadline first, then alphabetical — deterministic, and it does
  // not smuggle in an opinion about which funder is worth more.
  out = out.slice().sort((a, b) => {
    if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline)
    if (a.deadline) return -1
    if (b.deadline) return 1
    return a.title.localeCompare(b.title)
  })
  return out.slice(0, opts.limit)
}

export function render(rows: Grant[], format: string): string {
  if (format === "json") {
    return JSON.stringify({ source: "oss-funding", count: rows.length, results: rows }, null, 2)
  }
  if (format === "plain") {
    return rows.map((g) => `${g.region ?? "region?"}  ${g.title}\n  ${g.url}`).join("\n")
  }
  const w = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n))
  return [
    `${w("region", 12)}${w("status", 10)}${w("ecosystem", 14)}title`,
    ...rows.map(
      (g) =>
        `${w(g.region ?? "—", 12)}${w(g.status ?? "—", 10)}${w(g.ecosystem ?? "—", 14)}${g.title}`,
    ),
  ].join("\n")
}

// ---------------------------------------------------------------------------
// fetch + cli
// ---------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function rawUrl(src: ListSource): string {
  return `https://raw.githubusercontent.com/${src.repo}/${src.branch}/README.md`
}

export function parserFor(id: string): (md: string, today: string, listId: string) => Grant[] {
  return id === "open-funding" ? parseOpenFunding : parseAwesomeList
}

async function fetchList(src: ListSource, today: string): Promise<Grant[]> {
  const url = rawUrl(src)
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/plain" } })
  if (!res.ok) throw new Error(`oss-funding: ${src.id} -> HTTP ${res.status} (${url})`)
  const md = await res.text()
  const rows = parserFor(src.id)(md, today, src.id)
  // A 200 that parses to nothing means the list was restructured. Reporting zero
  // results would be indistinguishable from "no programmes matched", which is
  // the failure this whole portal exists to avoid.
  if (rows.length === 0) {
    throw new Error(
      `oss-funding: ${src.id} returned ${md.length} bytes but parsed 0 programmes — the list format has probably changed (${url})`,
    )
  }
  return rows
}

export function parseArgs(argv: string[]) {
  const flags = new Map<string, string>()
  const positional: string[] = []
  const alias: Record<string, string> = { q: "query", n: "limit" }
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i]
    if (t === undefined) continue
    if (!t.startsWith("-")) {
      positional.push(t)
      continue
    }
    const name = t.replace(/^--?/, "")
    const key = alias[name] ?? name
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith("-")) {
      flags.set(key, next)
      i++
    } else {
      flags.set(key, "true")
    }
  }
  return { positional, flags }
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2))
  if (positional[0] !== "search" || flags.has("help") || flags.has("h")) {
    console.log(HELP)
    process.exit(positional[0] === "search" ? 0 : 1)
  }

  const format = flags.get("format") ?? "json"
  if (!["json", "table", "plain"].includes(format)) {
    console.error(`oss-funding: unknown --format ${format}`)
    process.exit(2)
  }
  const list = flags.get("list")
  if (list && !LISTS.some((l) => l.id === list)) {
    console.error(`oss-funding: unknown --list ${list} (have ${LISTS.map((l) => l.id).join(", ")})`)
    process.exit(2)
  }
  const today = flags.get("today") ?? new Date().toISOString().slice(0, 10)

  const all: Grant[] = []
  const wanted = list ? LISTS.filter((l) => l.id === list) : LISTS
  for (const [i, src] of wanted.entries()) {
    if (i > 0) await sleep(REQUEST_INTERVAL_MS)
    all.push(...(await fetchList(src, today)))
  }

  const rows = applyFilters(dedupe(all), {
    query: flags.get("query"),
    region: flags.get("region"),
    list,
    activeOnly: flags.get("active") === "true",
    includeClosed: flags.get("include-closed") === "true",
    includeOther: flags.get("include-other") === "true",
    includeStale: flags.get("include-stale") === "true",
    today,
    limit: Number(flags.get("limit") ?? "50"),
  })
  console.log(render(rows, format))
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`oss-funding: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
