import { describe, expect, test } from "bun:test"
import { applyQuery, buildPath, extractJobs } from "../src/commands/search.js"
import { parseTotal } from "../src/helpers.js"

describe("listing paths", () => {
  test("builds prefecture, occupation and condition segments", () => {
    expect(buildPath({ prefecture: "tokyo" })).toBe("/kanto/jlist/tokyo/")
    expect(buildPath({ prefecture: "tokyo", occupation: "dataentry" })).toBe("/kanto/jlist/tokyo/dataentry/")
    // tutor is the one occupation here that is not office work, and the only
    // one that pays above a university TA for the same faculty.
    expect(buildPath({ prefecture: "tokyo", occupation: "tutor" })).toBe("/kanto/jlist/tokyo/tutor/")
  })

  /*
   * The vocabulary is a record of what has been checked, not a gate. バイトル
   * serves sales, extra, eventstaff, service and food too; gating on the list
   * meant this CLI could not reach paths the site plainly has, and finding
   * `tutor` required bypassing the tool. A segment that does not exist 404s and
   * search reports NOT_FOUND — a fact about the portal, where "unknown
   * occupation" was only ever a statement about us.
   */
  test("accepts a segment that is not in the vocabulary", () => {
    expect(buildPath({ prefecture: "tokyo", occupation: "eventstaff" })).toBe("/kanto/jlist/tokyo/eventstaff/")
    expect(buildPath({ prefecture: "tokyo", occupation: "extra" })).toBe("/kanto/jlist/tokyo/extra/")
  })

  test("still rejects something that is not a path segment", () => {
    const exit = process.exit
    process.exit = ((code: number) => { throw new Error(`exit ${code}`) }) as never
    try {
      expect(() => buildPath({ prefecture: "tokyo", occupation: "データ入力" })).toThrow("exit 1")
      expect(() => buildPath({ prefecture: "tokyo", occupation: "../admin" })).toThrow("exit 1")
    } finally {
      process.exit = exit
    }
    expect(buildPath({ prefecture: "tokyo", occupation: "dataentry", condition: "remote" }))
      .toBe("/kanto/jlist/tokyo/dataentry/mrt53/")
  })

  // The region prefix differs per prefecture and is part of the path.
  test("picks the right region prefix", () => {
    expect(buildPath({ prefecture: "osaka" })).toBe("/kansai/jlist/osaka/")
    expect(buildPath({ prefecture: "fukuoka" })).toBe("/kyushu/jlist/fukuoka/")
    expect(buildPath({ prefecture: "hokkaido" })).toBe("/hokkaido/jlist/hokkaido/")
  })

  test("accepts Japanese prefecture names with or without the suffix", () => {
    expect(buildPath({ prefecture: "東京" })).toBe("/kanto/jlist/tokyo/")
    expect(buildPath({ prefecture: "大阪府" })).toBe("/kansai/jlist/osaka/")
  })
})

describe("job extraction", () => {
  // The payload is a JS string literal inside the script tag, so every quote in
  // it is escaped. Building that with a real backslash keeps the fixture honest.
  const BS = String.fromCharCode(92)
  const q = BS + '"'
  const page = (tail: string) =>
    `<script>window.__reactRouterContext.streamController.enqueue("` +
    `[{${q}_1${q}:2},${q}loaderData${q},{${q}_3${q}:4},${q}routes/job-list/route${q},${tail}]` +
    `");</script>`

  test("returns nothing when the payload is missing", () => {
    expect(extractJobs("<html></html>")).toEqual([])
  })

  test("returns nothing when the route data is shaped differently", () => {
    expect(extractJobs(page("7"))).toEqual([])
  })

  test("survives a payload it cannot parse", () => {
    expect(extractJobs('<script>…enqueue("[1,2");</script>')).toEqual([])
  })
})

describe("client-side query", () => {
  // date, deadline, description and companyUrl are null on every バイトル search
  // result — the listing payload carries none of them. They are spelled out
  // rather than left off so this fixture really is a JobResult, which is what
  // tsc checks and what `bun test` on its own does not.
  const jobs = [
    { id: "1", title: "在宅データ入力", company: "A社", companyUrl: null, location: "東京都",
      workPlace: null, workTime: null, jobTypes: "データ入力", salary: [], isOutsourcing: true,
      date: null, deadline: null, description: null, url: null },
    { id: "2", title: "会場設営", company: "B社", companyUrl: null, location: "東京都",
      workPlace: null, workTime: null, jobTypes: "イベント", salary: [], isOutsourcing: false,
      date: null, deadline: null, description: null, url: null },
  ]

  test("matches across title and job types", () => {
    expect(applyQuery(jobs, "在宅")).toHaveLength(1)
    expect(applyQuery(jobs, "データ入力")).toHaveLength(1)
    expect(applyQuery(jobs, "東京")).toHaveLength(2)
  })

  test("drops non-matches", () => {
    expect(applyQuery(jobs, "atlantis")).toHaveLength(0)
  })
})

describe("hit total", () => {
  test("reads the printed count", () => {
    expect(parseTotal("該当 6,205件")).toBe(6205)
    expect(parseTotal("no digits")).toBeNull()
  })
})
