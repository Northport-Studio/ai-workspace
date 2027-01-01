// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { modelFormat, modelLabel, modelMentions, modelSource } from "./model-file.ts";

describe("modelFormat", () => {
	test("glTF, GLB, OBJ, STL, PLY and the other mesh formats; nothing else", () => {
		expect(["a.glb", "b.GLTF", "c.obj", "d.stl", "e.ply", "f.fbx", "g.3mf"].map(modelFormat)).toEqual(["glb", "gltf", "obj", "stl", "ply", "fbx", "3mf"]);
		expect(["a.png", "notes.md", "glb", "a.glb.txt", ""].map(modelFormat)).toEqual([null, null, null, null, null]);
		expect(modelFormat("/files/door.glb?v=2")).toBe("glb");
	});
});

describe("modelSource", () => {
	test("the loader each format goes to", () => {
		expect(modelSource("glb", "blob:1")).toEqual({ type: "gltf", url: "blob:1" });
		expect(modelSource("gltf", "u")).toEqual({ type: "gltf", url: "u" });
		expect(modelSource("obj", "u")).toEqual({ type: "obj", url: "u" });
		expect(modelSource("stl", "u")).toEqual({ type: "mesh", format: "stl", url: "u" });
		expect(modelSource("ply", "u")).toEqual({ type: "mesh", format: "ply", url: "u" });
		expect(modelLabel("glb")).toBe("GLB model");
		expect(modelLabel("stl")).toBe("STL mesh");
	});
});

describe("modelMentions", () => {
	test("paths in text, code and links, once each, in order; web addresses are not paths", () => {
		const text = "Exported `out/door.glb` and out/hinge.stl. See [the scan](scans/room.ply), again out/door.glb, and https://example.com/x.glb.";
		expect(modelMentions(text)).toEqual(["out/door.glb", "out/hinge.stl", "scans/room.ply"]);
		expect(modelMentions("./model.obj is ready")).toEqual(["model.obj"]);
		expect(modelMentions("No models, just notes.md and a.png")).toEqual([]);
	});
});
