/**
 * Which viewer an example opens in, and how each of its files is shown: pure, so the choice is unit-tested.
 *
 * The manifest's `viewer` says it outright (`three`, `web`, `files`, a mod's viewer `<mod>/<view>`); `auto` (or none)
 * goes by the kind and the entry file:
 *   1. a mod's viewer that lists the example's kind, or the entry's extension when Yard has no viewer of its own for it;
 *   2. a model file (glTF, GLB, OBJ, STL, PLY, FBX, DAE, 3MF, PCD) → the 3D viewport, whatever the kind; a 3D kind with a
 *      shader, a material playground or a scene made in code → the viewport too;
 *   3. an HTML entry, or kind `web` → the locked sandbox (a custom playground is an `index.html`);
 *   4. anything else → the files viewer, on the entry: each file in its own preview, with a switcher.
 */
import { previewKind } from "#lib/files/preview-kind.ts";
import { fileRole, isThreeKind, type ExampleManifest } from "./manifest.ts";

/** How one file is drawn in the files viewer. */
export type FileFormat = "model" | "html" | "image" | "svg" | "video" | "audio" | "pdf" | "markdown" | "code" | "text" | "table" | "json" | "notebook" | "other";

const extOf = (path: string): string => {
	const base = (path.split("/").pop() ?? "").toLowerCase();
	const dot = base.lastIndexOf(".");
	return dot > 0 ? base.slice(dot + 1) : "";
};

export function fileFormat(path: string): FileFormat {
	const role = fileRole(path);
	if (role === "gltf" || role === "obj" || role === "model") return "model";
	const ext = extOf(path);
	if (ext === "html" || ext === "htm") return "html";
	if (ext === "svg") return "svg";
	if (ext === "csv" || ext === "tsv") return "table";
	if (ext === "json" || ext === "geojson") return "json";
	if (ext === "ipynb") return "notebook";
	const kind = previewKind(path);
	return kind === "other" ? "other" : kind;
}

/** Formats read as text before they are drawn; the others load from a URL. */
export const TEXT_FORMATS: readonly FileFormat[] = ["markdown", "code", "text", "table", "json", "notebook", "html"];
/** Formats whose bytes the browser loads from a URL (the viewport loads models from theirs). */
export const URL_FORMATS: readonly FileFormat[] = ["image", "svg", "video", "audio", "pdf", "model"];

/** What a format is called on the switcher and in the fallback. */
export const FORMAT_LABEL: Record<FileFormat, string> = {
	model: "3D model", html: "Page", image: "Image", svg: "SVG", video: "Video", audio: "Audio", pdf: "PDF", markdown: "Markdown", code: "Code", text: "Text", table: "Table", json: "JSON", notebook: "Notebook", other: "File",
};

/** A mod's viewer: a view in the `research.example` slot, with what it says it draws (`for`: kinds and `.ext`s). */
export interface ModViewer {
	key: string;
	title: string;
	for: readonly string[];
}

export type ViewerChoice =
	| { viewer: "three" }
	| { viewer: "web" }
	| { viewer: "mod"; key: string }
	| { viewer: "files"; file: string | null };

export interface ChoiceInput {
	manifest: Pick<ExampleManifest, "kind" | "entry" | "viewer">;
	/** The bundle's files (without example.json). */
	paths: readonly string[];
	mods?: readonly ModViewer[];
	/** The entry is a scene made in code (a fixture's builder). */
	built?: boolean;
}

/** Whether a mod's viewer says it draws this kind, or this file by its extension (`.las`, `las`). */
export function modDraws(mod: ModViewer, what: { kind?: string; path?: string }): boolean {
	const ext = what.path ? extOf(what.path) : "";
	return mod.for.some((f) => {
		const t = f.trim().toLowerCase();
		if (what.kind && t === what.kind.toLowerCase()) return true;
		return !!ext && (t === `.${ext}` || t === `*.${ext}`);
	});
}

/** The file the files viewer opens first: the entry when it is a file of the bundle, else the first that has a preview. */
export function firstFile(entry: string, paths: readonly string[]): string | null {
	if (paths.includes(entry)) return entry;
	return paths.find((p) => fileFormat(p) !== "other") ?? paths[0] ?? null;
}

function auto({ manifest, paths, mods = [], built = false }: ChoiceInput): ViewerChoice {
	const entry = manifest.entry;
	const format = fileFormat(entry);
	const byKind = mods.find((m) => modDraws(m, { kind: manifest.kind }));
	if (byKind) return { viewer: "mod", key: byKind.key };
	if (format === "other" || format === "text") {
		const byExt = mods.find((m) => modDraws(m, { path: entry }));
		if (byExt) return { viewer: "mod", key: byExt.key };
	}
	if (format === "model" || built) return { viewer: "three" };
	const role = fileRole(entry);
	if (isThreeKind(manifest.kind) && (role === "fragment" || role === "vertex" || role === "shader" || manifest.kind === "material")) return { viewer: "three" };
	if (format === "html" || (manifest.kind === "web" && /\.m?js$/i.test(entry))) return { viewer: "web" };
	return { viewer: "files", file: firstFile(entry, paths) };
}

/** The viewer for an example. A `viewer` the manifest names that cannot be had (a mod that is not on) falls back to `auto`. */
export function chooseViewer(input: ChoiceInput): ViewerChoice & { missing?: string } {
	const want = input.manifest.viewer?.trim() || "auto";
	if (want === "three") return { viewer: "three" };
	if (want === "web") return { viewer: "web" };
	if (want === "files") return { viewer: "files", file: firstFile(input.manifest.entry, input.paths) };
	if (want !== "auto") {
		if ((input.mods ?? []).some((m) => m.key === want)) return { viewer: "mod", key: want };
		return { ...auto(input), missing: want };
	}
	return auto(input);
}

/** How one file opens when it is picked in the files viewer: a mod's viewer for its extension when Yard has none. */
export function fileViewer(path: string, mods: readonly ModViewer[] = []): { format: FileFormat; mod?: string } {
	const format = fileFormat(path);
	if (format === "other" || format === "text") {
		const mod = mods.find((m) => modDraws(m, { path }));
		if (mod) return { format, mod: mod.key };
	}
	return { format };
}
