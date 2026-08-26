---
name: oss-funding-grants
version: 1.0.0
description: >
  Use this skill to find funding programmes for open-source work — grants,
  fellowships and maintainer funds — by reading curated lists that track them.
  It carries the two fields that decide whether an application is possible at
  all: the region a programme is restricted to, and its eligibility clause.
  Trigger phrases: open source funding, OSS grant, maintainer funding, fund my
  project, sponsor open source, sustainability fund, fellowship for maintainers,
  OSS 助成, オープンソース 資金.
context: fork
enabled: true  # set to false to keep this portal installed but have /grant-scrape skip it
allowed-tools: Bash(bun run .agents/skills/oss-funding-grants/cli/src/cli.ts *)
---

# OSS Funding Grants Skill

Searches curated lists of open-source funding programmes. No authentication, no
API key, and **zero runtime dependencies** — it runs with just `bun`.

Individual funders are not worth a scraper: one publishes a single call a year.
Curated lists are, because a handful of them track the whole landscape between
them.

| list | licence | shape |
|---|---|---|
| [`mechko/awesome-maintainer-funding`](https://github.com/mechko/awesome-maintainer-funding) | CC0-1.0 | a table per section, with **Ecosystem, Region** and **Status** columns |
| [`ralphtheninja/open-funding`](https://github.com/ralphtheninja/open-funding) | unspecified | one section per programme, with **Eligibility Criteria** / **Application** / **Deadline** |

Both are fetched as raw markdown from a **pinned branch**. If a branch is renamed
the fetch fails loudly; if it returns bytes that parse to zero programmes the CLI
raises rather than printing an empty result, because "the list was restructured"
and "nothing matched your filters" must not look the same.

## ⚠️ These are leads, not open calls

The lists are curated by hand and entries go stale between edits. One carried
`2024 deadline passed.` months after the fact; another still marks a programme
`active` whose window has closed. **Open the URL and read the funder's own page
before writing anything.**

The CLI marks what it can: `stale` is set when the entry's own text names a past
deadline or only a past year, and those entries are dropped by default.

## ⚠️ Rate limiting is part of the contract

Requests are spaced 1200 ms apart and that interval is **not configurable**.
The run makes two requests total.

## Usage

```bash
bun run .agents/skills/oss-funding-grants/cli/src/cli.ts search [options]
```

| flag | meaning | default |
|---|---|---|
| `-q`, `--query <text>` | keyword filter over title + eligibility + excerpt, OR over spaces | — |
| `--region <text>` | substring match on the region field, e.g. `global`, `India` | — |
| `--list <id>` | restrict to one list | both |
| `--active` | keep only entries the list marks with an active status | off |
| `--include-closed` | include sections the list has ruled out | off |
| `--include-other` | include non-grant sections (donation platforms, marketplaces) | off |
| `--include-stale` | include entries the list dates to a past cycle | off |
| `--today <YYYY-MM-DD>` | override "today" (testing) | system date |
| `--limit <n>` | cap results after filtering | `50` |
| `--format <fmt>` | `json` \| `table` \| `plain` | `json` |

## Reading the output

Two fields decide almost everything:

- **`region`** — `global` is the value worth filtering for. A country name
  usually means residency or incorporation there, and that is a wall rather than
  a preference.
- **`eligibility`** — the clause verbatim, where the list carries one.
  `"University researchers only"` is four words that rule out most applicants and
  is invisible from the programme name.

Then:

- **`application`** describes how to apply as the list states it. `(email)` and
  `via funding.json` are the low-effort ones; a URL to a form is usually more.
- **`deadline`** is ISO only when the prose gave an unambiguous date;
  **`deadlineNote`** keeps the prose verbatim, including `N/A`. `null` means
  **"not extracted"**, never "no deadline".
- **`alsoListedIn`** names other lists carrying the same programme. Two
  independent curations agreeing is a mild quality signal.
- **`sectionKind`** is `open` / `closed` / `other`, derived from the list's own
  heading. Reusing the curator's judgement beats re-deriving it.

## Development

```bash
cd .agents/skills/oss-funding-grants/cli
bun install
bun test          # contract tests, no network
```

Adding a third list means adding one entry to `LISTS` and one parser, then
wiring it in `parserFor`. The wiring test fails if a list has no parser.
