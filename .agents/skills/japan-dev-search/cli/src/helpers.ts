// Shared plumbing for the japan-dev CLI. Zero runtime dependencies.

export const BASE = "https://japan-dev.com"
export const USER_AGENT = "Mozilla/5.0 (compatible; japan-dev-cli/1.0)"

// Smaller and friendlier than HelloWork, but still someone's server. One
// request per second is plenty for a corpus this size.
export const REQUEST_INTERVAL_MS = 1000
/** A stalled connection would otherwise hang the CLI forever. */
export const REQUEST_TIMEOUT_MS = 20_000

/**
 * One posting, in the field names the framework's JobCard uses.
 *
 * `date` and `deadline` are not local names: /scrape reads `date`, and
 * seen_jobs.json stores `deadline` to decide when an entry has expired.
 *
 * `deadline` is always null here — Japan Dev publishes no closing date, on the
 * card or in the payload. The key is carried anyway, because a null says the
 * portal has no such field where a missing key looks like a parse failure.
 */
export interface JobResult {
  id: string | null
  title: string | null
  company: string | null
  companyUrl: string | null
  location: string | null
  salary: string | null
  remote: string | null
  tags: string[]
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
      if (attempt === MAX_RETRIES) writeError(`network failure contacting japan-dev: ${String(cause)}`, "NETWORK_ERROR")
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
  return writeError(`japan-dev returned HTTP ${lastStatus}`, "HTTP_ERROR")
}

async function backoff(attempt: number): Promise<void> {
  const base = Math.min(30_000, 1000 * 2 ** attempt)
  await new Promise((r) => setTimeout(r, base + Math.floor(Math.random() * 500)))
}

export function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z]+);/g, (whole, name: string) => named[name] ?? whole)
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
}

/** One chunk per posting, so a malformed card cannot break the page. */
export function splitJobCards(html: string): string[] {
  return html.split(/<li class="job-item"/).slice(1)
}
