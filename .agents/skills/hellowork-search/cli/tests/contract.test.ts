import { afterEach, describe, expect, test } from "bun:test"
import { getPage, REQUEST_TIMEOUT_MS } from "../src/helpers.js"
import { parseJSON, runCLI } from "./helpers.js"

// ---------------------------------------------------------------- CLI contract

describe("CLI contract", () => {
  test("--help prints to stdout and exits 0", () => {
    const run = runCLI(["--help"])
    expect(run.status).toBe(0)
    expect(run.stdout).toContain("Usage")
    expect(run.stderr).toBe("")
  })

  test("no arguments prints help rather than erroring", () => {
    expect(runCLI([]).status).toBe(0)
  })

  // Errors belong on stderr as one JSON object, so a caller can parse stdout
  // unconditionally and never mistake a failure for an empty result set.
  test("an unknown command errors on stderr, leaving stdout empty", () => {
    const run = runCLI(["browse"])
    expect(run.status).toBe(1)
    expect(run.stdout).toBe("")
    expect(parseJSON(run.stderr)).toEqual({
      error: 'unknown command "browse"; expected search or detail',
      code: "UNKNOWN_COMMAND",
    })
  })

  test("detail without a target fails before making a request", () => {
    const run = runCLI(["detail"])
    expect(run.status).toBe(1)
    expect(run.stdout).toBe("")
    expect((parseJSON(run.stderr) as { code: string }).code).toBe("MISSING_ARGUMENT")
  })

  /*
   * HelloWork's own detail links carry three ampersands:
   *   …GECA110010.do?screenId=…&action=dispDetailBtn&kJNo=…
   *
   * On Windows, spawning "bun" resolves to bun.cmd, and Node refuses to pass an
   * argument containing a cmd.exe special character to a .cmd file — the
   * CVE-2024-27980 fix. That threw ERR_INVALID_ARG_VALUE before the process even
   * started, so a caller could not hand a search result straight to detail. The
   * helper spawns process.execPath directly now; this pins that it works.
   *
   * The flag is bogus on purpose. The assertion is that the CLI ran and parsed
   * its arguments, not that the URL resolves — that would need the network.
   */
  test("an argument containing ampersands reaches the CLI", () => {
    const url = "https://www.hellowork.mhlw.go.jp/kensaku/GECA110010.do"
      + "?screenId=GECA110010&action=dispDetailBtn&kJNo=1307056822261"
    const run = runCLI(["detail", url, "--radius", "5"])
    expect(run.status).toBe(1)
    expect((parseJSON(run.stderr) as { code: string }).code).toBe("UNKNOWN_FLAG")
  })

  test("every error payload is a single line of {error, code}", () => {
    for (const args of [["browse"], ["detail"], ["search", "--format", "xml"]]) {
      const run = runCLI(args)
      expect(run.stderr.trimEnd().split("\n")).toHaveLength(1)
      expect(Object.keys(parseJSON(run.stderr) as object).sort()).toEqual(["code", "error"])
    }
  })
})

// ------------------------------------------------------------ flag validation

describe("flag validation", () => {
  test("a guessed flag is rejected", () => {
    const run = runCLI(["search", "--radius", "5"])
    expect(run.status).toBe(1)
    expect(run.stdout).toBe("")
    const payload = parseJSON(run.stderr) as { error: string; code: string }
    expect(payload.code).toBe("UNKNOWN_FLAG")
    expect(payload.error).toContain("--radius")
  })

  test("the rejection names the flags that do exist", () => {
    const { error } = parseJSON(runCLI(["search", "--radius", "5"]).stderr) as { error: string }
    for (const flag of ["--query", "--location", "--occupation", "--employment", "--sort", "--limit", "--format"]) {
      expect(error).toContain(flag)
    }
  })

  test("--sort takes score or date and nothing else", () => {
    expect((parseJSON(runCLI(["search", "--sort", "newest"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  /*
   * --jobage is the one flag /scrape reaches for on every portal. HelloWork
   * exposes no date filter, so it is accepted — rejecting it would break the
   * scrape — and reported in meta.ignoredFlags instead.
   *
   * Reaching the --format check proves --jobage cleared validation, and does so
   * without a request: BAD_FLAG here means the flag was accepted, UNKNOWN_FLAG
   * would mean it was not.
   */
  test("--jobage is accepted rather than rejected", () => {
    const run = runCLI(["search", "--jobage", "7", "--format", "xml"])
    expect((parseJSON(run.stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  test("detail rejects search-only flags", () => {
    const run = runCLI(["detail", "13010-91690661", "--location", "東京"])
    expect((parseJSON(run.stderr) as { code: string }).code).toBe("UNKNOWN_FLAG")
  })

  test("--jobage is search-only", () => {
    const run = runCLI(["detail", "13010-91690661", "--jobage", "7"])
    expect((parseJSON(run.stderr) as { code: string }).code).toBe("UNKNOWN_FLAG")
  })

  test("a bad --format is caught before any request", () => {
    expect((parseJSON(runCLI(["search", "--format", "xml"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  test("a non-numeric --limit is caught before any request", () => {
    expect((parseJSON(runCLI(["search", "--limit", "many"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  test("--help is never treated as unknown", () => {
    expect(runCLI(["search", "--help"]).status).toBe(0)
  })
})

// ------------------------------------------------- retry, backoff and timeout

const realFetch = globalThis.fetch
const realSetTimeout = globalThis.setTimeout

afterEach(() => {
  globalThis.fetch = realFetch
  globalThis.setTimeout = realSetTimeout
})

/** Replay a fixed sequence of responses, repeating the last one. */
function stubFetch(statuses: number[]): { calls: () => number; inits: RequestInit[] } {
  let calls = 0
  const inits: RequestInit[] = []
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    inits.push(init ?? {})
    const status = statuses[Math.min(calls, statuses.length - 1)] ?? 200
    calls++
    return Promise.resolve(new Response(status === 200 ? "<html>ok</html>" : "", { status }))
  }) as unknown as typeof fetch
  return { calls: () => calls, inits }
}

/** Collapse throttle and backoff waits so the suite does not sit for a minute. */
function instantTimers(): void {
  globalThis.setTimeout = ((fn: () => void) => realSetTimeout(fn, 0)) as unknown as typeof setTimeout
}

const PAGE = "https://www.hellowork.mhlw.go.jp/kensaku/GECA110010.do"

describe("retry and backoff", () => {
  test("retries a 429 and returns the body that follows", async () => {
    instantTimers()
    const stub = stubFetch([429, 200])
    expect(await getPage(PAGE)).toBe("<html>ok</html>")
    expect(stub.calls()).toBe(2)
  })

  test("retries a 503", async () => {
    instantTimers()
    const stub = stubFetch([503, 503, 200])
    await getPage(PAGE)
    expect(stub.calls()).toBe(3)
  })

  // A 404 is an answer, not a failure: a filled vacancy must not cost seven
  // requests and a hard error.
  test("treats 404 as an empty page without retrying", async () => {
    instantTimers()
    const stub = stubFetch([404])
    expect(await getPage(PAGE)).toBe("")
    expect(stub.calls()).toBe(1)
  })

  test("does not retry a plain 4xx", async () => {
    instantTimers()
    const stub = stubFetch([400])
    const exit = process.exit
    process.exit = ((code: number) => { throw new Error(`exit ${code}`) }) as never
    try {
      await expect(getPage(PAGE)).rejects.toThrow("exit 1")
    } finally {
      process.exit = exit
    }
    expect(stub.calls()).toBe(1)
  })
})

describe("request timeout", () => {
  test("every request carries an AbortSignal", async () => {
    instantTimers()
    const stub = stubFetch([200])
    await getPage(PAGE)
    expect(stub.inits[0]?.signal).toBeInstanceOf(AbortSignal)
  })

  test("the timeout is a finite number of milliseconds", () => {
    expect(REQUEST_TIMEOUT_MS).toBeGreaterThan(0)
    expect(Number.isFinite(REQUEST_TIMEOUT_MS)).toBe(true)
  })
})
