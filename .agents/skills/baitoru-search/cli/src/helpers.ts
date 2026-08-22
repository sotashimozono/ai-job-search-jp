// Shared plumbing for the baitoru CLI. Zero runtime dependencies.

export const BASE = "https://www.baitoru.com"
export const USER_AGENT = "Mozilla/5.0 (compatible; baitoru-cli/1.0)"

// robots.txt gives Applebot a 20-second crawl delay. Two seconds for a handful
// of interactive queries is well inside what the site asks of a slow crawler.
export const REQUEST_INTERVAL_MS = 2000
/** A stalled connection would otherwise hang the CLI forever. */
export const REQUEST_TIMEOUT_MS = 20_000

export interface SalaryBand {
  type: string | null
  minAmount: number | null
  maxAmount: number | null
}

/**
 * One posting, in the field names the framework's JobCard uses.
 *
 * `date`, `deadline` and `description` are always null: the job objects in the
 * turbo-stream payload carry no date, closing date or body — only the fields
 * below plus contact and image data. They are checked against the payload
 * rather than the markup, since a timestamp would be a number and a text search
 * would miss it. The keys are still emitted, because a null says the portal has
 * no such field where a missing key looks like a parse failure.
 *
 * /scrape therefore cannot filter バイトル by recency, and seen_jobs.json cannot
 * expire its entries. Both are recorded in SKILL.md rather than papered over.
 */
export interface JobResult {
  id: string | null
  title: string | null
  company: string | null
  companyUrl: string | null
  location: string | null
  workPlace: string | null
  workTime: string | null
  jobTypes: string | null
  salary: SalaryBand[]
  isOutsourcing: boolean | null
  date: string | null
  deadline: string | null
  description: string | null
  url: string | null
}

export function writeError(error: string, code: string): never {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
  process.exit(1)
}

let lastRequestAt = 0

async function throttle(): Promise<void> {
  const wait = lastRequestAt + REQUEST_INTERVAL_MS - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastRequestAt = Date.now()
}

const MAX_RETRIES = 6

export async function getPage(url: string): Promise<string> {
  let lastStatus = 0
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    await throttle()
    let response: Response
    try {
      // A fresh signal per attempt: a timed-out one stays aborted, so reusing
      // it would make every retry fail instantly.
      response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        redirect: "follow",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (cause) {
      if (attempt === MAX_RETRIES) writeError(`network failure contacting baitoru: ${String(cause)}`, "NETWORK_ERROR")
      await backoff(attempt)
      continue
    }
    if (response.status === 404) return ""
    if (response.ok) return response.text()
    lastStatus = response.status
    const retryable = response.status === 429 || response.status >= 500
    if (!retryable || attempt === MAX_RETRIES) break
    await backoff(attempt)
  }
  return writeError(`baitoru returned HTTP ${lastStatus}`, "HTTP_ERROR")
}

async function backoff(attempt: number): Promise<void> {
  const base = Math.min(30_000, 1000 * 2 ** attempt)
  await new Promise((r) => setTimeout(r, base + Math.floor(Math.random() * 500)))
}

/** The hit total the page prints, e.g. "6,205件". */
export function parseTotal(html: string): number | null {
  const match = html.match(/([0-9,]{2,12})\s*件/)
  if (!match || match[1] === undefined) return null
  const value = Number(match[1].replace(/,/g, ""))
  return Number.isFinite(value) ? value : null
}
