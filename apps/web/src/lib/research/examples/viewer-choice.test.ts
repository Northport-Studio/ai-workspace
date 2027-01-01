// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { chooseViewer, fileFormat, fileViewer, firstFile, modDraws, type ModViewer } from "./viewer-choice.ts";

const m = (kind: string, entry: string, viewer?: string) => ({ kind, entry, ...(viewer ? { viewer } : {}) });
const LAS: ModViewer = { key: "lidar/points", title: "Point cloud", for: [".las", "pointcloud"] };

describe("fileFormat", () => {
	test("by extension", () => {
		const paths = ["a.glb", "b.stl", "c.ply", "index.html", "logo.svg", "runs.csv", "runs.tsv", "out.json", "nb.ipynb", "p.png", "v.mp4", "s.wav", "paper.pdf", "notes.md", "main.py", "log.txt", "blob.bin"];
		expect(paths.map(fileFormat)).toEqual(["model", "model", "model", "html", "svg", "table", "table", "json", "notebook", "image", "video", "audio", "pdf", "markdown", "code", "text", "other"]);
	});
});

describe("chooseViewer", () => {
	test("a model opens in the viewport whatever the kind", () => {
		expect(chooseViewer({ manifest: m("data", "part.stl"), paths: ["part.stl"] })).toEqual({ viewer: "three" });
		expect(chooseViewer({ manifest: m("other", "scan.ply"), paths: ["scan.ply"] })).toEqual({ viewer: "three" });
		expect(chooseViewer({ manifest: m("scene", "s.glb"), paths: ["s.glb"] })).toEqual({ viewer: "three" });
	});
	test("shaders, materials and code-built scenes use the viewport", () => {
		expect(chooseViewer({ manifest: m("shader", "x.frag"), paths: ["x.frag"] }).viewer).toBe("three");
		expect(chooseViewer({ manifest: m("material", "m.json"), paths: ["m.json"] }).viewer).toBe("three");
		expect(chooseViewer({ manifest: m("scene", "scene.js"), paths: [], built: true }).viewer).toBe("three");
	});
	test("an HTML entry opens in the sandbox, whatever the kind", () => {
		expect(chooseViewer({ manifest: m("data", "index.html"), paths: ["index.html", "lib/plot.js"] })).toEqual({ viewer: "web" });
		expect(chooseViewer({ manifest: m("web", "app.js"), paths: ["app.js"] })).toEqual({ viewer: "web" });
	});
	test("anything else opens in the files viewer on the entry", () => {
		expect(chooseViewer({ manifest: m("data", "runs.csv"), paths: ["runs.csv", "notes.md"] })).toEqual({ viewer: "files", file: "runs.csv" });
		expect(chooseViewer({ manifest: m("web", "notes.md"), paths: ["notes.md"] })).toEqual({ viewer: "files", file: "notes.md" });
		// An entry that is not in the bundle: the first file with a preview.
		expect(chooseViewer({ manifest: m("data", "gone.csv"), paths: ["blob.bin", "paper.pdf"] })).toEqual({ viewer: "files", file: "paper.pdf" });
		expect(chooseViewer({ manifest: m("data", "gone.csv"), paths: [] })).toEqual({ viewer: "files", file: null });
	});
	test("the manifest's viewer wins", () => {
		expect(chooseViewer({ manifest: m("scene", "s.glb", "files"), paths: ["s.glb"] })).toEqual({ viewer: "files", file: "s.glb" });
		expect(chooseViewer({ manifest: m("data", "index.html", "files"), paths: ["index.html"] })).toEqual({ viewer: "files", file: "index.html" });
		expect(chooseViewer({ manifest: m("data", "x.js", "web"), paths: ["x.js"] })).toEqual({ viewer: "web" });
		expect(chooseViewer({ manifest: m("data", "x.js", "three"), paths: ["x.js"] })).toEqual({ viewer: "three" });
		expect(chooseViewer({ manifest: m("data", "runs.csv", "auto"), paths: ["runs.csv"] }).viewer).toBe("files");
	});
	test("a mod's viewer: named, by kind, or by an extension Yard cannot draw", () => {
		expect(chooseViewer({ manifest: m("data", "scan.las", "lidar/points"), paths: ["scan.las"], mods: [LAS] })).toEqual({ viewer: "mod", key: "lidar/points" });
		expect(chooseViewer({ manifest: m("pointcloud", "scan.csv"), paths: ["scan.csv"], mods: [LAS] })).toEqual({ viewer: "mod", key: "lidar/points" });
		expect(chooseViewer({ manifest: m("data", "scan.las"), paths: ["scan.las"], mods: [LAS] })).toEqual({ viewer: "mod", key: "lidar/points" });
		// Yard draws a CSV itself; the extension match is only for what it cannot.
		expect(chooseViewer({ manifest: m("data", "runs.csv"), paths: ["runs.csv"], mods: [{ ...LAS, for: [".csv"] }] }).viewer).toBe("files");
	});
	test("a named mod viewer that is not on falls back, and says so", () => {
		expect(chooseViewer({ manifest: m("data", "runs.csv", "lidar/points"), paths: ["runs.csv"] })).toEqual({ viewer: "files", file: "runs.csv", missing: "lidar/points" });
	});
});

describe("helpers", () => {
	test("modDraws", () => {
		expect(modDraws(LAS, { kind: "PointCloud" })).toBe(true);
		expect(modDraws(LAS, { path: "a/b/SCAN.LAS" })).toBe(true);
		expect(modDraws({ ...LAS, for: ["*.las"] }, { path: "x.las" })).toBe(true);
		expect(modDraws(LAS, { path: "x.laz" })).toBe(false);
	});
	test("firstFile and fileViewer", () => {
		expect(firstFile("b.md", ["a.bin", "b.md"])).toBe("b.md");
		expect(firstFile("z", ["a.bin"])).toBe("a.bin");
		expect(fileViewer("scan.las", [LAS])).toEqual({ format: "other", mod: "lidar/points" });
		expect(fileViewer("runs.csv", [LAS])).toEqual({ format: "table" });
	});
});
