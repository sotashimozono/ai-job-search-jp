#!/usr/bin/env bun
import { detail } from "./commands/detail.js"
import { CATEGORIES, search, type SearchOpts } from "./commands/search.js"
import { REQUEST_INTERVAL_MS, writeError } from "./helpers.js"

const HELP = `coconala-cli — search ココナラの単発の仕事 (coconala.com/requests)

Usage
  bun run src/cli.ts search [options]
  bun run src/cli.ts detail <request-id|url> [--format <fmt>]

Options
  -c, --category <id>    numeric category id; see the list below
  -q, --query <text>     filter the fetched page by keyword (client-side)
      --sort <order>     score (portal order) | proposals (fewest first)  [score]
      --page <n>         listing page, 40 requests each                   [1]
      --limit <n>        cap results                                      [40]
      --format <fmt>     json | table | plain                             [json]

Categories (verified subset — any numeric id works, see url-reference.md)
${Object.entries(CATEGORIES).map(([id, name]) => `  ${id.padStart(4)}  ${name}`).join("\n")}

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart.

  These are 単発の仕事 — one-off jobs a buyer has posted with a 予算 they set
  themselves. That is the shape that rewards automating the work; an hourly
  contract does not.

  Unlike every other portal here, --page works. Category paths and ?page= were
  both checked by comparing job ids across pages, not by counting cards.

Examples
  bun run src/cli.ts search -c 427 --format plain
  bun run src/cli.ts search -c 274 --sort proposals
  bun run src/cli.ts search -q データ入力 --page 2
  bun run src/cli.ts detail 5226487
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
  const aliases: Record<string, string> = { c: "category", q: "query", n: "limit", p: "page" }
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

function format(flags: Args): "json" | "table" | "plain" {
  const raw = flags.get("format") ?? "json"
  if (raw !== "json" && raw !== "table" && raw !== "plain") {
    writeError(`--format must be json, table or plain, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

function sortOrder(flags: Args): "score" | "proposals" {
  const raw = flags.get("sort") ?? "score"
  if (raw !== "score" && raw !== "proposals") {
    writeError(`--sort must be score or proposals, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

function positiveNumber(flags: Args, key: string, fallback: number): number {
  const raw = flags.get(key)
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 1) writeError(`--${key} must be a positive number, got "${raw}"`, "BAD_FLAG")
  return Math.floor(value)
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
  search: ["category", "query", "sort", "page", "limit", "format"],
  detail: ["format"],
}

function rejectUnknownFlags(command: string, flags: Args): void {
  const known = KNOWN_FLAGS[command]
  if (known === undefined) return
  for (const key of flags.keys()) {
    if (key === "help" || key === "h" || known.includes(key)) continue
    writeError(
      `unknown flag "--${key}" for ${command}; supported: ${known.map((k) => `--${k}`).join(", ")}. ` +
        `coconala has no such filter — see SKILL.md.`,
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
  if (target === undefined) writeError("detail needs a request id, /requests/<id> path, or URL", "MISSING_ARGUMENT")
  await detail(target, format(flags))
  process.exit(0)
}

const opts: SearchOpts = {
  category: flags.get("category"),
  query: flags.get("query"),
  sort: sortOrder(flags),
  page: positiveNumber(flags, "page", 1),
  limit: positiveNumber(flags, "limit", 40),
  format: format(flags),
}
await search(opts)
