/**
 * What a canvas placed in a doc (`[[canvas:<sheet id>]]`, or an investigation's tab as `[[research:<sheet id>]]`)
 * shows on its row: its name, how many blocks it holds and when it last changed. One that was deleted, or that this
 * person may not open, is "not available" and opens nothing.
 */
import type { Reference } from "@yard/shared/doc";
import type { DocEmbedData } from "@yard/shared/ui";
import type { CanvasSummary } from "#lib/canvas/canvas-preview.svelte.ts";

export function canvasEmbed(ref: Pick<Reference, "kind" | "target" | "title">, sheet: { id: string | null; name: string } | undefined, summary: CanvasSummary | undefined, ago: (iso: string) => string): DocEmbedData {
	const research = ref.kind === "research";
	const label = research ? "Research project" : "Canvas";
	const icon = research ? "search" : "grid";
	if (!sheet || sheet.id === null) return { id: ref.target, kind: "missing", icon, label, tag: label, title: ref.title || label, meta: `Not available: the ${label.toLowerCase()} was deleted, or you cannot open it` };
	const updated = summary?.updatedAt ? ago(summary.updatedAt) : "";
	const meta = [label, summary ? `${summary.blocks} block${summary.blocks === 1 ? "" : "s"}` : null, updated ? `updated ${updated}` : null].filter(Boolean).join(" · ");
	return { id: sheet.id, kind: "canvas", icon, label, tag: label, title: sheet.name || ref.title || label, meta };
}
