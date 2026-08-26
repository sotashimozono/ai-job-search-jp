---
name: jfc-grants
version: 1.0.0
description: >
  Use this skill to search the 助成財団センター (Japan Foundation Center, JFC)
  grant database, which aggregates open calls from several hundred Japanese
  private grant-making foundations. It carries the 応募資格 (eligibility) passage
  for each call, which is the field that decides whether an application is
  possible at all. Trigger phrases: find grants, grant search, funding call,
  助成金, 助成財団, 公募, 研究助成, 応募資格.
context: fork
enabled: true  # set to false to keep this portal installed but have /grant-scrape skip it
allowed-tools: Bash(bun run .agents/skills/jfc-grants/cli/src/cli.ts *)
---

# JFC Grants Skill

Searches the [助成財団センター](https://www.jfc.or.jp/) grant database. JFC
aggregates calls from several hundred Japanese foundations and publishes them
through a plain WordPress REST API, so this portal needs no HTML parsing and no
authentication — just `bun`, and **zero runtime dependencies**.

## ⚠️ Rate limiting is part of the contract

Requests are spaced 1200 ms apart and that interval is **not configurable**.
Do not add a flag to lower it and do not run several instances concurrently.

## Usage

```bash
bun run .agents/skills/jfc-grants/cli/src/cli.ts search [options]
```

| flag | meaning | default |
|---|---|---|
| `-q`, `--query <text>` | keyword filter over title + body + eligibility, OR over spaces | — |
| `--type <t>` | `subsidy` \| `news_subsidy` \| `both` | `both` |
| `--since <YYYY-MM-DD>` | only records published on or after this date | — |
| `--deadline-only` | drop records with no extractable deadline | off |
| `--include-expired` | keep calls whose deadline has already passed | off |
| `--today <YYYY-MM-DD>` | override "today" (testing) | system date |
| `--limit <n>` | cap results after filtering | `50` |
| `--format <fmt>` | `json` \| `table` \| `plain` | `json` |

## Reading the output

Two fields carry the weight:

- **`eligibility`** is the 応募資格 / 助成対象 passage, verbatim. Read it before
  anything else. A large share of these calls are open only to 常勤の教授 or to
  法人, which disqualifies an individual outright and is **never visible from the
  title**.
- **`deadline`** is extracted from prose (締切 / 応募期限 / 受付期間 …); both 西暦
  and 令和 forms are understood. `null` means **"not extracted"**, never "no
  deadline" — open the URL.

Calls whose deadline has already passed are dropped by default. The archive
reaches back years, so sorting by "soonest deadline" without that filter surfaces
the single most stale record first.

## Development

```bash
cd .agents/skills/jfc-grants/cli
bun install
bun test          # contract tests, no network
```
