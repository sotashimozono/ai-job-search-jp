import { BASE, getPage, writeError, type SalaryBand } from "../helpers.js"

/**
 * One posting in full.
 *
 * Every field the listing cannot supply is here: バイトル publishes no date,
 * closing date, body or employer link on a card or in its turbo-stream payload,
 * but the detail page carries all four as JSON-LD. So `detail` is not a
 * convenience on this portal — it is the only way to learn when a posting was
 * filed or when it closes.
 */
export interface JobDetail {
  id: string | null
  url: string
  title: string | null
  company: string | null
  /** hiringOrganization.sameAs — the employer's own site, not a バイトル page. */
  companyUrl: string | null
  employmentType: string | null
  location: string | null
  salary: SalaryBand | null
  /** ISO date, e.g. 2026-08-17. */
  date: string | null
  /** ISO date, e.g. 2026-09-07. */
  deadline: string | null
  description: string | null
}

/** Accepts a numeric id, a /jobdetail/<id> path, or a full URL. */
export function resolveTarget(target: string): string {
  if (/^https?:\/\//.test(target)) return target
  const digits = target.replace(/\D/g, "")
  if (digits.length === 0) {
    writeError(`"${target}" is not a job id; expected a number, /jobdetail/<id>, or a full URL`, "BAD_TARGET")
  }
  // /job/<id>/ is a 404 on this site — see SKILL.md.
  return `${BASE}/jobdetail/${digits}`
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
      // The page also carries BreadcrumbList and FAQPage; one that fails to
      // parse must not stop the others from being read.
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
const rec = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" ? (v as Record<string, unknown>) : {}

/**
 * The detail page states one amount; the listing states an array of bands.
 *
 * `unitText` carries HOUR / DAY / MONTH, which is what tells 時給 from 日給 —
 * the listing's `salary[].type` says so in Japanese, this says so in schema.org
 * terms. Neither is inferred from the size of the number.
 */
export function parseSalary(posting: Record<string, unknown>): SalaryBand | null {
  const base = posting["baseSalary"]
  if (base === null || typeof base !== "object") return null
  const value = rec(rec(base)["value"])
  const min = num(value["minValue"])
  const max = num(value["maxValue"])
  const unit = str(value["unitText"])
  if (min === null && max === null && unit === null) return null
  return { type: unit, minAmount: min, maxAmount: max }
}

/** Flatten the address object the way the listing writes a location. */
export function parseLocation(posting: Record<string, unknown>): string | null {
  const address = rec(rec(posting["jobLocation"])["address"])
  const parts = [str(address["addressRegion"]), str(address["addressLocality"])].filter((p) => p !== null)
  return parts.length > 0 ? parts.join(" ") : null
}

/** The description arrives as HTML; the CLI reports text. */
export function plainText(html: string): string {
  return html
    .replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (whole, name: string) =>
      ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[name] ?? whole)
    .replace(/[ \t　]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function toDetail(posting: Record<string, unknown>, url: string): JobDetail {
  const org = rec(posting["hiringOrganization"])
  const description = str(posting["description"])
  return {
    id: url.match(/\/jobdetail\/(\d+)/)?.[1] ?? null,
    url,
    title: str(posting["title"]),
    company: str(org["name"]),
    companyUrl: str(org["sameAs"]),
    employmentType: str(posting["employmentType"]),
    location: parseLocation(posting),
    salary: parseSalary(posting),
    date: str(posting["datePosted"]),
    deadline: str(posting["validThrough"]),
    description: description === null ? null : plainText(description),
  }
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
  const result = toDetail(posting, url)

  if (format === "json") {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    return
  }
  const s = result.salary
  const pay = s === null ? "-" : `${s.minAmount ?? "?"}〜${s.maxAmount ?? "?"} JPY/${s.type ?? "?"}`
  process.stdout.write(`${result.title ?? "-"}\n`)
  process.stdout.write(`  ${result.company ?? "-"} | ${pay} | ${result.employmentType ?? "-"} | ${result.location ?? "-"}\n`)
  process.stdout.write(`  掲載 ${result.date ?? "-"} 〜 ${result.deadline ?? "-"}\n`)
  process.stdout.write(`  ${url}\n`)
  if (result.companyUrl !== null) process.stdout.write(`  ${result.companyUrl}\n`)
  if (result.description !== null) process.stdout.write(`\n${result.description.slice(0, 1500)}\n`)
}
