#!/usr/bin/env bun
import { detail } from "./commands/detail.js"
import { CATEGORIES, search, type SearchOpts } from "./commands/search.js"
import { REQUEST_INTERVAL_MS, writeError } from "./helpers.js"

const HELP = `japan-dev-cli — search japan-dev.com (English-language developer roles in Japan)

Usage
  bun run src/cli.ts search [options]
  bun run src/cli.ts detail <url|/jobs/company/slug> [--format <fmt>]

Search options
  -c, --category <name>  ${CATEGORIES.slice(0, 8).join(", ")},
                         ... plus partial-remote and relocation
  -q, --query <text>     filter the fetched listing by keyword (client-side)
      --sort <order>     score (portal order) | date (newest first)   [score]
      --limit <n>        cap results                                   [60]
      --format <fmt>     json | table | plain                          [json]

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart.

  --category is the only server-side filter. Query parameters on the site are
  accepted and silently ignored, so --query filters what was fetched. The corpus
  is small enough that this is usually fine — one category page is a meaningful
  fraction of it, which is not true on HelloWork.

  Postings state a salary band, which Japanese postings usually do not.

Examples
  bun run src/cli.ts search -c remote --format table
  bun run src/cli.ts search -c partial-remote -q Tokyo
  bun run src/cli.ts search -c rust
  bun run src/cli.ts detail /jobs/amptalk/amptalk-sr-software-engineer-ai-product-lg2ani
`

type Args = Map<string, string>

function parseArgs(argv: string[]): { positional: string[]; flags: Args } {
  const flags: Args = new Map()
  const positional: string[] = []
  const aliases: Record<string, string> = { q: "query", c: "category", n: "limit" }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === undefined) continue
    if (!token.startsWith("-")) { positional.push(token); continue }
    const key = aliases[token.replace(/^--?/, "")] ?? token.replace(/^--?/, "")
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith("-")) { flags.set(key, next); i++ } else flags.set(key, "true")
  }
  return { positional, flags }
}

function format(flags: Args): "json" | "table" | "plain" {
  const raw = flags.get("format") ?? "json"
  if (raw !== "json" && raw !== "table" && raw !== "plain") {
    writeError(`--format must be json, table or plain, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

/**
 * Flags each command accepts. Anything else is an error rather than a no-op.
 *
 * A caller that passes `--jobage 7` to a portal with no date filter has to be
 * told so. Ignoring it silently returns unfiltered results that read as
 * filtered — the same accepted-and-ignored failure the portals themselves
 * exhibit, and the reason /scrape is told to use each portal's documented
 * interface rather than guess at flags.
 */
const KNOWN_FLAGS: Record<string, readonly string[]> = {
  search: ["query", "category", "sort", "limit", "format"],
  detail: ["format"],
}

function sortOrder(flags: Args): "score" | "date" {
  const raw = flags.get("sort") ?? "score"
  if (raw !== "score" && raw !== "date") {
    writeError(`--sort must be score or date, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

function rejectUnknownFlags(command: string, flags: Args): void {
  const known = KNOWN_FLAGS[command]
  if (known === undefined) return
  for (const key of flags.keys()) {
    if (key === "help" || key === "h" || known.includes(key)) continue
    writeError(
      `unknown flag "--${key}" for ${command}; supported: ${known.map((k) => `--${k}`).join(", ")}. ` +
        `Japan Dev has no such filter — see SKILL.md.`,
      "UNKNOWN_FLAG",
    )
  }
}

const argv = process.argv.slice(2)
if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
  process.stdout.write(HELP)
  process.exit(0)
}

const [command, ...rest] = argv
const { positional, flags } = parseArgs(rest)

// --help anywhere, not just as the first token: `search --help` is what a
// caller reaches for after a flag is rejected.
if (flags.has("help")) {
  process.stdout.write(HELP)
  process.exit(0)
}
rejectUnknownFlags(command ?? "", flags)

if (command === "search") {
  const rawLimit = flags.get("limit")
  const limit = rawLimit === undefined ? 60 : Number(rawLimit)
  if (!Number.isFinite(limit) || limit < 1) writeError(`--limit must be a positive number, got "${rawLimit}"`, "BAD_FLAG")
  const opts: SearchOpts = {
    query: flags.get("query"),
    category: flags.get("category"),
    sort: sortOrder(flags),
    limit: Math.floor(limit),
    format: format(flags),
  }
  await search(opts)
} else if (command === "detail") {
  const target = positional[0]
  if (target === undefined) writeError("detail needs a posting URL or path", "MISSING_ARGUMENT")
  await detail(target, format(flags))
} else {
  writeError(`unknown command "${command}"; expected search or detail`, "UNKNOWN_COMMAND")
}
