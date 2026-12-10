/**
 * A mod is its folder: copy it, rename the folder, and it is a mod of its own under the new name. The id a mod runs
 * under is the name it was put in (its folder in `mods/` or `.yard/mods/`, the name it was installed or imported as),
 * not what its manifest says. Its kinds, actions and systems are `<id>.<name>`, so a copy keeps apart from the mod it
 * was copied from: `rebaseModFiles` renames every name the manifest declares, in every file of the folder (the
 * manifest, step files, views, setup, rules, scripts), and writes the new id into `mod.json`.
 *
 * Only names the manifest declares are renamed, whole: `jira.issue` becomes `acme-jira.issue`, while `jira.md` or
 * `atlassian.net` are left alone. Yard's own modules (`yard:<name>`) are outward references and stay as they are, so
 * a renamed copy of a By Yard mod draws the same page.
 */
import type { ModFiles } from "../contract/mod.ts";

const MOD_ID = /^[a-z][a-z0-9-]{1,39}$/;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The id `mod.json` declares, or null when it has none (or is not JSON yet: the check says why). */
export function declaredModId(files: ModFiles): string | null {
	const text = files["mod.json"];
	if (text === undefined) return null;
	try {
		const raw = JSON.parse(text) as { id?: unknown };
		return typeof raw?.id === "string" ? raw.id : null;
	} catch {
		return null;
	}
}

/** The names a manifest declares under its own id: its kinds, actions and systems. */
function declaredNames(text: string, from: string): string[] {
	try {
		const raw = JSON.parse(text) as Record<string, unknown>;
		const names = ["entities", "actions", "systems"].flatMap((field) => {
			const group = raw[field];
			return group && typeof group === "object" && !Array.isArray(group) ? Object.keys(group) : [];
		});
		return [...new Set(names.filter((name) => name.startsWith(`${from}.`) && name.length > from.length + 1))];
	} catch {
		return [];
	}
}

/** `mod.json` with its `id` set to `id` (added first when it has none), keeping the rest of the text as written. */
function withId(text: string, id: string): string {
	const field = /("id"\s*:\s*)"[^"]*"/;
	if (field.test(text)) return text.replace(field, `$1${JSON.stringify(id)}`);
	return text.replace(/^\s*\{/, (open) => `${open}\n\t"id": ${JSON.stringify(id)},`);
}

/**
 * The folder's files as a mod named `id`. Unchanged when the manifest already says `id`, or when `id` is not a mod id
 * (the check reports that). A manifest without an id takes this one.
 */
export function rebaseModFiles(files: ModFiles, id: string): ModFiles {
	const manifest = files["mod.json"];
	if (manifest === undefined || !MOD_ID.test(id)) return files;
	const from = declaredModId(files);
	if (from === id) return files;
	if (from === null) {
		try {
			JSON.parse(manifest);
		} catch {
			return files;
		}
		return { ...files, "mod.json": withId(manifest, id) };
	}
	const names = declaredNames(manifest, from).sort((a, b) => b.length - a.length);
	// A whole name only: not part of a longer word, a host (`x.jira.issue`) or a path (`jira.issue-old`).
	const pattern = names.length ? new RegExp(`(?<![\\w.$-])${escape(from)}\\.(${names.map((n) => escape(n.slice(from.length + 1))).join("|")})(?![\\w-])`, "g") : null;
	const out: ModFiles = {};
	for (const [path, text] of Object.entries(files)) out[path] = pattern ? text.replace(pattern, (_m, rest: string) => `${id}.${rest}`) : text;
	out["mod.json"] = withId(out["mod.json"]!, id);
	return out;
}
