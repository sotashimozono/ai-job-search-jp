import { describe, expect, test } from "bun:test"
import {
  applyFilters,
  extractDeadline,
  extractEligibility,
  parseArgs,
  stripHtml,
  toGrant,
  type Grant,
  type WpRecord,
} from "../src/cli.js"

const g = (over: Partial<Grant>): Grant => ({
  source: "jfc",
  type: "subsidy",
  id: 1,
  title: "t",
  url: "https://example.invalid/x",
  date: "2026-01-01",
  deadline: null,
  eligibility: null,
  excerpt: "",
  ...over,
})

describe("extractDeadline", () => {
  test("reads a 西暦 date after a deadline keyword", () => {
    expect(extractDeadline("募集要項 応募期限 2026年10月31日 まで")).toBe("2026-10-31")
  })

  test("converts 令和 to Gregorian (令和1 = 2019)", () => {
    expect(extractDeadline("締切 令和8年10月31日")).toBe("2026-10-31")
    expect(extractDeadline("締切 令和1年4月1日")).toBe("2019-04-01")
  })

  test("takes the CLOSING date of a 受付期間, not the opening one", () => {
    // "…から…まで" — the first date opens the window and is not the deadline.
    expect(extractDeadline("受付期間 2026年9月1日から2026年11月30日まで")).toBe("2026-11-30")
  })

  test("reads slash and dot forms", () => {
    expect(extractDeadline("申請期限 2026/10/31")).toBe("2026-10-31")
    expect(extractDeadline("申請期限 2026.10.31")).toBe("2026-10-31")
  })

  test("ignores a date that is not near a deadline keyword", () => {
    // A founding year in the preamble must not be mistaken for a deadline.
    expect(extractDeadline("当財団は2011年4月1日に設立されました。")).toBeNull()
  })

  test("returns null rather than guessing", () => {
    expect(extractDeadline("詳細は募集要項をご覧ください。")).toBeNull()
  })
})

describe("extractEligibility", () => {
  test("captures the 応募資格 passage — the field that decides everything", () => {
    const body =
      "本事業の概要 … 応募資格 教育研究資金の交付対象は、原則として常勤の教授（特任を含む）とする。 その他 …"
    const got = extractEligibility(body)
    expect(got).not.toBeNull()
    // "常勤の教授" is exactly the phrase that disqualifies a student, and it is
    // invisible from the title. If this stops being captured the search is blind.
    expect(got).toContain("常勤の教授")
  })

  test("null when the record states no eligibility section", () => {
    expect(extractEligibility("助成金の趣旨のみが書かれた本文。")).toBeNull()
  })
})

describe("applyFilters", () => {
  const rows = [
    g({ id: 1, deadline: "2022-06-15", date: "2022-06-27", title: "expired" }),
    g({ id: 2, deadline: "2026-09-30", date: "2026-08-01", title: "open soon" }),
    g({ id: 3, deadline: "2026-12-31", date: "2026-08-02", title: "open later" }),
    g({ id: 4, deadline: null, date: "2026-08-20", title: "undated" }),
  ]

  test("drops calls whose deadline has passed", () => {
    // The archive reaches back years. Without this, sorting by "soonest
    // deadline" puts the single most stale record at the top — which is what
    // the first live run of this CLI actually did.
    const out = applyFilters(rows, { today: "2026-08-25", limit: 50 })
    expect(out.map((r) => r.id)).not.toContain(1)
  })

  test("--include-expired restores them", () => {
    const out = applyFilters(rows, { today: "2026-08-25", includeExpired: true, limit: 50 })
    expect(out.map((r) => r.id)).toContain(1)
  })

  test("keeps undated records — null means 'not extracted', not 'no deadline'", () => {
    const out = applyFilters(rows, { today: "2026-08-25", limit: 50 })
    expect(out.map((r) => r.id)).toContain(4)
  })

  test("orders by soonest deadline, undated last", () => {
    const out = applyFilters(rows, { today: "2026-08-25", limit: 50 })
    expect(out.map((r) => r.id)).toEqual([2, 3, 4])
  })

  test("--deadline-only drops the undated", () => {
    const out = applyFilters(rows, { today: "2026-08-25", deadlineOnly: true, limit: 50 })
    expect(out.map((r) => r.id)).toEqual([2, 3])
  })

  test("--query is OR over whitespace and searches the eligibility text too", () => {
    const withElig = [
      g({ id: 9, deadline: "2026-10-01", eligibility: "応募資格 大学院生も可", title: "x" }),
      g({ id: 10, deadline: "2026-10-02", eligibility: "応募資格 常勤の教授", title: "y" }),
    ]
    const out = applyFilters(withElig, { today: "2026-08-25", query: "大学院生", limit: 50 })
    expect(out.map((r) => r.id)).toEqual([9])
  })

  test("--since filters on the publication date", () => {
    const out = applyFilters(rows, { today: "2026-08-25", since: "2026-08-02", limit: 50 })
    expect(out.map((r) => r.id)).toEqual([3, 4])
  })
})

describe("toGrant", () => {
  test("maps a WordPress record onto the portal contract", () => {
    const rec: WpRecord = {
      id: 42,
      date: "2026-08-19T09:00:00",
      link: "https://www.jfc.or.jp/subsidy/example/",
      title: { rendered: "テスト<strong>助成</strong>" },
      content: { rendered: "<p>応募資格 大学院生。 締切 2026年10月31日</p>" },
    }
    const out = toGrant(rec, "subsidy")
    expect(out.source).toBe("jfc")
    expect(out.type).toBe("subsidy")
    expect(out.title).toBe("テスト助成")
    expect(out.date).toBe("2026-08-19")
    expect(out.deadline).toBe("2026-10-31")
    expect(out.eligibility).toContain("大学院生")
  })
})

describe("stripHtml / parseArgs", () => {
  test("strips tags and decodes the entities the API emits", () => {
    expect(stripHtml("<p>a&nbsp;&amp;&nbsp;b</p>")).toBe("a & b")
  })

  test("valueless flags become 'true'", () => {
    const { flags } = parseArgs(["search", "--deadline-only", "--limit", "10"])
    expect(flags.get("deadline-only")).toBe("true")
    expect(flags.get("limit")).toBe("10")
  })

  test("-q aliases --query", () => {
    const { positional, flags } = parseArgs(["search", "-q", "物理"])
    expect(positional).toEqual(["search"])
    expect(flags.get("query")).toBe("物理")
  })
})
