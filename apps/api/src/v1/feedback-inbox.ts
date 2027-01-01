import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { AddFeedbackLinkBody, BulkFeedbackEntriesBody, BulkFeedbackEntriesResult, CreateFeedbackEntryBody, FeedbackConnection, FeedbackDestination, FeedbackEntry, FeedbackEntryList, FeedbackForm, FeedbackKind, FeedbackSettings, Ok, PatchedFeedbackEntry, PatchFeedbackEntryBody, PublicFeedbackForm, FeedbackToYard, SaveFeedbackFormBody, SetFeedbackConnectionBody, SetFeedbackToYardBody, SubmitFeedbackBody, TakeBackFeedbackBody } from "@yard/shared/contract";
import { and, eq, inArray } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { feedback, feedbackEntry } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { type FeedbackDraft, feedbackPageCsp, renderFeedbackForm, renderFeedbackMessage } from "../lib/feedback-form-page.ts";
import { addEntry, addEntryLink, addFollowUps, connectedWorkspace, connectionDto, connectWorkspace, entryDto, entryDtos, formDto, formOf, listEntries, publicFormDto, publishedForm, requireEntry, saveForm, updateEntries, updateEntry, type FormRow } from "../lib/feedback-inbox.ts";
import { takeBack, takeBackToken } from "../lib/feedback-take-back.ts";
import { feedbackToYard, isOfficialInstance, setFeedbackToYard } from "../lib/feedback-to-yard.ts";
import { requireFeatureAt } from "../lib/features.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { clientIp, requireAuth, requireInstanceAdmin } from "../middleware/auth.ts";
import { canEditWorkspace } from "@yard/shared";

/**
 * A workspace's feedback (docs/public/features/feedback-inbox.md). Viewers read the entries; editors mark, archive
 * and delete them, add entries (the API, with an API key) and set up the hosted form. A published form takes entries
 * from anyone, as JSON here and as a plain HTML page at `/feedback/<slug>` (`registerFeedbackFormHtmlRoutes`).
 * Instance admins choose the one workspace Yard's own in-app feedback also goes to.
 */

const tags = ["feedback"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const SlugParam = z.object({ slug: z.string().min(1).max(64) });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/feedback", tags, summary: "The workspace's feedback: the inbox, or what is archived", request: { params: WsParam, query: z.object({ archived: z.enum(["true", "false"]).default("false") }) }, responses: { 200: jsonRes(FeedbackEntryList), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/feedback", tags, summary: "Add an entry to the workspace's feedback, for example from your own product with an API key", request: { params: WsParam, body: jsonBody(CreateFeedbackEntryBody) }, responses: { 200: jsonRes(FeedbackEntry), ...errorResponses } });
const bulk = createRoute({ method: "patch", path: "/workspaces/{ws}/feedback", tags, summary: "Mark several entries new, seen or done, or archive them, at once", request: { params: WsParam, body: jsonBody(BulkFeedbackEntriesBody) }, responses: { 200: jsonRes(BulkFeedbackEntriesResult), ...errorResponses } });
const takeBackRoute = createRoute({ method: "post", path: "/workspaces/{ws}/feedback/take-back", tags, summary: "Undo a change of several entries at once, with the token it answered; entries changed since keep that change", request: { params: WsParam, body: jsonBody(TakeBackFeedbackBody) }, responses: { 200: jsonRes(BulkFeedbackEntriesResult), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/feedback-entries/{id}", tags, summary: "Mark an entry new, seen or done, or archive it", request: { params: IdParam, body: jsonBody(PatchFeedbackEntryBody) }, responses: { 200: jsonRes(PatchedFeedbackEntry), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/feedback-entries/{id}", tags, summary: "Delete an entry", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const addLink = createRoute({ method: "post", path: "/feedback-entries/{id}/links", tags, summary: "Record a project or a prototype block made from an entry; a new entry becomes seen", request: { params: IdParam, body: jsonBody(AddFeedbackLinkBody) }, responses: { 200: jsonRes(FeedbackEntry), ...errorResponses } });
const settings = createRoute({ method: "get", path: "/workspaces/{ws}/feedback/settings", tags, summary: "The workspace's hosted form, and whether Yard's in-app feedback arrives here", request: { params: WsParam }, responses: { 200: jsonRes(FeedbackSettings), ...errorResponses } });
const putForm = createRoute({ method: "put", path: "/workspaces/{ws}/feedback/form", tags, summary: "Create or change the workspace's hosted form: title, address, published, the email field", request: { params: WsParam, body: jsonBody(SaveFeedbackFormBody) }, responses: { 200: jsonRes(FeedbackForm), ...errorResponses } });
const publicForm = createRoute({ method: "get", path: "/feedback-forms/{slug}", tags, summary: "A published form: its title, description and whether it asks for an email address", request: { params: SlugParam }, responses: { 200: jsonRes(PublicFeedbackForm), ...errorResponses } });
const submit = createRoute({ method: "post", path: "/feedback-forms/{slug}", tags, summary: "Send feedback to a published form, without signing in", request: { params: SlugParam, body: jsonBody(SubmitFeedbackBody) }, responses: { 200: jsonRes(z.object({ id: z.string() })), ...errorResponses } });
const connection = createRoute({ method: "get", path: "/admin/feedback/connection", tags, summary: "The workspace Yard's in-app feedback also goes to (instance admins)", responses: { 200: jsonRes(FeedbackConnection), ...errorResponses } });
const toYard = createRoute({ method: "get", path: "/admin/feedback/to-yard", tags, summary: "Whether in-app feedback is also sent to the Yard team, and to which form address (instance admins)", responses: { 200: jsonRes(FeedbackToYard), ...errorResponses } });
const setToYard = createRoute({ method: "put", path: "/admin/feedback/to-yard", tags, summary: "Also send in-app feedback to the Yard team, without who sent it, or stop (instance admins)", request: { body: jsonBody(SetFeedbackToYardBody) }, responses: { 200: jsonRes(FeedbackToYard), ...errorResponses } });
const destination = createRoute({ method: "get", path: "/feedback/destination", tags, summary: "Where in-app feedback goes from this server: its admins, and the Yard team when that is on", responses: { 200: jsonRes(FeedbackDestination), ...errorResponses } });
const setConnection = createRoute({ method: "put", path: "/admin/feedback/connection", tags, summary: "Send Yard's in-app feedback to a workspace you can edit as well, or stop (instance admins)", request: { body: jsonBody(SetFeedbackConnectionBody) }, responses: { 200: jsonRes(FeedbackConnection.extend({ imported: z.number().int() })), ...errorResponses } });

/** Per address: a person filling in a form, not a script filling an inbox. */
const SUBMIT_PER_IP = { max: 10, windowMs: 10 * 60_000 };
/** Per form, whatever the addresses: a flood stops here. */
const SUBMIT_PER_FORM = { max: 300, windowMs: 60 * 60_000 };
const READ_LIMIT = { max: 300, windowMs: 60_000 };

async function takeSubmission(c: Context<AppEnv>, deps: AppDeps, form: FormRow, source: "form" | "api", body: z.infer<typeof SubmitFeedbackBody>): Promise<string> {
	await deps.limiter.hit(`feedback-form-ip:${clientIp(c)}`, SUBMIT_PER_IP);
	await deps.limiter.hit(`feedback-form:${form.id}`, SUBMIT_PER_FORM);
	if (form.emailField === "required" && !body.email) throw new RequestError(400, "email_required", "This form needs an email address.");
	// A form that does not ask for an address does not keep one.
	const row = await addEntry(deps, { id: form.workspaceId, orgId: form.orgId }, source, { ...body, email: form.emailField === "off" ? undefined : body.email });
	return row.id;
}

export function registerFeedbackInboxRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	// A project that closes leaves its open follow-ups in the workspace's feedback. Never holds the close up.
	deps.containerClosing.push((row) =>
		addFollowUps(deps, row).then(
			() => {},
			(err) => console.error(JSON.stringify({ tag: "follow_ups_to_feedback_failed", containerId: row.id, error: String(err) })),
		),
	);

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await listEntries(deps, scope.workspace.id, c.req.valid("query").archived === "true"), 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await deps.limiter.hit(`feedback-api:${scope.workspace.id}`, { max: 600, windowMs: 60 * 60_000 });
		return c.json(await entryDto(deps, await addEntry(deps, { id: scope.workspace.id, orgId: scope.org.id }, "api", c.req.valid("json"))), 200);
	});

	v1.openapi(patch, async (c) => {
		const { entry, scope } = await requireEntry(c, c.req.valid("param").id, "edit");
		const after = await updateEntry(deps, entry, c.req.valid("json"), { id: scope.auth.user.id, name: scope.auth.user.name });
		return c.json({ ...(await entryDto(deps, after)), takeBack: takeBackToken(deps, { workspaceId: scope.workspace.id, userId: scope.auth.user.id }, [entry], [after]) }, 200);
	});

	v1.openapi(bulk, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const { ids, ...change } = c.req.valid("json");
		// Only this workspace's entries; an id of another one (or of none) is left out of the answer.
		const rows = await db.select().from(feedbackEntry).where(and(eq(feedbackEntry.workspaceId, scope.workspace.id), inArray(feedbackEntry.id, [...new Set(ids)])));
		const after = await updateEntries(deps, rows, change, { id: scope.auth.user.id, name: scope.auth.user.name });
		const takeBackFor = { workspaceId: scope.workspace.id, userId: scope.auth.user.id };
		return c.json({ entries: await entryDtos(deps, after), takeBack: takeBackToken(deps, takeBackFor, rows, after) }, 200);
	});

	v1.openapi(takeBackRoute, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const rows = await takeBack(deps, c.req.valid("json").token, { workspaceId: scope.workspace.id, userId: scope.auth.user.id });
		return c.json({ entries: await entryDtos(deps, rows) }, 200);
	});

	v1.openapi(addLink, async (c) => {
		const { entry, scope } = await requireEntry(c, c.req.valid("param").id, "edit");
		return c.json(await entryDto(deps, await addEntryLink(deps, entry, c.req.valid("json"), { id: scope.auth.user.id, name: scope.auth.user.name })), 200);
	});

	v1.openapi(remove, async (c) => {
		const { entry } = await requireEntry(c, c.req.valid("param").id, "edit");
		await db.delete(feedbackEntry).where(eq(feedbackEntry.id, entry.id));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(settings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const form = await formOf(deps, scope.workspace.id);
		return c.json({ form: form ? formDto(deps, form) : null, yardConnected: (await connectedWorkspace(deps))?.id === scope.workspace.id }, 200);
	});

	v1.openapi(putForm, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		return c.json(formDto(deps, await saveForm(deps, { id: scope.workspace.id, orgId: scope.org.id, name: scope.workspace.name }, c.req.valid("json"), scope.auth.user.id)), 200);
	});

	v1.openapi(publicForm, async (c) => {
		await deps.limiter.hit(`feedback-read-ip:${clientIp(c)}`, READ_LIMIT);
		if (c.req.valid("param").slug === "yard" && isOfficialInstance(deps.env)) {
			return c.json({ slug: "yard", title: "Feedback to the Yard team", description: "Anonymous feedback from Yard installations.", email: "off" as const, url: `${deps.env.PUBLIC_API_URL}/v1/feedback-forms/yard` }, 200);
		}
		return c.json(publicFormDto(deps, await openForm(c, deps, c.req.valid("param").slug)), 200);
	});

	v1.openapi(submit, async (c) => {
		if (c.req.valid("param").slug === "yard" && isOfficialInstance(deps.env)) {
			await deps.limiter.hit(`feedback-form-ip:${clientIp(c)}`, SUBMIT_PER_IP);
			await deps.limiter.hit("feedback-form:yard", SUBMIT_PER_FORM);
			const body = c.req.valid("json");
			if (!body.title.trim() && !body.body.trim()) throw new RequestError(400, "feedback_empty", "Describe the feedback before sending it.");
			const [row] = await deps.db.insert(feedback).values({ kind: body.kind, title: body.title, body: body.body, context: body.page ? { path: body.page } : null }).returning({ id: feedback.id });
			return c.json({ id: row!.id }, 200);
		}
		const form = await openForm(c, deps, c.req.valid("param").slug);
		return c.json({ id: await takeSubmission(c, deps, form, "api", c.req.valid("json")) }, 200);
	});

	v1.openapi(connection, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await connectionDto(deps), 200);
	});

	v1.openapi(setConnection, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { workspaceId } = c.req.valid("json");
		let imported = 0;
		if (workspaceId) {
			// What everyone on the instance sent becomes readable in that workspace: only into one the admin can edit.
			const access = await workspaceAccess(db, auth.user.id, workspaceId, auth.apiKey);
			if (!access) throw notFound("workspace_not_found");
			if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You have view-only access to this workspace.");
			imported = await connectWorkspace(deps, { id: access.workspace.id, orgId: access.org.id });
		} else await connectWorkspace(deps, null);
		await audit(deps, c, { actorId: auth.user.id, action: workspaceId ? "feedback.connect" : "feedback.disconnect", targetKind: "workspace", ...(workspaceId ? { targetId: workspaceId } : {}) });
		return c.json({ ...(await connectionDto(deps)), imported }, 200);
	});

	v1.openapi(toYard, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await feedbackToYard(deps), 200);
	});

	v1.openapi(setToYard, async (c) => {
		const auth = requireInstanceAdmin(c);
		const next = await setFeedbackToYard(deps, c.req.valid("json"));
		await audit(deps, c, { actorId: auth.user.id, action: next.on ? "feedback.to_yard_on" : "feedback.to_yard_off", targetKind: "instance" });
		return c.json(next, 200);
	});

	v1.openapi(destination, async (c) => {
		requireAuth(c);
		const to = await feedbackToYard(deps);
		return c.json({ official: to.official, yardTeam: to.official || to.on }, 200);
	});
}

// ---------------------------------------------------------------------------
// The hosted form as HTML, outside /v1
// ---------------------------------------------------------------------------

function html(c: Context<AppEnv>, body: string, status: 200 | 400 | 404 | 429 = 200): Response {
	return c.body(body, status, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": feedbackPageCsp(), "Cache-Control": "no-store" });
}

/** A published form; with Feedback off in its workspace it is not there (404 `feature_off`). */
async function openForm(c: Context<AppEnv>, deps: AppDeps, slug: string): Promise<FormRow> {
	const row = await publishedForm(deps, slug);
	await requireFeatureAt(c, "feedback", row);
	return row;
}

const notFoundPage = () => renderFeedbackMessage({ title: "Not found", heading: "No feedback form here", text: "This form does not exist or is not published.", tone: "warn" });
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function registerFeedbackFormHtmlRoutes(app: App, deps: AppDeps): void {
	app.get("/feedback/:slug", async (c) => {
		try {
			await deps.limiter.hit(`feedback-read-ip:${clientIp(c)}`, READ_LIMIT);
			const form = publicFormDto(deps, await openForm(c, deps, c.req.param("slug")));
			if (c.req.query("sent") !== undefined) return html(c, renderFeedbackMessage({ title: form.title, heading: form.title, text: "Feedback sent. Thank you.", tone: "ok", link: { href: `/feedback/${encodeURIComponent(form.slug)}`, label: "Send more feedback" } }));
			return html(c, renderFeedbackForm(form));
		} catch (err) {
			if (err instanceof RequestError && err.status === 404) return html(c, notFoundPage(), 404);
			if (err instanceof RequestError && err.status === 429) return html(c, renderFeedbackMessage({ title: "Too many requests", heading: "Too many requests", text: "Try again in a minute.", tone: "warn" }), 429);
			throw err;
		}
	});

	/** The form's own post: answers with the thank-you page, or with the form again and what to fix. */
	app.post("/feedback/:slug", async (c) => {
		let row: FormRow;
		try {
			row = await openForm(c, deps, c.req.param("slug"));
		} catch (err) {
			if (err instanceof RequestError && err.status === 404) return html(c, notFoundPage(), 404);
			throw err;
		}
		const form = publicFormDto(deps, row);
		const fields = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
		const sent = () => c.redirect(`/feedback/${encodeURIComponent(row.slug)}?sent`, 303);
		// The field people cannot see: whatever fills it in is not a person. It gets the same answer and nothing is kept.
		if (text(fields.website)) return sent();
		const kind = FeedbackKind.safeParse(fields.kind);
		const draft: FeedbackDraft = { kind: kind.success ? kind.data : "other", title: text(fields.title), body: text(fields.body), name: text(fields.name), email: text(fields.email) };
		const again = (message: string, status: 400 | 429 = 400) => html(c, renderFeedbackForm(form, { tone: status === 429 ? "warn" : "danger", text: message }, draft), status);
		const parsed = SubmitFeedbackBody.safeParse({ kind: draft.kind, title: draft.title, body: draft.body, ...(draft.name ? { name: draft.name } : {}), ...(draft.email ? { email: draft.email } : {}) });
		if (!parsed.success) {
			const field = parsed.error.issues[0]?.path[0];
			return again(field === "email" ? "That does not look like an email address. Check it and send again." : field === "title" ? "Keep the title to 140 characters, then send again." : "Something in the form is too long. Shorten it and send again.");
		}
		try {
			await takeSubmission(c, deps, row, "form", parsed.data);
			return sent();
		} catch (err) {
			if (err instanceof RequestError && err.code === "email_required") return again("Add your email address, then send again.");
			if (err instanceof RequestError && err.code === "feedback_empty") return again("Write what your feedback is about, then send again.");
			if (err instanceof RequestError && err.status === 429) return again("Too many messages from here. Wait a few minutes and send again.", 429);
			throw err;
		}
	});
}
