---
name: baitoru-search
version: 1.0.0
description: >
  Use this skill to search バイトル (baitoru.com) for part-time, remote and
  piecework jobs in Japan. It is the portal to reach for when the question
  involves working from home or being paid per unit rather than per hour:
  postings carry a numeric wage and an explicit 業務委託 flag, and 在宅ワーク and
  内職 are first-class filters. Trigger phrases: part-time work in Japan, remote
  data entry, work from home Japan, バイトル, アルバイト探す, 在宅ワーク, 内職,
  データ入力の求人, 業務委託の仕事.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/baitoru-search/cli/src/cli.ts *)
---

# バイトル Search Skill

Searches [baitoru.com](https://www.baitoru.com). Zero runtime dependencies —
just `bun`. Requests are spaced two seconds apart; `robots.txt` permits the
listing surface and asks Applebot for a 20-second delay, so this is well inside
what the site invites.

## Why this one alongside HelloWork

HelloWork is broader and public, but it will not answer the two questions that
matter for remote piecework:

| | HelloWork | バイトル |
|---|---|---|
| Wage | not reachable — read the 求人票 in a browser | **numeric, in the listing** |
| 業務委託 | not a field | **`isOutsourcing` flag** |
| 在宅 | ~4 postings in 150 sampled | **6,205** for Tokyo data entry alone |

## Commands

```bash
bun run .agents/skills/baitoru-search/cli/src/cli.ts search --prefecture <name> [options]
bun run .agents/skills/baitoru-search/cli/src/cli.ts detail <job-id|url> [--format <fmt>]
```

| Flag | Meaning | Default |
|---|---|---|
| `-p`, `--prefecture <name>` | `tokyo`, `osaka`, … or `東京` | required |
| `-o`, `--occupation <name>` | `dataentry`, `clerk`, `office`, `emailoperator`, `bookkeeping`, … | all |
| `-c`, `--condition <name>` | `remote` (在宅ワーク) / `homework` (内職) — needs `--occupation` | none |
| `-q`, `--query <text>` | keyword filter — **client-side** | — |
| `--outsourcing` | keep only 業務委託 postings | off |
| `--limit <n>` | cap results | `30` |
| `--format <fmt>` | `json` / `table` / `plain` | `json` |

`detail` takes a numeric id, a `/jobdetail/<id>` path or a full URL, and accepts
only `--format`.

There is no `--jobage`. Any flag not listed is an error, not a no-op: it exits 1
with `{"error":"…","code":"UNKNOWN_FLAG"}` and names the flags that do exist.
See the note on dates below for why `--jobage` cannot be honoured here.

## Examples

```bash
# Remote data entry in Tokyo
… search -p tokyo -o dataentry -c remote --format table

# Only the per-unit contracts
… search -p tokyo -o dataentry -c remote --outsourcing

# Piecework at home in Osaka, narrowed by keyword
… search -p 大阪 -o dataentry -c homework -q 入力
```

## Notes

**Filters are URL path segments.** The site's `?kw=` parameter is accepted and
ignored — it returns the unfiltered listing with the same hit count. `--query`
therefore filters the 30 postings that were fetched, and says so in
`meta.queryMode`. Narrow with `--occupation` and `--condition` first.

**`--condition` needs an `--occupation`.** The condition segment sits under an
occupation in the path; on its own the site returns 404. The CLI refuses the
combination rather than fetching a page that cannot exist.

**The markup is deliberately not parsed.** Class names are CSS-module hashes
that change on every build, and the JSON-LD carries only FAQ and breadcrumb
data. The listing comes from the React Router turbo-stream payload instead,
which decodes to objects with real field names — see
[`url-reference.md`](url-reference.md) for the format and the decoder pitfall
that silently drops wage amounts.

**Wages are per posting type.** `salary` is an array of
`{type, minAmount, maxAmount}` where type is 時給 / 日給 / 月給 / 完全出来高制.
A posting spanning several roles carries several bands.

**The posting URL comes from `cardUrl`, not from the id.** A path built as
`/job/<id>/` is a 404 on this site; the real one is `/jobdetail/<id>`. This CLI
emitted the former until the payload was compared against what was being
returned, so every result carried a dead link. Do not reconstruct the URL.

**`date`, `deadline` and `description` are always null here.** The job objects
in the payload carry `id, storeName, title, location, salary, jobTypes,
workTime, workPlace, cardUrl, features, phoneNumber` and image and contact data
— no posting date, no closing date, no body. This was checked against the
decoded payload rather than the markup, because a timestamp would be a number
and a text search for 掲載 would miss it.

The consequences are real and are not worked around: **`/scrape` cannot filter
バイトル by recency from a search alone, and `seen_jobs.json` cannot expire its
entries from one.** The keys are still emitted as null, so a caller can tell
"this portal has no such field" from "parsing failed".

**`detail` is where all four of those fields live.** The detail page carries a
`JobPosting` JSON-LD block — clean schema.org, unlike the listing — with
`datePosted`, `validThrough`, the full `description`, and
`hiringOrganization.sameAs`, which is the **employer's own website** rather than
a バイトル page. So on this portal `detail` is not a convenience: it is the only
way to learn how old a posting is or when it closes.

```
$ … detail <id> --format plain
交通誘導警備、警備員、サービスその他【上野駅】
  サンエス警備保障株式会社 | 14000〜15500 JPY/DAY | PART_TIME | 東京都 台東区
  掲載 2026-08-17 〜 2026-09-07
```

That is recorded output, not a command to rerun — the posting behind it closes on
the date shown. Take the target from `search`, and take `results[].url` rather
than rebuilding a path from the id, for the reason below.

`unitText` is what separates 日給 15,500 from 時給 15,500 — the listing says so
in Japanese via `salary[].type`, the detail page in schema.org terms. Neither is
inferred from the size of the number.
