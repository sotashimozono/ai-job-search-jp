# Portals

What this distribution covers, what each portal can actually do, and what was
looked at and turned down. The reasoning behind every verdict is in
[`portal-survey.md`](portal-survey.md); this page is the summary you read first.

## Supported

| Skill | Portal | Covers |
|---|---|---|
| `hellowork-search` | ハローワークインターネットサービス | The public employment service. Every employment type nationwide, including the cleaning, care and clerical work the commercial boards do not carry. |
| `baitoru-search` | バイトル | Part-time, 在宅ワーク and 内職, with a numeric wage and an explicit 業務委託 flag. |
| `mamaworks-search` | ママワークス | 在宅 work, mostly 業務委託, priced as 案件単価 rather than by the hour. |
| `coconala-search` | ココナラの単発の仕事 | One-off jobs a buyer posted with a budget they set themselves. |
| `japan-dev-search` | japan-dev.com | English-language developer roles at companies in Japan, with salary bands. |

Two country-agnostic skills ship from upstream and are left enabled:
`linkedin-search` and `freehire-search`. The four Danish portals ship
`enabled: false`, which is upstream's own default.

### What each one can do

| | hellowork | baitoru | mamaworks | coconala | japan-dev |
|---|---|---|---|---|---|
| `search` / `detail` | ✅ | ✅ | ✅ | ✅ | ✅ |
| Server-side filters | occupation, location, employment type, requirement flags | prefecture, occupation (incl. `tutor`), condition | category | category | category |
| `--query` | client-side | client-side | client-side | client-side | client-side |
| `--sort` | `date` | — | `date` | `proposals` | `date` |
| `--page` | — | — | — | ✅ | — |
| Results per call | 50 | 30 | 50 | 40 | 60 |

`--query` is client-side on **every** portal here. Not one of the five accepts a
working free-text parameter: HelloWork rejects every form the CLI can construct,
and the other four accept a keyword parameter and return the unfiltered listing.
Each reports `meta.queryMode: "client-side"` when the flag is in use, so a caller
can tell "nothing in the corpus" from "nothing on this page".

`--page` works on coconala alone. Elsewhere the parameter is either disallowed by
robots or accepted and ignored — verified per portal by comparing job ids across
pages, never by counting cards.

### What each one publishes

A field the portal does not publish is emitted as `null`, never omitted, so a
caller can tell "no such field here" from "parsing failed".

| | `date` | `deadline` | `description` | `companyUrl` | pay |
|---|---|---|---|---|---|
| hellowork | ✅ | `detail` | ✅ | — | — |
| baitoru | `detail` | `detail` | `detail` | `detail` | `salary[]` |
| mamaworks | ✅ | ✅ | ✅ | — | `pay` |
| coconala | — | ✅ | ✅ | — | `pay` |
| japan-dev | ✅ | — | `detail` | ✅ | `salary` |

Two consequences worth stating rather than discovering:

**バイトル publishes no date on a card**, or anywhere in its listing payload —
checked against the decoded objects, not the markup, because a timestamp would
be a number and a text search for 掲載 would miss it. So `/scrape` cannot filter
it by recency from a search alone, and `seen_jobs.json` cannot expire its
entries from one. Its `detail` supplies all four fields, which is why that
command matters more there than elsewhere.

**HelloWork publishes no wage on the list card.** The 求人票 has it; the search
screen does not.

### How the pay is quoted

This is the axis that decides whether automating the work pays for itself, and
no two of these portals mean the same thing by it.

| Portal | Field | Unit |
|---|---|---|
| hellowork | — | Not on the card at all |
| baitoru | `salary[]` — `{type, minAmount, maxAmount}` | 時給 / 日給 / 月給 / 完全出来高制, one band per role |
| mamaworks | `pay` — free text | 案件単価 or 時給, as written |
| coconala | `pay` — free text | 予算, **set by the buyer**, or the literal 見積り希望 |
| japan-dev | `salary` — free text | Annual band, `¥6M ~ ¥10M` |

Nothing is parsed into a number. A range, a per-item rate and an annual band all
lose their meaning that way, and the unit is never inferred from the size of the
figure.

**Do not trust a structured pay unit without reading the free text.** mamaworks
job 37902 states three different units for one posting: the card says
案件単価 9,900円〜19,800円, the JSON-LD says `unitText: "MONTH"`, and the 報酬 row
says `1シートでの納品（30データ）… 画像編集＋進捗入力：660円／件`. 30 × 660 =
19,800, so the range is per *sheet* and the rate is per item. The free text was
right every time it was checked.

### Conventions every skill keeps

- Errors go to stderr as one line of `{"error":"…","code":"…"}`, exit 1. stdout
  stays parseable or empty.
- **An unrecognised flag is an error, not a no-op.** Silently accepting
  `--jobage` returns unfiltered results that read as filtered. The one exception
  is HelloWork, which accepts it because `/scrape` reaches for it on every portal
  and reports it in `meta.ignoredFlags` instead.
- Requests are throttled — 3s for HelloWork, 2s for baitoru, mamaworks and
  coconala, 1s for japan-dev — carry a 20s timeout, retry 429 and 5xx with
  exponential backoff and jitter, and treat 404 as an empty page.
- Zero runtime dependencies. Tests touch no network.

### Checking them against the live sites

```sh
bun run tools/smoke_portals.ts            # every portal
bun run tools/smoke_portals.ts mamaworks  # one of them
```

Searches each portal, takes the first result, and hands the portal **its own
url** straight back to `detail`. Run it by hand; it stays out of CI, which is
upstream's rule for live portal tests and the reason the checked-in suites all
stub `fetch`.

It covers the one thing a fixture cannot: that a url `search` emits is a url
`detail` can open. `baitoru-search` once built its links as `/job/<id>/`, which
404s on that site, and every result carried a dead link — a fixture could not
catch it, because the fixture gets written from the same wrong assumption as the
code. It also means a documented example never has to name a posting id that
will expire.

## Rejected

Grouped by why. The full reasoning for each is in
[`portal-survey.md`](portal-survey.md).

### Terms prohibit automated access

Their robots.txt does not. In several of these the robots file is *more*
permissive than the terms — the single most repeated finding in this survey.

| Portal | The clause |
|---|---|
| Indeed Japan | Names エージェント型AI explicitly |
| クラウドワークス | Prohibits automated collection |
| Offers | Publishes `llms.txt` while art. 20-16 forbids scraping |
| ジモティー | Prohibits automated collection |
| SOKUDAN | Names スクレイピング・クローリング as prohibited means of obtaining 本サービスに関する情報 |
| ランサーズ | Art. 31(1)(15) forbids 二次利用 「いかなる手法であるかにかかわらず」, with a carve-out for its own partner programme — an exception written for a licensed class implies ordinary users are not in it |
| ITプロパートナーズ | No scraping clause, but art. 6-2 forbids providing 同種又は類似のサービス and 6-3 restricts information obtained through the service to using the service. Bites the distribution, not the reading |
| タイムチケット | Forbids collection by robot **or by hand** — 「用いると手動によるとを問わず」— without prior written consent |
| ストアカ | Same clause, same wording |
| Wantedly | 1.8(10) permits クロール alone, 「当社の robots.txt ファイルに定める範囲においてのみ」, and leaves スクレイピング・データマイニング behind prior consent — a skill does both. 1.8(9) separately forbids 「機械学習モデルまたは AI モデルに取り込む行為」, which is what `/scrape` does |

### Nothing usable to read

| Portal | Why |
|---|---|
| Workship | Listings sit behind login |
| タウンワーク | Query parameters accepted and ignored; no usable filter |
| マイナビバイト | Reopened on a second look, then rejected — see the survey |
| 求人ボックス | Aggregator; the listings belong to the sites it indexes |
| スタンバイ | Aggregator |
| GaijinPot Jobs | Volume too low to justify a skill |

### Not resolved, so not built

| Portal | Why |
|---|---|
| 複業クラウド | Single-page app; returns the same shell for every path, so the terms are unreachable without executing JS |
| クラウディア, ワークシフト | Terms not located |
| レバテックフリーランス, Midworks, クラウドテック | Agent-type — a human broker sits between you and the client, so a search skill buys little |
| カフェトーク, MENTA, マナリンク | No collection clause, but 出品型 or 登録制 — you publish and wait, or register and are matched. There is no listing to search |
| t-news, 東大家庭教師友の会 | Registration-gated, so there is nothing to read. Recorded anyway because registering costs the acquisition effort **once** rather than per posting — the only route surveyed that does |

## Two findings that generalise

**robots.txt is not consent.** Most of the portals rejected on terms above permit
crawling in robots and prohibit it in their terms. Wantedly runs the other way —
its terms delegate a scoped permission *to* robots.txt — and still fails, because
the delegation covers クロール and not the extraction a skill also performs. Read
the terms; the robots file only tells you what their crawler team thinks.

**An official API is not permission either.** Freelancer.com ships an official
SDK with a `place_project_bid` function, and its terms §33 forbid automated
access 「including for the avoidance of doubt access to our API」. Upwork's public
API covers search, profiles and messaging and deliberately omits `apply`,
because an open apply endpoint invites mass-application bots.

Which is why **no skill here applies to anything.** Every portal that permits
reading blocks its own acting surface in robots — coconala disallows `/login`,
`/mypage`, `/register?` and `/services/add`; mamaworks disallows `/entry`. Read
the market, do not act in it. Registering and submitting an application is a
human step, on purpose.
