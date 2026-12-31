/**
 * What an object chip and its hover preview show (F48), from what the cache knows: pure, so it is tested without a
 * page. `xproj` marks a chip whose object is in another project than the one in view.
 */
import type { ObjectSearchHit } from "@yard/shared/contract";
import type { Hue, IconName, ObjectState, ObjectType } from "@yard/shared/ui";
import { chipId, chipType, hueOf, kindIcon, objectHref } from "./objects.ts";
import type { ObjectEntry } from "./resolve.svelte.ts";

/** What the page knew of the object before the lookup (a drag payload, a search hit, the text of a link). */
export interface ChipFallback {
	kind?: string;
	title?: string | null;
	key?: string | null;
}

export interface ChipModel {
	state: ObjectState;
	type: ObjectType;
	id?: string;
	title?: string;
	href?: string;
	project?: { key: string; hue: Hue };
	xproj: boolean;
}

export interface PreviewModel {
	state: ObjectState;
	icon: IconName;
	/** "Item · SHED", "Doc", … */
	head: string;
	title: string;
	/** What can be said about it, in words. */
	body: string;
	meta: string[];
	href?: string;
	/** The registry kind (`item`, `run`, `prototype`): the card's body follows it. */
	kind?: string;
	/** A picture of it (a prototype's screen, a photo): drawn as the card's scene, above the head. */
	thumb?: string;
}

/** What a card says of an object of each kind when nothing more is known (the per-type body). */
function kindBody(kind: string, hit: ObjectSearchHit | null): string {
	const where = hit?.projectKey ? ` in ${hit.projectKey}` : "";
	switch (kind) {
		case "item":
			return `Work${where}. Open it for its status, people and runs.`;
		case "doc":
		case "research":
			return `A doc${where}. Open it to read, edit or comment.`;
		case "block":
		case "paragraph":
			return "A paragraph of a doc. Opens the doc at this paragraph.";
		case "file":
			return hit?.path ? `In ${hit.path.split("/").slice(0, -1).join("/") || "/"}.` : `A file${where}.`;
		case "folder":
			return `A folder${where}. Open it in Files.`;
		case "run":
			return "An agent run. Open it for its steps, changes and logs.";
		case "prototype":
			return `A prototype${where}. Open it to try its screens.`;
		case "screen":
			return "A screen of a prototype. Opens the prototype at this screen.";
		case "person":
			return "Someone in this organization.";
		case "agent":
			return "An agent. Mention it with @ to ask it something.";
		case "message":
		case "comment":
		case "conversation":
			return "Opens the conversation at this message.";
		case "channel":
			return "A channel in Chat.";
		case "repo":
		case "branch":
			return `Code${where}. Open it in Code.`;
		case "automation":
			return `An automation${where}. Open it for its trigger and runs.`;
		default:
			return "";
	}
}

const KIND_LABEL: Record<string, string> = { item: "Item", doc: "Doc", file: "File", person: "Person", agent: "Agent", run: "Run", automation: "Automation", message: "Message", conversation: "Chat", prototype: "Prototype", canvas: "Canvas", photo: "Photo", album: "Album", app: "App", repo: "Repository", comment: "Comment", research: "Research" };
const label = (kind: string) => KIND_LABEL[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);

export function chipModel(entry: ObjectEntry, org: string, fallback: ChipFallback = {}, inProject: string | null = null): ChipModel {
	const hit = entry.object;
	const kind = hit?.kind ?? fallback.kind ?? "doc";
	const projectKey = hit?.projectKey ?? null;
	const xproj = !!projectKey && projectKey !== inProject;
	return {
		state: entry.state,
		type: chipType(kind),
		// Another project's object with no key of its own shows that project's key, so its dot has somewhere to sit.
		id: (hit ? chipId(hit) : fallback.key) ?? (xproj ? projectKey! : undefined),
		title: hit?.title ?? fallback.title ?? undefined,
		href: hit && entry.state !== "missing" && entry.state !== "no-access" ? objectHref(org, hit) : undefined,
		project: xproj && projectKey ? { key: projectKey, hue: hueOf(projectKey) } : undefined,
		xproj,
	};
}

const ago = (iso: string, now: number): string => {
	const s = Math.max(0, (now - Date.parse(iso)) / 1000);
	if (!Number.isFinite(s)) return "";
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.floor(s / 60)} min ago`;
	if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
	return `${Math.floor(s / 86_400)} d ago`;
};

export function previewModel(entry: ObjectEntry, org: string, fallback: ChipFallback = {}, now = Date.now()): PreviewModel {
	const hit: ObjectSearchHit | null = entry.object;
	const kind = hit?.kind ?? fallback.kind ?? "doc";
	const title = hit?.title ?? fallback.title ?? fallback.key ?? "Untitled";
	const head = [kindWords(kind), hit?.projectKey ?? null].filter(Boolean).join(" · ");
	const meta: string[] = [];
	if (hit?.key) meta.push(hit.key);
	if (hit?.path) meta.push(hit.path);
	if (hit?.updatedAt) meta.push(`Updated ${ago(hit.updatedAt, now)}`);
	switch (entry.state) {
		case "loading":
			return { state: "loading", icon: "loader-circle", head, title, body: "Looking it up…", meta: [] };
		case "missing":
			return { state: "missing", icon: "circle-slash", head, title, body: "This was deleted, or the link is wrong.", meta: [] };
		case "no-access":
			return { state: "no-access", icon: "lock", head: kindWords(kind), title: "No access", body: "You cannot see this. Ask someone in its project to share it.", meta: [] };
		case "archived":
			return { state: "archived", icon: "archive", head, title, body: "Its project is archived: it can be read, not changed.", meta, href: hit ? objectHref(org, hit) : undefined };
		default:
			return { state: "ok", icon: kindIcon(kind), head, title, body: kindBody(kind, hit), meta, href: hit ? objectHref(org, hit) : undefined, kind };
	}
}

/**
 * The entity a hover card's mod views (slot `entity.hover`) are drawn for: `{ id, kind }`, the context a view reads
 * as `$entity`. Only a mod's own kinds (`studio.video`): those are entities the API serves; Yard's own (an item, a
 * doc) have no entity to read. The id is the entity key (`studio.video:ent_…`), as the entities API keys it.
 */
export function hoverEntity(kind: string | null | undefined, refId: string | null | undefined): { id: string; kind: string } | null {
	if (!kind || !refId || !kind.includes(".")) return null;
	return { id: refId.startsWith(`${kind}:`) ? refId : `${kind}:${refId}`, kind };
}

/** A kind's words: Yard's own as `label` says them, a mod's `studio.video` → "Studio · Video". */
function kindWords(kind: string): string {
	return kind.includes(".") ? kind.split(".").map(label).join(" · ") : label(kind);
}

/**
 * The preview of an entity ref in text (a mention chip's `item:SHED-41`, `studio.video:ent_1`, `person:usr_1`): what
 * the chip itself says, with no lookup. Its mod views, if any, add what they read.
 */
export function refPreviewModel(key: string, title?: string | null): PreviewModel | null {
	const at = key.indexOf(":");
	if (at <= 0 || at === key.length - 1) return null;
	const kind = key.slice(0, at);
	const id = key.slice(at + 1);
	const itemKey = kind === "item" && /^[A-Z][A-Z0-9]*-\d+$/.test(id) ? id : null;
	return {
		state: "ok",
		icon: kindIcon(kind),
		head: kindWords(kind),
		title: title?.trim() || itemKey || id,
		body: "",
		meta: itemKey && title?.trim() && title.trim() !== itemKey ? [itemKey] : [],
	};
}
