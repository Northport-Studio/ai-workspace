/**
 * Edits made while the runner was away. The server keeps them and applies
 * them when the runner is back, after the runner has saved the canvas as it
 * was ("Before changes made while the runner was away"); then it publishes
 * `doc.offline` on the workspace's channel. Both sides are merged (the
 * document is a CRDT); the toast says so and offers Undo: the canvas goes
 * back to that saved state in one step (the history's revert route, which
 * keeps both in the history). There is no history diff view to review the
 * commit in, so Undo is the only action.
 */
import { parseDocId } from "@yard/shared/canvas";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

/** Payload of `doc.offline`. */
export interface OfflineApplied {
	docId: string;
	/** How many held edits were applied. */
	applied: number;
	/** The commit saved just before they were applied; null when there was nothing to save first. */
	restoreSha: string | null;
}

/** What the toast needs from the workspace session. */
export interface OfflineEditsHost {
	workspaceId: string;
	/** Viewers are not offered Undo; they are not told at all. */
	canEdit: boolean;
	/** A project's title, by slug. */
	projectTitle(slug: string): string;
	toast(text: string, tone: "default" | "error", action?: { label: string; run: () => void }, ms?: number): void;
	/** The history was changed by the revert: the footer reads it again. */
	reload(container: string | null): void;
}

/** A decision worth making stays on screen a while. */
const TOAST_MS = 20_000;

export function readOfflineApplied(payload: unknown): OfflineApplied | null {
	const value = (payload ?? {}) as Partial<OfflineApplied>;
	if (typeof value.docId !== "string" || typeof value.applied !== "number" || value.applied < 1) return null;
	return { docId: value.docId, applied: value.applied, restoreSha: typeof value.restoreSha === "string" && value.restoreSha ? value.restoreSha : null };
}

/** Says that held edits were applied, with Undo back to the state before them. */
export function announceOfflineApplied(host: OfflineEditsHost, payload: unknown): void {
	const event = readOfflineApplied(payload);
	const ref = event ? parseDocId(event.docId) : null;
	if (!event || !ref || ref.workspaceId !== host.workspaceId || !host.canEdit) return;
	const where = ref.container ? ` on the canvas of ${host.projectTitle(ref.container)}` : "";
	const text = `Applied ${event.applied} ${event.applied === 1 ? "change" : "changes"} made while the computer was away${where}`;
	const sha = event.restoreSha;
	if (!sha) return host.toast(text, "default");
	host.toast(
		text,
		"default",
		{
			label: "Undo",
			run: () =>
				void unwrap(api.POST("/v1/workspaces/{ws}/history/{sha}/revert", { params: { path: { ws: host.workspaceId, sha } }, body: ref.container ? { container: ref.container } : {} })).then(
					() => {
						host.toast(`Undone: the canvas${where} is back to how it was before ${event.applied === 1 ? "that change" : "those changes"}.`, "default");
						host.reload(ref.container);
					},
					(err) => host.toast(`The changes could not be undone. ${errorText(err)}`, "error"),
				),
		},
		TOAST_MS,
	);
}
