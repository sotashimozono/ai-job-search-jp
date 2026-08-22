import { BASE, getPage, parseTotal, writeError, type JobResult, type SalaryBand } from "../helpers.js"
import { decode } from "../turbostream.js"

/** Region prefix for each prefecture, part of the listing path. */
const REGIONS: Record<string, string> = {
  hokkaido: "hokkaido", aomori: "tohoku", iwate: "tohoku", miyagi: "tohoku",
  akita: "tohoku", yamagata: "tohoku", fukushima: "tohoku",
  ibaraki: "kanto", tochigi: "kanto", gunma: "kanto", saitama: "kanto",
  chiba: "kanto", tokyo: "kanto", kanagawa: "kanto",
  niigata: "koushinetsu", yamanashi: "koushinetsu", nagano: "koushinetsu",
  toyama: "hokuriku", ishikawa: "hokuriku", fukui: "hokuriku",
  gifu: "tokai", shizuoka: "tokai", aichi: "tokai", mie: "tokai",
  shiga: "kansai", kyoto: "kansai", osaka: "kansai", hyogo: "kansai",
  nara: "kansai", wakayama: "kansai",
  tottori: "chugoku", shimane: "chugoku", okayama: "chugoku",
  hiroshima: "chugoku", yamaguchi: "chugoku",
  tokushima: "shikoku", kagawa: "shikoku", ehime: "shikoku", kochi: "shikoku",
  fukuoka: "kyushu", saga: "kyushu", nagasaki: "kyushu", kumamoto: "kyushu",
  oita: "kyushu", miyazaki: "kyushu", kagoshima: "kyushu", okinawa: "kyushu",
}

const PREFECTURE_JA: Record<string, string> = {
  東京: "tokyo", 大阪: "osaka", 神奈川: "kanagawa", 愛知: "aichi", 埼玉: "saitama",
  千葉: "chiba", 兵庫: "hyogo", 北海道: "hokkaido", 福岡: "fukuoka", 京都: "kyoto",
}

/**
 * Occupation path segments checked against a live listing.
 *
 * **A vocabulary, not an allowlist.** `--occupation` accepts any segment; these
 * are the ones known to resolve, and they are what `--help` prints and what an
 * error message cites. The portal serves many more — sales, extra, eventstaff,
 * service, food among them.
 *
 * Mostly office and clerical work, which is what this skill was built for. The
 * outlier is `tutor`: teaching pays 時給1,450〜4,050 here against 1,450 for a
 * university TA, and it draws on a different faculty than research does, so it
 * is the segment to reach for when attention rather than time is scarce.
 *
 * `education` also resolves and returns far more — 14,495 against 1,492 in
 * Tokyo — but mixes in childcare, gyms and reception desks. Left out of the
 * vocabulary because the extra volume is noise; pass it directly if you want it.
 */
export const OCCUPATIONS = [
  "dataentry", "clerk", "office", "officeetc", "emailoperator", "bookkeeping",
  "secretary", "receptionist", "callcenter", "teleapo", "telema",
  "salesadministration", "humanaffairs", "schoolofficework", "marketing",
  "affairsbank", "affairsinsurance", "taxcounsellor", "interpreter", "lightwork",
  "tutor",
] as const

/** Condition segments. Named rather than left as mrt codes. */
export const CONDITIONS: Record<string, string> = {
  remote: "mrt53",   // 在宅ワーク
  homework: "mrt76", // 内職
}

export function resolvePrefecture(input: string): string | null {
  const lower = input.toLowerCase()
  if (REGIONS[lower]) return lower
  const ja = PREFECTURE_JA[input.replace(/[都府県]$/, "")] ?? PREFECTURE_JA[input]
  return ja ?? null
}

export function buildPath(opts: { prefecture: string; occupation?: string; condition?: string }): string {
  const pref = resolvePrefecture(opts.prefecture)
  if (!pref) {
    writeError(
      `unknown prefecture "${opts.prefecture}"; pass a romanised name such as tokyo, or 東京`,
      "BAD_PREFECTURE",
    )
  }
  const region = REGIONS[pref]
  let path = `/${region}/jlist/${pref}/`
  if (opts.occupation) {
    // Shape, not membership. OCCUPATIONS is the subset checked against a live
    // listing, not the set the portal offers — バイトル also serves sales,
    // extra, eventstaff, service, food and others. Gating on the list meant
    // this CLI could not reach paths the site plainly has, and finding `tutor`
    // required bypassing the tool entirely.
    //
    // A segment that does not exist 404s, getPage returns "", and search reports
    // NOT_FOUND against the real path. "The site has no listing here" is a fact
    // about the portal; "this CLI has not heard of it" was only ever a
    // statement about us.
    if (!/^[a-z0-9-]+$/.test(opts.occupation)) {
      writeError(
        `"${opts.occupation}" is not a path segment; expected lowercase letters, digits and hyphens. ` +
          `Segments verified so far: ${OCCUPATIONS.join(", ")}`,
        "BAD_OCCUPATION",
      )
    }
    path += `${opts.occupation}/`
  }
  if (opts.condition) {
    const code = CONDITIONS[opts.condition]
    if (!code) {
      writeError(
        `unknown condition "${opts.condition}"; expected one of ${Object.keys(CONDITIONS).join(", ")}`,
        "BAD_CONDITION",
      )
    }
    // The condition segment sits under an occupation; on its own the site 404s.
    if (!opts.occupation) writeError("--condition needs an --occupation to sit under", "CONDITION_WITHOUT_OCCUPATION")
    path += `${code}/`
  }
  return path
}

function toSalary(raw: unknown): SalaryBand[] {
  if (!Array.isArray(raw)) return []
  return raw.map((entry) => {
    const e = (entry ?? {}) as Record<string, unknown>
    return {
      type: typeof e["type"] === "string" ? e["type"] : null,
      minAmount: typeof e["minAmount"] === "number" ? e["minAmount"] : null,
      maxAmount: typeof e["maxAmount"] === "number" ? e["maxAmount"] : null,
    }
  })
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null)

export function extractJobs(html: string): JobResult[] {
  const root = decode(html)
  if (!root) return []
  const loaderData = root["loaderData"] as Record<string, unknown> | undefined
  const route = loaderData?.["routes/job-list/route"] as Record<string, unknown> | undefined
  const jobs = route?.["jobs"]
  if (!Array.isArray(jobs)) return []
  return jobs.map((entry) => {
    const j = (entry ?? {}) as Record<string, unknown>
    const id = str(j["id"]) ?? (typeof j["id"] === "number" ? String(j["id"]) : null)
    return {
      id,
      title: str(j["title"]),
      company: str(j["storeName"]),
      location: str(j["location"]),
      workPlace: str(j["workPlace"]),
      workTime: str(j["workTime"]),
      jobTypes: str(j["jobTypes"]),
      salary: toSalary(j["salary"]),
      isOutsourcing: typeof j["isOutsourcing"] === "boolean" ? j["isOutsourcing"] : null,
      // The payload carries no date, closing date or body for a posting.
      date: null,
      deadline: null,
      description: null,
      // The card links to the posting, never to the employer.
      companyUrl: null,
      // cardUrl, not a path built from the id: /job/<id>/ is a 404 on this
      // site. Every result carried a dead link until the payload was compared
      // against what was being emitted.
      url: str(j["cardUrl"]) !== null ? BASE + String(str(j["cardUrl"])) : null,
    }
  })
}

export function applyQuery(results: JobResult[], query: string): JobResult[] {
  const needle = query.toLowerCase()
  return results.filter((job) =>
    [job.title, job.company, job.location, job.workPlace, job.workTime, job.jobTypes]
      .some((field) => (field ?? "").toLowerCase().includes(needle)),
  )
}

export interface SearchOpts {
  prefecture: string
  occupation?: string
  condition?: string
  query?: string
  outsourcingOnly: boolean
  limit: number
  format: "json" | "table" | "plain"
}

function salaryText(bands: SalaryBand[]): string {
  if (bands.length === 0) return "-"
  const b = bands[0]
  if (!b) return "-"
  const min = b.minAmount === null ? "" : b.minAmount.toLocaleString()
  const max = b.maxAmount === null || b.maxAmount === b.minAmount ? "" : `〜${b.maxAmount.toLocaleString()}`
  return `${b.type ?? ""}${min}${max}` || "-"
}

export async function search(opts: SearchOpts): Promise<void> {
  const path = buildPath(opts)
  const html = await getPage(BASE + path)
  if (html === "") writeError(`baitoru has no listing at ${path}`, "NOT_FOUND")

  const all = extractJobs(html)
  if (all.length === 0) {
    writeError(
      `no postings decoded from ${path}; the stream payload may have moved (see url-reference.md)`,
      "DECODE_FAILED",
    )
  }
  let filtered = opts.outsourcingOnly ? all.filter((j) => j.isOutsourcing === true) : all
  if (opts.query) filtered = applyQuery(filtered, opts.query)
  const results = filtered.slice(0, opts.limit)

  if (opts.format === "json") {
    process.stdout.write(JSON.stringify({
      meta: {
        count: results.length,
        path,
        totalOnPortal: parseTotal(html),
        fetchedOnPage: all.length,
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
        job.title ?? "-", job.company ?? "-", salaryText(job.salary),
        job.workPlace ?? job.location ?? "-", job.isOutsourcing ? "業務委託" : "-",
      ].join("\t") + "\n")
    } else {
      process.stdout.write(`${job.title ?? "-"}\n  ${job.company ?? "-"} | ${salaryText(job.salary)} | ${job.workPlace ?? job.location ?? "-"}${job.isOutsourcing ? " | 業務委託" : ""}\n  ${job.jobTypes ?? "-"}\n  ${job.url ?? "-"}\n\n`)
    }
  }
}
