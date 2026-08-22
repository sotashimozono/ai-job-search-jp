import { afterEach, describe, expect, test } from "bun:test"
import { BASE, getPage, REQUEST_TIMEOUT_MS } from "../src/helpers.js"
import { parseJSON, runCLI } from "./helpers.js"

// ---------------------------------------------------------------- CLI contract

describe("CLI contract", () => {
  test("--help prints to stdout and exits 0", () => {
    const run = runCLI(["--help"])
    expect(run.status).toBe(0)
    expect(run.stdout).toContain("Usage")
    expect(run.stderr).toBe("")
  })

  test("the help text lists the verified category ids", () => {
    const { stdout } = runCLI(["--help"])
    expect(stdout).toContain("427")
    expect(stdout).toContain("資料・企画書作成")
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

  test("a target with no digits fails before making a request", () => {
    expect((parseJSON(runCLI(["detail", "abc"]).stderr) as { code: string }).code).toBe("BAD_TARGET")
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
  // /scrape reaches for --jobage on every portal. coconala has no date filter —
  // a card carries no posting date at all — so accepting it would return
  // unfiltered results that read as filtered.
  test("an unsupported filter is rejected, not ignored", () => {
    const run = runCLI(["search", "--jobage", "7"])
    expect(run.status).toBe(1)
    expect(run.stdout).toBe("")
    const payload = parseJSON(run.stderr) as { error: string; code: string }
    expect(payload.code).toBe("UNKNOWN_FLAG")
    expect(payload.error).toContain("--jobage")
  })

  test("the rejection names the flags that do exist", () => {
    const { error } = parseJSON(runCLI(["search", "--radius", "5"]).stderr) as { error: string }
    for (const flag of ["--category", "--query", "--sort", "--page", "--limit", "--format"]) {
      expect(error).toContain(flag)
    }
  })

  test("detail rejects search-only flags", () => {
    const run = runCLI(["detail", "5226068", "--category", "427"])
    expect((parseJSON(run.stderr) as { code: string }).code).toBe("UNKNOWN_FLAG")
  })

  // The axis here is proposals, not date: a card has no posting date to sort on.
  test("--sort takes score or proposals and nothing else", () => {
    expect((parseJSON(runCLI(["search", "--sort", "date"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  // A name would have to be guessed into an id, and this repository already
  // guessed nine occupation codes from their names and got seven wrong.
  test("--category refuses a name and names the ids it knows", () => {
    const run = runCLI(["search", "--category", "資料作成"])
    const payload = parseJSON(run.stderr) as { error: string; code: string }
    expect(payload.code).toBe("BAD_FLAG")
    expect(payload.error).toContain("427")
  })

  test("a bad --format is caught before any request", () => {
    expect((parseJSON(runCLI(["search", "--format", "xml"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  test("a non-numeric --limit is caught before any request", () => {
    expect((parseJSON(runCLI(["search", "--limit", "many"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
  })

  test("--page must be positive", () => {
    expect((parseJSON(runCLI(["search", "--page", "0"]).stderr) as { code: string }).code).toBe("BAD_FLAG")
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

describe("retry and backoff", () => {
  test("retries a 429 and returns the body that follows", async () => {
    instantTimers()
    const stub = stubFetch([429, 200])
    expect(await getPage(`${BASE}/requests`)).toBe("<html>ok</html>")
    expect(stub.calls()).toBe(2)
  })

  test("retries a 503", async () => {
    instantTimers()
    const stub = stubFetch([503, 503, 200])
    await getPage(`${BASE}/requests`)
    expect(stub.calls()).toBe(3)
  })

  // A 404 is an answer, not a failure: a closed request must not cost seven
  // requests and a hard error.
  test("treats 404 as an empty page without retrying", async () => {
    instantTimers()
    const stub = stubFetch([404])
    expect(await getPage(`${BASE}/requests/1`)).toBe("")
    expect(stub.calls()).toBe(1)
  })

  test("does not retry a plain 4xx", async () => {
    instantTimers()
    const stub = stubFetch([400])
    const exit = process.exit
    process.exit = ((code: number) => { throw new Error(`exit ${code}`) }) as never
    try {
      await expect(getPage(`${BASE}/requests`)).rejects.toThrow("exit 1")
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
    await getPage(`${BASE}/requests`)
    expect(stub.inits[0]?.signal).toBeInstanceOf(AbortSignal)
  })

  test("the timeout is a finite number of milliseconds", () => {
    expect(REQUEST_TIMEOUT_MS).toBeGreaterThan(0)
    expect(Number.isFinite(REQUEST_TIMEOUT_MS)).toBe(true)
  })
})
