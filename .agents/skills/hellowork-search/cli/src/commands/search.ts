import {
  detailUrl, formRejected, formatJobNumber, labelledValue, parseTotal,
  postForm, splitJobCards, stripTags, writeError, type JobResult,
} from "../helpers.js"

/**
 * Screen constants for GECA110030, the detailed search.
 *
 * Read off the live form, not guessed. Guessing them by analogy with the simple
 * screen returns HTTP 200 with zero cards, which reads as "no matches" rather
 * than "malformed request". Note that summaryDisp is false here and true on the
 * simple screen, and that searchBtn's value carries a leading space.
 */
const CONSTANTS: Record<string, string> = {
  action: "searchBtn",
  screenId: "GECA110030",
  maba_vrbs: "infTkRiyoDantaiBtn,searchKantanBtn,searchBtn,searchNoBtn,searchClearBtn,dispDetailBtn,kyujinhyoBtn,checkedKyujinViewBtn,checkedKyujinhyoIppanBtn,checkedKyujinhyoDsBtn",
  preCheckFlg: "false",
  searchBtn: " 検索する",
  searchClear: "0",
  summaryDisp: "false",
  searchInitDisp: "0",
}

export const JOB_CATEGORIES: Record<string, string> = {
  general: "1", newgrad: "2", seasonal: "3", migrant: "4", disability: "5",
}
/**
 * 雇用形態. Two levels, and the lower one only works underneath the upper.
 *
 * `ippanCKBox` is the primary choice — 1 フルタイム, 2 パート — and is the same
 * field the simple screen uses. `koyoFltmCKBox` subdivides フルタイム into
 * 正社員 / 正社員以外 / 派遣, and the form says so in red: it is only settable
 * when 求人区分 selects a フルタイム variant. Sending a koyoFltmCKBox value on
 * its own returns zero cards with no error, which reads as "no matches".
 */
export const EMPLOYMENT_TYPES: Record<string, { field: string; value: string }[]> = {
  fulltime: [{ field: "ippanCKBox", value: "1" }],
  parttime: [{ field: "ippanCKBox", value: "2" }],
  seishain: [{ field: "ippanCKBox", value: "1" }, { field: "koyoFltmCKBox", value: "1" }],
  "fulltime-other": [{ field: "ippanCKBox", value: "1" }, { field: "koyoFltmCKBox", value: "2" }],
  dispatch: [
    { field: "ippanCKBox", value: "1" },
    { field: "koyoFltmCKBox", value: "3" }, { field: "koyoFltmCKBox", value: "4" },
  ],
}

export const PREFECTURES: Record<string, string> = {
  hokkaido: "01", aomori: "02", iwate: "03", miyagi: "04", akita: "05",
  yamagata: "06", fukushima: "07", ibaraki: "08", tochigi: "09", gunma: "10",
  saitama: "11", chiba: "12", tokyo: "13", kanagawa: "14", niigata: "15",
  toyama: "16", ishikawa: "17", fukui: "18", yamanashi: "19", nagano: "20",
  gifu: "21", shizuoka: "22", aichi: "23", mie: "24", shiga: "25",
  kyoto: "26", osaka: "27", hyogo: "28", nara: "29", wakayama: "30",
  tottori: "31", shimane: "32", okayama: "33", hiroshima: "34", yamaguchi: "35",
  tokushima: "36", kagawa: "37", ehime: "38", kochi: "39", fukuoka: "40",
  saga: "41", nagasaki: "42", kumamoto: "43", oita: "44", miyazaki: "45",
  kagoshima: "46", okinawa: "47", overseas: "59",
}
const PREFECTURE_JA: Record<string, string> = {
  北海道: "01", 青森: "02", 岩手: "03", 宮城: "04", 秋田: "05", 山形: "06",
  福島: "07", 茨城: "08", 栃木: "09", 群馬: "10", 埼玉: "11", 千葉: "12",
  東京: "13", 神奈川: "14", 新潟: "15", 富山: "16", 石川: "17", 福井: "18",
  山梨: "19", 長野: "20", 岐阜: "21", 静岡: "22", 愛知: "23", 三重: "24",
  滋賀: "25", 京都: "26", 大阪: "27", 兵庫: "28", 奈良: "29", 和歌山: "30",
  鳥取: "31", 島根: "32", 岡山: "33", 広島: "34", 山口: "35", 徳島: "36",
  香川: "37", 愛媛: "38", 高知: "39", 福岡: "40", 佐賀: "41", 長崎: "42",
  熊本: "43", 大分: "44", 宮崎: "45", 鹿児島: "46", 沖縄: "47", 海外: "59",
}
export function resolvePrefecture(input: string): string | null {
  if (/^\d{1,2}$/.test(input)) return input.padStart(2, "0")
  const romaji = PREFECTURES[input.toLowerCase()]
  if (romaji) return romaji
  const exact = PREFECTURE_JA[input]
  if (exact) return exact
  // Only 都/府/県 are detachable suffixes. 道 is part of 北海道 itself, so
  // stripping it turns the name into 北海 and the lookup fails.
  return PREFECTURE_JA[input.replace(/[都府県]$/, "")] ?? null
}

/**
 * 職業分類コード, 厚生労働省編職業分類. Accepts a 中分類 (three digits, "055")
 * or a 小分類 ("055-01"); the form splits the halves across separate fields.
 * The code list, with example job titles under each category, is published at
 * hellowork.mhlw.go.jp/info/mhlw_job_dictionary.html — those example lists are
 * what turns a natural-language topic into a code.
 */
export function resolveOccupation(input: string): { major: string; minor?: string } | null {
  const match = input.trim().match(/^(\d{3})(?:-(\d{2}))?$/)
  if (!match || match[1] === undefined) return null
  return match[2] === undefined ? { major: match[1] } : { major: match[1], minor: match[2] }
}

export interface SearchOpts {
  /**
   * Flags accepted for compatibility that the portal cannot honour, echoed to
   * `meta.ignoredFlags` so a caller never reads unfiltered results as filtered.
   * Optional because buildBody() does not consult it.
   */
  ignoredFlags?: string[]
  /** `score` keeps the portal's own order; `date` is newest first. */
  sort?: "score" | "date"
  query?: string
  location?: string
  occupation?: string
  category: string
  employment: string[]
  noQualification: boolean
  noExperience: boolean
  noEducation: boolean
  limit: number
  format: "json" | "table" | "plain"
}

export function buildBody(opts: SearchOpts): URLSearchParams {
  const body = new URLSearchParams(CONSTANTS)
  body.set("kjKbnRadioBtn", JOB_CATEGORIES[opts.category] ?? "1")

  for (const type of opts.employment) {
    const entries = EMPLOYMENT_TYPES[type]
    if (!entries) {
      writeError(
        `unknown employment type "${type}"; expected one of ${Object.keys(EMPLOYMENT_TYPES).join(", ")}`,
        "BAD_EMPLOYMENT",
      )
    }
    for (const entry of entries) body.append(entry.field, entry.value)
  }

  if (opts.location) {
    const code = resolvePrefecture(opts.location)
    if (!code) {
      writeError(
        `unknown location "${opts.location}"; pass a prefecture code (01-47, 59), a romanised name such as tokyo, or a Japanese name such as 東京`,
        "BAD_LOCATION",
      )
    }
    body.set("todohukenHidden", code)
  }

  if (opts.occupation) {
    const code = resolveOccupation(opts.occupation)
    if (!code) {
      writeError(
        `unknown occupation code "${opts.occupation}"; expected a 中分類 such as 055 or a 小分類 such as 055-01`,
        "BAD_OCCUPATION",
      )
    }
    body.set("sKGYBRUIJo1", code.major)
    if (code.minor) body.set("sKGYBRUIGe1", code.minor)
  }

  // Requirement filters. Each narrows to postings that state no bar at all, so
  // a posting whose bar is soft (尚可, "preferred") is excluded alongside the
  // hard ones. Leave them off when the Qualification Gate is going to read the
  // requirement text itself and decide.
  if (opts.noQualification) body.set("hynaMenkyoSkkuFumonCKBox", "1")
  if (opts.noExperience) body.set("hynaKikntFumonCKBox", "1")
  if (opts.noEducation) body.set("grkiFumonCKBox", "1")

  // Paging is not reachable from a stateless POST: fwListNowPage is accepted
  // and ignored, and action=fwListNaviBtnNext returns nothing. Always page 1.
  body.set("fwListNowPage", "1")
  body.set("fwListNaviDisp", "50")
  body.set("fwListNaviSort", "1")
  return body
}
export function parseCards(html: string): JobResult[] {
  return splitJobCards(html).map((card) => {
    const number = card.match(/name="kyujinCKBox"\s+value="(\d+)"/)
    const id = number && number[1] !== undefined ? formatJobNumber(number[1]) : null
    const received = card.match(/受付年月日[\s\S]{0,80}?：\s*([0-9]{4}年[0-9]{1,2}月[0-9]{1,2}日)/)
    // The 正社員 / パート / フル badges live in the card header's kbn block.
    // Matching bg_label across the whole card also swallows the wage and shift
    // labels further down, so the search is scoped to that block first.
    const kbnBlock = card.match(/class="kyujin_head_kbn[^"]*"[^>]*>([\s\S]*?)<\/div><\/div>/)
    const badges = kbnBlock && kbnBlock[1] !== undefined
      ? [...kbnBlock[1].matchAll(/<span class="bg_label[^"]*"[^>]*>[\s\S]*?<div>([^<]+)<\/div>/g)]
          .map((m) => (m[1] ?? "").trim())
          .filter((text, i, all) => text.length > 0 && all.indexOf(text) === i)
      : []
    return {
      id,
      title: labelledValue(card, "職種"),
      company: labelledValue(card, "事業所名"),
      // The card names the employer but links only to the posting.
      companyUrl: null,
      // 紹介期限日 is on the 求人票, not the list card; use `detail` for it.
      deadline: null,
      location: labelledValue(card, "就業場所"),
      date: received && received[1] !== undefined ? received[1] : null,
      url: id ? detailUrl(id) : null,
      employmentType: badges.length > 0 ? badges.join(" / ") : null,
      description: labelledValue(card, "仕事の内容"),
    }
  })
}

/**
 * Keyword filtering is applied here, not at the portal.
 *
 * HelloWork's own free-word inputs reject every request this CLI has been able
 * to construct — see url-reference.md, "Free-word search: unresolved". Rather
 * than drop --query, it filters the page that was fetched. The JSON output
 * declares this in meta.queryMode so nobody mistakes it for a server-side
 * search over the whole corpus.
 */
/**
 * 受付年月日 reads 2026年8月21日 — not ISO, and not sortable as text: 2026年9月1日
 * sorts before 2026年8月21日 because 9 < 8 is false but the strings diverge at
 * the month digit before the day is ever compared. Zero-pad into 2026-08-21.
 */
export function comparableDate(date: string | null): string | null {
  const parts = date?.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (!parts) return null
  return `${parts[1]}-${parts[2]?.padStart(2, "0")}-${parts[3]?.padStart(2, "0")}`
}

/**
 * Newest first, postings whose date is missing or unparseable last.
 *
 * Sorting happens before `--limit` truncates. The other order would return the
 * first N in portal order and then rearrange them, which reads as "the newest N"
 * and is not.
 */
export function sortByDate(results: JobResult[]): JobResult[] {
  return [...results].sort((a, b) => {
    const x = comparableDate(a.date)
    const y = comparableDate(b.date)
    if (x === y) return 0
    if (x === null) return 1
    if (y === null) return -1
    return x < y ? 1 : -1
  })
}

export function applyQuery(results: JobResult[], query: string): JobResult[] {
  const needle = query.toLowerCase()
  return results.filter((job) =>
    [job.title, job.company, job.location, job.description]
      .some((field) => (field ?? "").toLowerCase().includes(needle)),
  )
}

export async function search(opts: SearchOpts): Promise<void> {
  const html = await postForm(buildBody(opts))
  if (html === "") writeError("HelloWork returned no page for this search", "EMPTY_RESPONSE")
  if (formRejected(html)) {
    const message = html.match(/([^<>]{0,40}してください)/)
    writeError(
      `HelloWork rejected the search form${message && message[1] ? `: ${stripTags(message[1])}` : ""}`,
      "FORM_REJECTED",
    )
  }

  const all = parseCards(html)
  let filtered = opts.query ? applyQuery(all, opts.query) : all
  if (opts.sort === "date") filtered = sortByDate(filtered)
  const results = filtered.slice(0, opts.limit)

  if (opts.format === "json") {
    process.stdout.write(JSON.stringify({
      meta: {
        count: results.length,
        ignoredFlags: opts.ignoredFlags ?? [],
        page: 1, // paging is unreachable; see url-reference.md
        totalOnPortal: parseTotal(html),
        fetchedOnPage: all.length,
        occupation: opts.occupation ?? null,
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
      process.stdout.write(
        [job.id ?? "-", job.title ?? "-", job.company ?? "-", job.location ?? "-", job.date ?? "-"].join("\t") + "\n",
      )
    } else {
      process.stdout.write(`${job.title ?? "-"}\n  ${job.company ?? "-"} | ${job.location ?? "-"} | ${job.date ?? "-"}\n  ${job.url ?? "-"}\n\n`)
    }
  }
}
