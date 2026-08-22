# ママワークス (mamaworks.jp) — endpoint reference

Established by direct observation on 2026-08-22.

## Base

| | |
|---|---|
| Listing | `https://mamaworks.jp/jobs` |
| Category listing | `https://mamaworks.jp/jobs/<category>` |
| Detail | `https://mamaworks.jp/job/<id>` |
| Method | GET |
| robots.txt | `Disallow: /jobs?` and `/jobs/*?` — the **parameter** form of search only. Path listings are permitted, as are `/login`, `/entry`, `/client/`, `/admin/`, `/worker` exclusions that do not affect this. |
| Terms | `/terms`, 4,752 characters, carries **no** clause on scraping, crawling, robots or automated collection. |

The robots rule is worth reading carefully: it blocks `/jobs?`, not `/jobs`.
Category filtering is path-based and therefore outside the disallow.

## Why this portal

It is the only one surveyed that is built around 在宅ワーク and prices work per
unit rather than per hour. A listing card reads:

```
☆完全在宅コールパートナー☆ / 業務委託
在宅  Alive Japan合同会社  案件単価 8,800円〜9,900円
掲載期間：2026/08/22 〜 2026/08/28
```

案件単価 — a per-job rate — is what makes automation pay. An hourly contract
does not reward finishing early.

## Categories

```
data-entry  office-admin  editing  creative  engineering
sales-marketing  on-site  other
```

Verified as real filters by comparing the first job id rather than the count:
`/jobs` → 38474, `/jobs/data-entry` → 26265, `/jobs/office-admin` → 34508. All
return 50 postings.

## The data: schema.org microdata

**This is the cleanest anchor in the survey.** The listing carries 50 postings
marked up with schema.org microdata:

| itemprop | Count |
|---|---|
| `title` | 50 |
| `name` | 50 |
| `hiringOrganization` | 50 |
| `jobLocation` | 50 |
| `address` | 50 |
| `occupationalCategory` | 50 |
| `datePosted` | 50 |
| `validThrough` | 50 |
| `description` | 51 |

Class names are BEM (`p-recruit-index__result-ttl`,
`p-recruit-index__result-name`), not build hashes, so they are stable as a
secondary anchor where microdata does not reach — the 案件単価 figure in
particular.

A JSON-LD `ItemList` is also present but carries only URLs
(`{"@type":"ListItem","position":1,"url":"https://mamaworks.jp/job/38474"}`),
so it is useful for enumerating ids and nothing else.

## The detail page: JSON-LD plus a `<th>`/`<td>` table

`/job/<id>` carries a `JobPosting` JSON-LD block alongside a `BreadcrumbList`,
and separately a table holding the posting body.

The JSON-LD gives `title`, `hiringOrganization.name`, `employmentType`,
`jobLocationType`, `datePosted`, `validThrough` and `baseSalary`. Its
`description` is **truncated with an ellipsis**, which is why the body has to be
read from the table.

`baseSalary.value.unitText` is the field the listing hides — and it is not
reliable. Observed on job 37902, all three at once:

| Source | Says |
|---|---|
| Listing card | `案件単価 9,900円〜19,800円` |
| JSON-LD `unitText` | `MONTH` |
| 報酬 row | `基本的に1シートでの納品（30データ）… 画像編集＋進捗入力：660円／件` |

The 報酬 row is the one to trust. 30 × 660 = 19,800 and 30 × 330 = 9,900, so the
range is per **sheet** and the underlying rate is per item; `MONTH` is simply
wrong, and 案件単価 is ambiguous rather than wrong.

The table rows carry the fields nothing else does:

```
仕事内容  報酬  掲載日  成果物の納期予定日  知的財産権の取扱い
必須スキル  歓迎スキル  勤務時間/業務時間  勤務/業務開始日
選考の流れ  選考期間  こんな人に期待しています  仕事の期間
報酬の支払期日  支払い方法  諸経費  支給対象品目
```

Labels vary between postings, so read whatever rows are present rather than
looking up a fixed list. The table is the entire posting and nothing else — the
related-jobs list and prefecture footer below it are headings and links, not
rows — so no end marker is needed. Do not try to find one from flattened text:
`応募する（新規会員登録）` occurs in the page header, **above** the body, and
cutting at it discards the posting.

## Not established

Pagination. The parameter form is disallowed by robots, and no path form was
found. Treat each category as its **first 50 postings**, the same constraint
HelloWork and バイトル turned out to have.
