#!/usr/bin/env bun
/**
 * wantedly-cli — search wantedly.com, Japan's startup job and internship board.
 *
 * Wantedly renders its listing pages client-side, so the HTML contains no job
 * cards at all. It also exposes an unauthenticated JSON API that does, and that
 * is what this portal uses.
 *
 * The corpus is ~180,000 postings at a FIXED 10 per page, so a keyword is
 * mandatory — see the note on `-q` below.
 *
 * Zero runtime dependencies — `bun` only.
 */

const API = "https://www.wantedly.com/api/v1/projects"
const SITE = "https://www.wantedly.com/projects"
const UA = "ai-job-search-jp/wantedly-search (+https://github.com/sotashimozono/ai-job-search-jp)"

/** Politeness floor. Not configurable — see SKILL.md. */
export const REQUEST_INTERVAL_MS = 1000

/** The API's page size. Sending `per_page` does not change it; measured, not assumed. */
export const PAGE_SIZE = 10

export interface Job {
  source: "wantedly"
  id: number
  title: string
  url: string
  company: string | null
  companyUrl: string | null
  /**
   * Headcount as the company states it. A small number is the single best
   * signal that a part-time or contract arrangement is negotiable at all.
   */
  headcount: number | null
  location: string | null
  /** ISO `YYYY-MM-DD`. */
  publishedAt: string
  /**
   * 業務委託 / 副業 / 学生インターン / 週N日 / 時給, pulled out of the prose.
   *
   * This is the field the whole portal exists for, and the API cannot filter on
   * it — the engagement type lives in free text, not in a queryable column.
   */
  engagement: string[]
  lookingFor: string | null
  excerpt: string
  pageView: number | null
  candidateCount: number | null
  /**
   * How many postings in this result set share the title. A company posting the
   * same role three times has not filled it.
   */
  repostCount: number
}

const HELP = `wantedly-cli — search wantedly.com (Japanese startup jobs and internships)

Usage
  bun run src/cli.ts search -q <keyword> [options]

Options
  -q, --query <text>       REQUIRED. Server-side keyword search.
      --pages <n>          listing pages to fetch, ${PAGE_SIZE} postings each          [5]
  -e, --engagement <list>  keep only postings whose engagement matches, comma
                           separated: 業務委託,副業,学生インターン,インターン,時給,リモート
                           or a 週N日 form such as 週2日
      --max-headcount <n>  keep only companies at or below this headcount
      --all-reposts        show every copy of a repeated posting        [collapsed]
      --since <YYYY-MM-DD> only postings published on or after this date
      --limit <n>          cap results after filtering                        [50]
      --format <fmt>       json | table | plain                              [json]

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart and that is not configurable.
  Personal use only — this is Wantedly's own JSON API; keep volume low.

  \`-q\` IS REQUIRED. Unfiltered, the corpus is ~180,000 postings at a fixed
  ${PAGE_SIZE} per page, i.e. ~18,000 requests to page through. A keyword narrows it
  to a few hundred, which is ~20 requests.

  TWO PARAMETERS ARE SILENTLY IGNORED by the API, measured 2026-08-26:
    type=internship  returns the SAME total as no filter at all
    per_page=50      returns ${PAGE_SIZE} records regardless
  Both are accepted with HTTP 200, so a caller that trusts them gets a result
  that looks filtered and is not. Engagement filtering here is client-side for
  exactly this reason.

  A repeated posting is collapsed to one row carrying \`repostCount\`. One live
  search returned a 17-person startup's single role eighteen times; the count is
  the signal, the eighteen rows are not. \`--all-reposts\` restores them.

  Recruiter names are present in the API response and are deliberately NOT
  emitted. They are personal data and no search needs them.

Examples
  bun run src/cli.ts search -q Rust -e 副業,業務委託 --format table
  bun run src/cli.ts search -q LLM -e 学生インターン --pages 10
  bun run src/cli.ts search -q TypeScript --max-headcount 50 --format json
`

// ---------------------------------------------------------------------------
// extraction
// ---------------------------------------------------------------------------

const squash = (s: string) => s.replace(/\s+/g, " ").trim()

/**
 * Ordered so the specific label wins: a posting saying 学生インターン should be
 * tagged that and not merely インターン, because "student" is the part that
 * decides whether an application is worth making.
 */
const ENGAGEMENT: ReadonlyArray<readonly [string, RegExp]> = [
  ["業務委託", /業務委託/],
  ["副業", /副業|複業/],
  ["学生インターン", /学生インターン|長期インターン|学生アルバイト|学生エンジニア/],
  ["インターン", /インターン/],
  ["時給", /時給/],
  ["リモート", /フルリモート|リモート(?:可|OK|ok|勤務|ワーク)/],
]

export function extractEngagement(text: string): string[] {
  const out: string[] = []
  for (const [label, re] of ENGAGEMENT) {
    // 学生インターン already implies インターン; emitting both is noise.
    if (label === "インターン" && out.includes("学生インターン")) continue
    if (re.test(text)) out.push(label)
  }
  for (const m of text.matchAll(/週\s*([1-5])\s*日/g)) {
    const tag = `週${m[1]}日`
    if (!out.includes(tag)) out.push(tag)
  }
  return out
}

export interface WantedlyRecord {
  id: number
  title?: string
  published_at?: string
  location?: string | null
  location_suffix?: string | null
  description?: string | null
  looking_for?: string | null
  page_view?: number | null
  candidate_count?: number | null
  company?: { name?: string | null; url?: string | null; payroll_number?: number | null } | null
}

export function toJob(rec: WantedlyRecord): Job {
  const description = rec.description ?? ""
  const title = squash(rec.title ?? "")
  const lookingFor = rec.looking_for ? squash(rec.looking_for) : null
  return {
    source: "wantedly",
    id: rec.id,
    title,
    url: `${SITE}/${rec.id}`,
    company: rec.company?.name ? squash(rec.company.name) : null,
    companyUrl: rec.company?.url ?? null,
    headcount: typeof rec.company?.payroll_number === "number" ? rec.company.payroll_number : null,
    // `location` is nullable in the API even though most records carry one.
    location: rec.location ? squash(rec.location) : null,
    publishedAt: (rec.published_at ?? "").slice(0, 10),
    engagement: extractEngagement(`${title} ${lookingFor ?? ""} ${description}`),
    lookingFor,
    excerpt: squash(description).slice(0, 300),
    pageView: typeof rec.page_view === "number" ? rec.page_view : null,
    candidateCount: typeof rec.candidate_count === "number" ? rec.candidate_count : null,
    repostCount: 1,
  }
}

/**
 * A company that posts the same role several times has not filled it, which is
 * a better reason to apply than anything in the posting text.
 */
export function markReposts(jobs: Job[]): Job[] {
  const counts = new Map<string, number>()
  for (const j of jobs) counts.set(j.title, (counts.get(j.title) ?? 0) + 1)
  return jobs.map((j) => ({ ...j, repostCount: counts.get(j.title) ?? 1 }))
}

/**
 * Keep one row per repeated title, the newest, carrying the count.
 *
 * Without this, ranking reposts first hands the entire first page to whichever
 * company reposts hardest — a live search returned one 17-person startup's
 * single role eighteen times. The count is the signal; eighteen identical rows
 * are not.
 */
export function collapseReposts(jobs: Job[]): Job[] {
  const best = new Map<string, Job>()
  for (const j of jobs) {
    const prev = best.get(j.title)
    if (!prev || j.publishedAt > prev.publishedAt) best.set(j.title, j)
  }
  return [...best.values()]
}

// ---------------------------------------------------------------------------
// filter
// ---------------------------------------------------------------------------

export function applyFilters(
  jobs: Job[],
  opts: {
    engagement?: string[]
    maxHeadcount?: number
    since?: string
    /** Show every copy of a repeated posting instead of one row plus a count. */
    allReposts?: boolean
    limit: number
  },
): Job[] {
  let out = opts.allReposts ? jobs : collapseReposts(jobs)
  const want = opts.engagement
  if (want?.length) out = out.filter((j) => want.some((w) => j.engagement.includes(w)))
  if (typeof opts.maxHeadcount === "number") {
    const cap = opts.maxHeadcount
    // Unknown headcount is kept: null means "not stated", not "too big".
    out = out.filter((j) => j.headcount === null || j.headcount <= cap)
  }
  const since = opts.since
  if (since) out = out.filter((j) => j.publishedAt >= since)
  // Reposted roles first — the strongest available signal that they are still
  // hiring — then newest.
  out = out.slice().sort((a, b) => {
    if (a.repostCount !== b.repostCount) return b.repostCount - a.repostCount
    return b.publishedAt.localeCompare(a.publishedAt)
  })
  return out.slice(0, opts.limit)
}

export function render(rows: Job[], format: string): string {
  if (format === "json") {
    return JSON.stringify({ source: "wantedly", count: rows.length, results: rows }, null, 2)
  }
  if (format === "plain") {
    return rows.map((j) => `${j.engagement.join(",") || "-"}\n  ${j.title}\n  ${j.url}`).join("\n")
  }
  const w = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n))
  return [
    `${w("published", 12)}${w("engagement", 26)}${w("heads", 7)}title`,
    ...rows.map(
      (j) =>
        `${w(j.publishedAt || "—", 12)}${w(j.engagement.join(",") || "—", 26)}` +
        `${w(j.headcount === null ? "—" : String(j.headcount), 7)}${j.title}`,
    ),
  ].join("\n")
}

// ---------------------------------------------------------------------------
// fetch + cli
// ---------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function pageUrl(query: string, page: number): string {
  return `${API}?q=${encodeURIComponent(query)}&page=${page}`
}

async function fetchPages(query: string, pages: number): Promise<Job[]> {
  const out: Job[] = []
  for (let page = 1; page <= pages; page++) {
    const res = await fetch(pageUrl(query, page), {
      headers: { "User-Agent": UA, Accept: "application/json" },
    })
    if (!res.ok) throw new Error(`wantedly: page ${page} -> HTTP ${res.status}`)
    const body = (await res.json()) as { data?: WantedlyRecord[] }
    if (page === 1 && !Array.isArray(body.data)) {
      throw new Error("wantedly: response had no `data` array — the API shape has changed")
    }
    const batch = body.data ?? []
    // Past the last page the API returns an empty `data` rather than an error.
    if (batch.length === 0) break
    out.push(...batch.map(toJob))
    if (page < pages) await sleep(REQUEST_INTERVAL_MS)
  }
  return out
}

export function parseArgs(argv: string[]) {
  const flags = new Map<string, string>()
  const positional: string[] = []
  const alias: Record<string, string> = { q: "query", e: "engagement", n: "limit" }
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

  const query = flags.get("query")
  if (!query || query === "true") {
    console.error(
      `wantedly: -q is required. Without it the corpus is ~180,000 postings at ${PAGE_SIZE} per page.`,
    )
    process.exit(2)
  }
  const format = flags.get("format") ?? "json"
  if (!["json", "table", "plain"].includes(format)) {
    console.error(`wantedly: unknown --format ${format}`)
    process.exit(2)
  }
  const since = flags.get("since")
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) {
    console.error(`wantedly: --since must be YYYY-MM-DD, got ${since}`)
    process.exit(2)
  }
  const pages = Number(flags.get("pages") ?? "5")
  if (!Number.isFinite(pages) || pages < 1) {
    console.error("wantedly: --pages must be a positive number")
    process.exit(2)
  }

  const raw = flags.get("engagement")
  const engagement =
    raw && raw !== "true" ? raw.split(",").map((s) => s.trim()).filter(Boolean) : undefined
  const maxHeadcountRaw = flags.get("max-headcount")

  const jobs = markReposts(await fetchPages(query, pages))
  const rows = applyFilters(jobs, {
    engagement,
    maxHeadcount: maxHeadcountRaw ? Number(maxHeadcountRaw) : undefined,
    since,
    allReposts: flags.get("all-reposts") === "true",
    limit: Number(flags.get("limit") ?? "50"),
  })
  console.log(render(rows, format))
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`wantedly: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
