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
