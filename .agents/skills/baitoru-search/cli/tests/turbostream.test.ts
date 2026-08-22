import { describe, expect, test } from "bun:test"
import { decode, extractChunks, firstValue, joinChunks, resolve } from "../src/turbostream.js"

// The wire format: a flat array where objects are index-to-index pairs.
// Index 0 is the root. Strings and numbers sit in the array as literals.
const FLAT = [
  { _1: 2 },          // 0: root -> { salary: [...] }
  "salary",           // 1
  [5, 6],             // 2: two bands
  "type",             // 3
  "minAmount",        // 4
  { _3: 7, _4: 8 },   // 5: { type: "時給", minAmount: 1250 }
  { _3: 9, _4: -1 },  // 6: { type: "日給", minAmount: null }
  "時給",              // 7
  1250,               // 8
  "日給",              // 9
]

describe("reference resolution", () => {
  test("resolves keys and values through the flat array", () => {
    expect(resolve(FLAT[0], FLAT)).toEqual({ salary: [
      { type: "時給", minAmount: 1250 },
      { type: "日給", minAmount: null },
    ] })
  })

  // The bug this guards: dereferencing a number twice. flat[8] is 1250, and
  // treating that as another index walks off the array and yields undefined,
  // so the amount vanishes while the string next to it survives.
  test("dereferences a number exactly once", () => {
    expect(resolve(8, FLAT)).toBe(1250)
  })

  test("keeps a string reference working", () => {
    expect(resolve(7, FLAT)).toBe("時給")
  })

  test("treats a negative index as absent", () => {
    expect(resolve(-1, FLAT)).toBeNull()
  })

  test("does not run away on a cyclic reference", () => {
    const cyclic = [{ _1: 0 }, "self"]
    expect(() => resolve(cyclic[0], cyclic)).not.toThrow()
  })
})

describe("chunk extraction", () => {
  const page = `<script>window.__reactRouterContext.streamController.enqueue("[{");</script>
<script>window.__reactRouterContext.streamController.enqueue("}]");</script>`

  test("collects chunks in order", () => {
    expect(extractChunks(page)).toEqual(['[{', '}]'])
  })

  test("returns nothing when the payload is absent", () => {
    expect(extractChunks("<html></html>")).toEqual([])
    expect(joinChunks([])).toBe("")
    expect(decode("<html></html>")).toBeNull()
  })
})

describe("first value", () => {
  // Several JSON values are concatenated; only the first carries route data.
  test("stops at the end of the first array", () => {
    expect(firstValue('[1,2,3]["ignored"]')).toEqual([1, 2, 3])
  })

  test("is not fooled by brackets inside strings", () => {
    expect(firstValue('["a]b","c"]rest')).toEqual(["a]b", "c"])
  })

  test("returns empty on malformed input", () => {
    expect(firstValue("[1,2")).toEqual([])
  })
})
