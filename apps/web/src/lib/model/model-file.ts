/**
 * 3D model files outside the research examples: which files are models (glTF, GLB, OBJ, STL, PLY and the other
 * formats the research viewport reads), what the viewport (`research/examples/stage.ts`) is handed for one, and the
 * model files a reply names. Pure: `ModelPreview` draws them, Files, attachments and replies ask.
 */
import { meshFormat, type MeshFormat } from "#lib/research/examples/manifest.ts";
import type { SideSource } from "#lib/research/examples/stage.ts";

export type ModelFormat = "gltf" | "glb" | "obj" | MeshFormat;

/** A model file's format by its name; null for anything else. */
export function modelFormat(path: string): ModelFormat | null {
	const name = path.toLowerCase().split(/[?#]/)[0] ?? "";
	if (name.endsWith(".glb")) return "glb";
	if (name.endsWith(".gltf")) return "gltf";
	if (name.endsWith(".obj")) return "obj";
	return meshFormat(name);
}

/** What the viewport loads for a model at `url`: glTF and GLB by the glTF loader, OBJ by its own, the rest by format. */
export function modelSource(format: ModelFormat, url: string): SideSource {
	if (format === "gltf" || format === "glb") return { type: "gltf", url };
	if (format === "obj") return { type: "obj", url };
	return { type: "mesh", format, url };
}

/** "GLB model", "STL mesh". */
export function modelLabel(format: ModelFormat): string {
	if (format === "gltf" || format === "glb") return `${format.toUpperCase()} model`;
	if (format === "obj") return "OBJ model";
	return `${format.toUpperCase()} mesh`;
}

const PATH = /(?:^|[\s(`"'[<])((?:\.{0,2}\/)?[A-Za-z0-9_@~-][A-Za-z0-9_@~.\/-]*\.(?:glb|gltf|obj|stl|ply|fbx|dae|3mf|pcd))(?=$|[\s)`"'\]>.,;:!?])/gi;

/**
 * The workspace paths of model files a reply names, in order, each once: in its text, a link or inline code. Web
 * addresses are left out (a reply must not make the browser fetch from wherever it points).
 */
export function modelMentions(text: string): string[] {
	const seen = new Set<string>();
	// A path starts after a space or a bracket, so the path inside a web address (after `://`) is never one.
	for (const m of text.matchAll(PATH)) {
		const path = m[1]!.replace(/^\.\//, "");
		if (!path.includes("//") && !path.startsWith("/")) seen.add(path);
	}
	return [...seen];
}
