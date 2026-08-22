import { detailUrl, getPage, stripTags, writeError } from "../helpers.js"

/**
 * The detail page tags every value with a stable element id, so the mapping is
 * a lookup rather than a layout guess. Ids come from url-reference.md.
 */
const FIELDS: Array<[string, string]> = [
  ["ID_kjNo", "求人番号"],
  ["ID_uktkYmd", "受付年月日"],
  ["ID_shkiKigenHi", "紹介期限日"],
  ["ID_juriAtsh", "受理安定所"],
  ["ID_kjKbn", "求人区分"],
  ["ID_jgshMei", "事業所名"],
  ["ID_szci", "所在地"],
  ["ID_hp", "ホームページ"],
  ["ID_sksu", "職種"],
  ["ID_shigotoNy", "仕事の内容"],
  ["ID_koyoKeitai", "雇用形態"],
  ["ID_koyoKikan", "雇用期間"],
  ["ID_shgBsJusho", "就業場所"],
  ["ID_shgBsMyorEki", "最寄り駅"],
  ["ID_chgn", "賃金"],
  ["ID_khky", "基本給"],
  ["ID_grki", "学歴"],
  ["ID_hynaKiknt", "必要な経験"],
  ["ID_hynaMenkyoSkku", "必要な免許・資格"],
]

/** Read one `id="..."` element's text. Returns null when the id is absent. */
export function fieldById(html: string, id: string): string | null {
  const opening = html.indexOf(`id="${id}"`)
  if (opening === -1) return null
  const tagEnd = html.indexOf(">", opening)
  if (tagEnd === -1) return null
  const closing = html.indexOf("</", tagEnd)
  if (closing === -1) return null
  const text = stripTags(html.slice(tagEnd + 1, closing))
  return text.length > 0 ? text : null
}

export function parseDetail(html: string): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const [id, label] of FIELDS) out[label] = fieldById(html, id)
  return out
}

/** Accepts a bare or hyphenated job number, or a full detail URL. */
export function resolveTarget(target: string): string {
  if (/^https?:\/\//.test(target)) return target
  const digits = target.replace(/\D/g, "")
  if (digits.length !== 13) {
    writeError(
      `"${target}" is not a job number; expected 13 digits, optionally hyphenated as NNNNN-NNNNNNNN`,
      "BAD_JOB_NUMBER",
    )
  }
  return detailUrl(digits)
}

export async function detail(target: string, format: "json" | "table" | "plain"): Promise<void> {
  const url = resolveTarget(target)
  const html = await getPage(url)
  if (html === "") writeError(`no posting found for ${target}`, "NOT_FOUND")

  const fields = parseDetail(html)
  const populated = Object.values(fields).filter((value) => value !== null).length
  if (populated === 0) {
    writeError(
      `the page for ${target} carried none of the expected fields; the detail layout may have changed (see url-reference.md)`,
      "PARSE_FAILED",
    )
  }

  if (format === "json") {
    process.stdout.write(JSON.stringify({ url, fields }, null, 2) + "\n")
    return
  }
  for (const [label, value] of Object.entries(fields)) {
    if (value !== null) process.stdout.write(`${label}\t${value.replace(/\n/g, " ")}\n`)
  }
}
