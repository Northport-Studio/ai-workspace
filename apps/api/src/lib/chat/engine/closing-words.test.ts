import { expect, test } from "bun:test";
import { plainSummary } from "../../containers/helpers.ts";
import { closingWords, withoutNul } from "./helpers.ts";

test("what a tool printed is kept without NUL, which Postgres refuses", () => {
	expect(withoutNul({ type: "tool.end", output: "%PDF\0\0 1.7", list: ["a\0b", 3, null], ok: true })).toEqual({ type: "tool.end", output: "%PDF 1.7", list: ["ab", 3, null], ok: true });
});

test("the closing words are what the agent wrote after its last step", () => {
	expect(closingWords({ blocks: ["I will look.", "Found it.", "It is **drafted**.", "Files are in `a/`."], answerFrom: 2 })).toBe("It is **drafted**.\n\nFiles are in `a/`.");
	// Nothing after the last step: its last words. No step at all: everything.
	expect(closingWords({ blocks: ["I will look.", "All done."], answerFrom: 2 })).toBe("All done.");
	expect(closingWords({ blocks: ["Hello.", "Bye."] })).toBe("Hello.\n\nBye.");
	expect(closingWords({ blocks: [] })).toBeUndefined();
	expect(closingWords({ blocks: ['Done.\n\n```json chat-actions\n[{"kind":"feedback"}]\n```'] })).toBe("Done.");
});

test("a notification says it in one plain line", () => {
	expect(plainSummary("**What it does:** posts the [weather](https://x.y).\n\n- A secret: `HOOK`\n\n```ts\nx\n```")).toBe("What it does: posts the weather. A secret: HOOK");
	expect(plainSummary("one two three", 9)).toBe("one two…");
});
