// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { activeTurn, activityLines, activitySummary, chatTurns, completedAgents, mergeLiveText, shapeStep, splitCommand } from "./feed.ts";

describe("mergeLiveText", () => {
	test("skips the pieces the fresh copy already has and appends the rest", () => {
		// The socket delivered "is ", "a ", "reply" while the request was out; the server had answered after "a ".
		expect(mergeLiveText("Here is a ", ["is ", "a ", "reply"])).toBe("Here is a reply");
		// Everything that arrived was already in the copy.
		expect(mergeLiveText("Here is a reply", ["a ", "reply"])).toBe("Here is a reply");
		// Nothing of it was.
		expect(mergeLiveText("Here ", ["is ", "a "])).toBe("Here is a ");
		expect(mergeLiveText("", [])).toBe("");
	});

	test("prefers the longest overlap when a piece repeats", () => {
		expect(mergeLiveText("ha ha ", ["ha ", "ha ", "ho"])).toBe("ha ha ho");
	});
});

describe("activitySummary", () => {
	test("counts steps by kind in one line", () => {
		const steps = (kinds: string) => kinds.split("").map((k) => ({ kind: ({ r: "read", e: "edit", x: "run", s: "search", o: "other" } as const)[k as "r"]! }));
		expect(activitySummary(steps("rrreex"))).toBe("3 read, 2 edited, 1 command");
		expect(activitySummary(steps("e"))).toBe("1 edited");
		expect(activitySummary(steps("xxs"))).toBe("2 commands, 1 search");
		expect(activitySummary(steps("o"))).toBe("1 step");
		expect(activitySummary([])).toBe("No steps");
	});

	test("says how the turn's tests came out", () => {
		expect(activitySummary([{ kind: "read" }, { kind: "edit" }], { passed: 14, failed: 0, unit: "tests" })).toBe("1 read, 1 edited, 14 tests pass");
		expect(activitySummary([{ kind: "run" }], { passed: 13, failed: 1, unit: "tests" })).toBe("1 command, 1 test fails");
	});
});

describe("activityLines", () => {
	test("counts the lines an edit added and removed, not the ones both sides share", () => {
		expect(activityLines([{ changes: [{ file: "a", old: "a\nb\nc", new: "a\nB\nB2\nc" }] }, { changes: [{ file: "n", old: "", new: "1\n2" }] }])).toEqual({ added: 4, removed: 1 });
		expect(activityLines([{}])).toBeNull();
	});
});

describe("splitCommand", () => {
	test("takes a leading cd as the folder and cuts the rest at &&", () => {
		expect(splitCommand(`cd ~/workspace/okay/ai-workspace && git add a.svelte && git commit -m "Marquee: a && b"`)).toEqual({
			folder: { name: "ai-workspace", path: "~/workspace/okay/ai-workspace" },
			commands: ["git add a.svelte", `git commit -m "Marquee: a && b"`],
		});
		expect(splitCommand(`cd "/tmp/my dir/" && ls`)).toEqual({ folder: { name: "my dir", path: "/tmp/my dir/" }, commands: ["ls"] });
	});

	test("leaves a command without one alone", () => {
		expect(splitCommand("bun run typecheck")).toEqual({ commands: ["bun run typecheck"] });
		expect(splitCommand("cd apps/web")).toEqual({ commands: ["cd apps/web"] });
		expect(splitCommand("echo $(cd a && pwd) && ls")).toEqual({ commands: ["echo $(cd a && pwd)", "ls"] });
	});
});

describe("shapeStep", () => {
	test("a shell call says what ran, with the folder apart", () => {
		const one = shapeStep({ kind: "run", label: "Ran cd ~/w/repo && bun run typecheck", detail: "cd ~/w/repo && bun run typecheck", done: false });
		expect(one).toMatchObject({ label: "Running", detail: "bun run typecheck", folder: { name: "repo" }, command: "cd ~/w/repo && bun run typecheck" });
		const two = shapeStep({ kind: "run", label: "Ran …", detail: "cd ~/w/repo && git add . && git commit -m x", done: true });
		expect(two).toMatchObject({ label: "Ran 2 commands", commands: ["git add .", "git commit -m x"] });
		expect(two.detail).toBeUndefined();
	});

	test("an edit that puts questions into a doc says it asked there, and the summary counts the questions", () => {
		const fence = (id: string) => `\`\`\`question\nid: ${id}\nchat: chat_1\nWhere should research live?\n- Under the board\n- Under the doc\n\`\`\``;
		const input = JSON.stringify({ file_path: "docs/rethinking.md", old_string: "## Open questions\n", new_string: `## Open questions\n\n${fence("q1")}\n\n${fence("q2")}\n` });
		const asked = shapeStep({ kind: "edit" as const, label: "Edited rethinking.md", detail: "docs/rethinking.md", input, done: true });
		expect(asked).toMatchObject({ label: "Asked in the doc", detail: "Open questions · 2", asked: 2 });
		expect(activitySummary([{ kind: "read" }, { kind: "read" }, { kind: "edit" }, asked])).toBe("2 read, 1 edited, 2 questions asked");
	});

	test("an edit shows what it replaced: an edit tool's strings, a write's content, a yard edit's blocks", () => {
		const edit = (input: string) => shapeStep({ kind: "edit" as const, label: "Edited", detail: "a.ts", input, done: true }).changes;
		expect(edit(JSON.stringify({ file_path: "a.ts", old_string: "x = 1", new_string: "x = 2" }))).toEqual([{ file: "a.ts", old: "x = 1", new: "x = 2" }]);
		expect(edit(JSON.stringify({ file_path: "a.ts", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "" }] }))).toEqual([
			{ file: "a.ts", old: "a", new: "b" },
			{ file: "a.ts", old: "c", new: "" },
		]);
		expect(edit(JSON.stringify({ file_path: "new.ts", content: "export {};\n" }))).toEqual([{ file: "new.ts", old: "", new: "export {};\n" }]);
		const request = "yard edit <<'EOF'\n<<<<edit a.ts\none\ntwo\n====edit\n1\n>>>>edit\n<<<<edit --all src/**/*.ts\nold\n====edit\n>>>>edit\nEOF";
		const blocks = [
			{ file: "a.ts", old: "one\ntwo", new: "1" },
			{ file: "src/**/*.ts", old: "old", new: "" },
		];
		// Claude's Bash input (JSON), and Codex's command line as it ran.
		expect(edit(JSON.stringify({ command: request, description: "Rename" }))).toEqual(blocks);
		expect(edit(`bash -lc '${request}'`)).toEqual(blocks);
		// Anything else keeps its raw input.
		expect(edit(JSON.stringify({ file_path: "a.ts" }))).toBeUndefined();
		expect(edit("not json")).toBeUndefined();
	});

	test("a sent message names who it went to and shows what it says", () => {
		const step = { kind: "other", label: "SendMessage", input: JSON.stringify({ to: "agent-1", message: "Reuse the Modal." }), done: true };
		expect(shapeStep(step, [{ id: "agent-1", description: "Org settings as a dialog" }])).toMatchObject({ label: "Sent a message to", detail: "Org settings as a dialog", message: "Reuse the Modal.", thread: "agent-1" });
		expect(shapeStep(step)).toMatchObject({ label: "Sent a message to", detail: "agent-1", message: "Reuse the Modal." });
		expect(shapeStep({ kind: "other", label: "Updated the plan", input: "{}" }).label).toBe("Updated the plan");
	});
});

describe("completedAgents", () => {
	test("counts the agents that ended, and how", () => {
		const of = (...status: string[]) => status.map((s) => ({ status: s }));
		expect(completedAgents(of("running", "completed", "completed", "failed"))).toEqual({ count: 3, label: "View 3 completed agents", tally: "2 done, 1 failed" });
		expect(completedAgents(of("stopped"))).toEqual({ count: 1, label: "View 1 completed agent", tally: "1 stopped" });
		expect(completedAgents(of("running"))).toBeNull();
	});
});

describe("chatTurns", () => {
	const base = { attachments: [] as string[], createdAt: "2026-11-02T09:12:00" };
	test("one per person's message, labelled with its first line of words", () => {
		const turns = chatTurns([
			{ ...base, id: "a", role: "user", text: "\n  \nFirst line\nSecond" },
			{ ...base, id: "b", role: "agent", text: "A reply" },
			{ ...base, id: "c", role: "system", text: "A line" },
		]);
		expect(turns).toEqual([{ id: "a", label: "First line", time: "09:12", author: undefined }]);
	});
	test("a message with only files is labelled with their names, without the upload prefix", () => {
		const [turn] = chatTurns([{ ...base, id: "a", role: "user", text: "", attachments: [".yard/attachments/jknh2wdf-notes.txt", "uploads/abcd1234-chart.png"] }]);
		expect(turn!.label).toBe("notes.txt, chart.png");
	});
	test("a long line is cut, and authors are named only with several writers", () => {
		const alex = { id: "u1", name: "Alex" };
		const sam = { id: "u2", name: "Sam" };
		expect(chatTurns([{ ...base, id: "a", role: "user", text: "x".repeat(200), author: alex }], "u1")[0]).toMatchObject({ author: undefined, label: `${"x".repeat(79)}…` });
		const both = chatTurns([{ ...base, id: "a", role: "user", text: "One", author: alex }, { ...base, id: "b", role: "user", text: "Two", author: sam }], "u1");
		expect(both.map((turn) => turn.author)).toEqual(["You", "Sam"]);
	});
});

describe("activeTurn", () => {
	// A view 300 high starting at 1000: the reading line is at 1100.
	test("the last turn past the reading line", () => {
		expect(activeTurn([0, 500, 1100, 1101], 1000, 300, false)).toBe(2);
	});
	test("the first when none has passed it, the last at the end, none without turns", () => {
		expect(activeTurn([2000, 3000], 1000, 300, false)).toBe(0);
		expect(activeTurn([0, 500, 5000], 1000, 300, true)).toBe(2);
		expect(activeTurn([], 0, 300, false)).toBe(-1);
	});
});
