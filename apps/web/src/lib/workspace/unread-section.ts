import type { UnreadItemDto } from "@yard/shared/contract";
import type { NavDoc, NavKindSection } from "@yard/shared/ui";

/** The entity key a sidebar row stands for, when it is something a person can follow: a project, or a doc. */
export function keyOfRow(row: Pick<NavDoc, "id" | "kind">): string | null {
	const id = row.id.split("@")[0]!;
	if (row.kind === "project") return `project:${id}`;
	if ((row.kind ?? "doc") === "doc" && id.startsWith("doc_")) return `doc:${id}`;
	return null;
}

/** Where an unread task, cycle or doc opens. */
export function unreadHref(base: string, key: string): string {
	const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
	if (kind === "doc") return `${base}/docs/${encodeURIComponent(id)}`;
	return `${base}/plan?ref=${encodeURIComponent(key)}`;
}

const ICON = { task: "check-circle", cycle: "refresh", doc: "file-text" } as const;

/**
 * The sidebar with what is new for the person: rows of projects and docs they follow are bold with a dot while
 * something is new in them (an `@` count for mentions), muted once read; and an Unread section, after Messages, lists
 * the unread tasks, cycles and docs no other section shows.
 */
export function withUnread(sections: NavKindSection[], items: UnreadItemDto[], base: string, openKey: string | null): NavKindSection[] {
	if (!items.length) return sections;
	const byKey = new Map(items.map((item) => [item.key, item]));
	const shown = new Set<string>();
	const mark = (row: NavDoc): NavDoc => {
		const key = keyOfRow(row);
		const item = key ? byKey.get(key) : undefined;
		if (key && item) shown.add(key);
		const children = row.children?.map(mark);
		return { ...row, ...(item ? { unread: item.unread, ...(item.mentions ? { mentions: item.mentions } : {}) } : {}), ...(children ? { children } : {}) };
	};
	const marked = sections.map((section) => (section.id === "messages" ? section : { ...section, items: section.items.map(mark) }));
	const rest = items.filter((item) => item.unread && !shown.has(item.key) && !item.key.startsWith("project:"));
	if (!rest.length) return marked;
	const unread: NavKindSection = {
		id: "unread",
		label: "Unread",
		items: rest.map((item) => {
			const kind = item.key.slice(0, item.key.indexOf(":")) as keyof typeof ICON;
			return { id: item.key, title: item.title || "Untitled", href: unreadHref(base, item.key), icon: ICON[kind] ?? "file-text", current: openKey === item.key, unread: true, ...(item.mentions ? { mentions: item.mentions } : {}) };
		}),
	};
	const at = marked.findIndex((section) => section.id === "messages");
	const after = at >= 0 ? at + 1 : marked.findIndex((section) => section.id === "active") + 1;
	return [...marked.slice(0, after), unread, ...marked.slice(after)];
}
