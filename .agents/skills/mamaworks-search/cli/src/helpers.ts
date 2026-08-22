// Shared plumbing for the mamaworks CLI. Zero runtime dependencies.

export const BASE = "https://mamaworks.jp"
export const USER_AGENT = "Mozilla/5.0 (compatible; mamaworks-cli/1.0)"
export const REQUEST_INTERVAL_MS = 2000
/** A stalled connection would otherwise hang the CLI forever. */
export const REQUEST_TIMEOUT_MS = 20_000

/**
 * One posting, in the field names the framework's JobCard uses.
 *
 * `date` and `deadline` are not local names: /scrape reads `date`, and
 * seen_jobs.json stores `deadline` to decide when an entry has expired. Naming
 * them postedAt/validThrough after the microdata left both unused.
 *
 * `companyUrl` is carried even though mamaworks cards never supply one — a null
 * says the portal has no such field, where omitting the key would look like a
 * parse failure.
 */
export interface JobResult {
  id: string | null
  title: string | null
  company: string | null
  companyUrl: string | null
  location: string | null
  pay: string | null
  employmentType: string | null
  category: string | null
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
      if (attempt === MAX_RETRIES) writeError(`network failure contacting mamaworks: ${String(cause)}`, "NETWORK_ERROR")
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
  return writeError(`mamaworks returned HTTP ${lastStatus}`, "HTTP_ERROR")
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
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/[\s\u3000]+/g, " ").trim()
}
/**
 * Split the listing into one chunk per posting.
 *
 * `p-recruit-index__result-box` appears twice per posting — once for the card
 * and once for a keyword strip below it — with a byte-identical class
 * attribute, so the class alone cuts 50 postings into 100 chunks. The keyword
 * strip carries no link to the posting, which is what separates them.
 *
 * Anchoring on BEM rather than a build hash means a rebuild does not break it.
 */
export function splitJobCards(html: string): string[] {
  return html
    .split(/<[a-z]+[^>]*class="[^"]*p-recruit-index__result-box/)
    .slice(1)
    .filter((chunk) => /href="(?:https:\/\/mamaworks\.jp)?\/job\/\d+"/.test(chunk))
}
