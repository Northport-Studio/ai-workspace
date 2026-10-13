// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { prototypeStage, type StageFacts } from "./stage.ts";

const facts = (over: Partial<StageFacts> = {}): StageFacts => ({ round: 3, making: null, comments: 0, specs: 0, projects: [], ...over });
const project = (over: Partial<StageFacts["projects"][number]> = {}) => ({ slug: "p", title: "Board rethink", state: "active" as const, statusLabel: "Working", ...over });

describe("prototypeStage", () => {
	test("in review, with or without comments to send", () => {
		expect(prototypeStage(facts())).toMatchObject({ label: "In review", tone: "neutral" });
		expect(prototypeStage(facts({ comments: 2 }))).toMatchObject({ label: "In review", tone: "warn", detail: "2 comments to send with Refine" });
	});

	test("a round being made", () => {
		expect(prototypeStage(facts({ round: 0 }))).toMatchObject({ label: "Making round 1" });
		expect(prototypeStage(facts({ making: 4 }))).toMatchObject({ label: "Making round 4", tone: "info" });
	});

	test("a spec without a project", () => {
		expect(prototypeStage(facts({ specs: 1, making: 4 }))).toMatchObject({ label: "Spec written" });
	});

	test("a project wins, and says its status and where it is", () => {
		expect(prototypeStage(facts({ specs: 1, comments: 3, projects: [project()] }))).toEqual({ label: "In a project", tone: "info", detail: "Board rethink · Working", target: "project:p" });
		expect(prototypeStage(facts({ projects: [project(), project({ slug: "q", title: "Other" })] }))).toMatchObject({ label: "In 2 projects" });
	});

	test("done once every project is done", () => {
		expect(prototypeStage(facts({ projects: [project({ state: "done", statusLabel: "PR #12 merged" })] }))).toMatchObject({ label: "Done", tone: "ok", detail: "Board rethink · PR #12 merged" });
		expect(prototypeStage(facts({ projects: [project({ state: "done" }), project({ slug: "q" })] }))).toMatchObject({ label: "In a project", target: "project:q" });
	});
});
