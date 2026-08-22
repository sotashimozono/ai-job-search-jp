import { BASE, getPage, stripTags, writeError } from "../helpers.js"

export interface Salary {
  currency: string | null
  /**
   * HOUR / MONTH / DAY / YEAR. The listing page's 案件単価 label hides this, and
   * it is why the command exists — but the field is not always right. Job 37902
   * declares MONTH 9900–19800 while its 報酬 row reads
   * `1シートでの納品（30データ）… 画像編集＋進捗入力：660円／件`, i.e. per item.
   * Read `sections["報酬"]` before acting on this; the free text wins.
   */
  unitText: string | null
  minValue: number | null
  maxValue: number | null
}

export interface JobDetail {
  id: string | null
  url: string
  title: string | null
  company: string | null
  employmentType: string | null
  locationType: string | null
  salary: Salary | null
  datePosted: string | null
  validThrough: string | null
  sections: Record<string, string>
}

/** Accepts a numeric id, a /job/<id> path, or a full URL. */
export function resolveTarget(target: string): string {
  if (/^https?:\/\//.test(target)) return target
  const digits = target.replace(/\D/g, "")
  if (digits.length === 0) {
    writeError(`"${target}" is not a job id; expected a number, /job/<id>, or a full URL`, "BAD_TARGET")
  }
  return `${BASE}/job/${digits}`
}

/** Pull every JSON-LD block and return the JobPosting, if there is one. */
export function findJobPosting(html: string): Record<string, unknown> | null {
  const pattern = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g
  for (const match of html.matchAll(pattern)) {
    const body = match[1]
    if (body === undefined) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      // A malformed block must not stop the others from being read.
      continue
    }
    if (parsed !== null && typeof parsed === "object" && (parsed as Record<string, unknown>)["@type"] === "JobPosting") {
      return parsed as Record<string, unknown>
    }
  }
  return null
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null)
const num = (v: unknown): number | null => (typeof v === "number" ? v : null)

export function parseSalary(posting: Record<string, unknown>): Salary | null {
  const base = posting["baseSalary"]
  if (base === null || typeof base !== "object") return null
  const b = base as Record<string, unknown>
  const value = (b["value"] ?? {}) as Record<string, unknown>
  return {
    currency: str(b["currency"]),
    unitText: str(value["unitText"]),
    minValue: num(value["minValue"]),
    maxValue: num(value["maxValue"]),
  }
}

/**
 * Row of the detail table: <th> is the field label, <td> the value.
 *
 * The JSON-LD `description` is truncated with an ellipsis, so the body has to
 * come from the markup. The table is the whole posting and nothing else — the
 * related-jobs list and the prefecture footer below it are headings and links,
 * not rows — so there is no end marker to guess at. An earlier version sliced
 * the flattened text between a fixed list of headings and had to be told where
 * the posting stopped; that both over-ran into the footer and, once a marker
 * was added that also occurs in the page header, cut the posting away
 * entirely. Reading rows removes the question.
 *
 * Labels are not enumerated here on purpose. They vary by posting (契約形態 and
 * 就業場所 appear on some, 選考期間 and 支給対象品目 on others), and 必須スキル /
 * 歓迎スキル — the fields that decide whether the job is worth applying for —
 * were missing from the fixed list and ended up buried inside 報酬 instead.
 */
const ROW = /<tr[^>]*>[\s\S]*?<th[^>]*>([\s\S]*?)<\/th>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<\/tr>/gi

export function extractSections(html: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const match of html.matchAll(ROW)) {
    const label = stripTags(match[1] ?? "").trim()
    const value = stripTags((match[2] ?? "").replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, "\n")).trim()
    // First occurrence wins, so a table further down the page cannot overwrite
    // the posting's own value for a label it happens to reuse.
    if (label.length > 0 && value.length > 0 && out[label] === undefined) out[label] = value
  }
  return out
}
export async function detail(target: string, format: "json" | "table" | "plain"): Promise<void> {
  const url = resolveTarget(target)
  const html = await getPage(url)
  if (html === "") writeError(`no posting found at ${url}`, "NOT_FOUND")

  const posting = findJobPosting(html)
  if (posting === null) {
    writeError(
      `no JobPosting JSON-LD at ${url}; the detail markup may have changed (see url-reference.md)`,
      "NO_JOBPOSTING",
    )
  }
  const org = (posting["hiringOrganization"] ?? {}) as Record<string, unknown>
  const result: JobDetail = {
    id: url.match(/\/job\/(\d+)/)?.[1] ?? null,
    url,
    title: str(posting["title"]),
    company: str(org["name"]),
    employmentType: str(posting["employmentType"]),
    locationType: str(posting["jobLocationType"]),
    salary: parseSalary(posting),
    datePosted: str(posting["datePosted"]),
    validThrough: str(posting["validThrough"]),
    sections: extractSections(html),
  }

  if (format === "json") {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    return
  }
  const s = result.salary
  const pay = s === null ? "-" : `${s.minValue ?? "?"}〜${s.maxValue ?? "?"} ${s.currency ?? ""}/${s.unitText ?? "?"}`
  process.stdout.write(`${result.title ?? "-"}\n`)
  process.stdout.write(`  ${result.company ?? "-"} | ${pay} | ${result.employmentType ?? "-"} | ${result.locationType ?? "-"}\n`)
  process.stdout.write(`  掲載 ${result.datePosted ?? "-"} 〜 ${result.validThrough ?? "-"}\n  ${url}\n\n`)
  for (const [heading, body] of Object.entries(result.sections)) {
    process.stdout.write(`【${heading}】\n${body.slice(0, 700)}\n\n`)
  }
}
