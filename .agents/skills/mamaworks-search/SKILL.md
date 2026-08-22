---
name: mamaworks-search
version: 1.0.0
description: >
  Use this skill to search ママワークス (mamaworks.jp) for remote work in Japan
  that is priced per job rather than per hour. Listings are 在宅 by default and
  most are 業務委託 carrying a 案件単価, which makes this the portal to reach for
  when the question is about working from home, contract work, or being paid by
  output. Trigger phrases: remote work Japan, work from home, 在宅ワーク, 在宅の
  仕事, 業務委託, データ入力 在宅, フリーランス 事務, ママワークス.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/mamaworks-search/cli/src/cli.ts *)
---

# ママワークス Search Skill

Searches [mamaworks.jp](https://mamaworks.jp). Zero runtime dependencies — just
`bun`. Requests are spaced two seconds apart.

`robots.txt` disallows `/jobs?` and `/jobs/*?` — the **parameter** form of
search — and permits the path listings this skill uses. The terms of service
carry no clause on scraping, crawling or automated collection.

## Why this one

Of the portals surveyed for this repository, this is the only one built around
remote work priced by output:

```
【出社で説明会→完全在宅】情報収集･整理～不動産調査スタッフへの手配業務
株式会社レベスト | 案件単価 165円～385円（税込） | 業務委託
```

案件単価 is the shape that rewards automating the work. An hourly contract does
not: finishing in an hour what was priced at three earns nothing extra, and on
HelloWork and the アルバイト boards hourly is nearly all there is.

## Commands

```bash
bun run .agents/skills/mamaworks-search/cli/src/cli.ts search [options]
bun run .agents/skills/mamaworks-search/cli/src/cli.ts detail <id|url> [--format <fmt>]
```

| Flag | Meaning | Default |
|---|---|---|
| `-c`, `--category <name>` | `data-entry`, `office-admin`, `editing`, `creative`, `engineering`, `sales-marketing`, `on-site`, `other` | all |
| `-q`, `--query <text>` | keyword filter — **client-side** | — |
| `--outsourcing` | keep only 業務委託 postings | off |
| `--sort <order>` | `score` (portal order) / `date` (newest first) | `score` |
| `--limit <n>` | cap results | `50` |
| `--format <fmt>` | `json` / `table` / `plain` | `json` |

`detail` takes a numeric id, a `/job/<id>` path or a full URL.

## Examples

```bash
# Remote data entry, human-readable
… search -c data-entry --format table

# Contract work only
… search -c data-entry --outsourcing

# Back-office roles mentioning input work
… search -c office-admin -q 入力

# Full posting: pay unit, requirements, selection process
… detail 37902 --format plain
```

The id in that last line is illustrative. Postings expire, so take the target
from `search` output — `results[].id` or `results[].url`, both of which `detail`
accepts — rather than reusing the one written here.

## Notes

**The card class appears twice per posting.** `p-recruit-index__result-box`
wraps both the card and a keyword strip beneath it, with a byte-identical class
attribute, so splitting on the class alone turns 50 postings into 100 chunks.
The strip carries no link to the posting; that is what separates them, and it is
what the splitter tests.

**Fields come from schema.org microdata where possible.** `title`, `name`,
`hiringOrganization`, `jobLocation`, `address`, `occupationalCategory`,
`description`, `datePosted` and `validThrough` are all marked up. 案件単価 is
not — it sits in the card body and is read from free text, so a posting that
states no rate reports `pay: null` rather than guessing.

The microdata names are not the output names. Results use the framework's
JobCard vocabulary, because that is what `/scrape` reads and what
`seen_jobs.json` stores:

| Output | Microdata | Note |
|---|---|---|
| `date` | `datePosted` | `/scrape` reads `date` |
| `deadline` | `validThrough` | `seen_jobs.json` expires entries on it |
| `description` | `description` | populated on every card |
| `companyUrl` | — | always null; the card links to the posting, not the employer |

A field the portal does not publish is emitted as null rather than omitted, so
a caller can tell "no such field here" from "parsing failed".

Any flag outside the table above is an error, not a no-op: it exits 1 with
`{"error":"…","code":"UNKNOWN_FLAG"}` and names the flags that do exist. That
includes `--jobage`, which `/scrape` reaches for on every portal — mamaworks has
no server-side date filter, but every result carries `date` and `deadline`, so
filter on those.

**Class names are BEM, not build hashes.** Unlike バイトル, the markup here is a
durable anchor, which is why this skill parses it directly instead of decoding a
framework payload.

**One page per query.** The parameter form of search is disallowed by robots and
no path form of pagination was found, so each category yields its first 50
postings. Narrow with `--category` rather than expecting to page.

**A listing card cannot tell you what the pay is per.** 案件単価 reads like a
per-job rate, and on the listing that is all there is to go on. Job 37902 is
listed at 案件単価 9,900円〜19,800円; its JSON-LD says `unitText: "MONTH"`, and
its 報酬 row says `1シートでの納品（30データ）… 画像編集＋進捗入力：660円／件`.
Three different units for one posting. **Run `detail` before deciding a job is
worth taking, and read `sections["報酬"]`** — the free text is the only one of
the three that has been right every time it was checked. Do not act on
`salary.unitText` alone.

**必須スキル and 歓迎スキル are detail-only.** Neither the card nor the JSON-LD
carries them, so nothing in `search` output speaks to whether the posting is
open to you. `detail` returns them as their own sections.

**`detail` reads the posting table, not the prose.** The body is a `<th>`/`<td>`
table and the whole posting is inside it, so the labels come from the page
rather than a fixed list — a posting may carry 契約形態 and 就業場所, another
選考期間 and 支給対象品目. Two bugs came from the fixed-list version it replaced:
the last section ran past the table into the related-jobs list, and the marker
added to stop it (`応募する（新規会員登録）`) also occurs in the page **header**,
above the body, so cutting there discarded the posting entirely.

Endpoint documentation is in [`url-reference.md`](url-reference.md).
