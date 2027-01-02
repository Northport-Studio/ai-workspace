import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docMetaText } from "../doc/docs-files.ts";
import { forgetLayoutVersion } from "../fs/layout.ts";
import type { Owner } from "../fs/ops.ts";
import { bundleTree, listBundles, readBundleFile } from "./read.ts";
import { renameBundle, restoreBundle, trashBundle } from "./rename.ts";
import { createBundle, writeBundleFile } from "./write.ts";

const owner: Owner = { uid: 0, gid: 0, chown: false };
let home: string;
let outside: string;

const put = (rel: string, text: string) => {
	mkdirSync(join(home, rel, ".."), { recursive: true });
	writeFileSync(join(home, rel), text);
};
const code = (fn: () => unknown): string | null => {
	try {
		fn();
		return null;
	} catch (err) {
		return (err as { code?: string }).code ?? String(err);
	}
};

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "yard-objects-"));
	outside = mkdtempSync(join(tmpdir(), "yard-objects-out-"));
	put(".yard/layout.json", JSON.stringify({ v: 2 }));
	forgetLayoutVersion(home);
	put(".yard/docs/plan.ydoc/index.md", "# Plan\n\nHello");
	put(".yard/docs/plan.ydoc/.meta/meta.json", JSON.stringify({ schema: "yard/doc@1", id: "doc_plan00000001", title: "Plan", madeBy: { item: "SHED-4" } }));
	put(".yard/docs/plan.ydoc/.meta/comments.jsonl", "");
	put(".yard/items/SHED-4.item/.meta/item.json", JSON.stringify({ schema: "yard/item@1", key: "SHED", n: 4, title: "Fix the shed" }));
	writeFileSync(join(outside, "secret.txt"), "top secret");
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(home, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

describe("read", () => {
	test("lists bundles with their identity", () => {
		const { bundles } = listBundles(home);
		const doc = bundles.find((b) => b.kind === "doc")!;
		expect(doc).toMatchObject({ path: ".yard/docs/plan.ydoc", title: "Plan", id: "doc_plan00000001", madeBy: { item: "SHED-4" }, broken: false });
		expect(bundles.find((b) => b.kind === "item")?.title).toBe("Fix the shed");
		expect(listBundles(home, "app").bundles).toEqual([]);
	});
	test("an archived doc says so, and where it went, from the meta.json the doc mirror writes", () => {
		const meta = { id: "doc_moved0000001", title: "Moved", position: 0, naming: "named" as const, archived: true, movedTo: { id: "doc_new000000001", projectId: "ws_library" } };
		put(".yard/docs/moved.ydoc/index.md", "# Moved\n");
		put(".yard/docs/moved.ydoc/.meta/meta.json", docMetaText(meta));
		const by = Object.fromEntries(listBundles(home, "doc").bundles.map((b) => [b.stem, b]));
		expect(by.moved).toMatchObject({ archived: true, movedTo: { id: "doc_new000000001", projectId: "ws_library" }, broken: false });
		expect(by.plan).toMatchObject({ archived: false, movedTo: null });
		// Brought back: the meta loses both.
		put(".yard/docs/moved.ydoc/.meta/meta.json", docMetaText({ ...meta, archived: undefined }));
		expect(listBundles(home, "doc").bundles.find((b) => b.stem === "moved")).toMatchObject({ archived: false, movedTo: null });
	});
	test("a bundle with a broken identity is listed as broken", () => {
		put(".yard/prototypes/bad.yproto/prototype.json", "{nope");
		expect(listBundles(home, "proto").bundles[0]).toMatchObject({ stem: "bad", title: "bad", broken: true });
	});
	test("tree marks mirrors read-only and names schemas", () => {
		const { files } = bundleTree(home, ".yard/docs/plan.ydoc");
		const by = Object.fromEntries(files.map((f) => [f.path, f]));
		expect(by["index.md"]).toMatchObject({ readOnly: false, schema: null });
		expect(by[".meta/meta.json"]).toMatchObject({ readOnly: false, schema: "yard/doc@1" });
		expect(by[".meta/comments.jsonl"]?.readOnly).toBe(true);
	});
	test("reads a file", () => {
		expect(readBundleFile(home, ".yard/docs/plan.ydoc", "index.md").content).toBe("# Plan\n\nHello");
	});
});

describe("jail", () => {
	test("paths that leave the bundle are refused", () => {
		for (const path of ["../../layout.json", "/etc/passwd", "a/../../x", "a\0b", ".git/config"]) expect(code(() => readBundleFile(home, ".yard/docs/plan.ydoc", path))).toBe("invalid_path");
		for (const bundle of [".yard/docs/../../etc.ydoc", "../x.ydoc", ".yard/docs/plan.md", ".yard/apps/plan.ydoc", "/tmp/x.ydoc", ".yard/docs/a\0.ydoc"]) expect(code(() => bundleTree(home, bundle))).toBe("invalid_path");
	});
	test("a bundle that is a link is not followed", () => {
		symlinkSync(outside, join(home, ".yard/docs/evil.ydoc"));
		expect(code(() => readBundleFile(home, ".yard/docs/evil.ydoc", "secret.txt"))).toBe("invalid_path");
		expect(code(() => writeBundleFile(home, owner, { bundle: ".yard/docs/evil.ydoc", path: "x.md", content: "x" }))).toBe("invalid_path");
		expect(listBundles(home, "doc").bundles.map((b) => b.stem)).toEqual(["plan"]);
	});
	test("a kind folder that is a link out of the home is refused", () => {
		mkdirSync(join(outside, "x.yalbum"));
		symlinkSync(outside, join(home, ".yard/photos"));
		expect(code(() => bundleTree(home, ".yard/photos/x.yalbum"))).not.toBeNull();
		expect(listBundles(home, "album").bundles).toEqual([]);
	});
	test("a file link inside a bundle is never read through or written through", () => {
		symlinkSync(join(outside, "secret.txt"), join(home, ".yard/docs/plan.ydoc/leak.md"));
		expect(code(() => readBundleFile(home, ".yard/docs/plan.ydoc", "leak.md"))).not.toBeNull();
		expect(code(() => writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: "leak.md", content: "over" }))).toBe("invalid_path");
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("top secret");
	});
	test("a folder link inside a bundle is not written into", () => {
		symlinkSync(outside, join(home, ".yard/docs/plan.ydoc/assets"));
		expect(code(() => writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: "assets/x.png", content: "x" }))).not.toBeNull();
		expect(existsSync(join(outside, "x.png"))).toBe(false);
	});
});

describe("write", () => {
	test("a Raw save is checked against its schema", () => {
		const bad = writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: ".meta/meta.json", content: JSON.stringify({ schema: "yard/doc@1", title: 3 }) });
		expect(bad.ok).toBe(false);
		const ok = writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: ".meta/meta.json", content: JSON.stringify({ schema: "yard/doc@1", id: "doc_plan00000001", title: "Plan B" }) });
		expect(ok.ok).toBe(true);
		expect(listBundles(home, "doc").bundles[0]?.title).toBe("Plan B");
	});
	test("an id cannot be changed", () => {
		const r = writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: ".meta/meta.json", content: JSON.stringify({ schema: "yard/doc@1", id: "doc_other0000001", title: "Plan" }) });
		expect(r).toMatchObject({ ok: false, reason: "invalid" });
	});
	test("mirrors are read-only", () => {
		expect(code(() => writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: ".meta/comments.jsonl", content: "" }))).toBe("read_only");
		expect(code(() => writeBundleFile(home, owner, { bundle: ".yard/items/SHED-4.item", path: ".meta/item.json", content: "{}" }))).toBe("read_only");
	});
	test("a stale save is a conflict", () => {
		const { mtimeMs } = readBundleFile(home, ".yard/docs/plan.ydoc", "index.md");
		expect(writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: "index.md", content: "a", baseMtimeMs: mtimeMs }).ok).toBe(true);
		expect(writeBundleFile(home, owner, { bundle: ".yard/docs/plan.ydoc", path: "index.md", content: "b", baseMtimeMs: mtimeMs - 10_000 })).toMatchObject({ ok: false, reason: "conflict" });
	});
	test("YAML is checked", () => {
		const app = createBundle(home, owner, { kind: "app", title: "Store Front" });
		expect(app.path).toBe(".yard/apps/store-front.app");
		const bad = writeBundleFile(home, owner, { bundle: app.path, path: "app.yaml", content: "schema: yard/app@1\nname: store-front\nbuild: { kind: service }\npersistence: reset_daily\n" });
		expect(bad).toMatchObject({ ok: false, reason: "invalid" });
		expect(writeBundleFile(home, owner, { bundle: app.path, path: "app.yaml", content: "schema: yard/app@1\nname: store-front\nbuild: { kind: service }\naccess: link\n" }).ok).toBe(true);
	});
});

describe("create, rename, trash, restore", () => {
	test("creates under a free name with its origin", () => {
		const a = createBundle(home, owner, { kind: "proto", title: "Onboarding", madeBy: { item: "SHED-4" } });
		const b = createBundle(home, owner, { kind: "proto", title: "Onboarding" });
		expect([a.path, b.path]).toEqual([".yard/prototypes/onboarding.yproto", ".yard/prototypes/onboarding-2.yproto"]);
		expect(a.madeBy).toEqual({ item: "SHED-4" });
		expect(a.broken).toBe(false);
		expect(createBundle(home, owner, { kind: "album", title: "Site visit" }).path).toBe(".yard/photos/albums/site-visit.yalbum");
	});
	test("docs, items and canvases are managed elsewhere", () => {
		expect(code(() => createBundle(home, owner, { kind: "doc", title: "x" }))).toBe("managed_elsewhere");
		expect(code(() => renameBundle(home, owner, ".yard/docs/plan.ydoc", "other"))).toBe("managed_elsewhere");
		expect(code(() => renameBundle(home, owner, ".yard/items/SHED-4.item", "SHED-5"))).toBe("managed_elsewhere");
	});
	test("a v1 home keeps them in the same folders: make, rename, trash, restore", () => {
		rmSync(join(home, ".yard/layout.json"));
		forgetLayoutVersion(home);
		const app = createBundle(home, owner, { kind: "app", title: "Demo", stem: "demo", identity: { subdomain: "demo" } });
		expect([app.path, app.broken]).toEqual([".yard/apps/demo.app", false]);
		const renamed = renameBundle(home, owner, createBundle(home, owner, { kind: "album", title: "x" }).path, "y");
		const { trashed } = trashBundle(home, owner, renamed.path);
		expect(restoreBundle(home, owner, trashed).path).toBe(".yard/photos/albums/y.yalbum");
		expect(existsSync(join(home, ".yard/layout.json"))).toBe(false);
	});
	test("rename, trash and restore keep the files", () => {
		const a = createBundle(home, owner, { kind: "album", title: "Trip" });
		const renamed = renameBundle(home, owner, a.path, "trip-2026");
		expect(renamed.path).toBe(".yard/photos/albums/trip-2026.yalbum");
		expect(code(() => renameBundle(home, owner, renamed.path, "../up"))).toBe("invalid_path");
		const { trashed } = trashBundle(home, owner, renamed.path, 1_700_000_000_000);
		expect(trashed).toBe(".yard/trash/trip-2026.yalbum-1700000000000");
		expect(listBundles(home, "album").bundles).toEqual([]);
		const back = restoreBundle(home, owner, trashed);
		expect(back).toMatchObject({ path: ".yard/photos/albums/trip-2026.yalbum", title: "Trip" });
		expect(code(() => restoreBundle(home, owner, ".yard/trash/../../x.yalbum-1700000000000"))).toBe("invalid_path");
	});
	test("restore refuses a taken name", () => {
		const a = createBundle(home, owner, { kind: "album", title: "Trip" });
		const { trashed } = trashBundle(home, owner, a.path);
		createBundle(home, owner, { kind: "album", title: "Trip" });
		expect(code(() => restoreBundle(home, owner, trashed))).toBe("exists");
	});
});
