import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { claudeScreenReply } from "./adapters/claude.ts";
import { overlap, ScreenReply } from "./screen.ts";

/**
 * The real Claude Code TUI's output on a PTY (`__fixtures__/claude-tui-*.jsonl`, recorded against a stand-in for the
 * Messages API): a first line with its size, then what it printed (`d`) and what was typed (`in`), with times in ms.
 */
type Entry = { t: number; d?: string; in?: string };
function fixture(name: string): { size: { cols: number; rows: number }; entries: Entry[] } {
	const [size, ...entries] = readFileSync(join(import.meta.dir, "adapters", "__fixtures__", `claude-tui-${name}.jsonl`), "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line));
	return { size, entries };
}

/** Plays a recording through the follower, reading the screen after every chunk; `at` runs before the chunk at that time. */
async function replay(name: string, at: (entry: Entry, reply: ScreenReply) => void = () => {}): Promise<{ sent: string[]; reply: ScreenReply }> {
	const { size, entries } = fixture(name);
	const sent: string[] = [];
	const reply = new ScreenReply(size, claudeScreenReply, (text) => sent.push(text));
	for (const entry of entries) {
		at(entry, reply);
		// The prompt is sent: the transcript has it a moment later, and the CLI answers from then on.
		if (entry.in === "\r") reply.arm();
		if (entry.d) {
			await reply.write(entry.d);
			reply.read();
		}
	}
	return { sent, reply };
}

const REPLY = [
	"Here is the plan for the asset library:\n\n",
	"1. Add a bulk bar above the grid.\n",
	"2. Keep the selection when the page changes.\n",
	"3. Show how many assets are selected.\n\n",
];

describe("the reply a TUI writes, from its screen", () => {
	test("claude: each row goes out once it settled, the last one is held back", async () => {
		const { sent, reply } = await replay("reply");
		expect(sent).toEqual([
			...REPLY,
			"The change touches apps/web/src/routes/assets/+page.svelte and nothing else. A long line follows,\n",
			"so that it wraps on a narrow terminal and the follower has to join wrapped rows back together into\n",
			"one paragraph of text.\n\n",
			"const selected = new Set<string>();\n\n",
		]);
		expect(sent.join("")).not.toContain("That is all.");
		reply.dispose();
	});

	test("claude: a reply taller than the screen goes on from where the visible rows overlap what was sent", async () => {
		const { sent, reply } = await replay("scroll");
		expect(sent).toEqual([
			...REPLY,
			"The change touches apps/web/src/routes/assets/+page.svelte\n",
			"and nothing else. A long line follows, so that it wraps\n",
			"on a narrow terminal and the follower has to join wrapped\n",
			"rows back together into one paragraph of text.\n\n",
			"const selected = new Set<string>();\n\n",
		]);
		reply.dispose();
	});

	for (const name of ["tool", "light"]) {
		test(`claude (${name === "light" ? "light theme" : "dark theme"}): a tool's rows are not the reply's, and the block after the tool is a new one`, async () => {
			let toolAt = 0;
			const { sent, reply } = await replay(name, (entry, reply) => {
				if (entry.d?.includes("⎿") && !toolAt) toolAt = entry.t;
				// The transcript has the first block about when the tool's row shows, a little after the screen.
				if (toolAt > 0 && entry.t > toolAt + 300) {
					reply.close("Let me run a command first.");
					toolAt = -1;
				}
			});
			expect(sent).toEqual(["The command printed hi. Everything works as it should, and the reply goes on for a while after the\n"]);
			reply.dispose();
		});
	}

	test("a block the transcript has is not sent again when the screen draws it anew", async () => {
		const { sent, reply } = await replay("reply");
		reply.close("Here is the plan for the **asset library**:\n\n1. Add a bulk bar above the grid.");
		const count = sent.length;
		// The same answer drawn again from the start (a viewer attached and the TUI repainted).
		for (const entry of fixture("reply").entries) {
			if (!entry.d) continue;
			await reply.write(entry.d);
			reply.read();
		}
		expect(sent).toHaveLength(count);
		reply.dispose();
	});

	test("nothing is sent while the CLI is not answering", async () => {
		const { size, entries } = fixture("reply");
		const sent: string[] = [];
		const reply = new ScreenReply(size, claudeScreenReply, (text) => sent.push(text));
		for (const entry of entries) {
			if (!entry.d) continue;
			await reply.write(entry.d);
			reply.read();
		}
		expect(sent).toEqual([]);
		reply.dispose();
	});

	test("rows that scrolled off are joined by an overlap that holds text", () => {
		expect(overlap(["a", "b", "c"], ["b", "c", "d"])).toBe(2);
		expect(overlap(["a", "", ""], ["", "", "d"])).toBe(-1);
		expect(overlap(["a", "b"], ["x", "y"])).toBe(-1);
	});
});
