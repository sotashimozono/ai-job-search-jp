import { describe, expect, test } from "bun:test"
import { classValue, decodeEntities, splitJobCards, stripTags } from "../src/helpers.js"
import {
  applyQuery, categoryPath, parseBudget, parseCards, parseDeadline, parseProposals, sortByProposals,
} from "../src/commands/search.js"
import { parseDetail, resolveTarget, rowPairs } from "../src/commands/detail.js"

/**
 * A card as coconala emits it: readable BEM class names, Vue `data-v-*`
 * attributes beside them, and the empty `<!---->` placeholders Vue's SSR
 * scatters through the markup.
 */
const CARD = `<div class="c-searchItemWrapper c-searchItemWrapper-hoverShadow" data-v-869d221a>
  <div class="c-itemInfo_category" data-v-869d221a><a href="/requests/categories/427" data-v-869d221a>
    資料・企画書作成
  </a></div> <!---->
  <div class="c-itemInfo_title" data-v-869d221a><a href="https://coconala.com/requests/5226068" rel="noopener" data-v-869d221a>
    ExcelでPMO業務ファイルの作成をお願いします
  </a></div>
  <button type="button" class="c-itemInfo_bookmarkIcon" data-v-869d221a>ブックマーク</button>
  <div class="c-itemInfoUser_name" data-v-869d221a>依頼者A</div>
  <div class="c-itemInfo_description" data-v-869d221a>理容製品を扱っている法人です。PMOファイルの作成を考えています。</div>
  <div class="d-requestBudget c-itemTileContent_budget" data-v-16313d0c><span data-v-16313d0c><span class="d-requestBudget_emphasis" data-v-16313d0c>5千</span></span>円未満</div>
  <div class="c-itemTileLine c-itemTileLine_emphasis" data-v-869d221a>20</div>
  <span class="c-itemTileLine_remainingDays">あと</span>
  <span class="c-itemTileLine_remainingDate">（8月24日まで）</span>
</div>`

describe("classValue", () => {
  test("finds a class that is one of several on the element", () => {
    // The attribute is `c-itemTileLine c-itemTileLine_emphasis`. Matching
    // class="name" whole missed it, and every proposal count came back null.
    expect(classValue(CARD, "c-itemTileLine_emphasis")).toBe("20")
  })

  test("reads through nested tags to the element's own closing tag", () => {
    expect(classValue(CARD, "c-itemInfo_title")).toBe("ExcelでPMO業務ファイルの作成をお願いします")
  })

  // A fixed-width window cut through the middle of the *next* element and left
  // half a tag in the text: a title came back with `<button type="button"` on it.
  test("stops at its own element rather than running into the next one", () => {
    const title = classValue(CARD, "c-itemInfo_title") ?? ""
    expect(title).not.toContain("button")
    expect(title).not.toContain("ブックマーク")
  })

  /*
   * Vue's SSR emits <!----> as a placeholder throughout this markup. Counting
   * those as opening tags left the depth permanently above zero, so a value ran
   * on through everything after it — the 募集期限 row swallowed the applicant
   * list. A comment opens nothing.
   */
  test("does not treat an empty Vue comment as an open tag", () => {
    expect(classValue(`<div class="x">A<!---->B</div><div class="y">C</div>`, "x")).toBe("AB")
  })

  test("skips past a comment containing a > character", () => {
    expect(classValue(`<div class="x">A<!-- a > b -->B</div><p>C</p>`, "x")).toBe("AB")
  })

  test("does not count void elements as opening a level", () => {
    expect(classValue(`<div class="x">A<br>B<img src="i.png">C</div><p>D</p>`, "x")).toBe("A B C")
  })

  test("returns null when the class is absent", () => {
    expect(classValue(CARD, "c-nonesuch")).toBeNull()
  })

  test("returns null when the element is empty", () => {
    expect(classValue(`<div class="x"></div>`, "x")).toBeNull()
  })

  test("does not match a class that merely shares a prefix", () => {
    expect(classValue(`<div class="c-itemTileLine_emphasisExtra">no</div>`, "c-itemTileLine_emphasis")).toBeNull()
  })
})

describe("splitJobCards", () => {
  test("splits on the wrapper and keeps the card", () => {
    expect(splitJobCards(CARD + CARD)).toHaveLength(2)
  })

  test("drops a chunk with no link to a request", () => {
    expect(splitJobCards(CARD + `<div class="c-searchItemWrapper">見出しだけ</div>`)).toHaveLength(1)
  })

  test("returns [] when the markup carries no cards", () => {
    expect(splitJobCards("<p>hello</p>")).toEqual([])
  })
})

describe("field parsing", () => {
  /*
   * The container, not d-requestBudget_emphasis. The emphasis span holds only
   * the number — 5千 — while the unit that follows it, 円未満, is a sibling
   * text node outside the span. Reading the child returned "5千", which is a
   * different amount.
   */
  test("budget keeps the unit that sits outside the emphasis span", () => {
    expect(parseBudget(CARD)).toBe("5千円未満")
  })

  // 見積り希望 is an answer — "quote me" — not a missing value.
  test("budget passes 見積り希望 through rather than nulling it", () => {
    const card = CARD.replace(
      /<div class="d-requestBudget[\s\S]*?<\/div>/,
      `<div class="d-requestBudget"><span class="d-requestBudget_emphasis">見積り希望</span></div>`,
    )
    expect(parseBudget(card)).toBe("見積り希望")
  })

  test("proposals is a number", () => {
    expect(parseProposals(CARD)).toBe(20)
  })

  // A request nobody has bid on is the most interesting one on the page.
  test("proposals reports 0 rather than null", () => {
    expect(parseProposals(CARD.replace(">20<", ">0<"))).toBe(0)
  })

  test("deadline drops the （…まで） wrapper", () => {
    expect(parseDeadline(CARD)).toBe("8月24日")
  })

  test("deadline is null when the card shows none", () => {
    expect(parseDeadline(CARD.replace("c-itemTileLine_remainingDate", "c-other"))).toBeNull()
  })
})

describe("parseCards", () => {
  const [job] = parseCards(CARD)

  test("maps onto the JobCard vocabulary", () => {
    expect(job?.id).toBe("5226068")
    expect(job?.url).toBe("https://coconala.com/requests/5226068")
    expect(job?.title).toBe("ExcelでPMO業務ファイルの作成をお願いします")
    expect(job?.category).toBe("資料・企画書作成")
    expect(job?.company).toBe("依頼者A")
    expect(job?.deadline).toBe("8月24日")
  })

  /*
   * A field the portal does not publish is emitted as null, never omitted, so a
   * caller can tell "no such field here" from "parsing failed". A card shows how
   * long is left, never when the request went up, and states no place because
   * every 単発の仕事 is remote.
   */
  test("carries date, location and companyUrl as null rather than dropping them", () => {
    expect(job).toHaveProperty("date", null)
    expect(job).toHaveProperty("location", null)
    expect(job).toHaveProperty("companyUrl", null)
  })
})

describe("applyQuery", () => {
  const jobs = parseCards(CARD)

  test("matches on the description, not only the title", () => {
    expect(applyQuery(jobs, "理容製品")).toHaveLength(1)
  })

  test("matches on the category", () => {
    expect(applyQuery(jobs, "企画書")).toHaveLength(1)
  })

  test("drops non-matches", () => {
    expect(applyQuery(jobs, "atlantis")).toHaveLength(0)
  })
})

describe("sortByProposals", () => {
  const job = (id: string, proposals: number | null) =>
    ({ id, proposals }) as ReturnType<typeof parseCards>[number]

  // Fewest first: the request with no bids yet is the one worth answering.
  test("puts the least contested first", () => {
    const sorted = sortByProposals([job("a", 20), job("b", 0), job("c", 5)])
    expect(sorted.map((j) => j.id)).toEqual(["b", "c", "a"])
  })

  test("puts an unknown count last", () => {
    const sorted = sortByProposals([job("a", null), job("b", 3)])
    expect(sorted.map((j) => j.id)).toEqual(["b", "a"])
  })

  test("does not mutate its argument", () => {
    const input = [job("a", 9), job("b", 1)]
    sortByProposals(input)
    expect(input.map((j) => j.id)).toEqual(["a", "b"])
  })
})

describe("categoryPath", () => {
  test("builds the path form, which is what actually filters", () => {
    expect(categoryPath("427")).toBe("/requests/categories/427")
  })

  test("falls back to the bare listing", () => {
    expect(categoryPath(undefined)).toBe("/requests")
  })
})

describe("detail", () => {
  const PAGE = `<html><head><title>ExcelでPMO業務ファイルの作成をお願いします | ココナラ</title></head><body>
    <div class="c-requestOutlineRow" data-v-28a98621>
      <div class="c-requestOutlineRow_col c-requestOutlineRow_icon"><i class="coconala-icon"></i></div>
      <div class="c-requestOutlineRow_col c-requestOutlineRow_heading"><div>予算</div></div>
      <div class="c-requestOutlineRow_col c-requestOutlineRow_content"><div class="c-requestOutlineRowContent"><span>5千</span>円未満</div></div>
    </div>
    <div class="c-requestOutlineRow" data-v-28a98621>
      <div class="c-requestOutlineRow_col c-requestOutlineRow_heading"><div>納品希望日</div></div>
      <div class="c-requestOutlineRow_col c-requestOutlineRow_content">2026年8月25日</div>
    </div>
    <div class="c-detailRow c-detailRow-headingBlock" data-v-0b2c750a>
      <div class="c-detailRowHeading c-detailRowHeading-simple"><div class="c-detailRowHeadingInner c-detailRowHeadingInner-simple">募集内容</div></div>
      <div class="c-detailRowContent is-public"><!----><div class="c-detailRowContentText nl2br">理容製品を扱っている法人です。</div></div>
    </div>
    <div class="c-applicantList">応募者一覧 株式会社SCコンサルティング</div></body></html>`
  const URL = "https://coconala.com/requests/5226068"

  test("resolveTarget accepts an id, a path and a URL", () => {
    expect(resolveTarget("5226068")).toBe(URL)
    expect(resolveTarget("/requests/5226068")).toBe(URL)
    expect(resolveTarget(URL)).toBe(URL)
  })

  test("reads the outline rows", () => {
    const d = parseDetail(PAGE, URL)
    expect(d.outline["予算"]).toBe("5千円未満")
    expect(d.outline["納品希望日"]).toBe("2026年8月25日")
  })

  test("reads the long-form sections", () => {
    expect(parseDetail(PAGE, URL).sections["募集内容"]).toBe("理容製品を扱っている法人です。")
  })

  // The section used to run on into the applicant list below the request.
  test("a section stops before the applicant list", () => {
    expect(Object.values(parseDetail(PAGE, URL).sections).join("")).not.toContain("応募者一覧")
  })

  test("strips the site name from the title", () => {
    expect(parseDetail(PAGE, URL).title).toBe("ExcelでPMO業務ファイルの作成をお願いします")
  })

  test("rowPairs returns {} when no rows are present", () => {
    expect(rowPairs("<p>hi</p>", "c-detailRow ", "c-detailRowHeadingInner", "c-detailRowContentText")).toEqual({})
  })
})

describe("text helpers", () => {
  test("decodes entities and strips markup", () => {
    expect(decodeEntities("A&amp;B")).toBe("A&B")
    expect(stripTags("<p>a<span>b</span></p>")).toBe("a b")
  })
})
