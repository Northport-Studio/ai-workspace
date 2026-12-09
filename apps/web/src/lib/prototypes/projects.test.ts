// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CanvasProject } from "#lib/canvas/host.ts";
import { primaryProject, prototypeProjects, type ProjectsCanvas } from "./projects.ts";

const project = (id: string, over: Partial<CanvasProject> = {}): CanvasProject => ({ id, slug: id, title: id, links: [], state: "active", statusLabel: "Working", prs: [], closed: false, ...over });

function canvas(blocks: Record<string, { type: string; containerId?: string }>, connectors: [string, string][], projects: CanvasProject[]): ProjectsCanvas {
	return { byId: new Map(Object.entries(blocks)), connectors: connectors.map(([from, to]) => ({ from, to })), projects };
}

describe("prototypeProjects", () => {
	test.each([
		["through a spec linked to it, made into a project", canvas({ proto: { type: "prototype" }, spec: { type: "spec", containerId: "a" } }, [["spec", "proto"]], [project("a"), project("b")]), ["a"]],
		["through a project block linked to it", canvas({ proto: { type: "prototype" }, box: { type: "container", containerId: "b" } }, [["proto", "box"]], [project("a"), project("b")]), ["b"]],
		["through the project's own links", canvas({ proto: { type: "prototype" } }, [], [project("a", { links: ["proto"] }), project("b", { links: ["other"] })]), ["a"]],
		["a project linked both ways is listed once", canvas({ proto: { type: "prototype" }, spec: { type: "spec", containerId: "a" }, box: { type: "container", containerId: "a" } }, [["spec", "proto"], ["box", "proto"]], [project("a", { links: ["proto"] })]), ["a"]],
		["a spec not made into a project, and an unlinked block, count for nothing", canvas({ proto: { type: "prototype" }, spec: { type: "spec" }, note: { type: "note" } }, [["spec", "proto"], ["note", "proto"]], [project("a")]), []],
		["open projects come before done ones, each in canvas order", canvas({ proto: { type: "prototype" } }, [], [project("old", { state: "done", links: ["proto"] }), project("a", { links: ["proto"] }), project("b", { links: ["proto"] })]), ["a", "b", "old"]],
	])("%s", (_: string, c: ProjectsCanvas, ids: string[]) => {
		expect(prototypeProjects(c, "proto").map((p) => p.id)).toEqual(ids);
	});
});

describe("primaryProject", () => {
	test("the first open one, else the first done one, else none", () => {
		expect(primaryProject([project("a"), project("old", { state: "done" })])?.id).toBe("a");
		expect(primaryProject([project("old", { state: "done" })])?.id).toBe("old");
		expect(primaryProject([])).toBeNull();
	});
});
