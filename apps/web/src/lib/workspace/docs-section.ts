import type { NavDoc, NavKindSection } from "@yard/shared/ui";

/** How many docs the sidebar's Docs section shows before "All docs". */
export const DOCS_SHOWN = 8;

/**
 * The sidebar's Docs section, while the Docs mod is on: the workspace's docs (archived ones left out), the open one kept
 * in view, with a "+" on its heading that makes a doc when the person may (`add`), and "All docs" to Everything's docs.
 */
export function docsSection(rows: readonly NavDoc[], opts: { allHref: string; folded: boolean; add?: () => void }): NavKindSection {
	const live = rows.filter((row) => !row.archived);
	let shown = live.slice(0, DOCS_SHOWN);
	const open = live.find((row) => row.current);
	if (open && !shown.includes(open)) shown = [...shown.slice(0, DOCS_SHOWN - 1), open];
	return {
		id: "docs",
		label: "Docs",
		items: shown.map((row) => ({ ...row, depth: undefined, children: undefined })),
		total: live.length,
		folded: opts.folded,
		empty: "No docs yet",
		...(opts.add ? { add: { label: "New doc", onselect: opts.add } } : {}),
		...(live.length > shown.length ? { more: { label: "All docs", href: opts.allHref } } : {}),
	};
}

/** Docs goes right after Messages, else after Projects (or first when there is neither). */
export function withDocs(sections: NavKindSection[], docs: NavKindSection): NavKindSection[] {
	const after = sections.findIndex((section) => section.id === "messages");
	const at = (after >= 0 ? after : sections.findIndex((section) => section.id === "active")) + 1;
	return [...sections.slice(0, at), docs, ...sections.slice(at)];
}
