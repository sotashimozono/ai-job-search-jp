import { BASE, getPage, splitJobCards, stripTags, writeError, type JobResult } from "../helpers.js"

/** Category path segments. Verified by comparing the first job id per path. */
export const CATEGORIES = [
  "data-entry", "office-admin", "editing", "creative",
  "engineering", "sales-marketing", "on-site", "other",
] as const

/**
 * Shape, not membership.
 *
 * CATEGORIES is the subset checked against a live listing, not the set the
 * portal offers. Gating on the list would leave this CLI unable to reach a path
 * the site plainly has, and would report "we have not heard of it" as though it
 * were a fact about mamaworks.
 *
 * A category that does not exist 404s, getPage returns "", and search reports
 * NOT_FOUND against the real path.
 */
export function categoryPath(category: string | undefined): string {
  if (!category) return "/jobs"
  if (!/^[a-z0-9-]+$/.test(category)) {
    writeError(
      `"${category}" is not a path segment; expected lowercase letters, digits and hyphens. ` +
        `Segments verified so far: ${CATEGORIES.join(", ")}`,
      "BAD_CATEGORY",
    )
  }
  return `/jobs/${category}`
}

/** Read a schema.org microdata property out of one card. */
export function itemprop(card: string, prop: string): string | null {
  const at = card.indexOf(`itemprop="${prop}"`)
  if (at === -1) return null
  // The value is either a content attribute or the element's text.
  const tagEnd = card.indexOf(">", at)
  if (tagEnd === -1) return null
  const tag = card.slice(card.lastIndexOf("<", at), tagEnd + 1)
  const content = tag.match(/content="([^"]*)"/)
  if (content && content[1] !== undefined && content[1].length > 0) return content[1]
  const close = card.indexOf("</", tagEnd)
  if (close === -1) return null
  const text = stripTags(card.slice(tagEnd + 1, close))
  return text.length > 0 ? text : null
}

/** Read a BEM-classed element's text. Used where microdata does not reach. */
export function bemValue(card: string, suffix: string): string | null {
  const marker = `p-recruit-index__result-${suffix}`
  const at = card.indexOf(marker)
  if (at === -1) return null
  const tagEnd = card.indexOf(">", at)
  if (tagEnd === -1) return null
  const close = card.indexOf("</", tagEnd)
  if (close === -1) return null
  const text = stripTags(card.slice(tagEnd + 1, close))
  return text.length > 0 ? text : null
}

/**
 * 案件単価 / 時給 sit in free text rather than microdata.
 *
 * What follows 円 has to be bounded. An earlier version allowed any run of
 * non-whitespace, which meant a title like 【在宅アルバイト/時給1400円】難しい
 * スキルは不要… matched from 時給 all the way to the end of the title. Only a
 * range and a short parenthetical are allowed to follow.
 */
export function extractPay(card: string): string | null {
  const text = stripTags(card)
  const amount = String.raw`[0-9,]+\s*円`
  const pattern = new RegExp(
    String.raw`(案件単価|報酬|時給|月給|日給)\s*(${amount}(?:\s*[〜~～ー-]\s*${amount})?(?:\s*[（(][^）)]{0,8}[）)])?)`,
  )
  const match = text.match(pattern)
  if (!match || match[1] === undefined || match[2] === undefined) return null
  return `${match[1]} ${match[2].replace(/\s+/g, "")}`
}
export function extractEmploymentType(card: string): string | null {
  const text = stripTags(card)
  const match = text.match(/(業務委託|パート|アルバイト|正社員|契約社員|派遣)/)
  return match && match[1] !== undefined ? match[1] : null
}

export function parseCards(html: string): JobResult[] {
  return splitJobCards(html).map((card) => {
    const link = card.match(/href="(?:https:\/\/mamaworks\.jp)?(\/job\/(\d+))"/)
    const id = link && link[2] !== undefined ? link[2] : null
    return {
      id,
      title: itemprop(card, "title") ?? bemValue(card, "ttl"),
      company: itemprop(card, "name") ?? bemValue(card, "name"),
      // The card links to the posting, never to the employer.
      companyUrl: null,
      location: itemprop(card, "address") ?? itemprop(card, "jobLocation"),
      pay: extractPay(card),
      employmentType: extractEmploymentType(card) ?? bemValue(card, "job-type"),
      category: itemprop(card, "occupationalCategory"),
      date: itemprop(card, "datePosted"),
      deadline: itemprop(card, "validThrough"),
      description: itemprop(card, "description"),
      url: id ? `${BASE}/job/${id}` : null,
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
 * `date` is the microdata's `datePosted`, already ISO, so it compares as text.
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
    [job.title, job.company, job.location, job.pay, job.category, job.employmentType]
      .some((field) => (field ?? "").toLowerCase().includes(needle)),
  )
}

export interface SearchOpts {
  category?: string
  query?: string
  outsourcingOnly: boolean
  /** `score` keeps the portal's own order; `date` is newest first. */
  sort: "score" | "date"
  limit: number
  format: "json" | "table" | "plain"
}

export async function search(opts: SearchOpts): Promise<void> {
  const path = categoryPath(opts.category)
  const html = await getPage(BASE + path)
  if (html === "") writeError(`mamaworks has no listing at ${path}`, "NOT_FOUND")

  const all = parseCards(html)
  if (all.length === 0) {
    writeError(
      `no cards found at ${path}; the result-box markup may have changed (see url-reference.md)`,
      "PARSE_FAILED",
    )
  }
  let filtered = opts.outsourcingOnly ? all.filter((j) => j.employmentType === "業務委託") : all
  if (opts.query) filtered = applyQuery(filtered, opts.query)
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
    process.stdout.write("no matching postings on this page\n")
    return
  }
  for (const job of results) {
    if (opts.format === "table") {
      process.stdout.write([
        job.title ?? "-", job.company ?? "-", job.pay ?? "-",
        job.employmentType ?? "-", job.location ?? "-",
      ].join("\t") + "\n")
    } else {
      process.stdout.write(`${job.title ?? "-"}\n  ${job.company ?? "-"} | ${job.pay ?? "-"} | ${job.employmentType ?? "-"}\n  ${job.url ?? "-"}\n\n`)
    }
  }
}
