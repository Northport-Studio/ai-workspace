/**
 * Views in a chat: the AI drafts one in its reply as a fenced block of JSON (```` ```view ````), the chat draws it with
 * the same renderer as a mod's view, and "Save to mod" turns it into a mod draft. A chat view is data only: its data
 * is written in it (`value:` sources), it reads nothing from the workspace, and its buttons do not run there.
 */
import { checkView, type ViewDef } from "./schema.ts";

export type ChatSegment = { kind: "text"; text: string } | { kind: "view"; view: ViewDef; source: Record<string, unknown> } | { kind: "bad-view"; message: string; text: string };

const FENCE = /^```view[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm;

/** A chat view's source, checked: JSON, defaults filled (slot `chat.card`), data only `value:`. */
export function checkChatView(text: string): { ok: true; view: ViewDef; source: Record<string, unknown> } | { ok: false; message: string } {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false, message: "the view is not JSON" };
	}
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "a view is an object with a body" };
	const source: Record<string, unknown> = { title: "View", slot: "chat.card", ...(raw as Record<string, unknown>) };
	const data = (source.data ?? {}) as Record<string, unknown>;
	for (const [name, from] of Object.entries(data)) if (!from || typeof from !== "object" || !("value" in from)) return { ok: false, message: `data.${name}: a view in a chat brings its data as value:` };
	const checked = checkView(source);
	if (!checked.ok) return { ok: false, message: checked.message };
	return { ok: true, view: checked.view, source };
}

/** A reply split into its text and its views, in order. A view that does not check stays as its text, with why. */
export function splitViewFences(text: string): ChatSegment[] {
	const out: ChatSegment[] = [];
	let at = 0;
	for (const m of text.matchAll(FENCE)) {
		const before = text.slice(at, m.index);
		if (before.trim()) out.push({ kind: "text", text: before });
		const checked = checkChatView(m[1]!);
		out.push(checked.ok ? { kind: "view", view: checked.view, source: checked.source } : { kind: "bad-view", message: checked.message, text: m[0] });
		at = m.index + m[0].length;
	}
	const rest = text.slice(at);
	if (rest.trim() || out.length === 0) out.push({ kind: "text", text: rest });
	return out;
}

/** The scope a chat view draws with: its `value:` data, nothing else. */
export function chatViewScope(view: ViewDef): Record<string, unknown> {
	const scope: Record<string, unknown> = {};
	for (const [name, from] of Object.entries(view.data)) if ("value" in from) scope[name] = from.value;
	return scope;
}

/** `Weekly opened` → `weekly-opened`: a file name and a mod id from a title. */
export const slugOf = (title: string): string =>
	title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.replace(/^(\d)/, "v-$1")
		.slice(0, 40) || "view";

/**
 * The files a "Save to mod" draft writes: the view as `views/<slug>.json` (a name not taken) and `mod.json` with it
 * added to `views`. With no `mod.json`, a new mod's: its id and name.
 */
export function viewDraftFiles(source: Record<string, unknown>, mod: { manifest: string | null; files: readonly string[]; id: string; name?: string }): Record<string, string> {
	const slug = slugOf(String(source.title ?? "view"));
	let path = `views/${slug}.json`;
	for (let n = 2; mod.files.includes(path); n++) path = `views/${slug}-${n}.json`;
	const manifest: Record<string, unknown> = mod.manifest ? (JSON.parse(mod.manifest) as Record<string, unknown>) : { id: mod.id, name: mod.name ?? mod.id, version: "0.1.0", by: "you", description: "" };
	const views = Array.isArray(manifest.views) ? (manifest.views as string[]) : [];
	manifest.views = [...views, path];
	const { slot, ...rest } = source;
	const view = { ...rest, slot: slot === "chat.card" || slot === undefined ? ["chat.card", "home.card"] : slot };
	return { "mod.json": `${JSON.stringify(manifest, null, "\t")}\n`, [path]: `${JSON.stringify(view, null, "\t")}\n` };
}
