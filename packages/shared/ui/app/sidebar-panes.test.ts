import { describe, expect, test } from "bun:test";
import { movePane, paneGrow, paneOrderOf, type NavPaneId } from "./sidebar-panes.ts";

const pane = (id: NavPaneId, folded = false, size?: number) => ({ id, folded, size });

describe("paneGrow", () => {
	test("the open panes' grows add up to 1 after one folds, whatever shares were stored", () => {
		// Shares written while Projects and Resources were open: 0.4 + 0.6. Resources folds: Projects takes all of it.
		expect(paneGrow([pane("workspace"), pane("projects", false, 0.4), pane("resources", true, 0.6)])).toEqual({ projects: 1 });
	});

	test("keeps the open panes' proportions", () => {
		const grow = paneGrow([pane("projects", false, 0.2), pane("recent", false, 0.2), pane("resources", true, 0.6)]);
		expect(grow.projects).toBeCloseTo(0.5);
		expect(grow.recent).toBeCloseTo(0.5);
	});

	test("a pane with no stored share takes its default: Recent less than the others", () => {
		const grow = paneGrow([pane("workspace"), pane("projects"), pane("recent"), pane("resources")]);
		expect(grow.workspace).toBeUndefined();
		expect(grow.projects).toBeCloseTo(1 / 2.6);
		expect(grow.recent).toBeCloseTo(0.6 / 2.6);
		expect(Object.values(grow).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
	});

	test("nothing grows when every pane is folded", () => {
		expect(paneGrow([pane("projects", true), pane("resources", true)])).toEqual({});
	});
});

describe("pane order", () => {
	test("moves a pane before another, or to the end", () => {
		const order: NavPaneId[] = ["workspace", "projects", "recent", "resources"];
		expect(movePane(order, "recent", "projects")).toEqual(["workspace", "recent", "projects", "resources"]);
		expect(movePane(order, "projects", null)).toEqual(["workspace", "recent", "resources", "projects"]);
		expect(movePane(order, "recent", "recent")).toEqual(order);
	});

	test("a stored order drops unknown ids and duplicates, and appends the missing ones", () => {
		expect(paneOrderOf(["resources", "nope", "resources", "projects"])).toEqual(["resources", "projects", "workspace", "recent"]);
		expect(paneOrderOf(null)).toEqual(["workspace", "projects", "recent", "resources"]);
	});
});
