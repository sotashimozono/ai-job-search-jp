# Japanese job-portal survey

Reconnaissance run on 2026-08-21 against the criteria in ai-job-search's
`/add-portal` Step 2: public pages only, `robots.txt` must permit the search and
detail paths, and a JSON API is preferred over HTML parsing.

Recording the rejections matters as much as the pick. Each one below cost a
round of investigation; anyone extending this repository can skip them.

This is the log, kept in the order the work happened. For the summary — what
each supported portal can do, and a one-line reason per rejection — read
[`portals.md`](portals.md) instead.

## Selected

### ハローワークインターネットサービス
`https://www.hellowork.mhlw.go.jp/kensaku/GECA110010.do`

No `robots.txt` exists on the host, so no directive prohibits the search path.
Search is a Struts form POST, but it is **stateless** — a bare POST with the
screen constants returns HTTP 200 and a full result page, with no cookie jar or
CSRF token. Covers every 求人区分 and both フルタイム and パート.

Details in [`../.agents/skills/hellowork-search/url-reference.md`](../.agents/skills/hellowork-search/url-reference.md).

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

### Rejected on terms: Wantedly — `www.wantedly.com`

The closest call in the first round, carried here on a technical argument, and
settled later by reading the terms that were never read.

**What works.** `robots.txt` does not disallow `/projects` or `/companies`, and
names a sitemap index at `www.wantedly.com/sitemaps/sitemap.xml.gz` — a 301 to
S3, 33 gzipped sitemaps, every `lastmod` regenerated daily. The page is
server-rendered and embeds a complete Apollo GraphQL cache in `__NEXT_DATA__`,
as plain JSON inside `<script type="application/json">` rather than an escaped
attribute, including the full facet vocabulary:

- `hiringTypes`: `newgrad` 新卒 / `internship` 学生インターン / `mid_career` 中途 / `side_job` 副業 / `freelance` フリーランス / `part_time` パートタイム・契約
- `areas`: `tokyo` / `osaka` / `nagoya` / `kyoto` / `fukuoka` / `sapporo` / `tohoku` / `kanto` / `hokuriku` / `tokai` / `kinki` / `chugoku` / `kyushu`
- `occupationTypeTrees`: 11 roots, `jp__engineering` through `jp__others`
- `orders`: `popular` / `recent` / `mixed`

**What does not, re-verified 2026-08-23 by comparing returned ids and not cache
keys alone.** The URL query does not reach the server-side render.

| Request | `searchedJobPostsUsingOffset` input | JobPost ids |
|---|---|---|
| `/projects` | `pageNumber:1, pageSize:10, searchParameters:null` | 336353, 1671536, 1148343, 2527772, … |
| `?hiringTypes[]=side_job` | byte-identical | **identical, all 21** |
| `?page=2` | `pageNumber:2` | differs; 2390659 and 2477050 appear |

The id comparison matters: a matching cache key alone would not rule out a
filter applied after the key was written. It was not. `pageSize` also stays at
10 under `per_page`, `pageSize`, `first` and `limit` alike, so the public
surface yields an unfiltered ten-at-a-time firehose and nothing else. Filtering
happens client-side after hydration, which leaves the internal GraphQL gateway
as the only route to a filtered result.

**Why it is rejected.** 利用規約 1.8 禁止事項 第10項 prohibits, without prior
consent, 自動化されたシステム（ボット、スクレイパー、スパイダー、AI またはエージェント型
AI 等を含みます） performing クロール、スクレイピング、データマイニング等 — and then
carves out ただし、当社の robots.txt ファイルに定める範囲においてのみ、サイトのクロールを
条件付きで許可します.

That carve-out inverts the Indeed and CrowdWorks pattern, where a permissive
`robots.txt` is overridden by restrictive terms. Here the terms delegate *to*
`robots.txt`. They delegate for クロール only: スクレイピング and データマイニング
stay behind prior consent, and a portal skill does both, fetching pages and
extracting structured records from them.

第9項 settles the remainder. It prohibits 本サービスもしくはそのコンテンツの全部または
一部を、機械学習モデルまたは人工知能（AI）モデルの学習に使用する行為、もしくは本サービス
またはその一部のコンテンツを、機械学習モデルまたは AI モデルに取り込む行為. `/scrape`
hands posting text to an assistant to evaluate, which is that act. 第10項 names
エージェント型 AI in its own list of prohibited systems; this repository is the
thing the clause describes.

Recorded in full so the next reader stops at the terms rather than arriving at
the GraphQL gateway a second time. Revisit if Wantedly publishes a public API,
or widens the carve-out past クロール.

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

---

## Fifth round, 2026-08-22 — freelance and per-unit platforms

Eight platforms, one selected. The question driving this round was narrower than
the earlier ones: which platforms price work **per unit** rather than by the
hour, since that is the only shape where finishing faster is worth anything.

Freelance boards are per-unit by construction, which made this the obvious place
to look. It also turned out to be the most restricted category surveyed.

### Selected: ココナラ — `coconala.com/requests`

The 単発の仕事 listing: one-off jobs a buyer has posted with a budget **they set
themselves**. Every other portal in this repository reports what an employer is
offering; here the amount is attached to a specific piece of work by the person
who wants it done.

`robots.txt` permits the public listing and the category paths, and blocks
exactly the acting surface — `/login`, `/mypage`, `/register?`,
`/services/add`. The terms carry no clause on scraping, crawling or automated
collection across `terms_user`, `terms_provider` and `guide_rule`, roughly
580,000 characters between them. The only automation clause found anywhere is
one forbidding devices that **automatically respond** to a seller's service,
which is about buyers botting sellers, not about reading listings.

Both filters were verified by comparing result sets, since counts prove nothing
when every page returns 40 cards:

| Check | Result |
|---|---|
| `/requests/categories/220` vs `/requests` | 1 shared id out of 40 |
| `/requests/categories/11` vs `/requests` | 0 shared ids out of 40 |
| `/requests?page=2` vs page 1 | 0 shared ids out of 40 |
| `/requests/categories/427` card categories | 40/40 report 資料・企画書作成 |

`?page=` working makes coconala the only portal in this repository that can
page. `/requests/2` is a 404; the parameter is the form that exists, and robots
does not disallow it.

Built as `coconala-search`. Notes on the markup, including the three traps that
were shipped wrong before being fixed, are in the skill's `url-reference.md`.

### Rejected on terms: SOKUDAN — `sokudan.work`

`robots.txt` disallows one path (`/users/auth/`) and nothing else — among the
most permissive files in this whole survey. The terms are the opposite:

> 本人の同意を得ることなく又は詐欺的な手段（いわゆるフィッシング、**スクレイピング、クローリング**及びこれに類する手段を含みます。）により他の会員の会員登録情報又は**本サービスに関する情報**を取得する行為

Scraping and crawling are named as 詐欺的な手段, and the object — 本サービスに関する情報 —
is broad enough to reach a job listing. That is a prohibition.

### Rejected on terms: ランサーズ — `www.lancers.jp`

First read as a grey area, then read again properly. Art. 31(1)(15):

> 本サイト又は本サイトの一部（コンテンツ・**情報**・機能・システム・プログラム等）を使用・転用・転売・**複製**・送信・翻訳・翻案などして、**いかなる手法であるかにかかわらず**、商業・営業目的の活動、営利を目的とした利用及びその準備を目的とした利用をすること、**その他本サイトの二次利用や複製行為**。**但し、ランサーズディレクションパートナーによりパートナーの利用は、この限りではありません。**

Two things settle it. The final limb — その他本サイトの二次利用や複製行為 — carries
no purpose qualifier, so it stands alone and a CLI that reproduces listing
content locally is squarely inside it. And the proviso carves out a *named
licensed class*; an exception written for one group implies everyone else is
covered. Not vague, just unfavourable.

`robots.txt` restricts three paths and says nothing about login or proposals.
Another case where robots is the more permissive document.

### Rejected: Workship — `goworkship.com`

`robots.txt` disallows `/social-auth/` alone, and the terms at `/guide` contain
no scraping, crawling, robot or automated-access clause — materially weaker than
either of the two above. Art. 8 does forbid 本サービスのネットワークまたはシステム等に
過度な負荷をかける行為 and 本サービスの他の利用者の情報の収集, the second of which
would need care.

None of that mattered: `/job` and `/jobs` both redirect to a login page. There is
no public listing surface to read.

### Rejected on terms: ITプロパートナーズ — `itpropartners.com`

Public listings — `/job` returns a real page with about 27,500 characters of
listing text — and `robots.txt` blocks only the parameter forms `/hr*?*` and
`/job*?*`, leaving the path form open. The terms at `/rule` contain no scraping
or automated-access clause anywhere in their 5,682 characters.

Rejected on art. 6 instead, which bites in a different place from every other
portal here:

> ２：ユーザー又はその関係者は、本サービスと**同種又は類似のサービスの提供**又はその準備行為をしてはなりません。
> ３：ユーザー又はその関係者は、本サービスを通じて得た情報を、**本サービスを利用する以外の目的で使用**してはならず、第三者に提供してはなりません。

Reading listings to apply through ITプロパートナーズ is 本サービスを利用する.
Publishing a portal-search skill for it in a public distribution is closer to
6-2's 同種又は類似のサービスの提供 — and this repository is exactly a public
distribution. The clause constrains shipping the tool, not using the site.

Worth noting for anyone re-checking: the 利用規約 link is in the footer of
`/job`, not of the homepage. A first pass over the homepage concluded there were
no user terms at all, which was wrong.

### Not resolved: 複業クラウド — `talent.aw-anotherworks.com`

A single-page app. It returns the same 18,510-byte shell for every path
including ones that do not exist, so `/terms`, `/rule` and `/terms_of_service`
all "succeed" with no terms in them. The homepage HTML carries no links at all.
Unreachable without executing JavaScript; not built, because the terms could not
be read.

### Not probed: the agent-type platforms

レバテックフリーランス, Midworks, クラウドテック. These are エージェント型 — a human
consultant brokers between you and the client, and the public listings are 参考
案件 rather than something you apply to directly. A search skill adds little when
the next step is a phone call with an agent. Revisit only if one of them opens a
self-serve application path.

### What this round established

**An official API is not permission.** Two cases, both outside Japan but both
load-bearing for how to read this category:

- **Freelancer.com** ships an official SDK — `freelancer/freelancer-sdk-python`
  — whose `place_project_bid()` posts to `/api/projects/0.1/bids/`. Its terms
  §33: *"You agree that you will not use any robot, spider, scraper or other
  automated means to access the Website via any means, **including for the
  avoidance of doubt access to our API**, for any purpose without our express
  written permission."* The API exists and using it programmatically still
  requires written permission.
- **Upwork's** public API covers search, profile data and messaging, and
  deliberately omits proposal submission. Their stated reason is that an open
  apply endpoint invites mass-application bots.

**No platform permits automated applying.** Every one that permits reading blocks
its own acting surface. This is not an accident of configuration; it is the same
line drawn independently by every operator. So the tooling here stops at the
point of submission, on purpose — the pipeline can find, filter, rank and draft,
and a human registers and sends.

---

## Sixth round, 2026-08-22 — teaching and tutoring platforms

The criterion changed for this round. Earlier rounds looked for work that was automatable and priced per unit. This one surveyed the platforms carrying teaching and tutoring, which the earlier rounds had not covered.

Nothing new was built. The round is recorded because reaching the conclusion that no new skill was warranted took the same investigation that building one would have.

### Already covered: バイトル `tutor`

The occupation slug existed and was simply missing from this skill's vocabulary.

| Path | Result |
|---|---|
| `/kanto/jlist/tokyo/tutor/` | 1,492 — individual tuition, 時給1,450〜4,050, one online listing at 1,430〜6,930 |
| `/kanto/jlist/tokyo/education/` | 14,495 — polluted with childcare, gyms, reception desks, cleaning |

`tutor` was added to `OCCUPATIONS`; `education` was not, because the extra volume is noise. `teacher`, `instructor`, `juku` and `cram` all 404.

`tutor` carries the widest wage range of any segment checked on this portal.

### Rejected on terms: タイムチケット and ストアカ

Both carry the same clause, and it reaches further than any other in this survey:

> ロボットその他のデータマイニング、データ収集ツールを用いると**手動によるとを問わず**、当社の事前の書面による承諾を得ることなく、本サービス上のコンテンツ又はデータを収集し又は複製する行為

It extends the prohibition to **manual** collection, which no other portal here does. タイムチケット adds a second limb — 本サービス利用以外の目的で、他の会員の情報その他の本サービスに掲載された情報を取得する一切の行為 — and its robots.txt independently disallows `/*?page=`, so the pagination block and the clause agree with each other.

### No clause found, but not built anyway

カフェトーク (tutor terms, 14,603 characters), MENTA and マナリンク carry no collection or automated-access clause. None was built, for a reason that has nothing to do with their terms.

**These are 出品型 or 登録制, and neither has a listing to search.** On a 出品型 platform you publish a course and wait; a search returns other people's listings, which is useful once for pricing and does not justify a CLI anyone has to maintain. On a 登録制 platform the assignments arrive after you register, and the list is behind login.

MENTA's robots disallows most of its search-parameter forms, which points the same way.

### The highest rate found is behind a registration form

t-news (`tnews.jp` — note there is no hyphen; `t-news.jp` fails TLS verification) and 東大家庭教師友の会 are both run by トモノカイ. Neither robots file restricts anything of consequence.

Neither is scrapable, because the listings are gated on registration. They are recorded here for the rates the operator publishes: roughly 1,800/hour across its educational listings, and about 2,500/hour for 東大家庭教師友の会.

### What this round established

**Registration-based platforms invert the acquisition problem.** Every earlier round ended at the same wall: reading can be automated, applying cannot, so acquisition costs fixed human time per engagement and does not scale. A 登録制 platform charges that cost **once** — you register, and matching happens on attributes you already hold.

Where that route exists, a search skill adds nothing, and the right answer to "which tool should I build" is "none". This round is the case where the survey's own method returned that answer.
