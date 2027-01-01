/**
 * What the mod editor's right column reads from the files being edited (prototype "mod-editor"): the views to draw in
 * the live preview, the bus events the mod listens to, and the keys it needs with whose key each is. Plain functions
 * over the files as they are in the editor, edits included, so the column follows what is typed.
 */
import type { ModFiles, ModSecretScope } from "@yard/shared/contract";
import { secretNeeds } from "@yard/shared/mod";
import { checkView, type ViewDef } from "@yard/shared/view";

/** The manifest as typed, or null while it does not parse. */
export function manifestOf(files: ModFiles): Record<string, unknown> | null {
	const text = files["mod.json"];
	if (!text) return null;
	try {
		const out = JSON.parse(text) as unknown;
		return out && typeof out === "object" && !Array.isArray(out) ? (out as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** One view of the mod for the preview: drawn from the edited file (JSON), or only named (YAML: read on the server). */
export type PreviewView = { path: string; view: ViewDef } | { path: string; problem: string } | { path: string; yaml: true };

/** The views the manifest lists, each read from the files being edited where the browser can (JSON). */
export function previewViews(files: ModFiles): PreviewView[] {
	const manifest = manifestOf(files);
	if (!manifest) return [];
	return strings(manifest.views).map((path) => {
		const text = files[path];
		if (text === undefined) return { path, problem: "the manifest lists it, but there is no such file" };
		if (!path.endsWith(".json")) return { path, yaml: true as const };
		try {
			const checked = checkView(JSON.parse(text));
			return checked.ok ? { path, view: checked.view } : { path, problem: `${checked.path}: ${checked.message}` };
		} catch (err) {
			return { path, problem: `does not parse: ${(err as Error).message.split("\n")[0]}` };
		}
	});
}

/** A bus event the mod runs on, as its files declare it. */
export interface DeclaredEvent {
	/** `project.ready`, `webhook`, `every 10 min`. */
	event: string;
	/** What runs: `action payouts.lookup`, `system sync`. */
	runs: string;
}

/** The events its actions (`on: [project.ready]`) and systems (`on: [webhook, every 10 min]`) run on. */
export function declaredEvents(files: ModFiles): DeclaredEvent[] {
	const manifest = manifestOf(files);
	if (!manifest) return [];
	const out: DeclaredEvent[] = [];
	for (const [name, def] of Object.entries(record(manifest.actions))) for (const event of strings(record(def).on)) out.push({ event, runs: `action ${name}` });
	for (const [name, def] of Object.entries(record(manifest.systems))) for (const event of strings(record(def).on)) out.push({ event, runs: `system ${name}` });
	return out;
}

/** A key the mod needs (`needs: ["secret: STRIPE_KEY org"]`) and whose it is. */
export interface KeyNeed {
	name: string;
	scope: ModSecretScope;
}

export function keyNeeds(files: ModFiles): KeyNeed[] {
	const manifest = manifestOf(files);
	if (!manifest) return [];
	return secretNeeds(strings(manifest.needs)).map((n) => ({ name: n.name, scope: n.scope }));
}

/** The prototype's choice of whose key: Org (one for everyone), Mine (the org's, or my own when I add one), Each member. */
export const KEY_CHOICES: { value: ModSecretScope; label: string; title: string }[] = [
	{ value: "org", label: "Org", title: "One key for everyone, set by an org admin" },
	{ value: "member-optional", label: "Mine", title: "The org's key, or your own when you add one" },
	{ value: "person", label: "Each member", title: "Each member brings their own key" },
];

/**
 * The manifest with a key's scope changed (`secret: NAME <scope>` in `needs`), keeping the rest of the file as typed
 * where it can: the one string is replaced in place. Null when the manifest does not parse or does not list the key.
 */
export function withKeyScope(text: string, name: string, scope: ModSecretScope): string | null {
	const manifest = manifestOf({ "mod.json": text });
	if (!manifest) return null;
	const needs = strings(manifest.needs);
	const index = needs.findIndex((raw) => secretNeeds([raw])[0]?.name === name);
	if (index < 0) return null;
	const before = needs[index]!;
	const after = `secret: ${name} ${scope}`;
	if (before === after) return text;
	const quoted = JSON.stringify(before);
	if (text.split(quoted).length === 2) return text.replace(quoted, JSON.stringify(after));
	const next = needs.slice();
	next[index] = after;
	return `${JSON.stringify({ ...manifest, needs: next }, null, "\t")}\n`;
}

/** A node of the files tree: a folder (`views/`) holds its files; a file's id is its path. */
export interface FileNode {
	id: string;
	label: string;
	icon?: "file-json" | "file-code" | "file-text" | "file";
	children?: FileNode[];
}

const fileIcon = (path: string): FileNode["icon"] => {
	const ext = path.split(".").pop()?.toLowerCase() ?? "";
	if (ext === "json") return "file-json";
	if (["js", "ts", "svelte", "css", "html", "yaml", "yml"].includes(ext)) return "file-code";
	if (ext === "md") return "file-text";
	return "file";
};

/**
 * The mod's files as a tree, `mod.json` first, then folders, then files, each by name. A folder's id ends in `/`
 * (`views/`), so it never collides with a file's path.
 */
export function fileTree(paths: readonly string[]): FileNode[] {
	const root: FileNode[] = [];
	for (const path of paths) {
		const parts = path.split("/");
		let level = root;
		for (let i = 0; i < parts.length - 1; i++) {
			const id = `${parts.slice(0, i + 1).join("/")}/`;
			let folder = level.find((n) => n.id === id);
			if (!folder) {
				folder = { id, label: parts[i]!, children: [] };
				level.push(folder);
			}
			level = folder.children!;
		}
		level.push({ id: path, label: parts[parts.length - 1]!, icon: fileIcon(path) });
	}
	const sort = (nodes: FileNode[]): FileNode[] =>
		nodes
			.sort((a, b) => (a.id === "mod.json" ? -1 : b.id === "mod.json" ? 1 : !!a.children !== !!b.children ? (a.children ? -1 : 1) : a.label.localeCompare(b.label)))
			.map((n) => (n.children ? { ...n, children: sort(n.children) } : n));
	return sort(root);
}

/** The folders that hold `path` (`views/`, `views/cards/`): opened so the open file shows in the tree. */
export function foldersOf(path: string | null): string[] {
	if (!path) return [];
	const parts = path.split("/");
	return parts.slice(0, -1).map((_, i) => `${parts.slice(0, i + 1).join("/")}/`);
}
