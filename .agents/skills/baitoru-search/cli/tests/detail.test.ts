import { describe, expect, test } from "bun:test"
import {
  findJobPosting, parseLocation, parseSalary, plainText, resolveTarget, toDetail,
} from "../src/commands/detail.js"

const ld = (obj: unknown): string => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`

const POSTING = {
  "@type": "JobPosting",
  title: "交通誘導警備【上野駅】",
  description: "<p>仕事内容<br><strong>工事現場での交通誘導</strong></p>",
  datePosted: "2026-08-17",
  validThrough: "2026-09-07",
  employmentType: "PART_TIME",
  baseSalary: {
    "@type": "MonetaryAmount",
    currency: "JPY",
    value: { "@type": "QuantitativeValue", minValue: 14000, maxValue: 15500, unitText: "DAY" },
  },
  hiringOrganization: { "@type": "Organization", name: "サンエス警備保障株式会社", sameAs: "https://example.co.jp/" },
  jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressRegion: "東京都", addressLocality: "台東区" } },
}

describe("resolveTarget", () => {
  // /job/<id>/ is a 404 on this site; the listing's own cardUrl says /jobdetail/.
  test("builds a /jobdetail/ path, never /job/", () => {
    expect(resolveTarget("163085993")).toBe("https://www.baitoru.com/jobdetail/163085993")
    expect(resolveTarget("/jobdetail/163085993")).toBe("https://www.baitoru.com/jobdetail/163085993")
    expect(resolveTarget("163085993")).not.toContain("/job/1")
  })

  test("passes a full URL through", () => {
    expect(resolveTarget("https://www.baitoru.com/jobdetail/163085993"))
      .toBe("https://www.baitoru.com/jobdetail/163085993")
  })
})

describe("findJobPosting", () => {
  // The page carries BreadcrumbList and FAQPage alongside the posting.
  const page = ld({ "@type": "BreadcrumbList" }) + ld(POSTING) + ld({ "@type": "FAQPage" })

  test("picks the JobPosting out of the three blocks", () => {
    expect(findJobPosting(page)?.["title"]).toBe("交通誘導警備【上野駅】")
  })

  test("skips a block that does not parse", () => {
    expect(findJobPosting(`<script type="application/ld+json">{nope</script>${page}`)?.["title"])
      .toBe("交通誘導警備【上野駅】")
  })

  test("returns null when there is no JobPosting", () => {
    expect(findJobPosting(ld({ "@type": "FAQPage" }))).toBeNull()
  })
})

describe("parseSalary", () => {
  // unitText is what separates 日給 15,500 from 時給 15,500. It is never
  // inferred from the size of the number.
  test("keeps the unit", () => {
    expect(parseSalary(POSTING)).toEqual({ type: "DAY", minAmount: 14000, maxAmount: 15500 })
  })

  test("returns null when no salary is stated", () => {
    expect(parseSalary({})).toBeNull()
  })

  test("survives a baseSalary with no value object", () => {
    expect(parseSalary({ baseSalary: { "@type": "MonetaryAmount" } })).toBeNull()
  })
})

describe("parseLocation", () => {
  test("joins region and locality", () => {
    expect(parseLocation(POSTING)).toBe("東京都 台東区")
  })

  test("returns null when there is no address", () => {
    expect(parseLocation({})).toBeNull()
  })

  test("uses whichever part is present", () => {
    expect(parseLocation({ jobLocation: { address: { addressRegion: "大阪府" } } })).toBe("大阪府")
  })
})

describe("plainText", () => {
  test("turns block tags into line breaks and drops the rest", () => {
    expect(plainText("<p>a<br>b</p>")).toBe("a\nb")
  })

  test("decodes entities", () => {
    expect(plainText("R&amp;D &#x30C6; &#12473;")).toBe("R&D テ ス")
  })

  test("collapses runs of blank lines", () => {
    expect(plainText("a<br><br><br><br>b")).toBe("a\n\nb")
  })
})

describe("toDetail", () => {
  const url = "https://www.baitoru.com/jobdetail/163085993"

  test("maps onto the JobCard vocabulary", () => {
    const d = toDetail(POSTING, url)
    expect(d.id).toBe("163085993")
    // date/deadline, not datePosted/validThrough: /scrape reads the former and
    // seen_jobs.json expires entries on it.
    expect(d.date).toBe("2026-08-17")
    expect(d.deadline).toBe("2026-09-07")
    expect(d.company).toBe("サンエス警備保障株式会社")
  })

  // These four are exactly what the listing cannot supply, which is why this
  // command matters more on this portal than on the others.
  test("supplies the fields the listing has to report as null", () => {
    const d = toDetail(POSTING, url)
    expect(d.date).not.toBeNull()
    expect(d.deadline).not.toBeNull()
    expect(d.description).not.toBeNull()
    expect(d.companyUrl).toBe("https://example.co.jp/")
  })

  test("companyUrl is the employer's own site, not a バイトル page", () => {
    expect(toDetail(POSTING, url).companyUrl).not.toContain("baitoru.com")
  })

  test("a posting with nothing in it yields nulls, not throws", () => {
    const d = toDetail({}, url)
    expect(d.title).toBeNull()
    expect(d.salary).toBeNull()
    expect(d.description).toBeNull()
    expect(d.url).toBe(url)
  })
})
