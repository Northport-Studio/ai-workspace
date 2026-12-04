// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { notificationRow, presenceWhere, previewOf, whereOf } from "./top-bar.ts";

const NOW = Date.parse("2026-10-13T10:46:00Z");

describe("presenceWhere", () => {
	test("a canvas goes to the doc or canvas that was open, a project to its page", () => {
		expect(presenceWhere("canvas", "/n/w/ai", "/n/w/ai?sheet=s1")).toEqual({ where: "On a canvas", href: "/n/w/ai?sheet=s1" });
		expect(presenceWhere("files", "/n/w/ai", "/n/w/ai")).toEqual({ where: "In Files", href: "/n/w/ai/files" });
		expect(presenceWhere("rethinking-the-board", "/n/w/ai", "/n/w/ai")).toEqual({ where: "In project rethinking-the-board", href: "/n/w/ai/c/rethinking-the-board" });
	});
});

describe("notificationRow", () => {
	test("title, where from the link, the first lines of the body, today or earlier", () => {
		const row = notificationRow({ id: "1", kind: "needs_input", title: "Needs your input", body: "Which tab?\n\nmore", href: "/n/w/ai/c/rethinking-the-board?chat=1", readAt: null, createdAt: new Date(NOW - 120_000).toISOString() }, NOW);
		expect(row).toMatchObject({ where: "ai › rethinking-the-board", text: "Which tab?\nmore", unread: true, today: true, when: "2m ago" });
		expect(notificationRow({ id: "2", kind: "done", title: "Done", body: "", href: "/n/w/ai", readAt: "x", createdAt: new Date(NOW - 3 * 86_400_000).toISOString() }, NOW)).toMatchObject({ where: "ai", text: undefined, unread: false, today: false });
	});

	test("a settled notification reads as handled and not unread", () => {
		const row = notificationRow({ id: "3", kind: "needs_input", title: "Needs your input", body: "", href: "/n/w/ai", readAt: "2026-10-13T10:00:00.000Z", settledAt: "2026-10-13T10:00:00.000Z", createdAt: new Date(NOW).toISOString() }, NOW);
		expect(row).toMatchObject({ unread: false, handled: true });
		expect(notificationRow({ id: "4", kind: "done", title: "Done", body: "", href: "/n/w/ai", readAt: null, settledAt: null, createdAt: new Date(NOW).toISOString() }, NOW).handled).toBe(false);
	});

	test("a link outside a workspace has no where", () => {
		expect(whereOf("/settings")).toBeUndefined();
	});

	test("where names the workspace, the project and the tab or comment the link opens", () => {
		expect(whereOf("/n/w/ai/c/board?tab=changes&comment=cth_1")).toBe("ai › board · Changes, comment");
		expect(whereOf("/n/w/ai/c/board#chat")).toBe("ai › board");
		expect(whereOf("/n/w/ai/actions/a1/runs/r1")).toBe("ai › actions");
		expect(whereOf("/n/w/a%20b")).toBe("a b");
	});

	test("the preview keeps the first three non-blank lines and caps the length", () => {
		expect(previewOf("one\n\n two \nthree\nfour")).toBe("one\ntwo\nthree");
		expect(previewOf("  \n")).toBeUndefined();
		expect(previewOf("x".repeat(400))!.length).toBe(280);
	});
});
