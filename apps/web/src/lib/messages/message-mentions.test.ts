// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { dateMentions, headingsOf, mentionMatches, messageOfHit, pickerMatches } from "./message-mentions.svelte.ts";

describe("headingsOf", () => {
	test("the sections of a doc, not its title nor what is in code", () => {
		expect(headingsOf("# Launch plan\n\n## Pricing\n\ntext\n\n```\n## not this\n```\n\n### **Checkout**")).toEqual(["Pricing", "Checkout"]);
	});
});

describe("dateMentions", () => {
	// Thursday 3 December 2026.
	const today = new Date(2026, 11, 3);
	test("nothing typed: today and tomorrow", () => {
		expect(dateMentions("", today).map((d) => d.insert)).toEqual(["[[date:2026-12-03]](Today, Thu 3 Dec)", "[[date:2026-12-04]](Tomorrow, Fri 4 Dec)"]);
	});
	test("a weekday is the next one; a written day is that day; other words are not dates", () => {
		expect(dateMentions("mon", today)[0]?.insert).toBe("[[date:2026-12-07]](Mon 7 Dec)");
		expect(dateMentions("thu", today)[0]?.insert).toBe("[[date:2026-12-10]](Thu 10 Dec)");
		expect(dateMentions("2026-12-16", today)[0]?.insert).toBe("[[date:2026-12-16]](Wed 16 Dec)");
		expect(dateMentions("export", today)).toEqual([]);
	});
});

describe("mentionMatches", () => {
	const src = {
		people: [{ userId: "usr_mia", name: "Mia Chen" }],
		docs: [{ id: "doc_abc123", title: "Launch plan", file: "docs/abc123-launch-plan.md" }],
		projects: [{ id: "ctr_1", name: "Export to CSV" }],
		tasks: [{ id: "tsk_1", ref: "T-42", title: "Export queue stalls" }],
		files: ["uploads/export-report.csv"],
		pulls: [{ repo: "atlas", number: 445, title: "Stream exports in chunks" }],
		sections: [{ doc: "doc_abc123", title: "Launch plan", heading: "Exports", file: "docs/abc123-launch-plan.md" }],
	};
	const list = { matches: (query: string) => mentionMatches(src, query, new Date(2026, 11, 3)) };

	test("every kind, each writing its reference", () => {
		const found = list.matches("ex");
		expect(found.map((m) => m.group)).toEqual(["Project", "uploads", "Doc section", "Task", "Pull request · atlas"]);
		expect(found.find((m) => m.group === "Doc section")?.insert).toBe("[[doc:doc_abc123]](Launch plan › Exports)");
		expect(found.find((m) => m.group === "Task")?.insert).toBe("[[task:tsk_1]](T-42 Export queue stalls)");
		expect(found.find((m) => m.group?.startsWith("Pull"))?.insert).toBe("[[pr:atlas::445]](#445 Stream exports in chunks)");
	});

	test("your own signed-in agents first, as plain @handle text; none without an account", () => {
		const mine = mentionMatches({ ...src, agents: ["claude"] }, "cla", new Date(2026, 11, 3));
		expect(mine[0]).toMatchObject({ group: "Ask your agent", label: "Claude (your agent)", insert: "@claude " });
		expect(list.matches("cla").some((m) => m.group === "Ask your agent")).toBe(false);
	});

	test("people, and dates after the rest", () => {
		expect(list.matches("mia")[0]?.insert).toBe("[[person:usr_mia]](Mia Chen)");
		expect(list.matches("tomorrow").at(-1)?.group).toBe("Date");
	});

	test("files and docs say what Shift Enter attaches", () => {
		expect(list.matches("export-report")[0]?.file).toBe("uploads/export-report.csv");
		expect(list.matches("launch").find((m) => m.group === "Doc")?.file).toBe("docs/abc123-launch-plan.md");
	});
});

describe("pickerMatches", () => {
	const src = {
		people: [{ userId: "usr_mia", name: "Mia Chen" }],
		docs: [{ id: "doc_abc123", title: "Launch plan", file: "docs/abc123-launch-plan.md" }],
		projects: [{ id: "ctr_1", name: "Export to CSV" }],
		tasks: [
			{ id: "tsk_1", ref: "T-42", title: "Export queue stalls", status: "doing", assignee: "Jonas Berg", dueOn: "2026-12-16" },
			{ id: "tsk_2", ref: "T-43", title: "Export retries", status: "done" },
		],
		files: ["uploads/export-report.csv"],
		pulls: [{ repo: "atlas", number: 445, title: "Stream exports in chunks", checks: "success" as const }],
		sections: [{ doc: "doc_abc123", title: "Launch plan", heading: "Exports", file: "docs/abc123-launch-plan.md", lines: ["Exports go out nightly."] }],
		messages: [{ id: "msg_1", where: "#design", by: "Mara Lind", at: "2026-12-01T10:00:00Z", text: "The export button moves to the header" }],
		where: "#launch",
	};
	const found = pickerMatches(src, "ex", new Date(2026, 11, 3));

	test("each kind together, done tasks with their status, messages found by the search", () => {
		const kinds = found.map((m) => m.kind);
		expect(kinds.filter((kind, i) => kinds.indexOf(kind) !== i && kinds[i - 1] !== kind)).toEqual([]);
		expect(found.filter((m) => m.kind === "tasks").map((m) => m.status?.label)).toEqual(["In progress", "Done"]);
		expect(found.find((m) => m.kind === "messages")?.insert).toBe("[[conversation-message:msg_1]](Mara Lind in #design)");
	});

	test("a preview says who can open it", () => {
		expect(found.find((m) => m.kind === "docs")?.preview?.access).toBe("People in #launch can open it.");
	});
});

describe("messageOfHit", () => {
	test("a message hit: its conversation as #name, its words without the match marks", () => {
		const hit = { ref: "conversation-message:msg_9", kind: "conversation-message", title: "design", snippet: "the «export» button", updatedAt: "2026-12-01T10:00:00Z", by: "Mara Lind", links: [] };
		expect(messageOfHit(hit as never)).toMatchObject({ id: "msg_9", where: "#design", text: "the export button", by: "Mara Lind" });
		expect(messageOfHit({ ...hit, ref: "doc:abc" } as never)).toBeNull();
	});
});
