/**
 * How a Files row looks in every view (A6, A7): its icon, its bundle's `data-type` (Pane's object colours), and its
 * name split into what is shown plain and the muted ending. No state.
 */
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { FolderRow } from "./listing.ts";

const BUNDLE_ICON: Record<string, IconName> = { Item: "circle-dot", Doc: "file-text", Prototype: "frame", Canvas: "layout-template", Automation: "workflow", App: "app-window", Album: "images" };
const BUNDLE_TYPE: Record<string, string> = { Item: "item", Doc: "doc", Prototype: "proto", Automation: "flow" };

export function iconOf(row: Pick<FolderRow, "bundle" | "dir" | "kind" | "name">): IconName {
	if (row.bundle) return BUNDLE_ICON[row.kind] ?? "box";
	if (row.dir) return row.name.startsWith(".") ? "folder-cog" : "folder";
	if (row.kind === "Image" || row.kind === "SVG") return "file-image";
	if (row.kind === "JSON") return "file-json";
	if (row.kind === "Markdown" || row.kind === "Text") return "file-text";
	if (["TypeScript", "JavaScript", "Python", "HTML", "CSS"].includes(row.kind)) return "file-code";
	if (row.kind === "Archive") return "file-archive";
	return "file";
}

/** A bundle's `data-type` for `.p-bundle`, `.p-bicon` and `.p-chip`. */
export const bundleType = (row: Pick<FolderRow, "kind">): string => BUNDLE_TYPE[row.kind] ?? "repo";

/** `plan.ydoc` → `plan` + `.ydoc` for a bundle; any other name whole. */
export function nameSplit(row: Pick<FolderRow, "bundle" | "name">): [string, string] {
	const dot = row.name.lastIndexOf(".");
	return row.bundle && dot > 0 ? [row.name.slice(0, dot), row.name.slice(dot)] : [row.name, ""];
}

/** A file's extension for the tile's corner (`PNG`, `MD`); none for folders and bundles. */
export function extLabel(row: Pick<FolderRow, "dir" | "name">): string {
	if (row.dir) return "";
	const dot = row.name.lastIndexOf(".");
	return dot > 0 ? row.name.slice(dot + 1).toUpperCase().slice(0, 5) : "";
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const modifiedText = (ms: number): string => (ms > 0 ? shortDate.format(ms) : "—");
