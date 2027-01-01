// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, it } from "bun:test";
import { canvasBlockId, enclosingSymbol, ItemCode, languageLabel, lineLink, presenceOf, selectionQuestion } from "./item-code.svelte.ts";

const SOURCE = [
	"import { a } from './a';", // 1
	"", // 2
	"export class Recorder {", // 3
	"  start() {", // 4
	"    if (a) {", // 5
	"      go();", // 6
	"    }", // 7
	"  }", // 8
	"}", // 9
	"", // 10
	"export async function onHotReload(event) {", // 11
	"  const x = 1;", // 12
	"}", // 13
	"const pick = (n: number) => n + 1;", // 14
].join("\n");

describe("enclosingSymbol", () => {
	it("names the method or function the caret is in", () => {
		expect(enclosingSymbol(SOURCE, 6)).toBe("start()");
		expect(enclosingSymbol(SOURCE, 12)).toBe("onHotReload()");
		expect(enclosingSymbol(SOURCE, 11)).toBe("onHotReload()");
		expect(enclosingSymbol(SOURCE, 14)).toBe("pick()");
	});
	it("names the class between its methods, and nothing at the top level", () => {
		expect(enclosingSymbol(SOURCE, 4)).toBe("start()");
		expect(enclosingSymbol(SOURCE, 3)).toBe("Recorder");
		expect(enclosingSymbol(SOURCE, 1)).toBeNull();
		expect(enclosingSymbol("", 1)).toBeNull();
	});
});

const container = (over: Partial<Parameters<typeof presenceOf>[0] & object> = {}) =>
	({ agentState: "running", activity: null, testRuns: [], progress: null, chatId: "chat_1", agent: { provider: "claude", model: null, effort: null }, ...over }) as NonNullable<Parameters<typeof presenceOf>[0]>;

describe("presenceOf", () => {
	it("is null while the agent is idle", () => {
		expect(presenceOf(container({ agentState: "idle" }), null)).toBeNull();
		expect(presenceOf(null, null)).toBeNull();
	});
	it("counts a running test run", () => {
		const run = { state: "running", label: "tests", passed: 2, failed: 0, skipped: 0, total: 5, startedAt: "2026-01-01" };
		expect(presenceOf(container({ testRuns: [run as never] }), "gpu-box")).toEqual({ who: "Claude", provider: "claude", doing: "running tests 3 of 5", where: "gpu-box", percent: 40, pausable: true });
	});
	it("falls back to the activity line and the plan's steps", () => {
		const progress = { phases: [{ title: null, steps: [{ status: "done" }, { status: "pending" }] }], lastAction: null };
		expect(presenceOf(container({ activity: { text: "Editing recorder.ts", steps: [], writingSpec: false }, progress: progress as never }), null)).toEqual({ who: "Claude", provider: "claude", doing: "editing recorder.ts", where: null, percent: 50, pausable: true });
	});
	it("cannot pause an agent waiting for an answer", () => {
		expect(presenceOf(container({ agentState: "awaiting_input" }), null)?.pausable).toBe(false);
	});
});

describe("small readings", () => {
	it("finds a canvas note's block id", () => {
		expect(canvasBlockId("canvas/blk_89r3wgw.md")).toBe("blk_89r3wgw");
		expect(canvasBlockId("src/blk_89r3wgw.md")).toBeNull();
	});
	it("fences the selection with its place", () => {
		expect(selectionQuestion("src/a.ts", { from: 3, to: 4 }, "x\ny\n")).toBe("About `src/a.ts:3-4`:\n\n```ts\nx\ny\n```\n\n");
	});
	it("links to a line, keeping the root", () => {
		expect(lineLink(new URL("https://y.dev/o/P/code?root=r&path=old"), "src/a.ts", 9)).toBe("https://y.dev/o/P/code?root=r&path=src%2Fa.ts&line=9");
	});
});

describe("ItemCode", () => {
	it("reads the item once per key and says when there is none", async () => {
		let calls = 0;
		const code = new ItemCode({ lookup: async () => (calls++, null), pause: async () => {} });
		await code.load("org", "SHED-41");
		await code.load("org", "SHED-41");
		expect(calls).toBe(1);
		expect(code.error).toBe("No item SHED-41");
	});
});

describe("languageLabel", () => {
	it("names a file's language by its extension", () => {
		expect(languageLabel("src/app.ts")).toBe("TypeScript");
		expect(languageLabel("lib/Page.svelte")).toBe("Svelte");
		expect(languageLabel("Dockerfile")).toBe("Dockerfile");
		expect(languageLabel("LICENSE")).toBe("Plain text");
	});
});
