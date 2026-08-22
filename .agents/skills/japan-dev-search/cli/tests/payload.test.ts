import { describe, expect, test } from "bun:test"
import { extractPayload, jobsBySlug, slugFromUrl } from "../src/payload.js"

/** Wrap a flat array in the script tag the page carries it in. */
const page = (flat: unknown): string =>
  `<html><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(flat)}</script></html>`

/*
 * Index map for the fixture below.
 *   0 job node    1 "acme-engineer"    2 published_at    3 created_at
 *   4 "We build things"                5 company node    6 "acme"
 *   7 salary — a number whose VALUE would also be a valid index
 */
const FLAT = [
  { slug: 1, published_at: 2, created_at: 3, intro: 4, company: 5, salary_min: 7 },
  "acme-engineer",
  "2026-07-27T16:35:56.000Z",
  "2026-07-27T08:24:37.000Z",
  "We build things",
  { slug: 6 },
  "acme",
  6_000_000,
]

describe("extractPayload", () => {
  test("reads the array out of the script tag", () => {
    expect(extractPayload(page([1, 2, 3]))).toEqual([1, 2, 3])
  })

  test("returns [] when the page has no payload", () => {
    expect(extractPayload("<html></html>")).toEqual([])
  })

  // Losing the dates is survivable; throwing in the middle of a search is not.
  test("returns [] when the payload does not parse", () => {
    const broken = `<script type="application/json" id="__NUXT_DATA__">[1,</script>`
    expect(extractPayload(broken)).toEqual([])
  })

  test("returns [] when the payload is not an array", () => {
    expect(extractPayload(page({ a: 1 }))).toEqual([])
  })
})

describe("jobsBySlug", () => {
  test("resolves each index to its value", () => {
    const job = jobsBySlug(page(FLAT)).get("acme-engineer")
    expect(job?.publishedAt).toBe("2026-07-27T16:35:56.000Z")
    expect(job?.createdAt).toBe("2026-07-27T08:24:37.000Z")
    expect(job?.description).toBe("We build things")
  })

  test("follows the company node one further hop", () => {
    expect(jobsBySlug(page(FLAT)).get("acme-engineer")?.companySlug).toBe("acme")
  })

  /*
   * The rule this module exists to get right. published_at is index 2, and
   * flat[2] is the number 3 — a plain value, not a reference. Dereferencing a
   * second time would read flat[3], returning the unrelated 1. Nothing may be
   * resolved twice.
   */
  test("dereferences exactly once, so a numeric value is never re-read as an index", () => {
    const flat = [{ slug: 1, published_at: 2 }, "n", 3, 1]
    expect(jobsBySlug(page(flat)).get("n")?.publishedAt).toBeNull()
  })

  test("skips nodes whose slug is not a string", () => {
    const flat = [{ slug: 1, published_at: 2 }, { nested: 0 }, "2026-01-01"]
    expect(jobsBySlug(page(flat)).size).toBe(0)
  })

  test("skips nodes with no published_at", () => {
    expect(jobsBySlug(page([{ slug: 1 }, "orphan"])).size).toBe(0)
  })

  test("missing optional fields come back as null, not undefined", () => {
    const job = jobsBySlug(page([{ slug: 1, published_at: 2 }, "bare", "2026-01-01"])).get("bare")
    expect(job?.createdAt).toBeNull()
    expect(job?.description).toBeNull()
    expect(job?.companySlug).toBeNull()
  })
})

describe("slugFromUrl", () => {
  test("takes the last path segment", () => {
    expect(slugFromUrl("/jobs/amptalk/amptalk-sr-engineer-lg2ani")).toBe("amptalk-sr-engineer-lg2ani")
    expect(slugFromUrl("https://japan-dev.com/jobs/acme/acme-dev")).toBe("acme-dev")
  })

  test("ignores a query string and a trailing slash", () => {
    expect(slugFromUrl("/jobs/acme/acme-dev/?utm=x")).toBe("acme-dev")
  })

  test("returns null for a null url", () => {
    expect(slugFromUrl(null)).toBeNull()
  })
})
