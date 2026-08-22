#!/usr/bin/env bun
import { detail } from "./commands/detail.js"
import { CATEGORIES, search, type SearchOpts } from "./commands/search.js"
import { REQUEST_INTERVAL_MS, writeError } from "./helpers.js"

const HELP = `mamaworks-cli — search ママワークス (mamaworks.jp)

Usage
  bun run src/cli.ts search [options]
  bun run src/cli.ts detail <job-id|url> [--format <fmt>]

Options
  -c, --category <name>  ${CATEGORIES.join(", ")}
  -q, --query <text>     filter the fetched page by keyword (client-side)
      --outsourcing      keep only 業務委託 postings
      --sort <order>     score (portal order) | date (newest first)   [score]
      --limit <n>        cap results                                  [50]
      --format <fmt>     json | table | plain                         [json]

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart.

  This is the remote-work portal: listings are 在宅 by default and many are
  priced as 案件単価 — a per-job rate — rather than by the hour. That is the
  shape that rewards automating the work.

  Categories are path segments. robots.txt disallows the parameter form of
  search (/jobs?) but not the paths, so --query filters what was fetched: one
  page, 50 postings.

Examples
  bun run src/cli.ts search -c data-entry --format table
  bun run src/cli.ts search -c data-entry --outsourcing
  bun run src/cli.ts search -c office-admin -q 入力
`

type Args = Map<string, string>

interface Parsed {
  flags: Args
  /** Bare arguments, with flag values excluded — see the `detail` target. */
  positionals: string[]
}

function parseArgs(argv: string[]): Parsed {
  const flags: Args = new Map()
  const positionals: string[] = []
  const aliases: Record<string, string> = { c: "category", q: "query", n: "limit" }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === undefined) continue
    if (!token.startsWith("-")) { positionals.push(token); continue }
    const key = aliases[token.replace(/^--?/, "")] ?? token.replace(/^--?/, "")
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith("-")) { flags.set(key, next); i++ } else flags.set(key, "true")
  }
  return { flags, positionals }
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
  search: ["category", "query", "outsourcing", "sort", "limit", "format"],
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
        `mamaworks has no such filter — see SKILL.md.`,
      "UNKNOWN_FLAG",
    )
  }
}

function format(flags: Args): "json" | "table" | "plain" {
  const raw = flags.get("format") ?? "json"
  if (raw !== "json" && raw !== "table" && raw !== "plain") {
    writeError(`--format must be json, table or plain, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

const argv = process.argv.slice(2)
if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
  process.stdout.write(HELP)
  process.exit(0)
}

const [command, ...rest] = argv
if (command !== "search" && command !== "detail") {
  writeError(`unknown command "${command}"; expected search or detail`, "UNKNOWN_COMMAND")
}
const { flags, positionals } = parseArgs(rest)

// --help anywhere, not just as the first token: `search --help` is what a
// caller reaches for after a flag is rejected.
if (flags.has("help")) {
  process.stdout.write(HELP)
  process.exit(0)
}
rejectUnknownFlags(command, flags)

if (command === "detail") {
  const target = positionals[0]
  if (target === undefined) writeError("detail needs a job id, /job/<id> path, or URL", "MISSING_ARGUMENT")
  await detail(target, format(flags))
  process.exit(0)
}


const rawLimit = flags.get("limit")
const limit = rawLimit === undefined ? 50 : Number(rawLimit)
if (!Number.isFinite(limit) || limit < 1) writeError(`--limit must be a positive number, got "${rawLimit}"`, "BAD_FLAG")

const opts: SearchOpts = {
  category: flags.get("category"),
  query: flags.get("query"),
  outsourcingOnly: flags.has("outsourcing"),
  sort: sortOrder(flags),
  limit: Math.floor(limit),
  format: format(flags),
}
await search(opts)
