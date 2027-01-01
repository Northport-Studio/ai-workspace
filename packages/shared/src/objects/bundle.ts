/**
 * Object bundles (spec "Everything is files", plan A §3.1): Yard's objects are folders with a suffix in the project's
 * hidden `.yard/` (`.item`, `.ydoc`, `.yproto`, `.ycanvas`, `.flow`, `.app`, `.yalbum`), each with its own files and a
 * `.meta/` folder of what mirrors the database. This is the suffix registry: which folder a kind lives in, which file
 * is its main one, and which schema (`yard/<kind>@n`) each of its files follows. Pure: shared by the runner (which reads
 * and writes the files), the API and the web app's Raw view.
 */
import { z } from "zod";

/** The folder in a bundle that mirrors the database (comments, chat, runs, history). */
export const META_DIR = ".meta";

export type BundleKind = "item" | "doc" | "proto" | "canvas" | "flow" | "app" | "album" | "example";
export type FileFormat = "json" | "yaml" | "markdown" | "text";

export interface BundleKindDef {
	kind: BundleKind;
	/** The folder name's suffix, with its dot. */
	suffix: `.${string}`;
	/** Where bundles of this kind are, relative to the project home. */
	dir: string;
	/** What the object registry (`object.kind`) calls it. */
	objectKind: string;
	/** The file a new bundle starts with and the object's view opens; relative to the bundle. */
	main: string;
	/** The file that says which bundle this is and holds its title and origin, relative to the bundle. */
	identity: string;
	/** Files with a schema, relative to the bundle: their schema id and format. */
	files: Record<string, { schema: string; format: FileFormat }>;
}

export const BUNDLE_KINDS: Record<BundleKind, BundleKindDef> = {
	item: { kind: "item", suffix: ".item", dir: ".yard/items", objectKind: "item", main: "item.md", identity: `${META_DIR}/item.json`, files: { [`${META_DIR}/item.json`]: { schema: "yard/item@1", format: "json" } } },
	doc: { kind: "doc", suffix: ".ydoc", dir: ".yard/docs", objectKind: "doc", main: "index.md", identity: `${META_DIR}/meta.json`, files: { [`${META_DIR}/meta.json`]: { schema: "yard/doc@1", format: "json" } } },
	proto: { kind: "proto", suffix: ".yproto", dir: ".yard/prototypes", objectKind: "prototype", main: "prototype.json", identity: "prototype.json", files: { "prototype.json": { schema: "yard/proto@2", format: "json" } } },
	canvas: { kind: "canvas", suffix: ".ycanvas", dir: ".yard/canvas", objectKind: "canvas", main: `${META_DIR}/meta.json`, identity: `${META_DIR}/meta.json`, files: { [`${META_DIR}/meta.json`]: { schema: "yard/canvas@1", format: "json" } } },
	// The `.flow` schema (`yard/flow@1`) is the automations step's (A54); until it registers one, a flow's files are read as they are.
	flow: { kind: "flow", suffix: ".flow", dir: ".yard/automations", objectKind: "automation", main: "flow.yaml", identity: "flow.yaml", files: {} },
	app: { kind: "app", suffix: ".app", dir: ".yard/apps", objectKind: "app", main: "app.yaml", identity: "app.yaml", files: { "app.yaml": { schema: "yard/app@1", format: "yaml" } } },
	album: { kind: "album", suffix: ".yalbum", dir: ".yard/photos/albums", objectKind: "album", main: "album.json", identity: "album.json", files: { "album.json": { schema: "yard/album@1", format: "json" } } },
	// A research example (wave 17): `example.json` (`ExampleManifest`) and the files it shows (a scene, a shader, a page).
	example: { kind: "example", suffix: ".yexample", dir: ".yard/research/examples", objectKind: "example", main: "example.json", identity: "example.json", files: { "example.json": { schema: "yard/example@1", format: "json" } } },
};

export const BUNDLE_KIND_LIST = Object.keys(BUNDLE_KINDS) as BundleKind[];
export const BundleKindSchema = z.enum(BUNDLE_KIND_LIST as [BundleKind, ...BundleKind[]]);

const STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const SUFFIXES = BUNDLE_KIND_LIST.map((k) => BUNDLE_KINDS[k].suffix);

/** The kind a folder name's suffix says (`plan.ydoc` → `doc`), or null for a folder that is not a bundle. */
export function kindOfBundleName(name: string): BundleKind | null {
	for (const kind of BUNDLE_KIND_LIST) {
		const { suffix } = BUNDLE_KINDS[kind];
		if (name.endsWith(suffix) && isValidBundleStem(name.slice(0, -suffix.length))) return kind;
	}
	return null;
}

/** A bundle's name without its suffix: a letter or digit first, then letters, digits, `.`, `_`, `-`; never `..`. */
export const isValidBundleStem = (stem: string): boolean => STEM.test(stem) && !stem.includes("..") && !SUFFIXES.some((s) => stem.endsWith(s));

/** `<stem><suffix>`, checked. */
export function bundleName(kind: BundleKind, stem: string): string {
	if (!isValidBundleStem(stem)) throw new Error(`invalid bundle name: ${JSON.stringify(stem)}`);
	return `${stem}${BUNDLE_KINDS[kind].suffix}`;
}

/** Where a bundle of `kind` named `stem` is, relative to the project home: `.yard/docs/plan.ydoc`. */
export const bundlePathOf = (kind: BundleKind, stem: string): string => `${BUNDLE_KINDS[kind].dir}/${bundleName(kind, stem)}`;

/**
 * A bundle's kind and stem from its path in the home (`.yard/docs/plan.ydoc`), or null when the path is not where
 * bundles of its suffix live. An item's own canvas (`.yard/items/KEY-1.item/canvas.ycanvas`) is a bundle too.
 */
export function parseBundlePath(path: string): { kind: BundleKind; stem: string; name: string } | null {
	if (path.includes("\0") || path.includes("\\")) return null;
	const cut = path.lastIndexOf("/");
	if (cut <= 0) return null;
	const dir = path.slice(0, cut);
	const name = path.slice(cut + 1);
	const kind = kindOfBundleName(name);
	if (!kind) return null;
	const stem = name.slice(0, -BUNDLE_KINDS[kind].suffix.length);
	if (dir === BUNDLE_KINDS[kind].dir) return { kind, stem, name };
	if (kind === "canvas" && /^\.yard\/items\/[A-Z][A-Z0-9]{0,9}-[1-9][0-9]{0,8}\.item$/.test(dir)) return { kind, stem, name };
	return null;
}

/**
 * A path inside a bundle, as an editor sends it: relative, `/`-separated, no `.`/`..`/empty part, no NUL or backslash.
 * The runner proves it again through the path jail before it touches the disk.
 */
export const BundleFilePath = z
	.string()
	.min(1)
	.max(400)
	.refine((p) => !p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "must be a relative path inside the bundle");

/** A slug for a new bundle from a title: `Launch plan (v2)` → `launch-plan-v2`; never empty. */
export function bundleStemFromTitle(title: string): string {
	const slug = title
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60)
		.replace(/-+$/g, "");
	return slug || "untitled";
}

/**
 * Where an object came from (spec decision 2, "Made by KEY-n"): the item it was made in, the run that made it, or the
 * automation. Kept in the bundle's identity file and mirrored as a `made_by` link in `object_link`, so the object
 * shows "Made by SHED-41" and the item lists what it made.
 */
export const ObjectOrigin = z
	.object({
		/** The item's key, `SHED-41`. */
		item: z
			.string()
			.regex(/^[A-Z][A-Z0-9]{0,9}-[1-9][0-9]{0,8}$/)
			.optional(),
		/** The run that made it (`run_…`). */
		run: z
			.string()
			.regex(/^[A-Za-z0-9_-]{1,64}$/)
			.optional(),
		/** The automation bundle (`nightly-playtest.flow`). */
		automation: z
			.string()
			.max(120)
			.regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.flow$/)
			.optional(),
		at: z.iso.datetime({ offset: true }).optional(),
	})
	.refine((o) => o.item || o.run || o.automation, "an origin names an item, a run or an automation")
	.meta({ id: "ObjectOrigin" });
export type ObjectOrigin = z.infer<typeof ObjectOrigin>;

/** `.meta/item.json` (written by the item bundle step, DM21): read here, never written. */
export const ItemBundleMeta = z.looseObject({
	schema: z.literal("yard/item@1"),
	key: z.string().regex(/^[A-Z][A-Z0-9]{0,9}$/),
	n: z.number().int().min(1),
	slug: z.string().max(100).optional(),
	title: z.string().max(300).nullable().optional(),
});
export type ItemBundleMeta = z.infer<typeof ItemBundleMeta>;
