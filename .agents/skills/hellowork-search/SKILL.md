---
name: hellowork-search
version: 1.0.0
description: >
  Use this skill to search live job listings in Japan through HelloWork
  Internet Service (ハローワークインターネットサービス), the public employment
  service run by the Ministry of Health, Labour and Welfare. It covers every
  employment type nationwide — 正社員, パート, アルバイト, 派遣, 新卒 — not only
  office and technical roles, so it reaches work the commercial tech-facing
  boards do not carry. Trigger phrases: find a job in Japan, Japanese job
  search, part-time work in Tokyo, ハローワーク, 求人検索, 仕事を探す,
  アルバイト, パート求人, 求人票, look up this HelloWork job number.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/hellowork-search/cli/src/cli.ts *)
---

# HelloWork Search Skill

Searches [HelloWork Internet Service](https://www.hellowork.mhlw.go.jp/), Japan's
public employment service. Every posting on it was filed with a government
employment office, so the corpus is broad and unglamorous: cleaning, security,
care work and clerical roles sit alongside engineering.

No authentication, no API key, and **zero runtime dependencies** — it runs with
just `bun`.

## ⚠️ Rate limiting is part of the contract

This CLI waits **3 seconds between requests** and exposes no flag to shorten it.

That is not politeness theatre. In the Librahack case a person in Japan was
arrested for requesting a public library system too quickly; the rate was later
judged unremarkable, but the arrest still happened. The prior art for this
portal carries the same delay with the same comment. Personal use, low volume,
own responsibility.

The site publishes no `robots.txt`, so no directive prohibits these paths.

## Commands

```bash
bun run .agents/skills/hellowork-search/cli/src/cli.ts search [options]
bun run .agents/skills/hellowork-search/cli/src/cli.ts detail <job-number|url>
```

### Search flags

| Flag | Meaning | Default |
|---|---|---|
| `-o`, `--occupation <code>` | 職業分類コード: 中分類 `055`, or 小分類 `055-01` | all |
| `-l`, `--location <place>` | prefecture: `13`, `tokyo`, or `東京` | all |
| `-q`, `--query <text>` | refine the fetched page by keyword — **client-side** | — |
| `--category <name>` | `general` / `newgrad` / `seasonal` / `migrant` / `disability` | `general` |
| `--employment <list>` | `fulltime` / `parttime` / `seishain` / `fulltime-other` / `dispatch` | all |
| `--no-qualification` | only postings stating 免許・資格不問 | off |
| `--no-experience` | only postings stating 経験不問 | off |
| `--no-education` | only postings stating 学歴不問 | off |
| `--sort <order>` | `score` (portal order) / `date` (newest first) | `score` |
| `--limit <n>` | cap results after filtering | `50` |
| `--format <fmt>` | `json` / `table` / `plain` | `json` |
| `--jobage <days>` | accepted, but **cannot be honoured** — reported in `meta.ignoredFlags` | — |

Any other flag is an error, not a no-op: an unrecognised one exits 1 with
`{"error":"…","code":"UNKNOWN_FLAG"}` and names the flags that do exist.
`--jobage` is the single exception, because `/scrape` reaches for it on every
portal and rejecting it would break the sweep. HelloWork publishes no date
filter, so the flag is accepted and echoed back:

```json
"meta": { "count": 50, "ignoredFlags": ["jobage"], … }
```

A non-empty `ignoredFlags` means **the results were not filtered**. Read it
before treating them as recent.

## Translating a request into a search

**`--occupation` is the axis, not `--query`.** HelloWork's free-word inputs
reject every form this CLI can construct, so a topic has to become a
classification code before it can be searched across the whole corpus.
[`occupation-codes.md`](occupation-codes.md) carries all 99 中分類 codes and a
plain-language lookup table; the official pages behind it also list 例示職業名
per 小分類 when a 中分類 is too broad.

So "find me café work in Tokyo I can do without qualifications" is:

```bash
… search --occupation 055 --location 東京 --employment parttime --no-qualification
```

not a keyword search. Searching two or three plausible codes beats guessing one
— each is a single request.

## Examples

```bash
# Kitchen work, Tokyo, part-time
… search -o 055 -l 東京 --employment parttime --format table

# Front-of-house, nothing required of the applicant
… search -o 056 -l tokyo --employment parttime --no-qualification --no-experience

# Narrow to a 小分類, then refine on a word
… search -o 055-01 -l 大阪 -q 居酒屋

# Software roles, permanent
… search -o 009 -l 東京 --employment seishain

# One posting in full
… detail 13010-91690661
```

The id in that last line is illustrative. Postings expire, so take the target
from `search` output — `results[].id` or `results[].url`, both of which `detail`
accepts — rather than reusing the one written here.

## Output

`--format json` follows the portal-skill contract:

```json
{
  "meta": { "count": 2, "page": 1, "ignoredFlags": [], "totalOnPortal": 39278,
            "fetchedOnPage": 50, "queryMode": "client-side" },
  "results": [
    { "id": "13010-91690661", "title": "…", "company": "…", "companyUrl": null,
      "location": "…", "date": "2026年8月21日", "deadline": null,
      "url": "https://…", "employmentType": "パート", "description": "…" }
  ]
}
```

Every key is present on every result; missing values are `null`, never omitted.
Errors go to stderr as `{"error":"…","code":"…"}` with exit code 1.

Two fields are structurally null here rather than occasionally so:

- **`deadline`** — HelloWork publishes 紹介期限日 on the 求人票, never on the
  list card. `detail` returns it; `search` cannot.
- **`companyUrl`** — the card names the 事業所 but links only to the posting.

Requests carry a 20-second timeout and retry 429 and 5xx with exponential
backoff; a 404 comes back as an empty page rather than an error.

## Two things specific to HelloWork

These are properties of this portal. They do not apply to commercial boards.

### 経験不問 in the structured fields does not mean the posting has no bar

A 求人票 states its real hiring bar in a free-text column headed
**必要な経験・知識・技能等（必須）**. That column is **not** what
`ID_hynaKiknt` and `ID_hynaMenkyoSkku` report, and the two routinely disagree.

Observed on 13010-89663561, 湯沢会計事務所:

| Source | Says |
|---|---|
| `必要な経験` field, via `detail` | 経験不問 |
| `必要な免許・資格` field, via `detail` | 資格不問 |
| 必要な経験・知識・技能等（必須）, on the 求人票 | 経理経験者もしくはクラウド会計ソフトでの会計入力業務／会計事務所勤務経験もしくは簿記２級 |

So the posting requires bookkeeping experience or 簿記2級 while reporting
経験不問 and 資格不問 through every field this CLI can read.

**Consequences.** `--no-experience` and `--no-qualification` filter on the
structured fields, so they do not exclude postings with real requirements — they
are `hynaKikntFumonCKBox` and `hynaMenkyoSkkuFumonCKBox`, which is what the
portal's own UI offers and no more. And an evaluation that trusts the parsed
`必要な経験` will clear a candidate who does not qualify.

The free-text column is not reachable from search or detail: a cold GET returns
the detail skeleton with the body empty, and `action=dispDetailBtn` on
GECA110030 returns 5 KB and nothing at all. **Open the 求人票 in a browser
before treating any posting as a match.** Treat what this CLI reports about
requirements as a lower bound, never as clearance.

### Applications go through HelloWork, not to the employer

A posting cannot be answered directly. The applicant registers as a 求職者 and
the 受理安定所 named on the posting — `ID_juriAtsh`, e.g. 飯田橋公共職業安定所 —
issues a 紹介状 before an application is accepted.

A tailored CV and cover letter are still worth having for the interview, but
there is no address to send them to at the application step. Anything in the
surrounding framework that assumes an apply-by-email flow does not apply to this
portal.

## Notes

**`--query` refines, it does not search.** HelloWork's free-word inputs reject
every form this CLI has been able to construct — both field names, three
encodings, every companion-field combination. The flag filters the page that was
fetched and reports `meta.queryMode: "client-side"` so a consumer can tell the
difference between "nothing in the corpus" and "nothing on this page". Reach for
`--occupation` first; use `--query` on top of it.

**The `--no-*` flags select postings with no bar at all.** A posting whose
requirement is soft — 資格は尚可 — is excluded alongside the hard ones, because
HelloWork only exposes 不問 as a filter value. When the question is "could I do
this anyway", leave the flags off and read 必要な免許・資格 from `detail`.
普通自動車免許 is the one exception with an あれば尚可 value of its own.

**Employment type is two levels and the lower one does not stand alone.**
`--employment seishain` sends both the parent フルタイム choice and the 正社員
subdivision. Sending only the subdivision returns zero results with no error,
which is why the flag composes them for you.

**Search cards are richer than cold detail pages.** A bare GET to a detail page
returns the skeleton with most body fields empty. `search` already carries 職種,
事業所名, 就業場所 and 仕事の内容; call `detail` for 学歴, 必要な経験 and
必要な免許・資格 — which is exactly what the Qualification Gate needs.

**There is no second page.** The portal's paging controls do not respond to a
stateless POST — `fwListNowPage=2` returns page one again, and naming the ＞次へ
button as the form action returns nothing at all. Neither says so; a sweep looks
like it worked and returns the same fifty postings each time. Each query
therefore sees **50 postings**, so narrow with `--occupation`, `--location` and
`--employment` rather than expecting to walk the corpus.

**Job-number prefixes are not locations.** The leading five digits identify the
office that accepted the posting, so a Tokyo search legitimately returns numbers
starting `01`. Read the `location` field instead.

Endpoint documentation, the verified parameter tables and the remaining open
questions are in [`url-reference.md`](url-reference.md). The classification
codes are in [`occupation-codes.md`](occupation-codes.md).
