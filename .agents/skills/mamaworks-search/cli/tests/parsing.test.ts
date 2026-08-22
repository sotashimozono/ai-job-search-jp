import { describe, expect, test } from "bun:test"
import { decodeEntities, splitJobCards, stripTags } from "../src/helpers.js"
import { applyQuery, bemValue, categoryPath, extractEmploymentType, extractPay, itemprop, parseCards, sortByDate } from "../src/commands/search.js"

const CARD = `<div class="p-recruit-index__result-box">
<a href="https://mamaworks.jp/job/26265">
<p class="p-recruit-index__result-job-type">業務委託</p>
<h2 class="p-recruit-index__result-ttl" itemprop="title">【完全在宅】データ入力スタッフ</h2>
<p class="p-recruit-index__result-name" itemprop="hiringOrganization" itemscope>
  <span itemprop="name">株式会社レベスト</span></p>
<span itemprop="occupationalCategory">データ入力</span>
<meta itemprop="datePosted" content="2026-08-22">
<meta itemprop="validThrough" content="2026-08-28">
<span itemprop="address">【在宅】ご自宅など自由</span>
<p>案件単価 165円～385円（税込）</p>
</a></div>`

// The keyword strip below each card shares the class byte for byte and has no
// link, which is the only thing separating the two.
const KEYWORD_STRIP = `<div class="p-recruit-index__result-box">
このお仕事に関連するキーワード 在宅ワーク・内職 ブランクOK</div>`

describe("card splitting", () => {
  test("keeps the card and drops the keyword strip", () => {
    expect(splitJobCards(CARD + KEYWORD_STRIP)).toHaveLength(1)
  })

  test("counts two postings as two, not four", () => {
    expect(splitJobCards(CARD + KEYWORD_STRIP + CARD + KEYWORD_STRIP)).toHaveLength(2)
  })
})

describe("microdata", () => {
  test("reads element text", () => {
    expect(itemprop(CARD, "title")).toBe("【完全在宅】データ入力スタッフ")
    expect(itemprop(CARD, "name")).toBe("株式会社レベスト")
  })

  // datePosted and validThrough are meta tags: the value is in content=.
  test("reads a content attribute", () => {
    expect(itemprop(CARD, "datePosted")).toBe("2026-08-22")
    expect(itemprop(CARD, "validThrough")).toBe("2026-08-28")
  })

  test("returns null for an absent property", () => {
    expect(itemprop(CARD, "salaryCurrency")).toBeNull()
  })
})

describe("free-text fields", () => {
  // 案件単価 is not in microdata; it sits in the card body.
  test("reads a per-job rate with a range", () => {
    expect(extractPay(CARD)).toBe("案件単価 165円～385円（税込）")
  })

  // A title can carry a rate too. What follows 円 has to be bounded, or the
  // match runs from 時給 to the end of the title:
  //   時給 1400円】難しいスキルは不要◎過去の保険資格でOK♪入力や…
  test("stops at the end of the amount when the rate is in the title", () => {
    const card = `<div class="p-recruit-index__result-box"><a href="/job/1">
      <h2>【在宅アルバイト/時給1400円】難しいスキルは不要◎過去の保険資格でOK♪入力や問い合わせ対応</h2>
      </a></div>`
    expect(extractPay(card)).toBe("時給 1400円")
  })

  test("keeps a range and a short parenthetical", () => {
    const card = `<div class="p-recruit-index__result-box"><a href="/job/1">
      案件単価 9,900円〜19,800円（税込） 募集要項はこちら</a></div>`
    expect(extractPay(card)).toBe("案件単価 9,900円〜19,800円（税込）")
  })

  test("returns null when no rate is stated", () => {
    expect(extractPay(`<div class="p-recruit-index__result-box"><a href="/job/1">x</a></div>`)).toBeNull()
  })

  test("recognises the employment type", () => {
    expect(extractEmploymentType(CARD)).toBe("業務委託")
  })

  test("reads a BEM-classed value", () => {
    expect(bemValue(CARD, "job-type")).toBe("業務委託")
  })
})

describe("full parse", () => {
  test("fills every contract key", () => {
    const [job] = parseCards(CARD + KEYWORD_STRIP)
    expect(job!.id).toBe("26265")
    expect(job!.title).toBe("【完全在宅】データ入力スタッフ")
    expect(job!.company).toBe("株式会社レベスト")
    expect(job!.pay).toBe("案件単価 165円～385円（税込）")
    expect(job!.employmentType).toBe("業務委託")
    expect(job!.url).toBe("https://mamaworks.jp/job/26265")
  })

  test("a malformed card cannot take the others down", () => {
    const jobs = parseCards(CARD + `<div class="p-recruit-index__result-box"><a href="/job/99">garbage`)
    expect(jobs).toHaveLength(2)
    expect(jobs[0]!.title).toBe("【完全在宅】データ入力スタッフ")
  })
})

describe("categories", () => {
  test("builds a path", () => {
    expect(categoryPath("data-entry")).toBe("/jobs/data-entry")
    expect(categoryPath(undefined)).toBe("/jobs")
  })

  // The list is a record of what has been checked, not a gate: a category the
  // portal has and this CLI has not seen still composes. One that does not
  // exist 404s and search reports NOT_FOUND against the real path.
  test("accepts a category that is not in the vocabulary", () => {
    expect(categoryPath("translation")).toBe("/jobs/translation")
  })

  test("still rejects something that is not a path segment", () => {
    const exit = process.exit
    process.exit = ((code: number) => { throw new Error(`exit ${code}`) }) as never
    try {
      expect(() => categoryPath("データ入力")).toThrow("exit 1")
      expect(() => categoryPath("../admin")).toThrow("exit 1")
    } finally {
      process.exit = exit
    }
  })
})

describe("client-side query", () => {
  const jobs = parseCards(CARD)
  test("matches across fields", () => {
    expect(applyQuery(jobs, "在宅")).toHaveLength(1)
    expect(applyQuery(jobs, "レベスト")).toHaveLength(1)
    expect(applyQuery(jobs, "atlantis")).toHaveLength(0)
  })
})

describe("text helpers", () => {
  test("decodes entities and strips markup", () => {
    expect(decodeEntities("A&amp;B")).toBe("A&B")
    expect(stripTags("<p>a<span>b</span></p>")).toBe("a b")
  })
})

describe("sortByDate", () => {
  const job = (id: string, date: string | null) => ({ id, date }) as ReturnType<typeof parseCards>[number]

  test("puts the newest first", () => {
    const sorted = sortByDate([job("a", "2024-10-15"), job("b", "2026-08-17"), job("c", "2026-06-30")])
    expect(sorted.map((j) => j.id)).toEqual(["b", "c", "a"])
  })

  // A posting with no date is not newest. Sorting nulls to the front would put
  // the least informative results at the top of every date-sorted search.
  test("puts postings with no date last", () => {
    const sorted = sortByDate([job("a", null), job("b", "2026-08-17"), job("c", null)])
    expect(sorted.map((j) => j.id)).toEqual(["b", "a", "c"])
  })

  test("does not mutate its argument", () => {
    const input = [job("a", "2024-01-01"), job("b", "2026-01-01")]
    sortByDate(input)
    expect(input.map((j) => j.id)).toEqual(["a", "b"])
  })

  test("keeps the portal's order among equal dates", () => {
    const sorted = sortByDate([job("a", "2026-08-17"), job("b", "2026-08-17"), job("c", "2026-08-17")])
    expect(sorted.map((j) => j.id)).toEqual(["a", "b", "c"])
  })
})
