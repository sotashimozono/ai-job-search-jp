#!/usr/bin/env bun
import { detail } from "./commands/detail.js"
import { search, type SearchOpts } from "./commands/search.js"
import { REQUEST_INTERVAL_MS, writeError } from "./helpers.js"

const HELP = `hellowork-cli — search HelloWork Internet Service (ハローワークインターネットサービス)

Usage
  bun run src/cli.ts search [options]
  bun run src/cli.ts detail <job-number|url> [--format <fmt>]

Search options
  -o, --occupation <code>  職業分類コード: 中分類 055, or 小分類 055-01
  -l, --location <place>   prefecture: code 01-47/59, romaji (tokyo), or Japanese (東京)
  -q, --query <text>       refine the fetched page by keyword (client-side; see Notes)
      --category <name>    general | newgrad | seasonal | migrant | disability   [general]
      --employment <list>  seishain | fulltime-other | fulltime | parttime | dispatch
      --no-qualification   only postings stating 免許・資格不問
      --no-experience      only postings stating 経験不問
      --no-education       only postings stating 学歴不問
      --sort <order>       score (portal order) | date (newest first)          [score]
      --limit <n>          cap results after filtering                           [50]
      --format <fmt>       json | table | plain                                  [json]
      --jobage <days>      accepted and ignored; the portal exposes no such filter

Notes
  Requests are spaced ${REQUEST_INTERVAL_MS} ms apart and that is not configurable.

  --occupation is the real search axis. It filters server-side across the whole
  corpus, so translate a topic into a code first. The official list, with example
  job titles under each category, is at
  hellowork.mhlw.go.jp/info/mhlw_job_dictionary.html
  Useful ones: 055 飲食物調理, 056 接客・給仕, 111 清掃, 011 事務用機器操作.

  --query filters only what was fetched, because HelloWork's free-word inputs
  reject every form this CLI can construct. Use it to refine an occupation
  search, not instead of one. JSON output reports meta.queryMode when it is in use.

  The --no-* flags select postings that state no bar at all. A posting whose bar
  is soft (資格は尚可) is excluded along with the hard ones, so leave them off
  when you intend to judge the requirement text yourself.

Examples
  bun run src/cli.ts search -o 055 -l 東京 --employment parttime --format table
  bun run src/cli.ts search -o 056 -l tokyo --no-qualification --no-experience
  bun run src/cli.ts search -o 055-01 -l 大阪 -q 居酒屋
  bun run src/cli.ts detail 13010-91690661
`
type Args = Map<string, string>

function parseArgs(argv: string[]): { positional: string[]; flags: Args } {
  const flags: Args = new Map()
  const positional: string[] = []
  const aliases: Record<string, string> = { q: "query", l: "location", n: "limit", o: "occupation" }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === undefined) continue
    if (!token.startsWith("-")) {
      positional.push(token)
      continue
    }
    const name = token.replace(/^--?/, "")
    const key = aliases[name] ?? name
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith("-")) {
      flags.set(key, next)
      i++
    } else {
      flags.set(key, "true")
    }
  }
  return { positional, flags }
}

function numeric(flags: Args, key: string, fallback: number): number {
  const raw = flags.get(key)
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 1) {
    writeError(`--${key} must be a positive number, got "${raw}"`, "BAD_FLAG")
  }
  return Math.floor(value)
}

function format(flags: Args): "json" | "table" | "plain" {
  const raw = flags.get("format") ?? "json"
  if (raw !== "json" && raw !== "table" && raw !== "plain") {
    writeError(`--format must be json, table or plain, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

/** Flags each command acts on. Anything outside these and IGNORED_FLAGS is an error. */
const KNOWN_FLAGS: Record<string, readonly string[]> = {
  search: [
    "query", "location", "occupation", "category", "employment",
    "no-qualification", "no-experience", "no-education", "sort", "limit", "format",
  ],
  detail: ["format"],
}

function sortOrder(flags: Args): "score" | "date" {
  const raw = flags.get("sort") ?? "score"
  if (raw !== "score" && raw !== "date") {
    writeError(`--sort must be score or date, got "${raw}"`, "BAD_FLAG")
  }
  return raw
}

/**
 * Accepted for compatibility, but the portal cannot honour them.
 *
 * /scrape applies recency filtering with each portal's documented flag, and
 * `--jobage` is the one it reaches for; rejecting it outright would break the
 * scrape. Accepting it in silence is worse — the caller gets unfiltered results
 * that read as filtered. So it is accepted and echoed back in
 * `meta.ignoredFlags`, which is the only way the caller learns the filter did
 * not apply.
 */
const IGNORED_FLAGS: Record<string, readonly string[]> = {
  search: ["jobage"],
  detail: [],
}

function checkFlags(command: string, flags: Args): string[] {
  const known = KNOWN_FLAGS[command]
  if (known === undefined) return []
  const ignorable = IGNORED_FLAGS[command] ?? []
  const ignored: string[] = []
  for (const key of flags.keys()) {
    if (key === "help" || key === "h" || known.includes(key)) continue
    if (ignorable.includes(key)) { ignored.push(key); continue }
    writeError(
      `unknown flag "--${key}" for ${command}; supported: ${known.map((k) => `--${k}`).join(", ")}. ` +
        `HelloWork has no such filter — see SKILL.md.`,
      "UNKNOWN_FLAG",
    )
  }
  return ignored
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
const ignoredFlags = checkFlags(command ?? "", flags)

if (command === "search") {
  const employment = (flags.get("employment") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  const opts: SearchOpts = {
    ignoredFlags,
    sort: sortOrder(flags),
    query: flags.get("query"),
    location: flags.get("location"),
    occupation: flags.get("occupation"),
    category: flags.get("category") ?? "general",
    employment,
    noQualification: flags.has("no-qualification"),
    noExperience: flags.has("no-experience"),
    noEducation: flags.has("no-education"),

    limit: numeric(flags, "limit", 50),
    format: format(flags),
  }
  await search(opts)
} else if (command === "detail") {
  const target = positional[0]
  if (target === undefined) writeError("detail needs a job number or a detail URL", "MISSING_ARGUMENT")
  await detail(target, format(flags))
} else {
  writeError(`unknown command "${command}"; expected search or detail`, "UNKNOWN_COMMAND")
}
