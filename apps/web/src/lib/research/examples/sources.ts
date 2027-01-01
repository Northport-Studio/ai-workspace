/**
 * What the viewport draws for a variant, from its entry file: a glTF/GLB or OBJ model by URL, a shader from its
 * `.glsl` text (with the bundle's vertex shader when it has one), the material playground's preview, or a scene made
 * in code (a fixture's builder). Pure: the viewer reads the text files and hands them in.
 */
import { entryOf, fileRole, meshFormat, type ExampleFile, type ExampleManifest, type ExampleParam, type ExampleVariant } from "./manifest.ts";
import { paramsToControls, uniformName, uniformValue, type ParamValues } from "./params.ts";
import type { SceneBuilder, SideParams, SideSource } from "./stage.ts";

export type Resolved = { state: "ok"; source: SideSource } | { state: "need"; paths: string[] } | { state: "error"; error: string };

/** The text files a variant needs before it can be drawn (its shaders). */
export function textsNeeded(m: ExampleManifest, v: ExampleVariant | undefined, files: readonly ExampleFile[]): string[] {
	const entry = entryOf(m, v);
	const role = fileRole(entry);
	if (role === "html") return [entry, ...files.filter((f) => f.path !== entry && (fileRole(f.path) === "css" || fileRole(f.path) === "script")).map((f) => f.path)];
	if (role !== "fragment" && role !== "shader" && role !== "vertex") return [];
	const vertex = files.find((f) => fileRole(f.path) === "vertex" && f.path !== entry);
	return [entry, ...(vertex ? [vertex.path] : [])];
}

export function resolveSource(m: ExampleManifest, v: ExampleVariant | undefined, files: readonly ExampleFile[], texts: Readonly<Record<string, string>>, builders: Readonly<Record<string, SceneBuilder>> = {}): Resolved {
	const entry = entryOf(m, v);
	const builder = builders[entry];
	if (builder) return { state: "ok", source: { type: "builder", build: builder } };
	const file = files.find((f) => f.path === entry);
	const role = fileRole(entry);
	const textOf = (path: string) => files.find((f) => f.path === path)?.text ?? texts[path];
	if (role === "gltf" || role === "obj") {
		if (!file?.url) return { state: "error", error: `${entry} is not in the example's files.` };
		return { state: "ok", source: { type: role, url: file.url, playground: m.kind === "material" ? "material" : undefined } };
	}
	if (role === "model") {
		if (!file?.url) return { state: "error", error: `${entry} is not in the example's files.` };
		return { state: "ok", source: { type: "mesh", format: meshFormat(entry)!, url: file.url, playground: m.kind === "material" ? "material" : undefined } };
	}
	if (role === "fragment" || role === "shader" || role === "vertex") {
		const missing = textsNeeded(m, v, files).filter((p) => textOf(p) === undefined);
		if (missing.length) return { state: "need", paths: missing };
		if (role === "vertex") {
			const frag = files.find((f) => fileRole(f.path) === "fragment");
			const fragment = frag ? textOf(frag.path) : undefined;
			if (fragment === undefined) return frag ? { state: "need", paths: [frag.path] } : { state: "error", error: "The example has a vertex shader but no fragment shader." };
			return { state: "ok", source: { type: "shader", vertex: textOf(entry), fragment } };
		}
		const vertex = files.find((f) => fileRole(f.path) === "vertex" && f.path !== entry);
		return { state: "ok", source: { type: "shader", fragment: textOf(entry)!, vertex: vertex ? textOf(vertex.path) : undefined } };
	}
	if (m.kind === "material") return { state: "ok", source: { type: "material" } };
	return { state: "error", error: `The viewer cannot open ${entry}: it draws glTF, GLB, OBJ, STL, PLY, FBX, DAE, 3MF and PCD models and GLSL shaders.` };
}

/** One side's values for the viewport: the person's, with what the variant fixes over them, and the uniforms. */
export function sideParams(params: readonly ExampleParam[], values: Readonly<ParamValues>, v: ExampleVariant | undefined): SideParams {
	const merged = { ...values, ...(v?.params ?? {}) };
	const controls = paramsToControls(params, merged);
	const uniforms: SideParams["uniforms"] = {};
	controls.forEach((c, i) => {
		const u = uniformValue(c);
		if (u !== null) uniforms[uniformName(params[i]!)] = u;
	});
	// A variant's own keys that are no control (`pipeline: "deferred"`) still reach a scene made in code.
	return { values: { ...merged, ...Object.fromEntries(controls.map((c) => [c.key, c.value])) }, uniforms };
}
