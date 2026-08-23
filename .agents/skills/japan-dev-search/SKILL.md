---
name: japan-dev-search
version: 1.0.0
description: >
  Use this skill to search English-language developer and technical roles at
  companies in Japan through japan-dev.com. Unlike the Japanese-language boards
  it states a salary band on every posting and marks remote and
  relocation-friendly roles explicitly, so it is the one to reach for when the
  question involves pay, remote work, or applying from outside Japan. Trigger
  phrases: developer jobs in Japan, English-speaking tech jobs Tokyo, remote
  work in Japan, relocate to Japan as an engineer, 日本の英語エンジニア求人,
  リモート求人 日本, look up this japan-dev posting.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/japan-dev-search/cli/src/cli.ts *)
---

# japan-dev Search Skill

Searches [japan-dev.com](https://japan-dev.com), a curated board of
English-language developer roles at companies operating in Japan.

No authentication, no API key, **zero runtime dependencies** — just `bun`.
`robots.txt` permits everything except two blog assets. Requests are spaced one
second apart.

## What it is good for, and what it is not

The corpus is small — a few hundred postings against HelloWork's
three-quarters of a million. Use it for the things HelloWork cannot answer:

- **Salary.** Every posting carries a band. Japanese postings usually do not.
- **Remote.** `remote` and `partial-remote` are first-class categories.
- **Applying from abroad.** `relocation` marks roles that sponsor.
- **English-language workplaces.**

Use `hellowork-search` for breadth, part-time and non-technical work.

## Commands

```bash
bun run .agents/skills/japan-dev-search/cli/src/cli.ts search [options]
bun run .agents/skills/japan-dev-search/cli/src/cli.ts detail <url|path>
```

| Flag | Meaning | Default |
|---|---|---|
| `-c`, `--category <name>` | see below | all |
| `-q`, `--query <text>` | keyword filter — **client-side** | — |
| `--sort <order>` | `score` (portal order) / `date` (newest first) | `score` |
| `--limit <n>` | cap results | `60` |
| `--format <fmt>` | `json` / `table` / `plain` | `json` |

Any other flag is an error, not a no-op: an unrecognised one exits 1 with
`{"error":"…","code":"UNKNOWN_FLAG"}` and names the flags that do exist. That
includes `--jobage` — this portal has no server-side date filter, but every
result carries a `date`, so filter on that instead.

### Categories

```
ai backend design devops front-end full-stack go ios java javascript kotlin
manager ml other php python qa rails react remote ruby rust security sre swift vue
partial-remote relocation
```

The last two do not follow the `<name>-jobs-in-japan` URL pattern; the CLI
handles that.

## Examples

```bash
# Fully remote roles, human-readable
… search -c remote --format table

# Partial remote, then narrow to Tokyo
… search -c partial-remote -q Tokyo

# Roles that sponsor relocation
… search -c relocation

… detail /jobs/amptalk/amptalk-sr-software-engineer-ai-product-lg2ani
```

The id in that last line is illustrative. Postings expire, so take the target
from `search` output — `results[].id` or `results[].url`, both of which `detail`
accepts — rather than reusing the one written here.

## Notes

**`--category` is the only server-side filter.** The site accepts `?query=` and
`?page=` and ignores both — a request with `?query=rust` returns exactly the
same 60 postings as the unfiltered listing. `--query` therefore filters what was
fetched, and reports `meta.queryMode: "client-side"`. On a corpus this size that
is usually enough, which is not true on HelloWork.

**Card counts do not reveal the filter working.** `/jobs` returns 40 cards and
`/partial-remote-jobs-in-japan` returns 39, which looks like filtering either
way. Comparing the actual titles is what shows `?query=` doing nothing — see
`url-reference.md`.

**Location and remote status share one tag.** A posting reads `Tokyo / Remote`
or just `Tokyo`; both `location` and `remote` are populated from it, and
`remote` is null when the posting is on-site.

**`date` comes from the Nuxt payload, not the markup.** The cards carry no date
in any form — no `datetime`, no 掲載, no `datePosted` — so it is read from
`<script id="__NUXT_DATA__">`, which holds `published_at` as ISO 8601
(`2026-07-27T16:35:56.000Z`). `companyUrl` comes from the same place. Both are
populated on every posting observed.

That payload is devalue's flat form: an array in which an object's values are
*indices into the same array*. **Dereference exactly once.** A second hop treats
a numeric payload — a salary, a timestamp, an id — as another index, and either
lands on an unrelated entry or falls off the end. This repository shipped that
exact bug once in the バイトル turbo-stream reader after documenting it, so
`tests/payload.test.ts` pins the rule.

**`deadline` and `description` are always null on a search result.** Japan Dev
publishes no closing date at all, and the listing payload's `intro` and
`details` are empty on every posting — the body lives on the detail page. Use
`detail` for the description. The keys are emitted as null so a caller can tell
"this portal has no such field" from "parsing failed".

Endpoint documentation is in [`url-reference.md`](url-reference.md).
