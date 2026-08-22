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
  // process.execPath, not "bun": on Windows that resolves to bun.cmd, and Node
  // refuses to pass an argument containing a cmd.exe special character to a
  // .cmd file (the CVE-2024-27980 fix). A URL with & in it — HelloWork's
  // detail links carry three — throws ERR_INVALID_ARG_VALUE before the
  // process starts. Calling the binary skips the shim.
  const result = spawnSync(process.execPath, ["run", CLI, ...args], {
    encoding: "utf8",
    shell: false,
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
