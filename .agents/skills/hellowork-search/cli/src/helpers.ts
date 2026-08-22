// Shared plumbing for the HelloWork CLI. No runtime dependencies: plain fetch
// plus chunked regex parsing, matching the upstream portal-skill contract.

// Search runs on the detailed screen. The simple screen (GECA110010) cannot
// filter by occupation classification, which is the axis a keyword query has to
// be translated onto — see url-reference.md.
export const SEARCH_ENDPOINT = "https://www.hellowork.mhlw.go.jp/kensaku/GECA110030.do"
export const DETAIL_ENDPOINT = "https://www.hellowork.mhlw.go.jp/kensaku/GECA110010.do"
export const USER_AGENT = "Mozilla/5.0 (compatible; hellowork-cli/1.0)"
// The prior art on this site sleeps 3 seconds between requests, citing the
// Librahack case: a person in Japan was arrested for polling a public library
// system too quickly. Deliberately not configurable — a flag to lower it would
// be a flag to get the user into trouble.
export const REQUEST_INTERVAL_MS = 3000
/** A stalled connection would otherwise hang the CLI forever. */
export const REQUEST_TIMEOUT_MS = 20_000

/** One posting as the contract requires it: every key present, missing values null. */
/**
 * One posting, in the field names the framework's JobCard uses.
 *
 * `deadline` is null on a search result and populated by `detail`: HelloWork
 * publishes 紹介期限日 on the 求人票 (ID_shkiKigenHi), never on the list card.
 * The key is emitted anyway, because a null says the field was not on this
 * screen where a missing key looks like a parse failure.
 *
 * `companyUrl` is always null — the card names 事業所 but links only to the
 * posting.
 */
export interface JobResult {
  companyUrl: string | null
  deadline: string | null
  id: string | null
  title: string | null
  company: string | null
  location: string | null
  date: string | null
  url: string | null
  employmentType: string | null
  description: string | null
}

export interface ErrorPayload {
  error: string
  code: string
}

/** Errors go to stderr as JSON and exit 1. stdout stays machine-readable. */
export function writeError(error: string, code: string): never {
  const payload: ErrorPayload = { error, code }
  process.stderr.write(JSON.stringify(payload) + "\n")
  process.exit(1)
}

let lastRequestAt = 0

/** Hold the floor between requests so a multi-page run stays polite. */
async function throttle(): Promise<void> {
  const wait = lastRequestAt + REQUEST_INTERVAL_MS - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastRequestAt = Date.now()
}

const MAX_RETRIES = 6

/**
 * POST the search form. Retries 429 and 5xx with exponential backoff plus
 * jitter; a 404 resolves to "" so a caller can report "not found" rather than
 * crash.
 */
export async function postForm(body: URLSearchParams): Promise<string> {
  return request(SEARCH_ENDPOINT, { method: "POST", body })
}

/** GET a detail page. Same retry policy. */
export async function getPage(url: string): Promise<string> {
  return request(url, { method: "GET" })
}

async function request(url: string, init: { method: string; body?: URLSearchParams }): Promise<string> {
  let lastStatus = 0
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    await throttle()
    let response: Response
    try {
      // A fresh signal per attempt: a timed-out one stays aborted, so reusing
      // it would make every retry fail instantly.
      response = await fetch(url, {
        method: init.method,
        body: init.body,
        headers: {
          "User-Agent": USER_AGENT,
          ...(init.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (cause) {
      if (attempt === MAX_RETRIES) {
        writeError(`network failure contacting HelloWork: ${String(cause)}`, "NETWORK_ERROR")
      }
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
  return writeError(`HelloWork returned HTTP ${lastStatus}`, "HTTP_ERROR")
}

async function backoff(attempt: number): Promise<void> {
  const base = Math.min(30_000, 1000 * 2 ** attempt)
  const jitter = Math.floor(Math.random() * 500)
  await new Promise((r) => setTimeout(r, base + jitter))
}

/** Collapse entities and tags into readable text. */
export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/[ \t\u3000]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim()
}

export function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  }
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z]+);/g, (whole, name: string) => named[name] ?? whole)
}

/**
 * Split the result page into one chunk per posting.
 *
 * Each card is a `<table class="kyujin ...">`. Parsing per chunk means one
 * malformed card cannot take the rest of the page down with it.
 */
export function splitJobCards(html: string): string[] {
  const parts = html.split(/<table[^>]*class="kyujin\s/)
  return parts.slice(1)
}

/**
 * Pull a labelled value out of a card. Labels render as
 * `<span class="bg_label ...">職種</span>` followed by a `data_col` cell.
 *
 * The cell nests its value in divs and often carries siblings that are chrome
 * rather than data — a 職種解説 help link, an 画像あり badge. Taking the first
 * leaf div keeps the value and drops the chrome; the whole cell is only used
 * when the value is not wrapped at all.
 */
export function labelledValue(card: string, label: string): string | null {
  const index = card.indexOf(`>${label}</span>`)
  if (index === -1) return null
  const rest = card.slice(index)
  const cell = rest.match(/<td[^>]*class="data_col"[^>]*>([\s\S]*?)<\/td>/)
  if (!cell || cell[1] === undefined) return null
  const inner = cell[1]
  const leaf = inner.match(/<div[^>]*>((?:(?!<div)[\s\S])*?)<\/div>/)
  const useLeaf = leaf && leaf[1] !== undefined && stripTags(leaf[1]).length > 0
  const text = stripTags(useLeaf && leaf[1] !== undefined ? leaf[1] : inner)
  return text.length > 0 ? text : null
}

/** Job numbers are stored bare and displayed hyphenated: 5 digits + 8 digits. */
export function formatJobNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "")
  if (digits.length !== 13) return raw
  return `${digits.slice(0, 5)}-${digits.slice(5)}`
}

export function detailUrl(jobNumber: string): string {
  const bare = jobNumber.replace(/\D/g, "")
  return `${DETAIL_ENDPOINT}?screenId=GECA110010&action=dispDetailBtn&kJNo=${bare}`
}

/** The result header carries the total as e.g. "70,493件". */
export function parseTotal(html: string): number | null {
  const match = html.match(/([0-9,]{1,12})\s*件/)
  if (!match || match[1] === undefined) return null
  const value = Number(match[1].replace(/,/g, ""))
  return Number.isFinite(value) ? value : null
}

/** HelloWork answers a rejected form with an error banner and no results. */
export function formRejected(html: string): boolean {
  return html.includes("エラーがあります")
}
