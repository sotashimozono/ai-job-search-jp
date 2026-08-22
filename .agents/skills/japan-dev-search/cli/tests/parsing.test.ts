import { describe, expect, test } from "bun:test"
import { decodeEntities, splitJobCards, stripTags } from "../src/helpers.js"
import { applyQuery, categoryPath, parseCards, sortByDate } from "../src/commands/search.js"
import { resolveTarget } from "../src/commands/detail.js"

const CARD = `<li class="job-item"><div class="job-item__inner">
<a href="/jobs/monstar-lab/monstarlab-ai-engineer-fv1rx2" class="job-item__title">AI-driven Development Engineer</a>
<div class="job-item__contract-type">Monstarlab・Digital consultancy</div>
<ul class="job-top-tag-list"><li class="tag job-top-tag-list__job-top-tag">Apply from Abroad</li></ul>
<div class="job__tag-desc">Tokyo / Remote</div>
<div class="job__tag-desc">5.6 ~ 11.06mil</div>
</div></li>`

const CARD_MINIMAL = `<li class="job-item">
<a href="/jobs/telexistence/lead-mechanical-sf9kr8" class="job-item__title">Lead Mechanical Engineer</a>
<div class="job-item__contract-type">Telexistence</div>
<div class="job__tag-desc">Tokyo</div>
</li>`

describe("category paths", () => {
  test("builds the regular pattern", () => {
    expect(categoryPath("rust")).toBe("/rust-jobs-in-japan")
    expect(categoryPath("remote")).toBe("/remote-jobs-in-japan")
  })

  // Two categories break the pattern; hardcoding the suffix would 404 on them.
  test("handles the two irregular categories", () => {
    expect(categoryPath("partial-remote")).toBe("/partial-remote-jobs-in-japan")
    expect(categoryPath("relocation")).toBe("/japan-jobs-relocation")
  })

  // The list is a record of what has been checked, not a gate. The URL is
  // derived from the name rather than looked up, so an unlisted category
  // composes the same way a listed one does; one that does not exist 404s and
  // search reports NOT_FOUND against the real path.
  test("accepts a category that is not in the vocabulary", () => {
    expect(categoryPath("elixir")).toBe("/elixir-jobs-in-japan")
  })

  test("still rejects something that is not a path segment", () => {
    const exit = process.exit
    process.exit = ((code: number) => { throw new Error(`exit ${code}`) }) as never
    try {
      expect(() => categoryPath("バックエンド")).toThrow("exit 1")
      expect(() => categoryPath("../admin")).toThrow("exit 1")
    } finally {
      process.exit = exit
    }
  })

  test("falls back to the unfiltered listing", () => {
    expect(categoryPath(undefined)).toBe("/jobs")
  })
})

describe("card parsing", () => {
  test("splits one chunk per posting", () => {
    expect(splitJobCards(CARD + CARD_MINIMAL)).toHaveLength(2)
  })

  test("reads title, company and url", () => {
    const [job] = parseCards(CARD)
    expect(job!.title).toBe("AI-driven Development Engineer")
    // The tagline after the interpunct is not part of the company name.
    expect(job!.company).toBe("Monstarlab")
    expect(job!.url).toBe("https://japan-dev.com/jobs/monstar-lab/monstarlab-ai-engineer-fv1rx2")
    expect(job!.id).toBe("monstarlab-ai-engineer-fv1rx2")
  })

  // Salary appears both as "¥6M ~ ¥10M" and as "5.6 ~ 11.06mil".
  test("recognises the mil salary form", () => {
    expect(parseCards(CARD)[0]!.salary).toBe("5.6 ~ 11.06mil")
  })

  test("recognises the yen salary form", () => {
    const card = CARD.replace("5.6 ~ 11.06mil", "¥6M ~ ¥10M")
    expect(parseCards(card)[0]!.salary).toBe("¥6M ~ ¥10M")
  })

  // Location and remote status share a single tag: "Tokyo / Remote".
  test("reports the shared location and remote tag in both fields", () => {
    const [job] = parseCards(CARD)
    expect(job!.location).toBe("Tokyo / Remote")
    expect(job!.remote).toBe("Tokyo / Remote")
  })

  test("leaves remote null when the posting is on-site only", () => {
    const [job] = parseCards(CARD_MINIMAL)
    expect(job!.location).toBe("Tokyo")
    expect(job!.remote).toBeNull()
    expect(job!.salary).toBeNull()
  })

  // Tags come from two different classes; taking only one loses half of them.
  test("collects both tag families", () => {
    expect(parseCards(CARD)[0]!.tags).toContain("Apply from Abroad")
    expect(parseCards(CARD)[0]!.tags).toContain("Tokyo / Remote")
  })

  test("a malformed card cannot take the others down", () => {
    const jobs = parseCards(CARD + '<li class="job-item">garbage')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]!.title).toBe("AI-driven Development Engineer")
    expect(jobs[1]!.title).toBeNull()
  })
})

describe("client-side query", () => {
  const jobs = parseCards(CARD + CARD_MINIMAL)

  test("matches across title, company, location and tags", () => {
    expect(applyQuery(jobs, "monstarlab")).toHaveLength(1)
    expect(applyQuery(jobs, "tokyo")).toHaveLength(2)
    expect(applyQuery(jobs, "abroad")).toHaveLength(1)
  })

  test("drops non-matches", () => {
    expect(applyQuery(jobs, "atlantis")).toHaveLength(0)
  })
})

describe("detail targets", () => {
  test("accepts a path and a full url", () => {
    expect(resolveTarget("/jobs/a/b")).toBe("https://japan-dev.com/jobs/a/b")
    expect(resolveTarget("https://japan-dev.com/jobs/a/b")).toBe("https://japan-dev.com/jobs/a/b")
  })
})

describe("text helpers", () => {
  test("decodes entities and strips markup", () => {
    expect(decodeEntities("Backend &amp; Cloud")).toBe("Backend & Cloud")
    expect(stripTags("<div>a<span>b</span></div>")).toBe("a b")
  })
})

describe("sortByDate", () => {
  const job = (id: string, date: string | null) => ({ id, date }) as ReturnType<typeof parseCards>[number]

  test("puts the newest first", () => {
    const sorted = sortByDate([
      job("a", "2024-10-23T08:55:52.000Z"),
      job("b", "2026-07-27T16:35:56.000Z"),
      job("c", "2026-05-19T12:30:12.000Z"),
    ])
    expect(sorted.map((j) => j.id)).toEqual(["b", "c", "a"])
  })

  test("separates two postings on the same day by their time", () => {
    const sorted = sortByDate([
      job("morning", "2026-07-27T08:24:37.000Z"),
      job("evening", "2026-07-27T16:35:56.000Z"),
    ])
    expect(sorted.map((j) => j.id)).toEqual(["evening", "morning"])
  })

  // A posting with no date is not the newest. Sorting nulls to the front would
  // put the least informative results at the top of every date-sorted search.
  test("puts postings with no date last", () => {
    const sorted = sortByDate([job("a", null), job("b", "2026-07-27T16:35:56.000Z")])
    expect(sorted.map((j) => j.id)).toEqual(["b", "a"])
  })

  test("does not mutate its argument", () => {
    const input = [job("a", "2024-01-01T00:00:00.000Z"), job("b", "2026-01-01T00:00:00.000Z")]
    sortByDate(input)
    expect(input.map((j) => j.id)).toEqual(["a", "b"])
  })
})
