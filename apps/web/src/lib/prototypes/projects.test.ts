// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CanvasProject } from "#lib/canvas/host.ts";
import { primaryProject, prototypeProjects, type ProjectsCanvas } from "./projects.ts";

const project = (id: string, over: Partial<CanvasProject> = {}): CanvasProject => ({ id, slug: id, title: id, links: [], state: "active", statusLabel: "Working", prs: [], closed: false, ...over });

function canvas(blocks: Record<string, { type: string; containerId?: string }>, connectors: [string, string][], projects: CanvasProject[]): ProjectsCanvas {
	return { byId: new Map(Object.entries(blocks)), connectors: connectors.map(([from, to]) => ({ from, to })), projects };
}

describe("prototypeProjects", () => {
	test("through a spec linked to it, made into a project", () => {
		const c = canvas({ proto: { type: "prototype" }, spec: { type: "spec", containerId: "a" } }, [["spec", "proto"]], [project("a"), project("b")]);
		expect(prototypeProjects(c, "proto").map((p) => p.id)).toEqual(["a"]);
	});

	test("through a project block linked to it", () => {
		const c = canvas({ proto: { type: "prototype" }, box: { type: "container", containerId: "b" } }, [["proto", "box"]], [project("a"), project("b")]);
		expect(prototypeProjects(c, "proto").map((p) => p.id)).toEqual(["b"]);
	});

	test("through the project's own links", () => {
		const c = canvas({ proto: { type: "prototype" } }, [], [project("a", { links: ["proto"] }), project("b", { links: ["other"] })]);
		expect(prototypeProjects(c, "proto").map((p) => p.id)).toEqual(["a"]);
	});

	test("a project linked both ways is listed once", () => {
		const c = canvas({ proto: { type: "prototype" }, spec: { type: "spec", containerId: "a" }, box: { type: "container", containerId: "a" } }, [["spec", "proto"], ["box", "proto"]], [project("a", { links: ["proto"] })]);
		expect(prototypeProjects(c, "proto").map((p) => p.id)).toEqual(["a"]);
	});

	test("a spec not made into a project, and an unlinked block, count for nothing", () => {
		const c = canvas({ proto: { type: "prototype" }, spec: { type: "spec" }, note: { type: "note" } }, [["spec", "proto"], ["note", "proto"]], [project("a")]);
		expect(prototypeProjects(c, "proto")).toEqual([]);
	});

	test("open projects come before done ones, each in canvas order", () => {
		const c = canvas({ proto: { type: "prototype" } }, [], [project("old", { state: "done", links: ["proto"] }), project("a", { links: ["proto"] }), project("b", { links: ["proto"] })]);
		expect(prototypeProjects(c, "proto").map((p) => p.id)).toEqual(["a", "b", "old"]);
	});
});

describe("primaryProject", () => {
	test("the first open one, else the first done one, else none", () => {
		expect(primaryProject([project("a"), project("old", { state: "done" })])?.id).toBe("a");
		expect(primaryProject([project("old", { state: "done" })])?.id).toBe("old");
		expect(primaryProject([])).toBeNull();
	});
});
