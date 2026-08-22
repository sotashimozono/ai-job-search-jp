// Shared plumbing for the coconala CLI. Zero runtime dependencies.

export const BASE = "https://coconala.com"
export const USER_AGENT = "Mozilla/5.0 (compatible; coconala-cli/1.0)"

// The listing is a heavy SSR page (~880 KB). One request every two seconds.
export const REQUEST_INTERVAL_MS = 2000
/** A stalled connection would otherwise hang the CLI forever. */
export const REQUEST_TIMEOUT_MS = 20_000

/**
 * One 単発の仕事 — a buyer's open request — in the framework's JobCard names.
 *
 * `pay` is the buyer's stated 予算. Unlike every other portal here the amount
 * comes from the person paying rather than from an employer's range, and it is
 * frequently the literal string 見積り希望 ("quote me"), which is a real answer
 * and not a missing value.
 *
 * `deadline` is the 募集期限. `date` is always null: a card shows how long is
 * left, never when the request was posted.
 */
export interface JobResult {
  id: string | null
  title: string | null
  company: string | null
  companyUrl: string | null
  location: string | null
  pay: string | null
  category: string | null
  proposals: number | null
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
      if (attempt === MAX_RETRIES) writeError(`network failure contacting coconala: ${String(cause)}`, "NETWORK_ERROR")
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
  return writeError(`coconala returned HTTP ${lastStatus}`, "HTTP_ERROR")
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
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/[\s　]+/g, " ").trim()
}

/**
 * Split the listing into one chunk per request.
 *
 * `c-searchItemWrapper` opens each card and appears once per posting — unlike
 * ママワークス, where the same class also wraps a keyword strip below the card.
 * The link is still required, so a chunk that carries no /requests/<id> is
 * dropped rather than parsed into a result with a null url.
 *
 * The class names here are readable BEM despite the Vue `data-v-*` attributes
 * beside them, which makes them a durable anchor rather than a build hash.
 */
export function splitJobCards(html: string): string[] {
  return html
    .split(/<[a-z]+[^>]*class="[^"]*c-searchItemWrapper/)
    .slice(1)
    .filter((chunk) => /href="(?:https:\/\/coconala\.com)?\/requests\/\d+"/.test(chunk))
}

/**
 * Text of the first element carrying `className`, to its own closing tag.
 *
 * Two things this has to get right, both of which a fixed-width window gets
 * wrong. The class is one of several on the element — `c-itemTileLine
 * c-itemTileLine_emphasis` — so matching `class="name"` whole misses it. And
 * the value is wrapped in further tags (the title inside an <a>, the budget
 * inside two nested <span>s), so reading a fixed number of characters cuts
 * through the middle of the *next* element and leaves half a tag in the text —
 * which is how a job title came back with `<button type="button" class="c-item`
 * stuck to the end of it.
 *
 * So: find the class as a whole word, then walk forward counting tag depth and
 * stop at the closing tag that matches the opening one.
 */
export function classValue(chunk: string, className: string, limit = 4000): string | null {
  for (const open of chunk.matchAll(/<([a-z]+)\b[^>]*\sclass="([^"]*)"[^>]*>/gi)) {
    if (open.index === undefined) continue
    if (!(open[2] ?? "").split(/\s+/).includes(className)) continue
    const text = textOfElement(chunk, open.index + open[0].length, limit)
    if (text !== null) return text
  }
  return null
}

/** End of a comment, which may contain `>` before its real terminator. */
function skipComment(chunk: string, lt: number, gt: number): number {
  const close = chunk.indexOf("-->", lt)
  return close === -1 ? gt + 1 : close + 3
}

/** Walk forward from `start`, counting tag depth, to the matching close. */
function textOfElement(chunk: string, start: number, limit: number): string | null {
  let depth = 0
  let out = ""
  let i = start
  const end = Math.min(chunk.length, start + limit)
  while (i < end) {
    const lt = chunk.indexOf("<", i)
    if (lt === -1 || lt >= end) { out += chunk.slice(i, end); break }
    out += chunk.slice(i, lt)
    const gt = chunk.indexOf(">", lt)
    if (gt === -1) break
    const tag = chunk.slice(lt, gt + 1)
    if (tag.startsWith("<!")) {
      // A comment or a doctype opens nothing. Vue's SSR emits <!----> as a
      // placeholder all over this markup, and counting those as open tags left
      // the depth permanently above zero — so the 募集期限 row ran on through
      // the applicant list and everything after it.
      i = tag.startsWith("<!--") ? skipComment(chunk, lt, gt) : gt + 1
      continue
    }
    if (tag.startsWith("</")) {
      if (depth === 0) break
      depth--
      // A closing block tag is a boundary between two pieces of text. Without
      // this the request body's paragraphs run together into one word.
      if (/^<\/(p|div|li|tr|h[1-6])\b/i.test(tag)) out += " "
    } else if (tag.endsWith("/>") || /^<(br|img|input|hr|meta|source)\b/i.test(tag)) {
      // A void element opens no level and stands between the text on either
      // side of it. The detail page marks its line breaks with <br> — the
      // content carries a nl2br class — so dropping them without a separator
      // silently joins sentence to sentence.
      out += " "
    } else {
      depth++
    }
    i = gt + 1
  }
  const text = decodeEntities(out).replace(/[\s　]+/g, " ").trim()
  return text.length > 0 ? text : null
}
