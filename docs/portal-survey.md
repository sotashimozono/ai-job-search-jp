# Japanese job-portal survey

Reconnaissance run on 2026-08-21 against the criteria in ai-job-search's
`/add-portal` Step 2: public pages only, `robots.txt` must permit the search and
detail paths, and a JSON API is preferred over HTML parsing.

Recording the rejections matters as much as the pick. Each one below cost a
round of investigation; anyone extending this repository can skip them.

## Selected

### ハローワークインターネットサービス
`https://www.hellowork.mhlw.go.jp/kensaku/GECA110010.do`

No `robots.txt` exists on the host, so no directive prohibits the search path.
Search is a Struts form POST, but it is **stateless** — a bare POST with the
screen constants returns HTTP 200 and a full result page, with no cookie jar or
CSRF token. Covers every 求人区分 and both フルタイム and パート.

Details in [`../skills/hellowork-search/url-reference.md`](../skills/hellowork-search/url-reference.md).

## Rejected

### スタンバイ — `jp.stanby.com`
`robots.txt` contains `Disallow: /search` and `Disallow: /*?*`. The second rule
excludes every query-string URL on the host, which is the entire search surface.
Rejected at the robots gate.

### GaijinPot Jobs — `jobs.gaijinpot.com`
`robots.txt` itself returns HTTP 403 through Akamai. A host that will not serve
its own robots file to a declared bot is not consenting to automated access.
Rejected.

### 求人ボックス — `xn--pckua2a7gp15o89zb.com`
`robots.txt` permits the SEO search paths, and a search page returns HTTP 200
with 570 KB of HTML — but the result cards are rendered client-side and are
absent from that HTML. The only links present point at `/rd/`, `/jb/` and
`/api/`, all three of which the same `robots.txt` disallows. There is no
compliant path to the data. Rejected.

### Wantedly — `www.wantedly.com`
The closest call, and worth writing down because it looks viable until the last
step.

`robots.txt` does not disallow `/projects`. The page is server-rendered and
embeds a complete Apollo GraphQL cache in `__NEXT_DATA__`, including the full
facet vocabulary:

- `hiringTypes`: `newgrad` 新卒 / `internship` 学生インターン / `mid_career` 中途 / `side_job` 副業 / `freelance` フリーランス / `part_time` パートタイム・契約
- `areas`: `tokyo` / `osaka` / `nagoya` / `kyoto` / `fukuoka` / `sapporo` / `tohoku` / `kanto` / `hokuriku` / `tokai` / `kinki` / `chugoku` / `kyushu`
- `occupationTypeTrees`: 11 roots, `jp__engineering` through `jp__others`
- `orders`: `popular` / `recent` / `mixed`

**But the URL query does not reach the server-side render.** Requesting
`/projects?hiringTypes[]=side_job&keywords[]=Rust` yields a cache key of
`searchedJobPostsUsingOffset({"input":{"pageNumber":1,"pageSize":10,"searchParameters":null}})`
— the query string is received and discarded, and the unfiltered default list is
returned. Only `page=N` takes effect. Filtering happens client-side after
hydration.

That leaves the internal GraphQL gateway as the only route to a filtered
result, which is a different proposition from reading a public page: it is
undocumented, unversioned, and outside the spirit of the robots gate even where
no rule names it. Rejected for now. The facet vocabulary above is recorded so
the decision can be revisited deliberately rather than re-derived.

## Second round, 2026-08-22

Looking for portals that carry remote and side contract work, which HelloWork
barely does.

### Selected: japan-dev.com

`robots.txt` disallows two specific blog assets and nothing else — the whole job
surface is permitted. The listing page is Algolia InstantSearch **rendered
server-side** (`ais-InstantSearch--ssr`), so the cards are in the HTML rather
than fetched after hydration. Each `li.job-item` carries title, company, a link
of the form `/jobs/<company>/<slug>`, and tag elements holding salary band,
remote status and location:

```
Sr. Software Engineer (AI Product) | amptalk・Effective sales tools
Apply from Abroad | ¥6M ~ ¥10M | Partial Remote | Tokyo
```

English-language developer roles at companies in Japan. Small corpus compared
with HelloWork, but it is the complement: remote-friendly, technical, and it
states salary, which Japanese postings usually do not.

Pre-filtered category paths exist and are worth using instead of query
parameters: `/partial-remote-jobs-in-japan/`, `/full-stack-jobs-in-japan/`,
`/japan-jobs-relocation/`.

### Rejected on terms: crowdworks.jp

The most technically attractive target surveyed, and the second one rejected for
the same reason as Indeed.

**What works.** `robots.txt` permits `/public/` and carves out
`Allow: /api/v3/public/` from an otherwise blanket `Disallow: /api/`. No API is
needed anyway: `/public/jobs` embeds the entire result set in an attribute —
`<div id="vue-container" data="{...HTML-escaped JSON...}">` — carrying 50
postings per page, each as `{job_offer, payment, entry, client}` with
`job_offer.{id,title,description_digest,category_id,genre,skills}` and
`payment.fixed_price_payment.{min_budget,max_budget}`.

Server-side filtering works on three axes, verified by result count against a
347,452-posting corpus:

| Request | Hits |
|---|---|
| `/public/jobs` | 347,452 |
| `?category_id=37` | 21,409 |
| `/public/jobs/category/37` | 21,409 |
| `/public/jobs/group/development` | 8,176 |
| `?page=2` | works — offset 50, different results |

`?keyword=` is accepted and ignored, the same trap as Wantedly and japan-dev.

The full vocabulary is in the sitemap at
`sitemaps.crowdworks.jp/sitemaps/public_job_category/job_category1.xml.gz`:
**19 groups** — `ai_bpo`, `ai_machine_learning`, `business`, `design`,
`development`, `ec`, `hardware_development`, `idea`, `living`, `multimedia`,
`parttime_system_operations`, `software_development`, `sounds`, `task`,
`translation_and_interpretation`, `video_contents`, `web_products`,
`writing_beginner` — and **301 numeric categories**.

**Why it is rejected anyway.** The guidelines prohibit クローリングやスクレイピング
and, separately, using published information 本来の利用用途とは異なる形で流用. The
permissive `robots.txt` does not override that, exactly as it does not at
Indeed. Drawing the line at Indeed and not here would be inconsistent.

Everything above is recorded so the decision can be revisited if CrowdWorks ever
publishes terms that permit this, or an official API appears — the
reconnaissance would not need repeating.

### Rejected on terms: offers.jp

The site that looked most like an invitation, and still a no.

**Why it looked open.** `robots.txt` reads `Allow: /` and then, unusually,
`Allow: /llms.txt` and `Allow: /llms-full.txt`. The `llms.txt` is 10 KB of
machine-readable site map naming the job surface directly — 求人・案件検索
(11,000+ postings), 新着求人, 求人検索, 企業検索. Facets are extensive and
path-based: `/jobs/skills/<id>` (277 linked from one page), `/jobs/prefectures/<id>`,
`/jobs/engineer/…`, `/jobs/reward/…`. `/jobs/skills/216` returns
`<title>JavaScriptの転職・求人情報</title>` and 20 detail links, so the facets
filter. Right corpus, too: engineer 副業 and 業務委託.

**Why it is still a no.** Article 20, prohibited conduct, item 16:

> （16）**スクレイピング、クローリングその他ロボット、プログラム等のデータ収集、
> 抽出ツールを本サービス上で用いる行為**

Publishing `llms.txt` and prohibiting scraping are not in conflict once you read
what each is for. `llms.txt` exists so answer engines can *describe the service*
accurately. It is not a licence to harvest the listings. The same terms
elsewhere reserve the crawling right in the other direction — users consent to
Offers crawling their SNS and blogs to build profile data.

So the `llms.txt` signal was real but narrower than it looked. Worth writing
down: a site can invite AI to read *about* it while forbidding AI to read *from*
it, and robots.txt will not distinguish the two.

### Three for three

Indeed, CrowdWorks and Offers were the three cleanest technical targets in this
survey — structured JSON on the page, working server-side facets, corpora
between 11 thousand and 350 thousand postings. All three prohibit automated
collection in their terms while permitting it in `robots.txt`.

That pattern is the finding. **`robots.txt` is not consent on Japanese job
boards**; it is configured for search-engine indexing and says nothing about
what the terms allow. Check the terms before writing a parser, not after — each
of these cost a full round of reconnaissance that ended in the bin.

What survives are the two already built: a government portal with no terms
restricting this, and a small independent board whose robots file disallows
almost nothing.

### Inconclusive, so not built: lancers.jp and youtrust.jp

**lancers.jp.** `robots.txt` disallows three narrow paths and permits the search
surface. The terms at `/help/terms` contain **no occurrence** of スクレイピング,
クローリング, クローラ, ロボット or 自動化されたシステム across 45,661
characters of body text — but the enumerated prohibitions live in 第31条, and
that article's body was not present in the fetched page, only cross-references
to it from articles 8 and 40.

Absence of the word is not permission. Lancers is CrowdWorks' direct competitor
with the same business model, and CrowdWorks prohibits this explicitly. Building
on an unread clause would be assuming the answer we happen to want. Read 第31条
before revisiting.

**youtrust.jp.** `robots.txt` carries only a `Sitemap:` line — no `Disallow`
anywhere, and no `User-agent: *` block at all. `/terms` is a 404 and the real
terms URL was not found. Same position: unchecked, not cleared.

### Not probed this round

lancers.jp, offers.jp and youtrust.jp all returned a `robots.txt`. youtrust.jp's
contains only a `Sitemap:` line and no `Disallow` at all. offers.jp and
lancers.jp use per-bot rules and their `User-agent: *` blocks were not read.
Any of the three may be viable.

## Third round, 2026-08-22 — the big commercial boards

### Rejected on terms, not robots: Indeed Japan

The interesting case. `robots.txt` reads `User-agent: * / Allow: /` and goes out
of its way to permit pagination, listing `Allow: /*&start=0&` through
`&start=90&`. The page fetches fine with a declared bot UA — 1.4 MB — and the
job data is cleanly structured: `window.mosaic.providerData["mosaic-provider-jobcards"]`
is a 207 KB JSON blob holding 15 results with named fields.

Technically it is the easiest target surveyed. **The terms of service forbid it
in as many words:**

> Indeed の書面による明示的な許可なしに、自動化されたシステム（ボット、スクレーパー、
> スパイダー、**AIまたはエージェント型AI**）を使用して、本サイトにアクセスすること、
> データマイニングを行うこと…（Indeed は、**robots.txt ファイルに記載されている方法に
> 限り**、本サイトのクローリングを条件付きで許可します。）

The permissive `robots.txt` and the restrictive terms are not in tension: the
terms grant crawling *only* by the means robots.txt describes, which is search
indexing. "エージェント型AI" is named explicitly, so this exact use is the one
being excluded. Violations are met with account suspension on the same domain a
job seeker actually uses.

Rejected. This is the `/add-portal` Step 2.4 case where terms override a
permissive robots file.

### Rejected: タウンワーク — `townwork.net`

Re-examined on 2026-08-22 after the バイトル lesson, since the first pass had
written it off as client-rendered on the strength of a 5.4 KB response. The
lesson did not apply here; the reason for rejection is different and firmer.

`robots.txt` disallows only tracking-parameter URLs, so the paths are permitted.
But **every request without a session is redirected to a logout route.** The
`__NEXT_DATA__` on both `/tokyo/` and `/` reports:

```
page  = /session/destroy
query = {"type":"webSSO"}
```

The response is 5.4 KB of SSO plumbing with no links and no listings. Guessed
listing paths (`/joSearch/`, `/tokyo/jc_0011/`, `/kanto/tokyo/`) all return 404
with `page=/_error`, and `sitemap.xml` is a 404, so there is no way to discover
the real ones from outside.

So this is not a rendering problem to be solved by finding the data layer — the
site never serves a listing to a sessionless client at all. Rejected at the
door.

### Reopened, then rejected: マイナビバイト — `baito.mynavi.jp`

The first rejection cited `robots.txt` disallowing `?pageNo=`, `?sortType=` and
`?jobid=`. **That reasoning was wrong** — it never checked whether a skill would
need those parameters, and it would not: listings are path-based, as at バイトル.
So the portal was reopened. It was then rejected on evidence.

**What works.** `/tokyo/kd-219/` and `/tokyo/city-34/` return 650–710 KB of
server-rendered listing. `window.__NUXT__` is a minified IIFE rather than a JSON
blob; it evaluates cleanly and yields `state.search.searchSolrList.jobList` —
30 postings with 37 fields including `wage`, `paymentType`, `shift`,
`workingTimePerDay`, `period`, and `shopList[].accessList` carrying nearest
station and walking time. The finest-grained data in this survey.

**Why it is rejected anyway.**

*在宅 cannot be filtered.* `masterKodawariList` publishes the こだわり dictionary,
108 entries, and 在宅ワーク・内職 is `id=19`. Nothing accepts it. Path forms
`kod-19`, `ko-19`, `kdw-19` and query forms `?kodawari=19`, `?kodawariIdList=19`
all return **the same 30 job IDs** as the unfiltered listing. For a repository
built around remote piecework, a portal that cannot express 在宅 is close to
useless — バイトル filters the same idea down to 6,205 postings with `mrt53`.

*Invalid codes fail silently.* Comparing job IDs rather than counts:

| Path | First IDs |
|---|---|
| `/tokyo/kd-219/` | `F0196530134…` — filtered |
| `/tokyo/city-34/` | `F0195316650…` — filtered |
| `/tokyo/kd-235/` | `F0196601472…` — default listing |
| `/tokyo/zzz-1/` | `F0196601472…` — default listing |

`kd-235` behaves identically to a nonsense segment. Some occupation codes work
and some fall through, with HTTP 200 either way.

*The vocabulary is not discoverable.* `masterOccupationList` is empty in the
payload — lazy-loaded — and the occupation links carry no usable labels. Codes
would have to be found by probing, against a portal that cannot report a bad
code. That combination guarantees the failure mode this survey keeps hitting:
believing a query is filtered when it is not.

**On the sandbox question.** Evaluating a remote page's JavaScript was the open
risk here, and the answer was sound — `node:vm` with an empty context, no
globals, a timeout, and no added dependency, which brings it down to about the
risk of parsing JSON. That decision stands for any future portal that ships a
Nuxt IIFE. It simply is not worth spending on this one.

### Selected on a second look: バイトル — `www.baitoru.com`

First judged marginal and shelved, then built. Worth recording why the first
judgement was wrong.

**The first pass looked at the markup.** Class names are CSS-module hashes
(`_item_figpy_36`), and the two `application/ld+json` blocks carry `FAQPage` and
`BreadcrumbList` with no `JobPosting`. On that evidence there was no durable
anchor and the portal was shelved.

**The second pass looked at the data layer.** The page is React Router, and the
listing arrives in `window.__reactRouterContext.streamController.enqueue("…")`
as a turbo-stream payload — a flat array with objects encoded as index-to-index
pairs. It decodes to **objects with real field names**: `title`, `storeName`,
`salary[{type,minAmount,maxAmount}]`, `workPlace`, `workTime`, `jobTypes`,
`isOutsourcing`. Field names are exactly the stable anchor the markup lacked.

The lesson generalises: **"no JSON-LD and hashed class names" is a statement
about the markup, not about the page.** A framework data layer can sit behind
it. Check for one before writing a portal off.

Filters are path segments — `/kanto/jlist/tokyo/dataentry/mrt53/` is 在宅 data
entry, 6,205 postings for Tokyo. `?kw=` is accepted and ignored, the fifth
portal in this survey to do that.

Two fields make it complementary to HelloWork rather than redundant: the wage is
present and numeric, and `isOutsourcing` marks 業務委託 postings directly.
HelloWork gives up neither.

### Where アルバイト coverage stands

Three of the four large part-time boards are out, and the fourth is fragile.
This matters less than it looks: `hellowork-search` returns 39,278 パート
postings for Tokyo alone via `ippanCKBox=2`, and that corpus is public,
stable and explicitly permitted. Part-time coverage is adequate without them.

## Fourth round, 2026-08-22 — remote-specialist platforms

Looking for the one thing none of the general boards carry: work priced per job.

### Selected: ママワークス — `mamaworks.jp`

The best fit found for this repository's purpose.

`robots.txt` disallows `/jobs?` and `/jobs/*?` — the parameter form of search —
and leaves the path listings alone. That distinction matters and is easy to
misread: `/jobs` is permitted, `/jobs?` is not. The terms at `/terms`, 4,752
characters, contain **no** clause on scraping, crawling, robots or automated
collection. First portal in this survey where the terms did not close the door.

The listing carries schema.org microdata — `title`, `name`,
`hiringOrganization`, `jobLocation`, `address`, `occupationalCategory`,
`datePosted`, `validThrough`, 50 of each — and BEM class names rather than build
hashes. The cleanest anchor surveyed.

Categories are paths: `data-entry`, `office-admin`, `editing`, `creative`,
`engineering`, `sales-marketing`, `on-site`, `other`. Verified by comparing the
first job id, not the count: `/jobs` → 38474, `/jobs/data-entry` → 26265,
`/jobs/office-admin` → 34508.

And the reason it matters:

```
【出社で説明会→完全在宅】情報収集･整理～不動産調査スタッフへの手配業務
株式会社レベスト | 案件単価 165円～385円（税込） | 業務委託
```

**案件単価** — a per-job rate. Every other portal here is hourly, and an hourly
contract does not reward finishing early.

One trap worth recording: `p-recruit-index__result-box` wraps both the card and
a keyword strip below it, with a byte-identical class attribute. Splitting on
the class turns 50 postings into 100 chunks. The strip has no link to the
posting; that is the discriminator.

### Rejected on terms: ジモティー — `jmty.jp`

`robots.txt` is `User-agent: * / Allow: /` — the most permissive in the survey.
The terms at `/about/terms` are not:

> ユーザーは投稿等を**クロール等で自動的に収集、解析する行為**を行ってはならない

Fourth portal to permit in robots and prohibit in terms.

### Not resolved: クラウディア, ワークシフト

`craudia.com` disallows only `/upload/`, and `workshift-sol.com` has an empty
`Disallow:` — both effectively open. Neither one's terms of service could be
located: the obvious paths 404, and the pages that were found (`/project_guideline`,
`/information/50`) are not the terms. `craudia.com/work_list` also showed no
framework data layer and no `/work_detail/` links in a form worth parsing.

Left unbuilt rather than built on an unread clause, the same call as lancers.jp.

## Not investigated

Indeed Japan, doda, マイナビ, リクナビ, Green, Offers, YOUTRUST, Findy — all
commercial boards with active bot protection and terms that prohibit automated
access. None were probed.
