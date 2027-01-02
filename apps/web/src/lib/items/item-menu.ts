/**
 * What a right-click on an item offers, the same on a list row and a board card: open it, copy its link or key, start
 * work, move it by hand, delete it. Pure: the page does what is chosen (`ItemMenuAct`).
 */
import type { ItemSummary } from "@yard/shared/contract";
import type { ContextMenuItem } from "@yard/shared/ui";

export type ItemMenuAct = "open" | "page" | "tab" | "copy-link" | "copy-key" | "start" | "select" | "planned" | "done" | "derived" | "delete";

const line = (id: string): ContextMenuItem => ({ id, separator: true });

/** `split`: a click shows it beside the list, so its page is a choice of its own. `select`: the list can select it. */
export function itemMenu(item: Pick<ItemSummary, "status" | "statusOverride" | "agentState" | "containerId" | "deletedAt">, on: { split?: boolean; start?: boolean; select?: boolean } = {}): ContextMenuItem[] {
	const rows: ContextMenuItem[] = [{ id: "open", label: "Open", icon: "panel-right", shortcut: on.split ? "↵" : undefined }];
	if (on.split) rows.push({ id: "page", label: "Open full page", icon: "maximize-2", shortcut: "⇧↵" });
	rows.push({ id: "tab", label: "Open in a new tab", icon: "external-link" }, line("s1"));
	if (on.start && item.status === "planned" && !item.agentState && !item.deletedAt) rows.push({ id: "start", label: "Start work", icon: "play" });
	if (on.select) rows.push({ id: "select", label: "Select", icon: "check", shortcut: "X" });
	if (!item.deletedAt) {
		if (item.status !== "done") rows.push({ id: "done", label: "Mark done", icon: "circle-check" });
		if (item.statusOverride) rows.push({ id: "derived", label: item.status === "done" ? "Reopen" : "Back to automatic", icon: "rotate-ccw" });
		else if (item.status === "needs_you" || item.status === "queued") rows.push({ id: "planned", label: "Move to Planned", icon: "circle-dashed" });
	}
	rows.push(line("s2"), { id: "copy-link", label: "Copy link", icon: "link" }, { id: "copy-key", label: "Copy ID", icon: "copy" });
	if (!item.deletedAt) rows.push(line("s3"), { id: "delete", label: "Delete", icon: "trash-2", danger: true });
	return rows;
}
