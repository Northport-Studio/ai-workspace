/** Layout v2 doc bundles the doc store did not make: one written by hand, and one that went to the Trash and came back. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addDoc, pageFragment, readDocs } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { restoreBundle, trashBundle } from "../objects/rename.ts";
import { until } from "../testing/stack.ts";
import type { CanvasDoc } from "./canvas-doc.ts";
import { DocStore } from "./store.ts";

const ref = { workspaceId: "ws_docadopt000000000000000", container: null };
const owner = { uid: 0, gid: 0, chown: false };
const home = mkdtempSync(join(tmpdir(), "yard-docs-adopt-"));
const account = { workspaceId: ref.workspaceId, orgId: "org_x", user: "u", group: "u", uid: 0, gid: 0, home };
const store = new DocStore({
	dirFor: () => ({ account, dir: home }),
	chown: () => {},
	commit: async () => null,
	restore: async () => "",
	head: async () => null,
	emitUpdate: () => {},
	emitDirty: () => {},
	emitHistory: () => {},
	touched: () => {},
	timings: { materializeMs: 50, settleMs: 20 },
});
let entry: CanvasDoc;

beforeAll(async () => {
	mkdirSync(join(home, ".yard"), { recursive: true });
	writeFileSync(join(home, ".yard", "layout.json"), JSON.stringify({ v: 2, migratedAt: new Date().toISOString(), from: 1 }));
	entry = await store.open(ref);
});
afterAll(() => {
	store.stop();
	rmSync(home, { recursive: true, force: true });
});

const index = () => JSON.parse(readFileSync(join(home, ".yard", "docs.json"), "utf8")) as { id: string; file: string }[];
const page = (id: string) => fragmentToMarkdown(pageFragment(entry.doc, id)).trim();

describe("doc bundles from elsewhere", () => {
	test("a bundle written by hand becomes a doc that keeps its folder", async () => {
		const bundle = ".yard/docs/release-notes-draft.ydoc";
		mkdirSync(join(home, bundle), { recursive: true });
		writeFileSync(join(home, bundle, "index.md"), "# Release notes\n\nFirst cut.\n");
		await store.rescan(ref);
		const made = readDocs(entry.doc).find((d) => d.title === "Release notes")!;
		expect(made).toMatchObject({ by: "Agent", byId: "agent:" });
		expect(page(made.id)).toBe("First cut.");
		await until(() => existsSync(join(home, bundle, ".meta/meta.json")), 4000, "its meta");
		expect(index().find((e) => e.id === made.id)?.file).toBe(`${bundle}/index.md`);
		// Once: looking again makes no second one.
		await store.rescan(ref);
		expect(readDocs(entry.doc).filter((d) => d.title === "Release notes")).toHaveLength(1);
		expect(existsSync(join(home, ".yard/docs/release-notes.ydoc"))).toBe(false);
		// From here it is a doc like any other: an edit of its file goes in.
		writeFileSync(join(home, bundle, "index.md"), "# Release notes\n\nSecond cut.\n");
		await store.rescan(ref);
		expect(page(made.id)).toBe("Second cut.");
	});

	test("the watch finds one without being asked, named by its folder when it has no title", async () => {
		mkdirSync(join(home, ".yard/docs/open-questions.ydoc"), { recursive: true });
		await new Promise((resolve) => setTimeout(resolve, 100));
		writeFileSync(join(home, ".yard/docs/open-questions.ydoc/index.md"), "Which one first?\n");
		await until(() => readDocs(entry.doc).some((d) => d.title === "Open questions"), 4000, "the doc");
	});

	test("a trashed doc leaves the list; restored it is the same doc with its page", async () => {
		const meta = addDoc(entry.doc, { title: "Old plan" });
		applyMarkdownToFragment(pageFragment(entry.doc, meta.id), "Keep me.\n", "test");
		const bundle = ".yard/docs/old-plan.ydoc";
		await until(() => existsSync(join(home, bundle, "index.md")), 4000, "its bundle");
		const { trashed } = await store.trashDoc(ref, bundle, () => trashBundle(home, owner, bundle));
		expect(readDocs(entry.doc).some((d) => d.id === meta.id)).toBe(false);
		expect(existsSync(join(home, bundle))).toBe(false);
		expect(index().some((e) => e.id === meta.id)).toBe(false);
		await store.rescan(ref);
		expect(readDocs(entry.doc).some((d) => d.id === meta.id)).toBe(false);

		const restored = restoreBundle(home, owner, trashed);
		expect(restored).toMatchObject({ kind: "doc", path: bundle, id: meta.id });
		await store.rescan(ref);
		expect(readDocs(entry.doc).find((d) => d.id === meta.id)?.title).toBe("Old plan");
		expect(page(meta.id)).toBe("Keep me.");
	});
});
