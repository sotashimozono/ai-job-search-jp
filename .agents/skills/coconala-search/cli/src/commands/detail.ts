import { BASE, classValue, getPage, writeError } from "../helpers.js"

export interface JobDetail {
  id: string | null
  url: string
  title: string | null
  /** 予算 / 納品希望日 / 募集期限 and whatever else the outline states. */
  outline: Record<string, string>
  /** 募集内容 and the other long-form blocks. */
  sections: Record<string, string>
}

/** Accepts a numeric id, a /requests/<id> path, or a full URL. */
export function resolveTarget(target: string): string {
  if (/^https?:\/\//.test(target)) return target
  const digits = target.replace(/\D/g, "")
  if (digits.length === 0) {
    writeError(`"${target}" is not a request id; expected a number, /requests/<id>, or a full URL`, "BAD_TARGET")
  }
  return `${BASE}/requests/${digits}`
}

/**
 * Read heading/content pairs out of repeated row blocks.
 *
 * The page carries no JSON-LD at all, so the body has to come from the markup.
 * Each row is a container div holding a heading div and a content div as
 * siblings, with the text a further level down again — so this splits on the
 * container and reads within a chunk, rather than trying to match heading and
 * content in one expression across the gap between them.
 *
 * classValue does the reading because it stops at the element's own closing
 * tag. A fixed window here produced labels like `予算 <div class="d-requestBudget`
 * and let the last section run on into the applicant list below it.
 *
 * Labels are not enumerated: they vary by request, and a fixed list would
 * silently drop whatever a given buyer chose to state.
 */
export function rowPairs(
  html: string,
  container: string,
  heading: string,
  content: string,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const chunk of html.split(new RegExp(`<div class="${container}`)).slice(1)) {
    const label = classValue(chunk, heading, 200)
    const value = classValue(chunk, content, 4000)
    // First occurrence wins, so a repeated label further down the page cannot
    // overwrite the request's own value for it.
    if (label !== null && value !== null && out[label] === undefined) out[label] = value
  }
  return out
}

export function parseDetail(html: string, url: string): JobDetail {
  const title = (html.match(/<title>([^<]*)/)?.[1] ?? "").replace(/\s*\|\s*ココナラ\s*$/, "").trim()
  return {
    id: url.match(/\/requests\/(\d+)/)?.[1] ?? null,
    url,
    title: title.length > 0 ? title : null,
    outline: rowPairs(html, "c-requestOutlineRow\"", "c-requestOutlineRow_heading", "c-requestOutlineRow_content"),
    sections: rowPairs(html, "c-detailRow ", "c-detailRowHeadingInner", "c-detailRowContentText"),
  }
}

export async function detail(target: string, format: "json" | "table" | "plain"): Promise<void> {
  const url = resolveTarget(target)
  const html = await getPage(url)
  if (html === "") writeError(`no request found at ${url}`, "NOT_FOUND")

  const result = parseDetail(html, url)
  if (Object.keys(result.outline).length === 0 && Object.keys(result.sections).length === 0) {
    writeError(
      `no outline or detail rows at ${url}; the markup may have changed (see url-reference.md)`,
      "PARSE_FAILED",
    )
  }

  if (format === "json") {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n")
    return
  }
  process.stdout.write(`${result.title ?? "-"}\n  ${url}\n\n`)
  for (const [label, value] of Object.entries(result.outline)) {
    process.stdout.write(`  ${label}: ${value}\n`)
  }
  for (const [label, value] of Object.entries(result.sections)) {
    process.stdout.write(`\n【${label}】\n${value.slice(0, 900)}\n`)
  }
}
