import { BASE, classValue, getPage, splitJobCards, writeError, type JobResult } from "../helpers.js"

/**
 * Request categories, as id → name.
 *
 * Every pair here was read off a live listing — the id from a card's
 * /requests/categories/<id> link, the name from the text of that same link —
 * and the two most useful were then confirmed by fetching the category and
 * checking what came back. Nothing is inferred from a name. An earlier skill in
 * this repository guessed nine occupation codes from their names and got seven
 * of them wrong.
 *
 * This is a subset, not the taxonomy. The categories a listing exposes are the
 * ones its current requests happen to be in, so a category absent here may
 * still exist; pass its numeric id directly. See url-reference.md.
 */
export const CATEGORIES: Record<string, string> = {
  "220": "アニメーション制作",
  "274": "市場調査・データ収集代行",
  "290": "外国語翻訳",
  "311": "SNSアカウント運用・作成代行",
  "350": "写真加工・画像編集",
  "351": "ロゴ作成・ロゴデザイン",
  "362": "チラシ作成・フライヤーデザイン",
  "366": "デザイン修正・サイズ変更",
  "427": "資料・企画書作成",
  "500": "ホームページ作成・サイト制作",
  "501": "Webサイトデザイン",
  "668": "ECサイト運用代行",
  "1004": "AI導入・活用支援",
  "1005": "AI生成画像の加工・レタッチ",
}

/**
 * Path for a category, or the bare listing.
 *
 * Filtering is path-based and genuinely works: /requests/categories/427 was
 * checked against /requests by comparing job ids rather than counts, and again
 * by confirming all 40 cards report 資料・企画書作成. Counts alone prove nothing
 * — every page returns 40 either way.
 */
export function categoryPath(category: string | undefined): string {
  if (category === undefined) return "/requests"
  if (!/^\d+$/.test(category)) {
    writeError(
      `--category takes a numeric id, got "${category}". Known ids: ` +
        Object.entries(CATEGORIES).map(([id, name]) => `${id} (${name})`).join(", "),
      "BAD_FLAG",
    )
  }
  return `/requests/categories/${category}`
}

/** 提案 3件 → 3. A request nobody has bid on reports 0, not null. */
export function parseProposals(chunk: string): number | null {
  const raw = classValue(chunk, "c-itemTileLine_emphasis", 60)
  if (raw === null) return null
  const digits = raw.replace(/[^\d]/g, "")
  return digits === "" ? null : Number(digits)
}

/**
 * The buyer's 予算, verbatim.
 *
 * Two shapes occur: an amount, and the literal 見積り希望 — "quote me". The
 * second is an answer, not a missing value, so it is passed through rather than
 * flattened to null. Nothing is parsed into a number here, because a range and
 * a per-item rate would both lose their meaning on the way.
 */
export function parseBudget(chunk: string): string | null {
  // The container, not d-requestBudget_emphasis. The emphasis span holds only
  // the number — 5千 — while the unit that follows it, 円未満, is a sibling
  // text node outside the span. Reading the child returned "5千".
  return classValue(chunk, "d-requestBudget", 200)
}

/** 「（8月27日まで）」 → 8月27日. Null when the card shows no closing date. */
export function parseDeadline(chunk: string): string | null {
  const raw = classValue(chunk, "c-itemTileLine_remainingDate", 60)
  if (raw === null) return null
  return raw.match(/（(.+?)まで）/)?.[1] ?? raw
}

export function parseCards(html: string): JobResult[] {
  return splitJobCards(html).map((chunk) => {
    const link = chunk.match(/href="(?:https:\/\/coconala\.com)?\/requests\/(\d+)"/)
    const id = link?.[1] ?? null
    return {
      id,
      title: classValue(chunk, "c-itemInfo_title", 300),
      company: classValue(chunk, "c-itemInfoUser_name", 120),
      // A card names the buyer but links only to the request.
      companyUrl: null,
      // Every 単発の仕事 is remote by construction; coconala states no place.
      location: null,
      pay: parseBudget(chunk),
      category: classValue(chunk, "c-itemInfo_category", 120),
      proposals: parseProposals(chunk),
      // A card shows how long is left, never when the request was posted.
      date: null,
      deadline: parseDeadline(chunk),
      description: classValue(chunk, "c-itemInfo_description", 1200),
      url: id === null ? null : `${BASE}/requests/${id}`,
    }
  })
}

export function applyQuery(results: JobResult[], query: string): JobResult[] {
  const needle = query.toLowerCase()
  return results.filter((job) =>
    [job.title, job.category, job.description, job.company]
      .some((field) => field !== null && field.toLowerCase().includes(needle)))
}

/**
 * Fewest proposals first — the requests with least competition.
 *
 * There is no `date` axis to sort on here, because a card carries no posting
 * date. This is the axis that exists, and it is the one that matters when the
 * question is which request is still worth bidding on.
 */
export function sortByProposals(results: JobResult[]): JobResult[] {
  return [...results].sort((a, b) => {
    if (a.proposals === b.proposals) return 0
    if (a.proposals === null) return 1
    if (b.proposals === null) return -1
    return a.proposals - b.proposals
  })
}

export interface SearchOpts {
  category?: string
  query?: string
  /** `score` keeps the portal's own order; `proposals` is fewest first. */
  sort: "score" | "proposals"
  page: number
  limit: number
  format: "json" | "table" | "plain"
}

export async function search(opts: SearchOpts): Promise<void> {
  const path = categoryPath(opts.category)
  // ?page= is a real filter here and robots.txt does not disallow it — it
  // blocks ?a8=, ?_rsc= and /register? only. This is the one portal in this
  // repository that can actually page.
  const url = `${BASE}${path}${opts.page > 1 ? `?page=${opts.page}` : ""}`
  const html = await getPage(url)
  if (html === "") writeError(`coconala has no listing at ${path}`, "NOT_FOUND")

  const all = parseCards(html)
  if (all.length === 0) {
    writeError(
      `no cards found at ${path}; the searchItemWrapper markup may have changed (see url-reference.md)`,
      "PARSE_FAILED",
    )
  }
  let filtered = opts.query ? applyQuery(all, opts.query) : all
  if (opts.sort === "proposals") filtered = sortByProposals(filtered)
  const results = filtered.slice(0, opts.limit)

  if (opts.format === "json") {
    process.stdout.write(JSON.stringify({
      meta: {
        count: results.length,
        page: opts.page,
        path,
        fetchedOnPage: all.length,
        category: opts.category ?? null,
        queryMode: opts.query ? "client-side" : null,
      },
      results,
    }, null, 2) + "\n")
    return
  }
  for (const job of results) {
    process.stdout.write(`${job.title ?? "-"}\n`)
    process.stdout.write(`  ${job.category ?? "-"} | 予算 ${job.pay ?? "-"} | 提案 ${job.proposals ?? "-"}件`)
    process.stdout.write(job.deadline === null ? "\n" : ` | 〜${job.deadline}\n`)
    process.stdout.write(`  ${job.url ?? "-"}\n`)
    if (opts.format === "plain" && job.description !== null) {
      process.stdout.write(`  ${job.description.slice(0, 160)}\n`)
    }
    process.stdout.write("\n")
  }
}
