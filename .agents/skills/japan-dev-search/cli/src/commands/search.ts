import { BASE, getPage, splitJobCards, stripTags, writeError, type JobResult } from "../helpers.js"
import { jobsBySlug, slugFromUrl } from "../payload.js"

/**
 * Category paths are the only server-side filter. Query parameters are accepted
 * and ignored — see url-reference.md, where the two are compared by result set
 * rather than by count, because the counts look plausible either way.
 */
export const CATEGORIES = [
  "ai", "backend", "design", "devops", "front-end", "full-stack", "go", "ios",
  "java", "javascript", "kotlin", "manager", "ml", "other", "php", "python",
  "qa", "rails", "react", "remote", "ruby", "rust", "security", "sre", "swift", "vue",
] as const

/** Two categories do not follow the <name>-jobs-in-japan pattern. */
const IRREGULAR: Record<string, string> = {
  "partial-remote": "partial-remote-jobs-in-japan",
  relocation: "japan-jobs-relocation",
}

/**
 * Shape, not membership.
 *
 * CATEGORIES is the subset checked against a live listing, not the set the site
 * offers, and the URL is derived from the name rather than looked up — so an
 * unlisted category composes exactly the way a listed one does. Gating on the
 * list would leave this CLI unable to reach a path the site plainly has, and
 * would report "we have not heard of it" as though it were a fact about Japan
 * Dev.
 *
 * A category that does not exist 404s, getPage returns "", and search reports
 * NOT_FOUND against the real path.
 */
export function categoryPath(category: string | undefined): string {
  if (!category) return "/jobs"
  const irregular = IRREGULAR[category]
  if (irregular) return `/${irregular}`
  if (!/^[a-z0-9-]+$/.test(category)) {
    writeError(
      `"${category}" is not a path segment; expected lowercase letters, digits and hyphens. ` +
        `Segments verified so far: ${[...CATEGORIES, ...Object.keys(IRREGULAR)].join(", ")}`,
      "BAD_CATEGORY",
    )
  }
  return `/${category}-jobs-in-japan`
}

export function parseCards(html: string): JobResult[] {
  // Dates live only in the Nuxt payload, keyed by the slug that also ends the
  // card's href. Read once for the page rather than once per card.
  const payload = jobsBySlug(html)
  return splitJobCards(html).map((card) => {
    const link = card.match(/<a[^>]*href="(\/jobs\/[^"]+)"[^>]*class="job-item__title"[^>]*>([\s\S]*?)<\/a>/)
    const href = link && link[1] !== undefined ? link[1] : null
    const contract = card.match(/class="job-item__contract-type"[^>]*>([\s\S]*?)<\/div>/)
    // Company and tagline are joined by a fullwidth interpunct.
    const company = contract && contract[1] !== undefined ? (stripTags(contract[1]).split("・")[0] ?? null) : null

    // Tags come from two families: job__tag-desc carries salary and location,
    // job-top-tag-list__job-top-tag carries flags like "Apply from Abroad".
    const tags = [
      ...[...card.matchAll(/class="job__tag-desc"[^>]*>([\s\S]*?)<\/[a-z]+>/g)],
      ...[...card.matchAll(/class="tag job-top-tag-list__job-top-tag"[^>]*>([\s\S]*?)<\/li>/g)],
    ]
      .map((m) => stripTags(m[1] ?? ""))
      .filter((t, i, all) => t.length > 0 && all.indexOf(t) === i)

    // Salary appears as "¥6M ~ ¥10M" or "5.6 ~ 11.06mil"; both forms occur.
    const salary = tags.find((t) => /[¥￥]|mil\b|万円/.test(t)) ?? null
    // Location and remote status share one tag: "Tokyo / Remote", or just "Tokyo".
    const place = tags.find((t) => t !== salary && !/apply from abroad/i.test(t)) ?? null
    const remote = tags.find((t) => /remote/i.test(t)) ?? null

    const url = href ? BASE + href : null
    const entry = payload.get(slugFromUrl(href) ?? "")

    return {
      id: href ? (href.split("/").pop() ?? null) : null,
      title: link && link[2] !== undefined ? stripTags(link[2]) : null,
      company,
      companyUrl: entry?.companySlug ? `${BASE}/companies/${entry.companySlug}` : null,
      location: place,
      salary,
      remote,
      tags,
      // published_at is when the posting went live; created_at is when the row
      // was written, and the two differ by hours.
      date: entry?.publishedAt ?? entry?.createdAt ?? null,
      // Japan Dev publishes no closing date. See the JobResult comment.
      deadline: null,
      description: entry?.description ?? null,
      url,
    }
  })
}

/**
 * Newest first, postings without a date last.
 *
 * Sorting happens before `--limit` truncates. The other order would return the
 * first N in portal order and then rearrange them, which reads as "the newest N"
 * and is not.
 *
 * `date` is the payload's `published_at`, ISO 8601, so it compares as text.
 */
export function sortByDate(results: JobResult[]): JobResult[] {
  return [...results].sort((a, b) => {
    if (a.date === b.date) return 0
    if (a.date === null) return 1
    if (b.date === null) return -1
    return a.date < b.date ? 1 : -1
  })
}

export function applyQuery(results: JobResult[], query: string): JobResult[] {
  const needle = query.toLowerCase()
  return results.filter((job) =>
    [job.title, job.company, job.location, job.salary, ...job.tags]
      .some((field) => (field ?? "").toLowerCase().includes(needle)),
  )
}

export interface SearchOpts {
  query?: string
  category?: string
  /** `score` keeps the portal's own order; `date` is newest first. */
  sort: "score" | "date"
  limit: number
  format: "json" | "table" | "plain"
}

export async function search(opts: SearchOpts): Promise<void> {
  const path = categoryPath(opts.category)
  const html = await getPage(BASE + path)
  if (html === "") writeError(`japan-dev has no page at ${path}`, "NOT_FOUND")

  const all = parseCards(html)
  if (all.length === 0) {
    writeError(
      `no job cards found at ${path}; the listing markup may have changed (see url-reference.md)`,
      "PARSE_FAILED",
    )
  }
  let filtered = opts.query ? applyQuery(all, opts.query) : all
  if (opts.sort === "date") filtered = sortByDate(filtered)
  const results = filtered.slice(0, opts.limit)

  if (opts.format === "json") {
    process.stdout.write(JSON.stringify({
      meta: {
        count: results.length,
        path,
        fetchedOnPage: all.length,
        category: opts.category ?? null,
        queryMode: opts.query ? "client-side" : null,
      },
      results,
    }, null, 2) + "\n")
    return
  }
  if (results.length === 0) {
    process.stdout.write("no matching postings\n")
    return
  }
  for (const job of results) {
    if (opts.format === "table") {
      process.stdout.write([job.title ?? "-", job.company ?? "-", job.location ?? "-", job.salary ?? "-", job.remote ?? "-"].join("\t") + "\n")
    } else {
      process.stdout.write(`${job.title ?? "-"}\n  ${job.company ?? "-"} | ${job.location ?? "-"} | ${job.salary ?? "-"} | ${job.remote ?? "-"}\n  ${job.url ?? "-"}\n\n`)
    }
  }
}
