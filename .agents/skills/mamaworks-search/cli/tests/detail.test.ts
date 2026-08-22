import { describe, expect, test } from "bun:test"
import { extractSections, findJobPosting, parseSalary, resolveTarget } from "../src/commands/detail.js"

const ld = (obj: unknown): string => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`

describe("resolveTarget", () => {
  test("accepts an id, a path and a full URL", () => {
    expect(resolveTarget("37902")).toBe("https://mamaworks.jp/job/37902")
    expect(resolveTarget("/job/37902")).toBe("https://mamaworks.jp/job/37902")
    expect(resolveTarget("https://mamaworks.jp/job/37902")).toBe("https://mamaworks.jp/job/37902")
  })
})

describe("findJobPosting", () => {
  const page = ld({ "@type": "BreadcrumbList", itemListElement: [] }) + ld({ "@type": "JobPosting", title: "データ入力" })

  test("picks the JobPosting out of several blocks", () => {
    expect(findJobPosting(page)?.["title"]).toBe("データ入力")
  })

  test("skips a block that does not parse", () => {
    expect(findJobPosting(`<script type="application/ld+json">{not json</script>${page}`)?.["title"]).toBe("データ入力")
  })

  test("returns null when there is no JobPosting", () => {
    expect(findJobPosting(ld({ "@type": "FAQPage" }))).toBeNull()
  })
})

describe("parseSalary", () => {
  // unitText is the reason this command exists: the listing labels a monthly
  // figure 案件単価, which reads as a per-job rate and is not one.
  test("keeps the unit", () => {
    const posting = {
      baseSalary: {
        "@type": "MonetaryAmount",
        currency: "JPY",
        value: { unitText: "MONTH", minValue: 9900, maxValue: 19800 },
      },
    }
    expect(parseSalary(posting)).toEqual({ currency: "JPY", unitText: "MONTH", minValue: 9900, maxValue: 19800 })
  })

  test("returns null when no salary is stated", () => {
    expect(parseSalary({})).toBeNull()
  })
})

describe("extractSections", () => {
  const row = (label: string, value: string): string =>
    `<tr><th class="c-tbl__th">${label}</th><td class="c-tbl__td">${value}</td></tr>`

  // 応募する（新規会員登録） sits in the page header, above the table. The
  // heading-slicing version it replaced cut the posting away at that string.
  const PAGE = `<a>応募する（新規会員登録）</a><table>
${row("仕事内容", "スプレッドシートへの入力<br>画像のチェック")}
${row("報酬", "案件単価 9,900円〜19,800円<br>画像編集＋進捗入力：660円／件")}
${row("必須スキル", "・日本語でマニュアルを理解できる方")}
${row("歓迎スキル", "・Excelの基本操作")}
</table>
<h2>この企業の他の求人</h2><h3>関連求人情報</h3><ul><li>北海道</li><li>青森県</li></ul>`

  test("reads every row of the posting table", () => {
    const s = extractSections(PAGE)
    expect(Object.keys(s)).toEqual(["仕事内容", "報酬", "必須スキル", "歓迎スキル"])
    expect(s["報酬"]).toContain("660円／件")
  })

  // 必須スキル and 歓迎スキル decide whether the job is worth applying for and
  // are not in the JSON-LD at all.
  test("keeps the requirement rows separate from 報酬", () => {
    const s = extractSections(PAGE)
    expect(s["必須スキル"]).toBe("・日本語でマニュアルを理解できる方")
    expect(s["報酬"]).not.toContain("必須スキル")
  })

  test("a header occurrence of page furniture does not truncate the body", () => {
    expect(extractSections(PAGE)["仕事内容"]).toContain("画像のチェック")
  })

  test("does not reach into the related-jobs list below the table", () => {
    const values = Object.values(extractSections(PAGE)).join("")
    expect(values).not.toContain("北海道")
    expect(values).not.toContain("関連求人情報")
  })

  test("a later table cannot overwrite the posting's own value", () => {
    const s = extractSections(PAGE + `<table>${row("報酬", "別の求人の報酬")}</table>`)
    expect(s["報酬"]).toContain("9,900円")
  })

  test("returns nothing when there is no table", () => {
    expect(extractSections("<p>仕事内容 hello</p>")).toEqual({})
  })

  test("skips a row with an empty value", () => {
    expect(extractSections(`<table>${row("備考", "")}${row("報酬", "時給 1,200円")}</table>`)).toEqual({
      報酬: "時給 1,200円",
    })
  })
})
