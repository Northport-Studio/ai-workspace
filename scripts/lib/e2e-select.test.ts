import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { RULES, type Rule } from "../../e2e/coverage.ts";
import { e2eName, importClosure, quickFiles, selectE2E, uncovered, unknownTargets } from "./e2e-select.ts";

const root = join(import.meta.dir, "..", "..");
const E2E = readdirSync(join(root, "e2e"))
	.map((f) => e2eName(`e2e/${f}`))
	.filter((n): n is string => !!n)
	.sort();
const imports = new Map(E2E.map((name) => [name, importClosure(root, join(root, "e2e", `${name}.test.ts`))]));
const pick = (...changed: string[]) => selectE2E({ changed, e2e: E2E, rules: RULES, imports });

describe("the real map (e2e/coverage.ts)", () => {
	test("names only e2e files that exist, and names every one of them somewhere", () => {
		expect(unknownTargets(RULES, E2E)).toEqual([]);
		expect(uncovered(RULES, E2E)).toEqual([]);
	});

	test("docs-only changes run nothing", () => {
		const s = pick("docs/roadmap.md", "README.md", "apps/runner/README.md", "docs/design/reference/canvas.png");
		expect(s.files).toEqual([]);
		expect(s.all).toBe(false);
		expect(s.skipped).toHaveLength(4);
	});

	test("unit tests and tooling run nothing", () => {
		expect(pick("apps/api/src/v1/authz.test.ts", "apps/runner/src/agent/adapters/__fixtures__/claude.jsonl", "scripts/release/runner.ts", "apps/runner/src/cli.ts").files).toEqual([]);
	});

	test("a changed e2e file runs itself", () => {
		expect(pick("e2e/notes.test.ts").files).toEqual(["notes"]);
	});

	test("a route or a feature folder runs the journeys through it, not everything", () => {
		const s = pick("apps/web/src/routes/(app)/[org]/runners/+page.svelte");
		expect(s.all).toBe(false);
		expect(s.files).toContain("org");
		expect(s.files).not.toContain("canvas");

		const security = pick("apps/web/src/routes/(app)/account/security/+page.svelte");
		expect(security.files).toEqual(["security"]);

		const shot = pick("apps/web/src/lib/container/ScreenshotPopover.svelte");
		expect(shot.files).toEqual(["screenshot"]);

		const canvas = pick("packages/shared/ui/canvas/LinkBlock.svelte");
		expect(canvas.all).toBe(false);
		expect(canvas.files).toContain("canvas");
		expect(canvas.files).not.toContain("auth");
	});

	test("the most specific rule wins over the folder it sits in", () => {
		// A note's block is in the canvas folder, but only the note journeys draw it.
		expect(pick("apps/web/src/lib/canvas/blocks/Note.svelte").files).toEqual(["canvas", "canvas-tools", "doc-code-picker", "drops", "notes", "spec-flow", "spec-pictures"].sort());
	});

	test("shared infrastructure runs everything", () => {
		for (const path of ["e2e/harness.ts", "e2e/helpers.ts", "apps/web/scripts/stack.ts", "apps/api/src/middleware/auth.ts", "apps/runner/src/link.ts", "package.json", "bun.lock", "packages/shared/src/protocol/methods.ts", "packages/shared/src/contract/workspace.ts", "packages/shared/ui/Button.svelte"]) {
			const s = pick(path);
			expect({ path, all: s.all }).toEqual({ path, all: true });
			expect(s.files).toEqual(E2E);
		}
	});

	test("what an e2e file imports runs that file", () => {
		// canvas.test.ts imports the link preview fixture; nothing else does.
		const s = pick("apps/web/scripts/preview-fixture.ts");
		expect(s.files).toContain("canvas");
		expect(s.all).toBe(false);
		// The harness is imported by every e2e file: everything.
		expect(pick("e2e/harness.ts").everything[0]).toContain("imported by every e2e file");
	});

	test("a source file nobody mapped runs everything and is reported", () => {
		const s = pick("apps/web/src/lib/brand-new-area/Thing.svelte", "docs/roadmap.md");
		expect(s.all).toBe(true);
		expect(s.files).toEqual(E2E);
		expect(s.unmapped).toEqual(["apps/web/src/lib/brand-new-area/Thing.svelte"]);
	});

	test("a deleted e2e file selects nothing for itself", () => {
		const s = pick("e2e/gone.test.ts");
		expect(s.files).toEqual([]);
		expect(s.all).toBe(false);
	});
});

describe("selection logic", () => {
	const rules: Rule[] = [
		{ why: "docs", paths: ["**/*.md"], run: "none" },
		{ why: "core", paths: ["core/**"], run: "all" },
		{ why: "special", paths: ["ui/special.ts"], run: ["b"] },
		{ why: "ui", paths: ["ui/**"], run: ["a", "b"] },
	];
	const e2e = ["a", "b", "c"];
	const run = (changed: string[], deps = new Map<string, Set<string>>()) => selectE2E({ changed, e2e, rules, imports: deps });

	test("first match wins, and reasons say which file and rule", () => {
		const s = run(["ui/special.ts"]);
		expect(s.files).toEqual(["b"]);
		expect(s.reasons.get("b")).toEqual(["ui/special.ts (special)"]);
	});

	test("selections from several files add up, each once", () => {
		expect(run(["ui/x.ts", "ui/special.ts", "e2e/c.test.ts", "ui/x.ts"]).files).toEqual(["a", "b", "c"]);
		expect(run(["ui/x.ts", "ui/x.ts"]).reasons.get("a")).toHaveLength(1);
	});

	test("one infrastructure file among many runs everything", () => {
		const s = run(["ui/x.ts", "core/link.ts"]);
		expect(s.all).toBe(true);
		expect(s.files).toEqual(e2e);
		expect(s.everything).toEqual(["core/link.ts (core)"]);
	});

	test("an import adds its importer even when a rule says none", () => {
		const s = run(["helper.md"], new Map([["c", new Set(["helper.md"])]]));
		expect(s.files).toEqual(["c"]);
		expect(s.skipped).toEqual([]);
	});

	test("a quick run keeps the directly mapped journeys and the smoke journey, not everything", () => {
		const withSmoke = ["a", "b", "c", "smoke"];
		const broad = selectE2E({ changed: ["ui/special.ts", "core/link.ts"], e2e: withSmoke, rules, imports: new Map() });
		expect(broad.all).toBe(true);
		expect(quickFiles(broad, withSmoke)).toEqual(["b", "smoke"]);
		const narrow = run(["ui/x.ts"]);
		expect(quickFiles(narrow, e2e)).toEqual(["a", "b"]);
		expect(quickFiles(run(["elsewhere/x.ts"]), e2e)).toEqual([]);
	});

	test("unmapped means everything; nothing changed means nothing", () => {
		expect(run(["elsewhere/x.ts"]).unmapped).toEqual(["elsewhere/x.ts"]);
		expect(run(["elsewhere/x.ts"]).all).toBe(true);
		expect(run([]).files).toEqual([]);
	});
});
