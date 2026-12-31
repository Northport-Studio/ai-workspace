// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { controlKind, decimals, defaultValues, formatControl, hexToRgb, labelOf, paramsToControls, uniformName, uniformValue } from "./params.ts";
import { resolveSource, sideParams, textsNeeded } from "./sources.ts";
import type { ExampleManifest } from "./manifest.ts";

describe("params → controls", () => {
	test("labels from keys", () => {
		expect(labelOf("cluster_depth")).toBe("Cluster depth");
		expect(labelOf("lanternAlpha")).toBe("Lantern alpha");
		expect(labelOf("uTime")).toBe("Time");
	});
	test("kinds from the type, the options or the default", () => {
		expect(controlKind({ key: "a", default: 3 })).toBe("slider");
		expect(controlKind({ key: "a", default: "#ff0000" })).toBe("color");
		expect(controlKind({ key: "a", default: true })).toBe("toggle");
		expect(controlKind({ key: "a", options: ["x", "y"] })).toBe("select");
		expect(controlKind({ key: "a", type: "select" })).toBe("text");
		expect(controlKind({ key: "a", default: "hello" })).toBe("text");
	});
	test("a slider infers its range and step, and clamps", () => {
		const [a, b, c] = paramsToControls([{ key: "lights", default: 64 }, { key: "gamma", default: 0.4 }, { key: "n", default: 5, min: 0, max: 10 }], { n: 40 });
		expect(a).toMatchObject({ kind: "slider", min: 0, max: 128, step: 1, value: 64, label: "Lights" });
		expect(b).toMatchObject({ kind: "slider", min: 0, max: 1, step: 0.01, value: 0.4 });
		expect(c).toMatchObject({ value: 10 });
	});
	test("select options and values", () => {
		const [s] = paramsToControls([{ key: "env", options: ["studio", { value: "sunset", label: "Sunset" }] }]);
		expect(s).toMatchObject({ kind: "select", value: "studio", options: [{ value: "studio", label: "studio" }, { value: "sunset", label: "Sunset" }] });
	});
	test("defaults, formats, uniforms", () => {
		const params = [{ key: "bands", default: 6 }, { key: "tint", default: "#336699" }, { key: "on", default: true }];
		expect(defaultValues(params, { bands: 8 })).toEqual({ bands: 8, tint: "#336699", on: true });
		expect(decimals(0.05)).toBe(2);
		expect(decimals(1)).toBe(0);
		const controls = paramsToControls(params);
		expect(controls.map(formatControl)).toEqual(["6", "#336699", "on"]);
		expect(hexToRgb("#336699")).toEqual([0.2, 0.4, 0.6]);
		expect(uniformName({ key: "bands" })).toBe("uBands");
		expect(uniformName({ key: "light_count" })).toBe("uLightCount");
		expect(uniformName({ key: "x", uniform: "iX" })).toBe("iX");
		expect(controls.map(uniformValue)).toEqual([6, [0.2, 0.4, 0.6], 1]);
	});
});

describe("sources", () => {
	const m: ExampleManifest = { kind: "shader", title: "T", entry: "s.frag", params: [{ key: "bands", default: 6 }], measurements: [], citations: [], variants: [] };
	test("a shader needs its text and the bundle's vertex shader", () => {
		const files = [{ path: "s.frag" }, { path: "s.vert" }];
		expect(textsNeeded(m, undefined, files)).toEqual(["s.frag", "s.vert"]);
		expect(resolveSource(m, undefined, files, {})).toEqual({ state: "need", paths: ["s.frag", "s.vert"] });
		expect(resolveSource(m, undefined, files, { "s.frag": "F", "s.vert": "V" })).toEqual({ state: "ok", source: { type: "shader", fragment: "F", vertex: "V" } });
	});
	test("models by URL, builders by entry, an unknown file explained", () => {
		const model = { ...m, kind: "model", entry: "a.glb" };
		expect(resolveSource(model, undefined, [{ path: "a.glb", url: "/f/a" }], {})).toEqual({ state: "ok", source: { type: "gltf", url: "/f/a", playground: undefined } });
		expect(resolveSource(model, undefined, [], {}).state).toBe("error");
		const build = () => ({ root: {} as never });
		expect(resolveSource({ ...m, entry: "scene.js" }, undefined, [], {}, { "scene.js": build })).toEqual({ state: "ok", source: { type: "builder", build } });
		expect(resolveSource({ ...m, kind: "scene", entry: "x.blend" }, undefined, [], {}).state).toBe("error");
	});
	test("a variant's params over the person's, with uniforms", () => {
		const s = sideParams(m.params, { bands: 4 }, { id: "b", label: "B", params: { bands: 12, pipeline: "deferred" } });
		expect(s.values).toEqual({ bands: 12, pipeline: "deferred" });
		expect(s.uniforms).toEqual({ uBands: 12 });
	});
});
