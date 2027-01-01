// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { exampleFromDetail, fileRole, formatMeasurement, guessEntry, kindIcon, kindLabel, listLine, measurementsFor, meshFormat, parseManifest, variantsOf } from "./manifest.ts";

describe("parseManifest", () => {
	test("reads the viewer's full shape", () => {
		const r = parseManifest({
			kind: "scene",
			title: "64 lights",
			entry: "scene.glb",
			params: [{ key: "lights", default: 64, min: 1, max: 64 }],
			measurements: [{ label: "Frame", value: 11.2, unit: "ms", variant: "a" }],
			citations: [2, { source: 5, where: "Verdict" }],
			variants: [{ id: "a", label: "Forward+" }, { id: "b" }],
		});
		if (!r.ok) throw new Error(r.error);
		expect(r.warnings).toEqual([]);
		expect(r.manifest.params[0]).toMatchObject({ key: "lights", default: 64, min: 1, max: 64 });
		expect(r.manifest.citations).toEqual([{ source: 2 }, { source: 5, title: undefined, url: undefined, where: "Verdict" }]);
		expect(r.manifest.variants.map((v) => v.label)).toEqual(["Forward+", "B"]);
	});

	test("reads the contract's records (yard/example@1)", () => {
		const r = parseManifest({ schema: "yard/example@1", kind: "shader", title: "Bands", params: { uBands: { value: 6, min: 1, max: 24 }, tint: { value: "#336699", label: "Tint" } }, measurements: { frameMs: 4.2, drawCalls: 120 }, citations: [1, 3] }, ["example.json", "bands.frag"]);
		if (!r.ok) throw new Error(r.error);
		expect(r.manifest.entry).toBe("bands.frag");
		expect(r.manifest.params.map((p) => [p.key, p.default, p.label])).toEqual([
			["uBands", 6, undefined],
			["tint", "#336699", "Tint"],
		]);
		expect(r.manifest.measurements).toEqual([
			{ label: "Frame ms", value: 4.2, unit: undefined, variant: undefined, better: undefined, pass: undefined },
			{ label: "Draw calls", value: 120, unit: undefined, variant: undefined, better: undefined, pass: undefined },
		]);
	});

	test("is lenient: JSON text, a missing kind, aliases, bad params said and left out", () => {
		const r = parseManifest(JSON.stringify({ title: "T", entry: "index.html", params: [{ name: "gap", value: 8 }, { label: "no key" }, 3], variants: [{ id: "a" }, { id: "a" }] }));
		if (!r.ok) throw new Error(r.error);
		expect(r.manifest.kind).toBe("other");
		expect(r.manifest.params.map((p) => p.key)).toEqual(["gap"]);
		expect(r.manifest.variants).toHaveLength(1);
		expect(r.warnings).toEqual(['variant "a" is listed twice', "params[1] has no key", "params[2] is not an object"]);
	});

	test("takes the entry from a variant, or fails without one", () => {
		const v = parseManifest({ title: "T", variants: [{ id: "a", entry: "a.html" }] });
		expect(v.ok && v.manifest.entry).toBe("a.html");
		expect(parseManifest({ title: "T" })).toEqual({ ok: false, error: "example.json names no entry file" });
		expect(parseManifest({ entry: "x" })).toEqual({ ok: false, error: "example.json has no title" });
		expect(parseManifest("{nope").ok).toBe(false);
		expect(parseManifest([1])).toEqual({ ok: false, error: "example.json is not an object" });
	});
});

describe("exampleFromDetail", () => {
	const detail = {
		id: "exm_1",
		researchId: "res_1",
		objectId: null,
		projectId: "prj_1",
		kind: "web",
		title: "HUD",
		path: ".yard/research/examples/hud.yexample",
		status: "ready" as const,
		madeBy: "Ada",
		createdAt: "2026-12-30T00:00:00Z",
		research: { id: "res_1", title: "HUDs", layer: "topic" as const, category: "Games/UI", version: 1 },
	};
	test("reads the manifest and drops example.json from the files", () => {
		const r = exampleFromDetail({ ...detail, manifest: { schema: "yard/example@1", kind: "web", title: "HUD", params: {}, measurements: {}, citations: [], madeBy: { item: "SHED-41" } }, files: [{ path: "example.json", size: 10, url: "/f/1" }, { path: "index.html", size: 99, url: "/f/2" }] });
		if (!r.ok) throw new Error(r.error);
		expect(r.example.manifest.entry).toBe("index.html");
		expect(r.example.files.map((f) => f.path)).toEqual(["index.html"]);
		expect(r.example.madeBy).toBe("made by SHED-41");
	});
	test("says why without a manifest", () => {
		expect(exampleFromDetail({ ...detail, status: "building", manifest: null, files: [] })).toEqual({ ok: false, error: "The example is still being built." });
	});
});

describe("helpers", () => {
	test("fileRole and guessEntry", () => {
		expect(["a.glb", "b.gltf", "m.obj", "x.vert", "x.vert.glsl", "s.frag", "s_frag.glsl", "n.glsl", "p.html", "p.css", "p.js", "t.png", "r.json"].map(fileRole)).toEqual(["gltf", "gltf", "obj", "vertex", "vertex", "fragment", "fragment", "shader", "html", "css", "script", "image", "other"]);
		expect(guessEntry(["hud.css", "pages/index.html", "a.html"])).toBe("pages/index.html");
		expect(guessEntry(["x.vert", "x.frag"])).toBe("x.frag");
		// Any file opens now, so a bundle with no viewport or page file still has an entry.
		expect(guessEntry(["notes.md"])).toBe("notes.md");
		expect(guessEntry(["readme.md", "part.stl"])).toBe("part.stl");
		expect(guessEntry([])).toBeUndefined();
	});
	test("mesh formats and the viewer field", () => {
		expect(["a.stl", "b.PLY", "c.fbx", "d.dae", "e.3mf", "f.pcd", "g.step"].map(meshFormat)).toEqual(["stl", "ply", "fbx", "dae", "3mf", "pcd", null]);
		expect(fileRole("part.stl")).toBe("model");
		const r = parseManifest({ kind: "data", title: "Runs", entry: "runs.csv", viewer: "files" });
		if (!r.ok) throw new Error(r.error);
		expect(r.manifest.viewer).toBe("files");
		const old = parseManifest({ kind: "scene", title: "Old", entry: "s.glb" });
		if (!old.ok) throw new Error(old.error);
		expect(old.manifest.viewer).toBeUndefined();
	});
	test("kinds, variants, measurements", () => {
		expect(kindLabel("shader")).toBe("Shader");
		expect(kindLabel("audio")).toBe("Audio");
		expect(kindIcon("audio")).toBe("file");
		const m = { kind: "scene", title: "T", entry: "s.glb", params: [], measurements: [{ label: "Frame", value: 11.234, unit: "ms", variant: "a" }, { label: "Speed-up", value: 4, unit: "×" }], citations: [], variants: [] };
		expect(variantsOf(m)).toEqual([{ id: "main", label: "T", entry: "s.glb" }]);
		expect(measurementsFor(m, "a").map(formatMeasurement)).toEqual(["11.23 ms"]);
		expect(measurementsFor(m, null).map(formatMeasurement)).toEqual(["4×"]);
		expect(listLine({ id: "e", manifest: m, files: [] })).toBe("Scene · ready");
		expect(listLine({ id: "e", manifest: m, files: [], note: "Light probes" })).toBe("Scene · Light probes");
	});
});
