/**
 * The entity search as the apps use it: where a found entity opens (its kind's `href`), and the filters of Search and
 * Files. What is found is every entity with a `Title` (`core.search`, `GET /entities/search`).
 */
import { registerBuiltinEntityKinds } from "./builtin.ts";
import { entityKindOf, type HrefContext } from "./kinds.ts";
import type { EntityRef } from "./ref.ts";

/** Kinds that open with another one: a cycle's goal opens with its cycle, on the plan. */
const OPENS_WITH: Record<string, string> = { "cycle-goal": "cycle" };

/**
 * Where an entity opens, from its key (`task:tsk_1`, `file:uploads/a.png`, `jira.issue:ent_…`): its kind's `href`
 * under the workspace's `base`; else its `Preview` address; else Everything, open on it.
 */
export function entityHref(key: string, base: string, at: HrefContext & { preview?: string | null } = {}): string {
	registerBuiltinEntityKinds();
	const colon = key.indexOf(":");
	const kind = key.slice(0, Math.max(0, colon));
	const ref = { kind, id: key.slice(colon + 1) } as EntityRef;
	const href = entityKindOf(OPENS_WITH[kind] ?? kind)?.href?.(ref, at);
	if (href) return `${base}${href}`;
	if (at.preview?.startsWith("/")) return `${base}${at.preview}`;
	return `${base}/everything?ref=${encodeURIComponent(key)}`;
}

/** The filters of Search and Files, each a set of entity kinds. Files is Search with the "Files" kinds selected. */
export const ENTITY_SEARCH_FILTERS: { id: string; label: string; kinds: string[] }[] = [
	{ id: "docs", label: "Docs", kinds: ["doc"] },
	{ id: "plan", label: "Plan", kinds: ["task", "cycle", "cycle-goal"] },
	{ id: "messages", label: "Messages", kinds: ["conversation", "conversation-message", "comment"] },
	{ id: "projects", label: "Projects", kinds: ["project", "pr"] },
	{ id: "files", label: "Files", kinds: ["file"] },
	{ id: "calendar", label: "Calendar", kinds: ["calendar-entry"] },
	{ id: "monitors", label: "Monitors", kinds: ["monitor"] },
];
