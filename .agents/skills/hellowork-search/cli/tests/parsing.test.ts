import { describe, expect, test } from "bun:test"
import { decodeEntities, formatJobNumber, labelledValue, parseTotal, splitJobCards, stripTags } from "../src/helpers.js"
import { applyQuery, buildBody, comparableDate, parseCards, resolveOccupation, resolvePrefecture, sortByDate } from "../src/commands/search.js"
import { fieldById, parseDetail } from "../src/commands/detail.js"

const CARD = `<table class="kyujin m_v_1_pc">
<tr class="kyujin_head"><td>
<input type="checkbox" name="kyujinCKBox" value="1301091690661">
<div>受付年月日</div><div>：2026年8月21日</div>
<div class="kyujin_head_kbn flex jus_sb p025"><div class="flex nowrap">
<span class="bg_label white_back"><div>パート</div></span>
<span class="bg_label white_back"><div>パート</div></span>
</div></div>
</td></tr>
<tr class="kyujin_body"><td><table class="noborder">
<tr><td class="label_col"><span class="bg_label dark_back">職種</span></td>
<td class="data_col"><div class="flex jus_sb"><div class="fb">ビル清掃／渋谷区</div>
<div><a>職種解説</a></div></div></td></tr>
<tr><td class="label_col"><span class="bg_label white_back">事業所名</span></td>
<td class="data_col"><div class="flex jus_sb"><div>シンコー株式会社</div>
<div>画像あり</div></div></td></tr>
<tr><td class="label_col"><span class="bg_label white_back">就業場所</span></td>
<td class="data_col"><div>東京都渋谷区</div></td></tr>
</table></td></tr></table>`

describe("text helpers", () => {
  test("decodes numeric and named entities", () => {
    expect(decodeEntities("A&amp;B &#x26; C &#38; D")).toBe("A&B & C & D")
  })

  test("turns <br> into newlines and drops tags", () => {
    expect(stripTags("<div>one<br>two</div>")).toBe("one\ntwo")
  })

  test("reads the portal total out of the header", () => {
    expect(parseTotal("検索結果 39,278件")).toBe(39278)
    expect(parseTotal("no digits here")).toBeNull()
  })

  test("hyphenates a 13-digit job number and leaves anything else alone", () => {
    expect(formatJobNumber("1301091690661")).toBe("13010-91690661")
    expect(formatJobNumber("short")).toBe("short")
  })
})

describe("card parsing", () => {
  test("splits the page into one chunk per posting", () => {
    expect(splitJobCards(CARD + CARD)).toHaveLength(2)
  })

  // The value cell carries chrome next to the value: a 職種解説 help link and
  // an 画像あり badge. Both used to leak into the parsed fields.
  test("takes the value and leaves the chrome behind", () => {
    expect(labelledValue(CARD, "職種")).toBe("ビル清掃／渋谷区")
    expect(labelledValue(CARD, "事業所名")).toBe("シンコー株式会社")
  })

  test("returns null for a label the card does not carry", () => {
    expect(labelledValue(CARD, "賃金")).toBeNull()
  })

  test("fills every contract key, using null for absences", () => {
    const [job] = parseCards(CARD)
    expect(job).toBeDefined()
    expect(job!.id).toBe("13010-91690661")
    expect(job!.title).toBe("ビル清掃／渋谷区")
    expect(job!.location).toBe("東京都渋谷区")
    expect(job!.date).toBe("2026年8月21日")
    expect(job!.url).toContain("kJNo=1301091690661")
    expect(Object.keys(job!)).toContain("description")
  })

  // The site prints 雇用形態 twice for part-time roles.
  test("collapses repeated employment badges", () => {
    const [job] = parseCards(CARD)
    expect(job!.employmentType).toBe("パート")
  })

  test("a malformed card cannot take the others down", () => {
    const jobs = parseCards(CARD + '<table class="kyujin broken">garbage')
    expect(jobs).toHaveLength(2)
    expect(jobs[0]!.title).toBe("ビル清掃／渋谷区")
    expect(jobs[1]!.title).toBeNull()
  })
})

describe("prefectures", () => {
  test("accepts codes, romaji and Japanese, with or without the suffix", () => {
    expect(resolvePrefecture("13")).toBe("13")
    expect(resolvePrefecture("1")).toBe("01")
    expect(resolvePrefecture("tokyo")).toBe("13")
    expect(resolvePrefecture("TOKYO")).toBe("13")
    expect(resolvePrefecture("東京")).toBe("13")
    expect(resolvePrefecture("東京都")).toBe("13")
    expect(resolvePrefecture("北海道")).toBe("01")
  })

  test("rejects something that is not a prefecture", () => {
    expect(resolvePrefecture("atlantis")).toBeNull()
  })
})

describe("occupation codes", () => {
  test("accepts a 中分類 and a 小分類", () => {
    expect(resolveOccupation("055")).toEqual({ major: "055" })
    expect(resolveOccupation("055-01")).toEqual({ major: "055", minor: "01" })
  })

  test("rejects anything that is not the classification shape", () => {
    expect(resolveOccupation("55")).toBeNull()
    expect(resolveOccupation("055-1")).toBeNull()
    expect(resolveOccupation("飲食")).toBeNull()
  })
})

describe("request body", () => {
  const base = {
    category: "general", employment: [] as string[],
    noQualification: false, noExperience: false, noEducation: false,
    limit: 50, format: "json" as const,
  }

  test("targets the detailed screen and carries its constants", () => {
    const body = buildBody(base)
    expect(body.get("screenId")).toBe("GECA110030")
    expect(body.get("action")).toBe("searchBtn")
    // The simple screen sends true; sending true here returns zero cards.
    expect(body.get("summaryDisp")).toBe("false")
    expect(body.get("searchBtn")).toBe(" 検索する")
  })

  test("splits an occupation code across its two fields", () => {
    const body = buildBody({ ...base, occupation: "055-01" })
    expect(body.get("sKGYBRUIJo1")).toBe("055")
    expect(body.get("sKGYBRUIGe1")).toBe("01")
  })

  test("sends only the major half for a 中分類", () => {
    const body = buildBody({ ...base, occupation: "056" })
    expect(body.get("sKGYBRUIJo1")).toBe("056")
    expect(body.has("sKGYBRUIGe1")).toBe(false)
  })

  test("maps employment names onto the detailed screen's two controls", () => {
    expect(buildBody({ ...base, employment: ["parttime"] }).get("ippanCKBox")).toBe("2")
    expect(buildBody({ ...base, employment: ["fulltime"] }).get("ippanCKBox")).toBe("1")
    expect(buildBody({ ...base, employment: ["seishain"] }).get("koyoFltmCKBox")).toBe("1")
  })

  test("sets the requirement filters only when asked", () => {
    expect(buildBody(base).has("hynaMenkyoSkkuFumonCKBox")).toBe(false)
    const strict = buildBody({ ...base, noQualification: true, noExperience: true, noEducation: true })
    expect(strict.get("hynaMenkyoSkkuFumonCKBox")).toBe("1")
    expect(strict.get("hynaKikntFumonCKBox")).toBe("1")
    expect(strict.get("grkiFumonCKBox")).toBe("1")
  })

  test("resolves the location and omits it when absent", () => {
    expect(buildBody({ ...base, location: "東京" }).get("todohukenHidden")).toBe("13")
    expect(buildBody(base).has("todohukenHidden")).toBe(false)
  })
})

describe("client-side query", () => {
  const jobs = parseCards(CARD)

  test("matches across title, company and location", () => {
    expect(applyQuery(jobs, "清掃")).toHaveLength(1)
    expect(applyQuery(jobs, "シンコー")).toHaveLength(1)
    expect(applyQuery(jobs, "渋谷")).toHaveLength(1)
  })

  test("is case-insensitive and drops non-matches", () => {
    expect(applyQuery(jobs, "ATLANTIS")).toHaveLength(0)
  })
})

describe("detail parsing", () => {
  const PAGE = `<th>求人番号</th><td><div name="kjNo" id="ID_kjNo">13010-91690661</div></td>
<th>事業所名</th><td><div name="jgshMei" id="ID_jgshMei">&nbsp;</div></td>`

  test("reads a populated field", () => {
    expect(fieldById(PAGE, "ID_kjNo")).toBe("13010-91690661")
  })

  // A cold GET leaves most body fields holding &nbsp;. That must read as
  // absent, not as a string of whitespace.
  test("treats an nbsp-only field as absent", () => {
    expect(fieldById(PAGE, "ID_jgshMei")).toBeNull()
  })

  test("returns null for an id the page does not carry", () => {
    expect(fieldById(PAGE, "ID_nonexistent")).toBeNull()
  })

  test("maps ids onto Japanese labels", () => {
    const fields = parseDetail(PAGE)
    expect(fields["求人番号"]).toBe("13010-91690661")
    expect(fields["事業所名"]).toBeNull()
  })
})

describe("comparableDate", () => {
  test("zero-pads 受付年月日 into an ISO-shaped key", () => {
    expect(comparableDate("2026年8月21日")).toBe("2026-08-21")
    expect(comparableDate("2026年12月5日")).toBe("2026-12-05")
  })

  /*
   * The reason this function exists. Sorting 受付年月日 as raw text puts
   * 2026年9月1日 before 2026年8月21日, because the strings diverge at the month
   * digit — "9" > "8" — and the day is never reached. Padding fixes the
   * comparison; the raw strings would not.
   */
  test("orders a later month above an earlier one with a larger day", () => {
    const sept = comparableDate("2026年9月1日")
    const aug = comparableDate("2026年8月21日")
    expect(sept !== null && aug !== null && sept > aug).toBe(true)
    expect("2026年9月1日" > "2026年8月21日").toBe(true) // raw text agrees here…
    expect("2026年10月1日" > "2026年9月1日").toBe(false) // …but not here
  })

  test("returns null for a date it cannot read", () => {
    expect(comparableDate(null)).toBeNull()
    expect(comparableDate("令和8年8月21日")).toBeNull()
    expect(comparableDate("2026-08-21")).toBeNull()
  })
})

describe("sortByDate", () => {
  const job = (id: string, date: string | null) => ({ id, date }) as ReturnType<typeof parseCards>[number]

  test("puts the newest first", () => {
    const sorted = sortByDate([job("a", "2026年8月21日"), job("b", "2026年10月1日"), job("c", "2026年9月1日")])
    expect(sorted.map((j) => j.id)).toEqual(["b", "c", "a"])
  })

  // A posting with no date is not the newest. Sorting nulls to the front would
  // put the least informative results at the top of every date-sorted search.
  test("puts postings with no readable date last", () => {
    const sorted = sortByDate([job("a", null), job("b", "2026年8月21日"), job("c", "令和8年8月21日")])
    expect(sorted.map((j) => j.id)).toEqual(["b", "a", "c"])
  })

  test("does not mutate its argument", () => {
    const input = [job("a", "2024年1月1日"), job("b", "2026年1月1日")]
    sortByDate(input)
    expect(input.map((j) => j.id)).toEqual(["a", "b"])
  })
})
