import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

export interface CLIRun {
  status: number
  stdout: string
  stderr: string
}

// fileURLToPath, not URL.pathname: on Windows the latter yields "/C:/…", with a
// leading slash that bun cannot resolve.
const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url))

/** Invoke the CLI the way a user would, so flag parsing is covered too. */
export function runCLI(args: string[]): CLIRun {
  const result = spawnSync("bun", ["run", CLI, ...args], {
    encoding: "utf8",
  })
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  }
}

/** Parse stdout as JSON, failing loudly with the raw text when it is not. */
export function parseJSON(stdout: string): unknown {
  try {
    return JSON.parse(stdout)
  } catch {
    throw new Error(`expected JSON on stdout, got: ${stdout.slice(0, 400)}`)
  }
}
