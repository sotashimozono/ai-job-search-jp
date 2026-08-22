# バイトル (baitoru.com) — endpoint reference

Established by direct observation on 2026-08-22.

## Base

| | |
|---|---|
| Listing | `https://www.baitoru.com/<region>/jlist/<prefecture>/<occupation>/<condition>/` |
| Method | GET |
| robots.txt | Disallows `/mypage/`, `/preview/`, `/remindid/`, `/mailmag/`, `/entry/`, `/alert/`. The listing surface is permitted. Bytespider and Baiduspider are blocked by name; Applebot gets `Crawl-delay: 20`. |

Server-rendered, roughly 630 KB per listing page.

## Filters live in the URL path. Query parameters do not work.

`?kw=在宅` returns the unfiltered listing: same 226,081 hit count, and the word
在宅 appears 22 times against 24 on the baseline — noise, not a filter. This is
the fifth portal in this survey to accept a query parameter and ignore it.

Path segments compose as `<prefecture>/<occupation>/<condition>/`:

| Path | Hits (Tokyo) |
|---|---|
| `/kanto/jlist/tokyo/` | 226,081 |
| `/kanto/jlist/tokyo/dataentry/` | 25,638 |
| `/kanto/jlist/tokyo/dataentry/mrt53/` — 在宅ワーク | **6,205** |
| `/kanto/jlist/tokyo/dataentry/mrt76/` — 内職 | 5,842 |
| `/kanto/jlist/tokyo/emailoperator/mrt53/` | 243 |

### Occupation segments seen in the clerical family

```
affairsbank affairsinsurance bookkeeping callcenter clerk dataentry
emailoperator humanaffairs interpreter marketing office officeetc
receptionist salesadministration schoolofficework secretary
taxcounsellor teleapo telema
```

Others exist outside this family: `architecture`, `beauty`, `business`,
`creative`, `education`, `event`, `food`, `investigation`, `lightwork`,
`medicalcare`.

### Condition segments

`mrt53` 在宅ワーク, `mrt76` 内職. Others in the `mrt*` and `knm*` families were
not enumerated.

## The data: React Router turbo-stream, not the markup

**Do not parse the markup.** Class names are CSS-module hashes —
`_item_figpy_36`, `_list_figpy_30` — that change on every build. The two
`application/ld+json` blocks carry `FAQPage` and `BreadcrumbList` only; there is
no `JobPosting`.

The listing data is in `window.__reactRouterContext.streamController.enqueue("…")`
— seven chunks, about 173 KB escaped, 156 KB after unescaping. Concatenate the
chunk contents, JSON-parse them as one JS string literal, and the result is a
turbo-stream payload: a flat array where objects encode both keys and values as
indices into it.

```
[{"_1":2,"_3":-5},"loaderData",{"_5":6},"actionData","errors","root", …]
```

Resolving `{"_373":855,"_375":1094,"_377":1095}` against the array yields
`{type:"日給", minAmount:12000, maxAmount:14200}`. **Field names survive
decoding**, which is what makes this a stable anchor and the markup not one.

Postings live at `loaderData["routes/job-list/route"].jobs` — 30 per page:

| Field | Note |
|---|---|
| `id` | |
| `title` | |
| `storeName` | employer |
| `salary` | array of `{type, minAmount, maxAmount}`; type is 時給 / 日給 / 月給 |
| `jobTypes` | occupation labels, numbered when a posting spans several |
| `workPlace` | |
| `location` | |
| `workTime` | |
| `isOutsourcing` | **業務委託 flag** |
| `categoryTag` | |
| `externalSiteApplicationUrl` | |

Two things HelloWork never gives up: **the wage is present and numeric**, and
`isOutsourcing` marks 業務委託 postings directly.

## Decoder pitfall

A reference resolver must treat a number as an index into the flat array, and
resolve it — including when the target is a numeric literal such as `12000`. An
early version returned `{"type":"時給"}` with the amounts missing because it
stopped one level short. The type field resolved (it points at a string) while
the amounts did not (they point at numbers). Nothing errors; the field is simply
absent.
