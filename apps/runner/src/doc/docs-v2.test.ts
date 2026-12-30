import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDoc, deleteDoc, pageFragment, readDocs, renameDoc } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";
import { until } from "../testing/stack.ts";
import type { CanvasDoc } from "./canvas-doc.ts";

const WS = "ws_docv200000000000000000000";
const ref = { workspaceId: WS, container: null };

let t: TestRunner;
let home: string;
let entry: CanvasDoc;

beforeAll(async () => {
	t = createTestRunner();
	home = (await t.call("workspace.provision", { workspaceId: WS, orgId: "org_x" })).home;
	// A home on layout v2 (as `migrateProjectLayout` leaves it).
	writeFileSync(join(home, ".yard", "layout.json"), `${JSON.stringify({ v: 2, migratedAt: new Date().toISOString(), from: 1 })}\n`);
	forgetLayoutVersion(home);
	entry = await t.runner.docs.open(ref);
});
afterAll(() => t.stop());

const index = () => JSON.parse(readFileSync(join(home, ".yard", "docs.json"), "utf8")) as { id: string; file: string }[];

describe("docs on layout v2", () => {
	test("a doc is a .ydoc bundle with its meta; a rename keeps the bundle; the file's edits go into the doc", async () => {
		const meta = addDoc(entry.doc, { title: "Launch plan" });
		const page = join(home, ".yard/docs/launch-plan.ydoc/index.md");
		await until(() => existsSync(page), 4000, "bundle page");
		expect(JSON.parse(readFileSync(join(home, ".yard/docs/launch-plan.ydoc/.meta/meta.json"), "utf8"))).toEqual({ schema: "yard/doc@1", id: meta.id, title: "Launch plan" });
		expect(index()).toMatchObject([{ id: meta.id, file: ".yard/docs/launch-plan.ydoc/index.md" }]);
		// The same title again: a bundle of its own.
		const twin = addDoc(entry.doc, { title: "Launch plan" });
		await until(() => existsSync(join(home, ".yard/docs/launch-plan-2.ydoc/index.md")), 4000, "second bundle");

		renameDoc(entry.doc, meta.id, "Release plan");
		await until(() => readFileSync(page, "utf8").startsWith("# Release plan"), 4000, "renamed in place");
		await until(() => JSON.parse(readFileSync(join(home, ".yard/docs/launch-plan.ydoc/.meta/meta.json"), "utf8")).title === "Release plan", 4000, "meta follows");
		expect(index().find((e) => e.id === meta.id)?.file).toBe(".yard/docs/launch-plan.ydoc/index.md");

		writeFileSync(page, "# Release plan\n\nWhat ships first.\n");
		await t.runner.docs.rescan(ref);
		await until(() => fragmentToMarkdown(pageFragment(entry.doc, meta.id)).includes("What ships first."), 4000, "file → doc");

		deleteDoc(entry.doc, twin.id);
		await until(() => !existsSync(join(home, ".yard/docs/launch-plan-2.ydoc/index.md")), 4000, "deleted doc's page gone");
		expect(existsSync(join(home, ".yard/docs/launch-plan-2.ydoc/.meta/meta.json"))).toBe(false);
		expect(readDocs(entry.doc).map((d) => d.id)).toEqual([meta.id]);
		// Nothing of v1 was made.
		expect(existsSync(join(home, "docs", "launch-plan.md"))).toBe(false);
	});
});
