/**
 * Decoder for the React Router turbo-stream payload baitoru serves its listing
 * data in.
 *
 * The markup is not parseable in any durable way: class names are CSS-module
 * hashes that change on every build, and the JSON-LD carries only FAQ and
 * breadcrumb data. The stream payload, by contrast, decodes to objects with
 * real field names, which is what makes a stable parser possible at all.
 *
 * Wire format: a flat array where an object is written as index-to-index pairs,
 * `{"_<keyIndex>": <valueIndex>}`. Both halves are resolved against the array.
 */

const BACKSLASH = String.fromCharCode(92)

/** Pull the `enqueue("…")` chunk contents out of the page, in order. */
export function extractChunks(html: string): string[] {
  const TAG = 'enqueue("'
  const chunks: string[] = []
  let from = 0
  for (;;) {
    const open = html.indexOf(TAG, from)
    if (open === -1) break
    const start = open + TAG.length
    let end = start
    while (end < html.length) {
      if (html[end] === '"' && html[end - 1] !== BACKSLASH) break
      end++
    }
    chunks.push(html.slice(start, end))
    from = end + 1
  }
  return chunks
}

/** Join the chunks and unescape them as one JS string literal. */
export function joinChunks(chunks: string[]): string {
  if (chunks.length === 0) return ""
  return JSON.parse('"' + chunks.join("") + '"') as string
}

/**
 * Take the first complete JSON value off the front of the payload. Several are
 * concatenated, and only the first carries the route data.
 */
export function firstValue(payload: string): unknown[] {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < payload.length; i++) {
    const char = payload[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === BACKSLASH) escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') { inString = true; continue }
    if (char === "[" || char === "{") depth++
    else if (char === "]" || char === "}") {
      depth--
      if (depth === 0) return JSON.parse(payload.slice(0, i + 1)) as unknown[]
    }
  }
  return []
}

const MAX_DEPTH = 60

/**
 * Resolve one value against the flat array.
 *
 * A number is an index, never a literal — including when it points at a number.
 * Missing that last part is how a decoder silently drops `minAmount: 12000`
 * while keeping `type: "時給"`, since the type points at a string and resolves
 * one level earlier. Negative indices mark absent values.
 */
export function resolve(value: unknown, flat: unknown[], depth = 0): unknown {
  if (depth > MAX_DEPTH) return null
  if (typeof value === "number") {
    if (value < 0) return null
    const target = flat[value]
    // Dereference exactly once. The array holds literals, so a number found
    // there is the value — not another index. Recursing on it walks off the
    // end of the array and yields undefined, which is how `minAmount: 12000`
    // silently becomes null while `type: "時給"` survives.
    if (target === null || typeof target !== "object") return target
    return resolve(target, flat, depth + 1)
  }
  if (Array.isArray(value)) return value.map((item) => resolve(item, flat, depth + 1))
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const rawKey of Object.keys(value as Record<string, unknown>)) {
      const keyIndex = Number(rawKey.slice(1))
      const key = Number.isFinite(keyIndex) ? resolve(flat[keyIndex], flat, depth + 1) : rawKey
      out[String(key)] = resolve((value as Record<string, unknown>)[rawKey], flat, depth + 1)
    }
    return out
  }
  return value
}
/** Page HTML to decoded route data, or null when the payload is absent. */
export function decode(html: string): Record<string, unknown> | null {
  const payload = joinChunks(extractChunks(html))
  if (payload === "") return null
  const flat = firstValue(payload)
  if (flat.length === 0) return null
  const root = resolve(flat[0], flat)
  return root !== null && typeof root === "object" ? (root as Record<string, unknown>) : null
}
