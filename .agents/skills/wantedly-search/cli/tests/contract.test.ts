import { describe, expect, test } from "bun:test"
import {
  applyFilters,
  collapseReposts,
  extractEngagement,
  markReposts,
  pageUrl,
  parseArgs,
  render,
  toJob,
  PAGE_SIZE,
  type Job,
  type WantedlyRecord,
} from "../src/cli.js"

const j = (over: Partial<Job>): Job => ({
  source: "wantedly",
  id: 1,
  title: "t",
  url: "https://www.wantedly.com/projects/1",
  company: "Persona Inc.",
  companyUrl: "https://example.invalid/",
  headcount: 30,
  location: "東京都港区",
  publishedAt: "2026-08-01",
  engagement: [],
  lookingFor: "Webエンジニア",
  excerpt: "",
  pageView: 100,
  candidateCount: 3,
  repostCount: 1,
  ...over,
})

describe("extractEngagement", () => {
  test("reads the engagement labels the API cannot filter on", () => {
    expect(extractEngagement("業務委託可のポジションです")).toContain("業務委託")
    expect(extractEngagement("副業からでも歓迎")).toContain("副業")
    expect(extractEngagement("時給1500円〜")).toContain("時給")
  })

  test("週N日 is pulled out as its own label", () => {
    expect(extractEngagement("週2日から勤務可能")).toContain("週2日")
    expect(extractEngagement("週 3 日 稼働")).toContain("週3日")
  })

  test("学生インターン suppresses the generic インターン label", () => {
    // "student" is the part that decides whether applying is worth it, so a
    // posting tagged both ways reads as if two different things were found.
    const got = extractEngagement("学生インターン募集中")
    expect(got).toContain("学生インターン")
    expect(got).not.toContain("インターン")
  })

  test("a plain インターン posting still gets the generic label", () => {
    expect(extractEngagement("エンジニアのインターン募集！")).toContain("インターン")
  })

  test("リモート matches the forms postings actually use", () => {
    expect(extractEngagement("フルリモート")).toContain("リモート")
    expect(extractEngagement("リモート可")).toContain("リモート")
    expect(extractEngagement("リモートワーク中心")).toContain("リモート")
  })

  test("no engagement wording yields an empty list, not a guess", () => {
    expect(extractEngagement("正社員としてご活躍いただきます")).toEqual([])
  })
})

describe("toJob", () => {
  const rec: WantedlyRecord = {
    id: 2544463,
    title: "  LLM/Agentを実案件で作る、学生AIエンジニア長期インターン  ",
    published_at: "2026-08-19T12:15:33.522+09:00",
    location: "東京都港区麻布台1丁目8-10",
    description: "週2日から。業務委託も相談可。",
    looking_for: "Webエンジニア",
    page_view: 1200,
    candidate_count: 8,
    company: { name: "Persona Inc.", url: "https://example.invalid/", payroll_number: 30 },
  }

  test("maps a record onto the portal contract", () => {
    const out = toJob(rec)
    expect(out.source).toBe("wantedly")
    expect(out.id).toBe(2544463)
    expect(out.title).toBe("LLM/Agentを実案件で作る、学生AIエンジニア長期インターン")
    expect(out.url).toBe("https://www.wantedly.com/projects/2544463")
    expect(out.publishedAt).toBe("2026-08-19")
    expect(out.headcount).toBe(30)
    expect(out.company).toBe("Persona Inc.")
  })

  test("engagement is read from title, looking_for AND description together", () => {
    const out = toJob(rec)
    expect(out.engagement).toContain("学生インターン")
    expect(out.engagement).toContain("週2日")
    expect(out.engagement).toContain("業務委託")
  })

  test("a null location does not throw — the API really returns one", () => {
    // A first pass at this portal crashed on exactly this record shape.
    const out = toJob({ ...rec, location: null })
    expect(out.location).toBeNull()
  })

  test("a missing company block yields nulls rather than throwing", () => {
    const out = toJob({ id: 7, title: "x", published_at: "2026-01-02T00:00:00+09:00" })
    expect(out.company).toBeNull()
    expect(out.companyUrl).toBeNull()
    expect(out.headcount).toBeNull()
    expect(out.location).toBeNull()
    expect(out.excerpt).toBe("")
  })

  test("headcount 0 is kept as 0, not coerced to null", () => {
    const out = toJob({ ...rec, company: { name: "P", url: null, payroll_number: 0 } })
    expect(out.headcount).toBe(0)
  })
})

describe("markReposts", () => {
  test("counts identical titles — a role posted three times is unfilled", () => {
    // Observed in the live corpus: one company had the same student-intern
    // posting live three times over.
    const out = markReposts([
      j({ id: 1, title: "同じ求人" }),
      j({ id: 2, title: "同じ求人" }),
      j({ id: 3, title: "同じ求人" }),
      j({ id: 4, title: "別の求人" }),
    ])
    expect(out.filter((x) => x.title === "同じ求人").every((x) => x.repostCount === 3)).toBe(true)
    expect(out.find((x) => x.title === "別の求人")!.repostCount).toBe(1)
  })
})

describe("applyFilters", () => {
  const rows = [
    j({ id: 1, title: "業務委託の求人", engagement: ["業務委託"], publishedAt: "2026-08-01" }),
    j({
      id: 2,
      title: "学生インターン",
      engagement: ["学生インターン", "週2日"],
      publishedAt: "2026-08-10",
    }),
    j({ id: 3, title: "正社員のみ", engagement: [], publishedAt: "2026-08-20" }),
    j({
      id: 4,
      title: "大企業",
      engagement: ["業務委託"],
      headcount: 5000,
      publishedAt: "2026-08-05",
    }),
    j({
      id: 5,
      title: "従業員数非公開",
      engagement: ["副業"],
      headcount: null,
      publishedAt: "2026-08-06",
    }),
  ]

  test("--engagement is OR over the requested labels", () => {
    const out = applyFilters(rows, { engagement: ["学生インターン", "副業"], limit: 50 })
    expect(out.map((r) => r.id).sort()).toEqual([2, 5])
  })

  test("--max-headcount keeps unknown headcount — null means 'not stated'", () => {
    const out = applyFilters(rows, { maxHeadcount: 100, limit: 50 })
    expect(out.map((r) => r.id)).not.toContain(4)
    expect(out.map((r) => r.id)).toContain(5)
  })

  test("--since filters on the publication date", () => {
    const out = applyFilters(rows, { since: "2026-08-10", limit: 50 })
    expect(out.map((r) => r.id).sort()).toEqual([2, 3])
  })

  test("reposted roles sort first, then newest", () => {
    const out = applyFilters(
      markReposts([
        j({ id: 1, title: "一度きり", publishedAt: "2026-08-25" }),
        j({ id: 2, title: "三度目", publishedAt: "2026-08-01" }),
        j({ id: 3, title: "三度目", publishedAt: "2026-08-01" }),
        j({ id: 4, title: "三度目", publishedAt: "2026-08-01" }),
      ]),
      { limit: 50 },
    )
    expect(out[0]!.title).toBe("三度目")
    expect(out[out.length - 1]!.title).toBe("一度きり")
  })

  test("no filters returns everything, capped by --limit", () => {
    expect(applyFilters(rows, { limit: 2 })).toHaveLength(2)
    expect(applyFilters(rows, { limit: 50 })).toHaveLength(5)
  })
})

describe("request shape", () => {
  test("pageUrl percent-encodes a Japanese keyword and carries the page", () => {
    const u = pageUrl("量子", 3)
    expect(u).toContain("q=%E9%87%8F%E5%AD%90")
    expect(u).toContain("page=3")
  })

  test("pageUrl sends neither type nor per_page — the API ignores both", () => {
    // Measured 2026-08-26: type=internship returns the same total as no filter,
    // and per_page=50 still returns 10. Sending them would imply a filter that
    // is not applied.
    const u = pageUrl("Rust", 1)
    expect(u).not.toContain("type=")
    expect(u).not.toContain("per_page=")
  })

  test("the page size is a fixed 10", () => {
    expect(PAGE_SIZE).toBe(10)
  })
})

describe("render / parseArgs", () => {
  test("json output states the source and the count", () => {
    const parsed = JSON.parse(render([j({ id: 1 })], "json"))
    expect(parsed.source).toBe("wantedly")
    expect(parsed.count).toBe(1)
    expect(parsed.results[0].url).toBe("https://www.wantedly.com/projects/1")
  })

  test("no recruiter name reaches the output", () => {
    // The API response carries `staffings` and `leader` with real people's
    // names. Nothing here should surface them.
    const out = render([j({ id: 1 })], "json")
    expect(out).not.toContain("staffings")
    expect(out).not.toContain("leader")
  })

  test("-q and -e alias --query and --engagement", () => {
    const { positional, flags } = parseArgs(["search", "-q", "Rust", "-e", "副業,業務委託"])
    expect(positional).toEqual(["search"])
    expect(flags.get("query")).toBe("Rust")
    expect(flags.get("engagement")).toBe("副業,業務委託")
  })

  test("valueless flags become 'true'", () => {
    const { flags } = parseArgs(["search", "-q", "Rust", "--format", "table"])
    expect(flags.get("format")).toBe("table")
  })
})

describe("collapseReposts", () => {
  test("one row per repeated title, the newest, keeping the count", () => {
    // A live search returned one 17-person startup's single role eighteen
    // times. Ranking reposts first then handed it the whole first page.
    const rows = applyFilters(
      markReposts([
        j({ id: 1, title: "同じ求人", publishedAt: "2026-06-02" }),
        j({ id: 2, title: "同じ求人", publishedAt: "2026-06-21" }),
        j({ id: 3, title: "同じ求人", publishedAt: "2026-05-29" }),
        j({ id: 4, title: "別の求人", publishedAt: "2026-08-01" }),
      ]),
      { limit: 50 },
    )
    expect(rows).toHaveLength(2)
    const kept = rows.find((r) => r.title === "同じ求人")!
    expect(kept.publishedAt).toBe("2026-06-21")
    expect(kept.repostCount).toBe(3)
  })

  test("--all-reposts restores every copy", () => {
    const rows = applyFilters(
      markReposts([
        j({ id: 1, title: "同じ求人", publishedAt: "2026-06-02" }),
        j({ id: 2, title: "同じ求人", publishedAt: "2026-06-21" }),
      ]),
      { limit: 50, allReposts: true },
    )
    expect(rows).toHaveLength(2)
  })
})
