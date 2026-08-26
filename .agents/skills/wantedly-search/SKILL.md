---
name: wantedly-search
version: 1.0.0
description: >
  Use this skill to search Wantedly (wantedly.com), the job board Japanese
  startups actually recruit on. It is the portal that carries long-term student
  internships, 業務委託 (contract) and 副業 (side-job) arrangements — the
  part-time shapes that the salaried boards do not list. It extracts the
  engagement type (業務委託 / 副業 / 学生インターン / 週N日 / 時給) from the
  posting prose, because the API cannot filter on it. Trigger phrases: startup
  job Japan, internship Tokyo, part-time engineer, side job, Wantedly, 長期イン
  ターン, 業務委託, 副業, 週2日, スタートアップ 求人.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/wantedly-search/cli/src/cli.ts *)
---

# Wantedly Search Skill

Searches [Wantedly](https://www.wantedly.com/), where Japanese startups post.
No authentication, no API key, **zero runtime dependencies** — just `bun`.

Wantedly renders its listing pages client-side, so the HTML contains **no job
cards at all**. It also serves an unauthenticated JSON API that does, and that is
what this portal uses.

## ⚠️ Rate limiting is part of the contract

Requests are spaced 1000 ms apart and that interval is **not configurable**.
This is Wantedly's own internal API — personal use only, keep volume low.

## ⚠️ Two parameters are silently ignored

Measured 2026-08-26:

| sent | expected | actual |
|---|---|---|
| `type=internship` | internships only | **the same total as no filter at all** |
| `per_page=50` | 50 per page | **10 records, always** |

Both are accepted with `HTTP 200`. A caller that trusts them gets a result that
looks filtered and is not. This CLI sends neither, and filters engagement
client-side for exactly this reason. There is a test asserting the request URL
carries neither parameter.

## ⚠️ `-q` is required

Unfiltered, the corpus is ~180,000 postings at a fixed 10 per page — about
18,000 requests to page through. A keyword narrows it to a few hundred, i.e.
~20 requests. The CLI exits with an error rather than starting that walk.

## Usage

```bash
bun run .agents/skills/wantedly-search/cli/src/cli.ts search -q <keyword> [options]
```

| flag | meaning | default |
|---|---|---|
| `-q`, `--query <text>` | **required**, server-side keyword search | — |
| `--pages <n>` | listing pages to fetch, 10 postings each | `5` |
| `-e`, `--engagement <list>` | comma separated: `業務委託,副業,学生インターン,インターン,時給,リモート`, or a `週N日` form such as `週2日` | — |
| `--max-headcount <n>` | only companies at or below this headcount | — |
| `--since <YYYY-MM-DD>` | only postings published on or after this date | — |
| `--limit <n>` | cap results after filtering | `50` |
| `--format <fmt>` | `json` \| `table` \| `plain` | `json` |

## Reading the output

- **`engagement`** is why this portal exists. The API has no column for it, so
  it is extracted from the title, `looking_for` and the description together.
  `学生インターン` suppresses the generic `インターン` label — "student" is the
  part that decides whether applying is worth it.
- **`headcount`** is the company's own stated payroll number. A small number is
  the single best signal that a part-time or contract arrangement is negotiable
  at all. `null` means **"not stated"**, never "large", and is kept by
  `--max-headcount`.
- **`repostCount`** is how many postings in the result set share the title. A
  company running the same role three times has not filled it, which is a better
  reason to apply than anything in the posting text. Results sort by this first.

Recruiter names are present in the API response (`staffings`, `leader`) and are
deliberately **not** emitted. They are personal data and no search needs them.

## Development

```bash
cd .agents/skills/wantedly-search/cli
bun install
bun test          # contract tests, no network
```
