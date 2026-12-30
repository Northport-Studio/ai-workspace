/**
 * A doc of the old workspace page in the Docs app (A36): the address the redirect table gives the old doc address
 * (`/<org>/w/<ws>/docs/<doc>` → `/<org>/<KEY>/docs/<slug>`). The old doc view's selection "Create issue" opens it
 * there, where an issue is an item of the project, instead of making a task of the folded plan mod.
 */
import { resolveRedirect, type RedirectLookups } from "@yard/shared/redirects";
import { apiLookups } from "#lib/shell/legacy.ts";

export async function docsAppHref(org: string, workspace: string, doc: string, lookups: RedirectLookups = apiLookups(org)): Promise<string | null> {
	const old = `/${org}/w/${encodeURIComponent(workspace)}/docs/${encodeURIComponent(doc)}`;
	const found = await resolveRedirect(org, old, "", lookups);
	return found && found.place === "docs" ? found.href : null;
}
