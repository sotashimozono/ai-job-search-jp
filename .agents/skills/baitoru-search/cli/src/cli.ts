#!/usr/bin/env bun
import { detail } from "./commands/detail.js"
import { CONDITIONS, OCCUPATIONS, search, type SearchOpts } from "./commands/search.js"
import { REQUEST_INTERVAL_MS, writeError } from "./helpers.js"

const HELP = `baitoru-cli — search バイトル (baitoru.com)

Usage
  bun run src/cli.ts search --prefecture <name> [options]
  bun run src/cli.ts detail <job-id|url> [--format <fmt>]

Options
  -p, --prefecture <name>  tokyo / osaka / … or 東京 / 大阪            [required]
  -o, --occupation <name>  ${OCCUPATIONS.slice(0, 6).join(", ")},
                           … see url-reference.md for the full list
  -c, --condition <name>   ${Object.keys(CONDITIONS).join(" | ")}  (needs --occupation)
  -q, --query <text>       filter the fetched page by keyword (client-side)
      --outsourcing        keep only 業務委託 postings
      --limit <n>          cap results                                 [30]
      --format <fmt>       json | table | plain                        [json]

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart.

  Filters are URL path segments. The site's own ?kw= parameter is accepted and
  ignored, so --query filters what was fetched — one page, 30 postings.

  Unlike HelloWork, postings carry a numeric wage and an explicit 業務委託 flag.
  --outsourcing is the one to reach for when the point is per-unit pay rather
  than an hourly contract.

  A search result has no date, closing date, body or employer link — バイトル
  publishes none of them on a card. detail reads all four from the posting's
  JSON-LD, so it is the only way to tell how old a posting is.

Examples
  # Remote data entry in Tokyo
  bun run src/cli.ts search -p tokyo -o dataentry -c remote --format table

  # Only the 業務委託 ones
  bun run src/cli.ts search -p tokyo -o dataentry -c remote --outsourcing

  # Piecework at home, narrowed by keyword
  bun run src/cli.ts search -p 大阪 -o dataentry -c homework -q 入力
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
  const aliases: Record<string, string> = { p: "prefecture", o: "occupation", c: "condition", q: "query", n: "limit" }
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

/**
 * Flags the command accepts. Anything else is an error rather than a no-op.
 *
 * A caller that passes `--jobage 7` to a portal with no date filter has to be
 * told so. Ignoring it silently returns unfiltered results that read as
 * filtered — the same accepted-and-ignored failure the portals themselves
 * exhibit, and the reason /scrape is told to use each portal's documented
 * interface rather than guess at flags.
 */
const KNOWN_FLAGS: Record<string, readonly string[]> = {
  search: ["prefecture", "occupation", "condition", "query", "outsourcing", "limit", "format"],
  detail: ["format"],
}

function rejectUnknownFlags(command: string, flags: Args): void {
  const known = KNOWN_FLAGS[command]
  if (known === undefined) return
  for (const key of flags.keys()) {
    if (key === "help" || key === "h" || known.includes(key)) continue
    writeError(
      `unknown flag "--${key}" for ${command}; supported: ${known.map((k) => `--${k}`).join(", ")}. ` +
        `バイトル has no such filter — see SKILL.md.`,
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
  if (target === undefined) writeError("detail needs a job id, /jobdetail/<id> path, or URL", "MISSING_ARGUMENT")
  await detail(target, format(flags))
  process.exit(0)
}

const prefecture = flags.get("prefecture")
if (prefecture === undefined) writeError("--prefecture is required", "MISSING_ARGUMENT")

const rawLimit = flags.get("limit")
const limit = rawLimit === undefined ? 30 : Number(rawLimit)
if (!Number.isFinite(limit) || limit < 1) writeError(`--limit must be a positive number, got "${rawLimit}"`, "BAD_FLAG")

const opts: SearchOpts = {
  prefecture,
  occupation: flags.get("occupation"),
  condition: flags.get("condition"),
  query: flags.get("query"),
  outsourcingOnly: flags.has("outsourcing"),
  limit: Math.floor(limit),
  format: format(flags),
}
await search(opts)
