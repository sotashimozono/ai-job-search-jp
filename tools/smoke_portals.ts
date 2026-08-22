#!/usr/bin/env bun
/**
 * Live smoke check for the Japanese portal CLIs: search, then detail the first
 * result, against the real sites.
 *
 * Run by hand, never in CI. Upstream's ci.yml says so explicitly — live portal
 * testing "stays a local, on-demand step", because it hits real servers and is
 * network-flaky. The checked-in suites stub fetch and cover parsing; this covers
 * the one thing they cannot.
 *
 *   bun run tools/smoke_portals.ts            # every JP portal
 *   bun run tools/smoke_portals.ts mamaworks  # one of them
 *
 * WHY THIS EXISTS
 *
 * Every test in this repository stubs `fetch`, on purpose: they must be fast,
 * offline and safe to run in a loop. The cost is that **nothing verifies that a
 * URL search emits is a URL detail can open.** That is not hypothetical —
 * baitoru-search built its posting links as `/job/<id>/`, which 404s on that
 * site, and every result carried a dead link until the payload was compared by
 * hand against what was being returned. A fixture cannot catch that, because the
 * fixture gets written from the same wrong assumption as the code.
 *
 * So this check is deliberately end-to-end and deliberately dumb: ask each
 * portal for one posting, hand the portal its own answer straight back to
 * `detail`, and see whether it recognises it.
 *
 * It also keeps documented examples honest. A posting cited by id in a SKILL.md
 * expires; this composes a live one instead of naming a dead one.
 */

import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

interface Portal {
  name: string
  /** Flags that narrow the search enough to return something quickly. */
  searchArgs: string[]
}

const PORTALS: Portal[] = [
  { name: "hellowork-search", searchArgs: ["-o", "055", "-l", "東京"] },
  { name: "baitoru-search", searchArgs: ["-p", "tokyo", "-o", "dataentry"] },
  { name: "mamaworks-search", searchArgs: ["-c", "data-entry"] },
  { name: "coconala-search", searchArgs: ["-c", "427"] },
  { name: "japan-dev-search", searchArgs: ["-c", "remote"] },
]

// The CLIs throttle within a process, but each invocation here is a new one, so
// the throttle resets. Space the calls out ourselves.
const PAUSE_MS = 3000

const root = fileURLToPath(new URL("..", import.meta.url))
const cliOf = (name: string) => `${root}.agents/skills/${name}/cli/src/cli.ts`

interface Run {
  status: number
  stdout: string
  stderr: string
}

/**
 * `process.execPath`, not the string "bun".
 *
 * On Windows `bun` resolves to bun.cmd, and Node refuses to pass an argument
 * containing a cmd.exe special character to a .bat or .cmd file — the
 * command-injection fix from CVE-2024-27980. HelloWork's detail URL is
 * `…GECA110010.do?screenId=…&action=…&kJNo=…`, so every ampersand in it trips
 * that check and spawnSync throws ERR_INVALID_ARG_VALUE before the process
 * starts. Invoking the bun binary directly sidesteps the .cmd shim entirely.
 */
function run(name: string, args: string[]): Run {
  const r = spawnSync(process.execPath, ["run", cliOf(name), ...args], {
    encoding: "utf8",
    shell: false,
  })
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** First result's id and url, or a string saying why there was none. */
function firstResult(out: string): { id: string | null; url: string | null } | string {
  let parsed: unknown
  try {
    parsed = JSON.parse(out)
  } catch {
    return `search did not emit JSON (${out.slice(0, 80)})`
  }
  const results = (parsed as { results?: unknown }).results
  if (!Array.isArray(results) || results.length === 0) return "search returned no results"
  const first = results[0] as { id?: unknown; url?: unknown }
  return {
    id: typeof first.id === "string" ? first.id : null,
    url: typeof first.url === "string" ? first.url : null,
  }
}

const reason = (r: Run): string => {
  try {
    const e = JSON.parse(r.stderr) as { error?: string; code?: string }
    return `${e.code ?? "?"}: ${(e.error ?? "").slice(0, 70)}`
  } catch {
    return (r.stderr || r.stdout).replace(/\s+/g, " ").slice(0, 80) || `exit ${r.status}`
  }
}

const only = process.argv[2]
const targets = only === undefined ? PORTALS : PORTALS.filter((p) => p.name.startsWith(only))
if (targets.length === 0) {
  process.stderr.write(`no portal matching "${only}"; known: ${PORTALS.map((p) => p.name).join(", ")}\n`)
  process.exit(1)
}

let failed = 0
for (const [i, portal] of targets.entries()) {
  if (i > 0) await sleep(PAUSE_MS)
  const label = portal.name.replace("-search", "").padEnd(11)

  const search = run(portal.name, ["search", ...portal.searchArgs, "--limit", "1", "--format", "json"])
  if (search.status !== 0) {
    console.log(`${label} FAIL  search  ${reason(search)}`)
    failed++
    continue
  }
  const first = firstResult(search.stdout)
  if (typeof first === "string") {
    console.log(`${label} FAIL  search  ${first}`)
    failed++
    continue
  }

  // Hand the portal its own answer back. A url is what a caller would click, so
  // prefer it; fall back to the id for a portal whose url comes back null.
  const target = first.url ?? first.id
  if (target === null) {
    console.log(`${label} FAIL  search  first result carried neither id nor url`)
    failed++
    continue
  }

  await sleep(PAUSE_MS)
  const detail = run(portal.name, ["detail", target, "--format", "json"])
  if (detail.status !== 0) {
    console.log(`${label} FAIL  detail  ${reason(detail)}`)
    console.log(`${" ".repeat(11)}       target was ${target}`)
    failed++
    continue
  }
  console.log(`${label} ok    search→detail  ${String(detail.stdout.length).padStart(6)} bytes  ${target}`)
}

console.log(
  failed === 0
    ? `\nall ${targets.length} portals answered their own url`
    : `\n${failed} of ${targets.length} failed`,
)
process.exit(failed === 0 ? 0 : 1)
