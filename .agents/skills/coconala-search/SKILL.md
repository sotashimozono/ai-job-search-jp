---
name: coconala-search
version: 1.0.0
description: >
  Use this skill to search ココナラの単発の仕事 (coconala.com/requests) — one-off
  jobs a buyer has posted with a budget they set themselves. Reach for it when
  the question is about per-job pay rather than an hourly wage, freelance or
  一件いくら work, or remote side work in Japan. Categories include 資料・企画書作成,
  市場調査・データ収集代行, 写真加工・画像編集 and 外国語翻訳. Trigger phrases:
  freelance Japan, one-off job, per-job rate, 単発の仕事, 案件, 副業, ココナラ,
  公開依頼, 資料作成の仕事, データ収集の仕事.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/coconala-search/cli/src/cli.ts *)
---

# ココナラ Search Skill

Searches the 単発の仕事 listing at [coconala.com/requests](https://coconala.com/requests).
Zero runtime dependencies — just `bun`. Requests are spaced two seconds apart.

`robots.txt` permits the public listing and blocks the acting surface —
`/login`, `/mypage`, `/register?`, `/services/add`. The terms carry no clause on
scraping, crawling or automated collection across `terms_user`,
`terms_provider` and `guide_rule` (~580,000 characters between them).

## Why this one

The buyer states the budget. Every other portal here reports what an employer is
offering; here the amount is attached to a specific piece of work by the person
who wants it done:

```
Excelで新規システム開発管理用のPMO業務ファイルの作成をお願いします
  資料・企画書作成 | 予算 5千円未満 | 提案 20件 | 〜8月24日
```

That is the shape that rewards automating the work. An hourly contract does not:
finishing in an hour what was priced at three earns nothing extra.

## Commands

```bash
bun run .agents/skills/coconala-search/cli/src/cli.ts search [options]
bun run .agents/skills/coconala-search/cli/src/cli.ts detail <request-id|url> [--format <fmt>]
```

| Flag | Meaning | Default |
|---|---|---|
| `-c`, `--category <id>` | numeric category id — `--help` lists the verified ones | all |
| `-q`, `--query <text>` | keyword filter — **client-side** | — |
| `--sort <order>` | `score` (portal order) / `proposals` (fewest first) | `score` |
| `--page <n>` | listing page, 40 requests each | `1` |
| `--limit <n>` | cap results | `40` |
| `--format <fmt>` | `json` / `table` / `plain` | `json` |

Any flag not listed is an error, not a no-op: it exits 1 with
`{"error":"…","code":"UNKNOWN_FLAG"}` and names the flags that do exist. That
includes `--jobage`, which `/scrape` reaches for on every portal — see the note
on dates below.

## Examples

```bash
# 資料・企画書作成, human-readable
… search -c 427 --format table

# 市場調査・データ収集代行, least contested first
… search -c 274 --sort proposals

# Keyword across the fetched page, second page
… search -q データ入力 --page 2

# One request in full
… detail 5226068 --format plain
```

The id in that last line is illustrative. Postings expire, so take the target
from `search` output — `results[].id` or `results[].url`, both of which `detail`
accepts — rather than reusing the one written here.

## Notes

**`--page` works here, and nowhere else in this repository.** `?page=2` returns
a disjoint set of request ids from page 1 — checked by comparing ids, not
counts — and `robots.txt` does not disallow it (it blocks `?a8=`, `?_rsc=` and
`/register?`). Category paths were verified the same way: `/requests/categories/427`
shares one id out of forty with the bare listing, and all forty of its cards
report 資料・企画書作成.

**`--sort date` does not exist; `--sort proposals` does.** A card shows how long
is left, never when the request went up, so there is no date to sort on. The
axis that does exist is the proposal count, and it is the more useful one: a
request with 0 proposals is worth answering, one with 45 usually is not.

**`--category` takes an id, not a name.** The ids in `--help` were each read off
a live listing — id from the card's link, name from that link's text — and the
two most useful were confirmed by fetching the category. It is a subset, not the
taxonomy; a category absent from the list may still exist, so pass its id.

**`予算` is verbatim, and 見積り希望 is an answer.** Two shapes occur: an amount,
and the literal 見積り希望 — "quote me". Nothing is parsed into a number, because
a range and a per-item rate would both lose their meaning on the way.

**Applying stays manual.** `robots.txt` disallows `/login`, `/mypage` and
`/register?`, which is the whole acting surface. Read the market here; do not act
in it. Registering and submitting a 提案 is a human step.

Endpoint documentation is in [`url-reference.md`](url-reference.md).
