/**
 * Reader for the Nuxt payload in <script id="__NUXT_DATA__">.
 *
 * The markup carries no dates at all — no datetime attribute, no 掲載, no
 * datePosted — so `date` has to come from here. The payload is devalue's flat
 * form: one array where an object's values are *indices* into that same array.
 *
 *   flat[12]  = {"slug": 139, "published_at": 145}
 *   flat[139] = "amptalk-sr-software-engineer"
 *   flat[145] = "2026-07-27T16:35:56.000Z"
 *
 * Dereference EXACTLY ONCE. Resolving the result again treats a numeric payload
 * — a salary, a timestamp, an id — as another index, and it either lands on an
 * unrelated entry or falls off the end. That is the bug this repository already
 * shipped once in the バイトル turbo-stream reader after documenting it.
 */

/** A node whose values are indices into the flat array. */
type Node = Record<string, number>

export interface PayloadJob {
  slug: string
  /** ISO 8601. */
  publishedAt: string | null
  /** ISO 8601. */
  createdAt: string | null
  description: string | null
  companySlug: string | null
}

const isNode = (v: unknown): v is Node =>
  v !== null && typeof v === "object" && !Array.isArray(v)

/** Pull the payload array out of the page. Returns [] when it is absent. */
export function extractPayload(html: string): unknown[] {
  const match = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (match?.[1] === undefined) return []
  try {
    const parsed: unknown = JSON.parse(match[1])
    return Array.isArray(parsed) ? parsed : []
  } catch {
    // A payload that does not parse costs the dates, not the search.
    return []
  }
}

/** One hop: read `key` off `node` and return what the index points at. */
function deref(flat: unknown[], node: Node, key: string): unknown {
  const index = node[key]
  if (typeof index !== "number") return undefined
  return flat[index]
}

const asString = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null

/**
 * Index the payload's job nodes by slug.
 *
 * A node counts as a job when its slug dereferences to a string; other nodes
 * reuse the same key names but point at objects.
 */
export function jobsBySlug(html: string): Map<string, PayloadJob> {
  const flat = extractPayload(html)
  const out = new Map<string, PayloadJob>()
  for (const node of flat) {
    if (!isNode(node)) continue
    const slug = asString(deref(flat, node, "slug"))
    if (slug === null || node["published_at"] === undefined) continue

    const company = deref(flat, node, "company")
    out.set(slug, {
      slug,
      publishedAt: asString(deref(flat, node, "published_at")),
      createdAt: asString(deref(flat, node, "created_at")),
      // intro and details are the job's own copy; company_description is the
      // employer's and would misrepresent the posting.
      description: asString(deref(flat, node, "intro")) ?? asString(deref(flat, node, "details")),
      companySlug: isNode(company) ? asString(deref(flat, company, "slug")) : null,
    })
  }
  return out
}

/** The slug in a posting path, e.g. /jobs/amptalk/amptalk-sr-engineer-lg2ani. */
export function slugFromUrl(url: string | null): string | null {
  if (url === null) return null
  const parts = url.split("?")[0]?.replace(/\/+$/, "").split("/") ?? []
  return parts[parts.length - 1] ?? null
}
