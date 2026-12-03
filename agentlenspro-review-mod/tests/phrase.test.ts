// Tests of the exported R3 matcher of agentlenspro-review-mod (0.8.0, TRDD-IB3SE3R5), the function the main agent runs over its
// hand-labelled sample of past replies (card item R4). Alone in its file: it imports hooks/register.js directly, as
// tests/register-order.test.ts does, and calls no hook.
import { expect, test } from "claude-code/testing"
// @ts-expect-error -- the hooks module is plain JavaScript, with no declarations for the type-check to read
import { decisionPhrase } from "../hooks/register.js"

const match = decisionPhrase as (text: string, prompt: string | null) => string | null

test("decisionPhrase names the phrase or heading it found in the prose, and null for code, quotes and quoted user text", () => {
  expect(match("From now on I run the linter.", null)).toBe("From now on")
  expect(match("Use the cache instead of the file.", null)).toBe("instead of")
  expect(match("# Decisions\n- keep it", null)).toBe("# Decisions")
  expect(match("**Plan**: three steps", null)).toBe("**Plan")
  expect(match("```\nI decided to keep it\n```", null)).toBe(null)
  expect(match("The flag `change of plan` is unused.", null)).toBe(null)
  expect(match("> new procedure for releases", null)).toBe(null)
  expect(match("You asked \"should I change of plan now\"?", "should I change of plan now")).toBe(null)
  // An unclosed fence hides the rest of the reply: a cut code block is not read as prose.
  expect(match("```\nfrom now on", null)).toBe(null)
  expect(match("Planning the next step.", null)).toBe(null)
})
