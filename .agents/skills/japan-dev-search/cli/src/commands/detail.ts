import { BASE, getPage, stripTags, writeError } from "../helpers.js"

/** Accepts a full URL or a `/jobs/<company>/<slug>` path. */
export function resolveTarget(target: string): string {
  if (/^https?:\/\//.test(target)) return target
  if (target.startsWith("/jobs/")) return BASE + target
  return writeError(
    `"${target}" is not a japan-dev posting; expected a full URL or a /jobs/<company>/<slug> path`,
    "BAD_TARGET",
  )
}

export async function detail(target: string, format: "json" | "table" | "plain"): Promise<void> {
  const url = resolveTarget(target)
  const html = await getPage(url)
  if (html === "") writeError(`no posting found at ${url}`, "NOT_FOUND")

  const title = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)
  // The posting body is the page's main article; fall back to the whole page
  // rather than failing, so a layout change degrades instead of breaking.
  const body = html.match(/<article[\s\S]*?>([\s\S]*?)<\/article>/) ?? html.match(/<main[\s\S]*?>([\s\S]*?)<\/main>/)
  const text = stripTags(body && body[1] !== undefined ? body[1] : html)

  if (format === "json") {
    process.stdout.write(JSON.stringify({
      url,
      title: title && title[1] !== undefined ? stripTags(title[1]) : null,
      body: text.length > 0 ? text : null,
    }, null, 2) + "\n")
    return
  }
  process.stdout.write(`${title && title[1] !== undefined ? stripTags(title[1]) : "-"}\n${url}\n\n${text}\n`)
}
