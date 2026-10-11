import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";

type Body = components["schemas"]["AddFeedbackLinkBody"];

/**
 * Tells a feedback entry what was just made from it (a project, a prototype block), so the entry lists it and a new
 * entry becomes seen. What was made exists either way: a failure here is answered, never thrown.
 */
export async function recordFeedbackLink(entryId: string, body: Body): Promise<boolean> {
	try {
		await unwrap(api.POST("/v1/feedback-entries/{id}/links", { params: { path: { id: entryId } }, body }));
		return true;
	} catch {
		return false;
	}
}

/** The same for every entry a project or a prototype was made from together. False when any of them could not be told. */
export async function recordFeedbackLinks(entryIds: string[], body: Body): Promise<boolean> {
	return (await Promise.all(entryIds.map((id) => recordFeedbackLink(id, body)))).every(Boolean);
}
