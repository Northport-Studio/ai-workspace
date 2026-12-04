/**
 * Every address in the web app that the API writes down (notifications, emails, `yard` CLI output), in one place so a
 * link cannot drift from the routes under `apps/web/src/routes/(app)/[org]/w/[workspace]`.
 */

type Query = Record<string, string | null | undefined>;

const part = encodeURIComponent;

function withQuery(path: string, query: Query = {}): string {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
	const text = params.toString();
	return text ? `${path}?${text}` : path;
}

/** An organization's own pages. */
export const orgHref = (org: string): string => `/${part(org)}`;
/** The Runners panel over the organization's home (`/<org>/runners` redirects there too). */
export const orgRunnersHref = (org: string): string => `${orgHref(org)}?runners`;
/** Organization settings, on one section: `billing`, `repositories`. */
export const orgSettingsHref = (org: string, section: string, query?: Query): string => withQuery(`${orgHref(org)}/settings/${part(section)}`, query);
/** Where someone with no organization in the address lands. */
export const APP_HOME_HREF = "/app";
export const ADMIN_RUNNERS_HREF = "/admin/runners";

/** Home of the workspace. Takes no `?doc=` or `?sheet=`: those have addresses of their own. */
export const workspaceHref = (org: string, ws: string, query?: Query): string => withQuery(`/${part(org)}/w/${part(ws)}`, query);

const under = (org: string, ws: string, path: string, query?: Query) => withQuery(`${workspaceHref(org, ws)}/${path}`, query);

/** A doc; `sheet` when it is kept in a separate sheet rather than the workspace's own document. */
export const docHref = (org: string, ws: string, docId: string, query?: { sheet?: string | null; comment?: string | null }): string => under(org, ws, `docs/${part(docId)}`, query);
export const canvasHref = (org: string, ws: string, sheetId: string): string => under(org, ws, `canvases/${part(sheetId)}`);
export const projectHref = (org: string, ws: string, slug: string, query?: Query): string => under(org, ws, `c/${part(slug)}`, query);
/** The Plan page, with a task opened when `task` is given. */
export const planHref = (org: string, ws: string, query?: { task?: string | null; cycle?: string | null }): string => under(org, ws, "plan", query);
/** The Feedback page, whose Settings hold the hosted form. */
export const feedbackHref = (org: string, ws: string): string => under(org, ws, "feedback");
/** The workspace's conflicts, with one opened. */
export const conflictHref = (org: string, ws: string, conflictId?: string): string => under(org, ws, "conflicts", { id: conflictId });
export const flowHref = (org: string, ws: string, flowId: string): string => under(org, ws, `monitors/flows/${part(flowId)}`);
export const cronHref = (org: string, ws: string, cronId: string): string => under(org, ws, `monitors/cron/${part(cronId)}`);
/** The Actions page, or under it an action (`<id>`), a run (`<id>/runs/<run>`): `/<org>/w/<ws>/actions[/…]`. */
export const actionsHref = (org: string, ws: string, rest?: string): string => under(org, ws, rest ? `actions/${rest.split("/").map(part).join("/")}` : "actions");
