/**
 * An object of the registry (`obj_…`, `ObjectSearchHit`) as the shell shows it: the chip's kind, its address on the
 * route contract (`/[org]/[scope]/[app]/[object]`, scope a project key or `all`), the hue of its project's dot.
 * Pure, shared by the chip, the hover preview, backlinks and the palette.
 */
import type { ObjectSearchHit } from "@yard/shared/contract";
import type { Hue, IconName, ObjectType } from "@yard/shared/ui";

/** The chip kind of each registry kind (the rest show as a doc). */
const TYPE: Record<string, ObjectType> = {
	item: "issue",
	doc: "doc",
	research: "doc",
	block: "doc",
	file: "file",
	message: "message",
	comment: "message",
	conversation: "message",
	prototype: "prototype",
	person: "person",
	agent: "person",
	run: "run",
	canvas: "canvas",
	automation: "flow",
	app: "app",
	photo: "photo",
	album: "photo",
};

/** The app an object opens in. Org-wide ones (people) sit under `/[org]/<app>`. */
const APP: Record<string, string> = {
	item: "items",
	doc: "docs",
	research: "docs",
	block: "docs",
	file: "files",
	run: "runs",
	automation: "automations",
	prototype: "prototypes",
	canvas: "canvas",
	photo: "photos",
	album: "photos",
	app: "apps",
	message: "chat",
	comment: "chat",
	conversation: "chat",
	repo: "code",
	cycle: "items",
	machine: "machines",
};
const ORG_WIDE: Record<string, string> = { person: "people", agent: "agents" };

/** What a chip shows for a registry kind. */
export const chipType = (kind: string): ObjectType => TYPE[kind] ?? "doc";

/** The palette's row icon for a registry kind. */
export function kindIcon(kind: string): IconName {
	const icons: Partial<Record<string, IconName>> = { item: "circle-dot", person: "user", agent: "bot", file: "file", doc: "file-text", run: "activity", automation: "workflow", message: "message-square", conversation: "messages-square", prototype: "frame", canvas: "shapes", photo: "image", album: "images", app: "app-window", repo: "git-branch" };
	return icons[kind] ?? "file-text";
}

/** The object's address. */
export function objectHref(org: string, hit: Pick<ObjectSearchHit, "kind" | "id" | "refId" | "key" | "projectKey" | "path">): string {
	const enc = encodeURIComponent;
	if (ORG_WIDE[hit.kind]) return `/${enc(org)}/${ORG_WIDE[hit.kind]}/${enc(hit.refId)}`;
	const app = APP[hit.kind] ?? "objects";
	const scope = hit.projectKey ?? "all";
	const ref = hit.kind === "file" && hit.path ? hit.path.split("/").map(enc).join("/") : enc(hit.key ?? hit.refId ?? hit.id);
	return `/${enc(org)}/${enc(scope)}/${app}/${ref}`;
}

/** A project's dot colour from its key: the same key, the same hue, everywhere. */
export function hueOf(key: string): Hue {
	let h = 0;
	for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return ((h % 8) + 1) as Hue;
}

/** The short id a chip leads with: an item's key (`SHED-41`), else nothing. */
export const chipId = (hit: Pick<ObjectSearchHit, "key">): string | undefined => hit.key ?? undefined;
