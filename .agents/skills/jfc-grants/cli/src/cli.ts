#!/usr/bin/env bun
/**
 * jfc-grants-cli — search the 助成財団センター (JFC) grant database.
 *
 * JFC aggregates calls from several hundred Japanese foundations and exposes
 * them through a plain WordPress REST API. That is the whole reason this portal
 * is worth a CLI: one source, ~800 records, no HTML parsing.
 *
 * Zero runtime dependencies — `bun` only.
 */

const API = "https://www.jfc.or.jp/wp-json/wp/v2"
const UA = "ai-job-search-jp/jfc-grants (+https://github.com/sotashimozono/ai-job-search-jp)"

/** Politeness floor. Not configurable — see SKILL.md. */
export const REQUEST_INTERVAL_MS = 1200

/** The two custom post types JFC publishes calls under. */
export const TYPES = ["subsidy", "news_subsidy"] as const
export type JfcType = (typeof TYPES)[number]

export interface Grant {
  source: "jfc"
  type: JfcType
  id: number
  title: string
  url: string
  /** Publication date, ISO `YYYY-MM-DD`. */
  date: string
  /**
   * Application deadline when one could be extracted, else null.
   * `null` means "not extracted" and NEVER "no deadline" — open the URL.
   */
  deadline: string | null
  /** The 応募資格 / 助成対象 passage — the field that decides eligibility. */
  eligibility: string | null
  excerpt: string
}

const HELP = `jfc-grants-cli — search the 助成財団センター (JFC) grant database

Usage
  bun run src/cli.ts search [options]

Options
  -q, --query <text>       keyword filter over title + body (client-side, OR over spaces)
      --type <t>           subsidy | news_subsidy | both                     [both]
      --since <YYYY-MM-DD> only records published on or after this date
      --deadline-only      drop records with no extractable deadline
      --include-expired    keep calls whose deadline has already passed  [dropped]
      --today <YYYY-MM-DD> override "today" (testing)
      --limit <n>          cap results after filtering                        [50]
      --format <fmt>       json | table | plain                              [json]

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart and that is not configurable.

  \`eligibility\` carries the 応募資格 / 助成対象 passage verbatim when one is
  present. Read it before anything else: a large share of these calls are open
  only to 常勤の教授 or to 法人, which disqualifies a student outright and is not
  visible from the title.

  Calls whose deadline has already passed are DROPPED by default. Sorting by
  "soonest deadline" otherwise surfaces the most stale record in the archive
  first, which is the opposite of useful. \`--include-expired\` restores them.

  \`deadline\` is extracted from prose (締切 / 応募期限 / 受付期間 …) and both
  西暦 and 令和 forms are understood. It is null when nothing parseable was
  found — null means "not extracted", NEVER "no deadline". Open the URL.

Examples
  bun run src/cli.ts search --since 2026-06-01 --format table
  bun run src/cli.ts search -q "[FIELD_TERM] [FIELD_TERM]" --deadline-only
  bun run src/cli.ts search --type subsidy --limit 100 --format json
`

// ---------------------------------------------------------------------------
// extraction
// ---------------------------------------------------------------------------

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    // Block boundaries become a space; inline tags are deleted outright.
    // Replacing EVERY tag with a space splits words in languages that have no
    // word boundary — "テスト<strong>助成</strong>" became "テスト 助成", which
    // then fails an exact-title match and corrupts keyword search.
    .replace(/<\/?(?:p|div|br|li|tr|h[1-6]|table|section|article)[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
}

/** 令和N年 → Gregorian. 令和1 = 2019, so the offset is 2018. */
function reiwaToYear(n: number): number {
  return 2018 + n
}

const ISO = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`

/**
 * Pull an application deadline out of Japanese prose.
 *
 * Returns the LAST date inside a short window after a deadline keyword — a
 * 受付期間 reads "…から…まで", and the closing date is the one that matters.
 * Returns null when nothing parses; the caller must not read that as
 * "no deadline".
 */
export function extractDeadline(text: string): string | null {
  const KEY = /(締切|締め切り|〆切|応募期限|申請期限|提出期限|受付期間|募集期間|応募期間|申請期間)/g
  let best: string | null = null
  for (const m of text.matchAll(KEY)) {
    const start = m.index ?? 0
    const window = text.slice(start, start + 120)
    for (const d of window.matchAll(
      /(?:(?:令和|R)\s*(\d{1,2})|(\d{4}))\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g,
    )) {
      const year = d[2] ? Number(d[2]) : reiwaToYear(Number(d[1]))
      if (Number.isFinite(year) && year >= 2000 && year <= 2100) {
        best = ISO(year, Number(d[3]), Number(d[4]))
      }
    }
    for (const d of window.matchAll(/(\d{4})[/.](\d{1,2})[/.](\d{1,2})/g)) {
      best = ISO(Number(d[1]), Number(d[2]), Number(d[3]))
    }
  }
  return best
}

/**
 * Pull the 応募資格 passage. This is the field the whole search exists for:
 * it is where "常勤の教授に限る" or "法人であること" lives, and neither is
 * visible from the title.
 */
export function extractEligibility(text: string, max = 260): string | null {
  const m = text.match(/(応募資格|助成対象者|申請資格|応募対象|助成対象|対象者)/)
  if (!m || m.index === undefined) return null
  return text.slice(m.index, m.index + max).trim()
}

// ---------------------------------------------------------------------------
// fetch
// ---------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface WpRecord {
  id: number
  date: string
  link: string
  title?: { rendered?: string }
  content?: { rendered?: string }
}

export function toGrant(rec: WpRecord, type: JfcType): Grant {
  const body = stripHtml(rec.content?.rendered ?? "")
  return {
    source: "jfc",
    type,
    id: rec.id,
    title: stripHtml(rec.title?.rendered ?? ""),
    url: rec.link,
    date: (rec.date ?? "").slice(0, 10),
    deadline: extractDeadline(body),
    eligibility: extractEligibility(body),
    excerpt: body.slice(0, 300),
  }
}

async function fetchType(type: JfcType, maxPages: number): Promise<Grant[]> {
  const out: Grant[] = []
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetch(`${API}/${type}?per_page=100&page=${page}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
    })
    // The API answers 400 past the last page rather than an empty array.
    if (res.status === 400) break
    if (!res.ok) throw new Error(`jfc: ${type} page ${page} -> HTTP ${res.status}`)
    const batch = (await res.json()) as WpRecord[]
    if (!Array.isArray(batch) || batch.length === 0) break
    out.push(...batch.map((r) => toGrant(r, type)))
    const total = Number(res.headers.get("X-WP-TotalPages") ?? "0")
    if (total && page >= total) break
    await sleep(REQUEST_INTERVAL_MS)
  }
  return out
}

// ---------------------------------------------------------------------------
// cli
// ---------------------------------------------------------------------------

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

export function applyFilters(
  grants: Grant[],
  opts: {
    query?: string
    since?: string
    deadlineOnly?: boolean
    includeExpired?: boolean
    /** ISO `YYYY-MM-DD`; injected so the filter is testable. */
    today: string
    limit: number
  },
): Grant[] {
  let out = grants
  if (opts.since) out = out.filter((g) => g.date >= opts.since!)
  if (opts.deadlineOnly) out = out.filter((g) => g.deadline !== null)
  // A past deadline is not a lead. The archive reaches back years, and sorting
  // by "soonest" without this puts the single most stale record at the top.
  if (!opts.includeExpired) out = out.filter((g) => g.deadline === null || g.deadline >= opts.today)
  if (opts.query) {
    const terms = opts.query.split(/\s+/).filter(Boolean)
    out = out.filter((g) => {
      const hay = `${g.title} ${g.excerpt} ${g.eligibility ?? ""}`
      return terms.some((t) => hay.includes(t))
    })
  }
  // Soonest real deadline first; undated last, newest-published first among them.
  out = out.slice().sort((a, b) => {
    if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline)
    if (a.deadline) return -1
    if (b.deadline) return 1
    return b.date.localeCompare(a.date)
  })
  return out.slice(0, opts.limit)
}

export function render(rows: Grant[], format: string): string {
  if (format === "json") {
    return JSON.stringify({ source: "jfc", count: rows.length, results: rows }, null, 2)
  }
  if (format === "plain") {
    return rows.map((g) => `${g.deadline ?? "----------"}  ${g.title}\n  ${g.url}`).join("\n")
  }
  const w = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n))
  return [
    `${w("deadline", 12)}${w("published", 12)}title`,
    ...rows.map((g) => `${w(g.deadline ?? "—", 12)}${w(g.date, 12)}${g.title}`),
  ].join("\n")
}

async function main() {
  const argv = process.argv.slice(2)
  const { positional, flags } = parseArgs(argv)
  if (positional[0] !== "search" || flags.has("help") || flags.has("h")) {
    console.log(HELP)
    process.exit(positional[0] === "search" ? 0 : 1)
  }

  const format = flags.get("format") ?? "json"
  if (!["json", "table", "plain"].includes(format)) {
    console.error(`jfc-grants: unknown --format ${format}`)
    process.exit(2)
  }
  const typeFlag = flags.get("type") ?? "both"
  if (!["subsidy", "news_subsidy", "both"].includes(typeFlag)) {
    console.error(`jfc-grants: unknown --type ${typeFlag}`)
    process.exit(2)
  }
  const since = flags.get("since")
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) {
    console.error(`jfc-grants: --since must be YYYY-MM-DD, got ${since}`)
    process.exit(2)
  }

  const wanted: JfcType[] = typeFlag === "both" ? [...TYPES] : [typeFlag as JfcType]
  const all: Grant[] = []
  for (const t of wanted) all.push(...(await fetchType(t, 20)))

  const rows = applyFilters(all, {
    query: flags.get("query"),
    since,
    deadlineOnly: flags.get("deadline-only") === "true",
    includeExpired: flags.get("include-expired") === "true",
    today: flags.get("today") ?? new Date().toISOString().slice(0, 10),
    limit: Number(flags.get("limit") ?? "50"),
  })
  console.log(render(rows, format))
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`jfc-grants: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
