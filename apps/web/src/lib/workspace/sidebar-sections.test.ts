// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { RecentItem } from "@yard/shared/contract";
import { arrangeSections, byCreated, moveSection, recentRows, viewSectionId } from "./sidebar-sections.ts";

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

describe("sidebar sections", () => {
	test("keep the person's order; a section they never placed stays after, as given", () => {
		const sections = [{ id: "recent" }, { id: "active" }, { id: "messages" }, { id: viewSectionId("jira/tasks") }];
		expect(ids(arrangeSections(sections, []))).toEqual(["recent", "active", "messages", "view:jira/tasks"]);
		expect(ids(arrangeSections(sections, ["view:jira/tasks", "active"]))).toEqual(["view:jira/tasks", "active", "recent", "messages"]);
		// A mod turned off: its id in the order is ignored.
		expect(ids(arrangeSections(sections.slice(0, 2), ["view:gone/x", "active"]))).toEqual(["active", "recent"]);
		// Moving a section swaps it with its neighbour, never past the ends.
		expect(moveSection(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
		expect(moveSection(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
		expect(moveSection(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
	});

	test("projects: newest created first, a dragged order kept, ones started since on top", () => {
		const projects = [
			{ id: "old", createdAt: "2026-12-01T00:00:00Z" },
			{ id: "new", createdAt: "2026-12-06T00:00:00Z" },
			{ id: "mid", createdAt: "2026-12-03T00:00:00Z" },
		];
		expect(ids(byCreated(projects, []))).toEqual(["new", "mid", "old"]);
		// Dragged into an order: kept as placed, whatever their dates.
		expect(ids(byCreated(projects, ["old", "mid"]))).toEqual(["new", "old", "mid"]);
		expect(ids(byCreated(projects, ["old", "new", "mid"]))).toEqual(["old", "new", "mid"]);
	});

	test("recents: the last 5 opened here, newest first, gone ones skipped", () => {
		const at = (day: number) => `2026-12-0${day}T00:00:00Z`;
		const visit = (id: string, day: number, workspace = "w", count = 1): RecentItem => ({ kind: "doc", id, workspace, title: id, at: at(day), since: at(1), count });
		const list = [visit("a", 1, "w", 9), visit("b", 2), visit("gone", 3), visit("c", 4), visit("d", 5), visit("e", 6), visit("f", 7), visit("x", 8, "other")];
		const rows = recentRows(list, "w", (item) => (item.id === "gone" ? null : { id: item.id, title: item.title, href: `/${item.id}`, icon: "file" }));
		expect(ids(rows)).toEqual(["f", "e", "d", "c", "b"]);
	});
});
