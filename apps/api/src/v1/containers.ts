import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ContainerRepoOrderBody, CreateFollowUpBody, CreateSubProjectsBody, SubProjects, UpdateFollowUpBody, AttachContainerFileBody, AttachmentsSince, AttachOriginBody, RefreshAttachmentBody, UpdateAttachmentBody, AttachContainerReposBody, Container, ContainerAttachments, ContainerArchive, ContainerFollowUpEntries, ContainerReport, ContainerBlocksBody, ContainerMergeBody, ContainerOutputs, PushDirectBody, ContainerPrsBody, CreateContainerBody, RestoreCriterionBody, SkipCriterionBody, FileConflict, MergeOutputsBody, MergeOutputsResult, Ok, StartContainerBody, TestRun, RemoveWorktreeBody, RenameWorktreeBranchBody, UnmanagedWorktreeBody, UnmanagedWorktreeCheck, UpdateContainerBody } from "@yard/shared/contract";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { attachFile, attachmentsSince, attachOrigin, detachFile, listAttachments, setKeptAs, updateFromOrigin } from "../lib/container-attachments.ts";
import { addFollowUps } from "../lib/feedback-inbox.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { sheetPlace } from "../lib/sheets.ts";
import { type Need, requireLive, requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["containers"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const ChatLog = z.object({ containerId: z.string(), chatId: z.string(), title: z.string(), deleted: z.boolean(), messages: z.number().int(), last: z.array(z.object({ role: z.string(), text: z.string() })) });

const one = (method: "get" | "post", path: string, summary: string) => createRoute({ method, path, tags, summary, request: { params: IdParam }, responses: { 200: jsonRes(Container), ...errorResponses } });
const withBody = <T extends z.ZodType>(method: "post" | "patch", path: string, summary: string, body: T) =>
	createRoute({ method, path, tags, summary, request: { params: IdParam, body: jsonBody(body) }, responses: { 200: jsonRes(Container), ...errorResponses } });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/containers", tags, summary: "Containers in a workspace (open ones, or the closed ones with closed=true); with parentId, only that project's sub-projects", request: { params: WsParam, query: z.object({ closed: z.enum(["true", "false"]).optional(), parentId: z.string().max(40).optional() }) }, responses: { 200: jsonRes(z.object({ containers: z.array(Container) })), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/containers", tags, summary: "Create a container from instructions, selected blocks and repositories", request: { params: WsParam, body: jsonBody(CreateContainerBody) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const bySlug = createRoute({ method: "get", path: "/workspaces/{ws}/containers/by-slug/{slug}", tags, summary: "A container by its directory name", request: { params: WsParam.extend({ slug: z.string() }) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const chatLogs = createRoute({ method: "get", path: "/workspaces/{ws}/chat-logs", tags, summary: "What the chat-log blocks show, including for deleted containers", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ logs: z.array(ChatLog) })), ...errorResponses } });
const get = one("get", "/containers/{id}", "A container, with fresh branch state when its runner is online");
const update = withBody("patch", "/containers/{id}", "Rename a container, mark it ready to merge, or (owners) give its box limits of its own", UpdateContainerBody);
const retry = one("post", "/containers/{id}/retry", "Retry a container whose creation failed");
const attachRepos = withBody("post", "/containers/{id}/repos", "Check repositories out in the container (new worktrees, read-only checkouts, or read-only ones made writable)", AttachContainerReposBody);
const start = withBody("post", "/containers/{id}/start", "Work: the agent implements the spec", StartContainerBody);
const stop = one("post", "/containers/{id}/stop", "Stop the agent and the work it left running in the box (a container being worked on returns to draft, or to done when its progress file says the work is finished)");
const done = one("post", "/containers/{id}/done", "Mark the work as done");
const acceptCriteria = one("post", "/containers/{id}/accept-criteria", "Accept a done project as it is, with acceptance criteria still unticked");
const skipCriterion = withBody("post", "/containers/{id}/criteria/skip", "Skip one acceptance criterion: it counts as skipped, not met, and no longer holds up merging", SkipCriterionBody);
const restoreCriterion = withBody("post", "/containers/{id}/criteria/restore", "Take back the skip of an acceptance criterion: it is open again", RestoreCriterionBody);
const push = one("post", "/containers/{id}/push", "Push every worktree branch with the caller's GitHub token");
const pushDirect = createRoute({
	method: "post",
	path: "/containers/{id}/repos/{repo}/push-direct",
	tags,
	summary:
		"Push to main: push a direct checkout's workspace branch to origin, as the signed-in person (never with an API key). Yard never pushes it by itself. 409 `ask_before` when the workspace asks before merging to main and `confirm` is not true; 409 `push_refused` when the remote refuses it (branch protection): move the commits to a branch and open a pull request; 409 `not_direct` for any other checkout.",
	request: { params: IdParam.extend({ repo: z.string().max(64) }), body: jsonBody(PushDirectBody) },
	responses: { 200: jsonRes(Container), ...errorResponses },
});
const switchToWorktree = createRoute({
	method: "post",
	path: "/containers/{id}/repos/{repo}/switch-to-worktree",
	tags,
	summary:
		"Switch a direct checkout to a worktree: the commits made in the repository's own checkout move to the project's own branch in a new worktree of the project, and the checkout goes back to the workspace branch and is let go. 409 `checkout_dirty` while the checkout has uncommitted changes (commit or discard them first); 409 `not_direct` for a checkout that is not direct (a worktree is never switched back to direct).",
	request: { params: IdParam.extend({ repo: z.string().max(64) }) },
	responses: { 200: jsonRes(Container), ...errorResponses },
});
const renameWorktreeBranch = createRoute({
	method: "post",
	path: "/containers/{id}/repos/{repo}/rename-branch",
	tags,
	summary: "Rename the branch of one of the project's worktrees, before it is pushed. 400 `invalid_branch`; 409 `not_worktree`, `worktree_removed`, `branch_pushed` (it has a pull request or an upstream) or `branch_exists`.",
	request: { params: IdParam.extend({ repo: z.string().max(64) }), body: jsonBody(RenameWorktreeBranchBody) },
	responses: { 200: jsonRes(Container), ...errorResponses },
});
const removeWorktree = createRoute({
	method: "post",
	path: "/containers/{id}/repos/{repo}/remove-worktree",
	tags,
	summary: "Remove the checkout of one of the project's worktrees; its branch is kept, and working on the project checks it out again. 409 `worktree_dirty` while it has uncommitted files, unless `force` (they are lost); 409 `not_worktree` or `worktree_removed`.",
	request: { params: IdParam.extend({ repo: z.string().max(64) }), body: jsonBody(RemoveWorktreeBody) },
	responses: { 200: jsonRes(Container), ...errorResponses },
});
const checkUnmanaged = createRoute({
	method: "post",
	path: "/containers/{id}/unmanaged-worktrees/check",
	tags,
	summary: "What removing a checkout the project lists as unmanaged would leave behind: commits on its branch that the project's branch has not, and uncommitted files. Changes nothing. 404 `worktree_not_found` for a path the project does not list.",
	request: { params: IdParam, body: jsonBody(UnmanagedWorktreeBody) },
	responses: { 200: jsonRes(UnmanagedWorktreeCheck), ...errorResponses },
});
const removeUnmanaged = withBody(
	"post",
	"/containers/{id}/unmanaged-worktrees/remove",
	"Remove a checkout the project lists as unmanaged (made with `git worktree add`) with `git worktree remove`: its branch is kept, its uncommitted files are lost. 404 `worktree_not_found` for a path the project does not list.",
	UnmanagedWorktreeBody,
);
const prs = withBody("post", "/containers/{id}/prs", "Open pull requests as the caller", ContainerPrsBody);
const merge = withBody("post", "/containers/{id}/merge", "Merge the open pull requests as the caller", ContainerMergeBody);
const link = createRoute({ method: "post", path: "/containers/{id}/links", tags, summary: "Link workspace blocks into the container", request: { params: IdParam, body: jsonBody(ContainerBlocksBody) }, responses: { 200: jsonRes(z.object({ copied: z.number().int() })), ...errorResponses } });
const unlink = createRoute({ method: "delete", path: "/containers/{id}/links/{block}", tags, summary: "Unlink a block from the container", request: { params: IdParam.extend({ block: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const forget = createRoute({
	method: "post",
	path: "/containers/{id}/context/forget",
	tags,
	summary: "Take given things out of the project again by their keys in its Context (a drop's Undo): the files Yard wrote for them go, files copied in stay",
	request: { params: IdParam, body: jsonBody(z.object({ keys: z.array(z.string().max(700)).min(1).max(100) })) },
	responses: { 200: jsonRes(z.object({ removed: z.number().int() })), ...errorResponses },
});
const attachments = createRoute({ method: "get", path: "/containers/{id}/attachments", tags, summary: "The files attached to the project after it was made", request: { params: IdParam }, responses: { 200: jsonRes(ContainerAttachments), ...errorResponses } });
const attach = createRoute({
	method: "post",
	path: "/containers/{id}/attachments",
	tags,
	summary: "Attach an uploaded file to the project: it is listed under Context, and the project's agent is told at its next step",
	description: "Upload the bytes first with `POST /v1/workspaces/{ws}/uploads` (`container`: the project's directory name, `purpose: \"attachments\"`), then send the ticket's `path` here.",
	request: { params: IdParam, body: jsonBody(AttachContainerFileBody) },
	responses: { 200: jsonRes(ContainerAttachments), ...errorResponses },
});
const repoOrder = createRoute({ method: "put", path: "/containers/{id}/repos/order", tags, summary: "The order the project's worktrees deploy and merge in", request: { params: IdParam, body: jsonBody(ContainerRepoOrderBody) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const addFollowUp = withBody("post", "/containers/{id}/follow-ups", "A follow-up worktree: a new branch on top of one of the project's, whose pull request goes into it", CreateFollowUpBody);
const patchFollowUp = createRoute({ method: "patch", path: "/containers/{id}/follow-ups/{linkId}", tags, summary: "Whether a follow-up moves by itself when what it follows changes", request: { params: IdParam.extend({ linkId: z.string() }), body: jsonBody(UpdateFollowUpBody) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const AttachmentParam = IdParam.extend({ attachmentId: z.string() });
const attachOriginRoute = createRoute({ method: "post", path: "/containers/{id}/attachments/from-origin", tags, summary: "Attach a file of the workspace, kept live, as a copy, as a link or at a commit", request: { params: IdParam, body: jsonBody(AttachOriginBody) }, responses: { 200: jsonRes(ContainerAttachments), ...errorResponses } });
const since = createRoute({ method: "get", path: "/containers/{id}/attachments/since", tags, summary: "Since then: which attachments' origins changed, and which copies were edited", request: { params: IdParam }, responses: { 200: jsonRes(AttachmentsSince), ...errorResponses } });
const patchAttachment = createRoute({ method: "patch", path: "/containers/{id}/attachments/{attachmentId}", tags, summary: "Change how an attachment is kept", request: { params: AttachmentParam, body: jsonBody(UpdateAttachmentBody) }, responses: { 200: jsonRes(ContainerAttachments), ...errorResponses } });
const refreshAttachment = createRoute({ method: "post", path: "/containers/{id}/attachments/{attachmentId}/update", tags, summary: "Update: copy the origin again. Local edits are refused unless `force`", request: { params: AttachmentParam, body: jsonBody(RefreshAttachmentBody) }, responses: { 200: jsonRes(ContainerAttachments), ...errorResponses } });
const detach = createRoute({ method: "delete", path: "/containers/{id}/attachments/{attachmentId}", tags, summary: "Take an attached file off the project", request: { params: IdParam.extend({ attachmentId: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const SyncBackResult = z.object({ copied: z.number().int(), merged: z.number().int(), conflicts: z.array(FileConflict) }).meta({ id: "SyncBackResult" });
const syncBack = createRoute({
	method: "post",
	path: "/containers/{id}/sync-back",
	tags,
	summary: "Bring container-canvas edits to the workspace originals, merged with the workspace's own changes; what cannot be merged is a conflict",
	request: { params: IdParam, body: jsonBody(ContainerBlocksBody) },
	responses: { 200: jsonRes(SyncBackResult), ...errorResponses },
});
const discard = createRoute({ method: "post", path: "/containers/{id}/discard-edits", tags, summary: "Throw away container-canvas edits", request: { params: IdParam, body: jsonBody(ContainerBlocksBody) }, responses: { 200: jsonRes(z.object({ copied: z.number().int() })), ...errorResponses } });
/** What happens to the monitors a project made and never merged, when it is closed or deleted. Without it such a project is refused (409 `unmerged_outputs`). */
const OutputsChoice = z.enum(["merge", "delete"]).optional();
const close = createRoute({ method: "post", path: "/containers/{id}/close", tags, summary: "Close a container: it is archived and can be reopened. With unmerged monitors it needs `outputs=merge|delete` (409 `unmerged_outputs` without). Its open sub-projects are closed too with `children=close`, or move up a level (`keep`, the default)", request: { params: IdParam, query: z.object({ force: z.enum(["true", "false"]).optional(), outputs: OutputsChoice, children: z.enum(["close", "keep"]).optional() }) }, responses: { 200: jsonRes(Container), ...errorResponses } });
const followUpsToFeedback = createRoute({ method: "post", path: "/containers/{id}/follow-ups/feedback", tags, summary: "Add the follow-ups of the project's report to the workspace's feedback, one entry each linking back to the project. Closing a project does it; adding them again adds nothing", request: { params: IdParam }, responses: { 200: jsonRes(ContainerFollowUpEntries), ...errorResponses } });
const report = createRoute({ method: "get", path: "/containers/{id}/report", tags, summary: "The project's report: what the agent wrote up when the work was done, as Markdown (404 `report_not_found` without one). A closed project keeps it", request: { params: IdParam }, responses: { 200: jsonRes(ContainerReport), ...errorResponses } });
const archive = createRoute({ method: "get", path: "/containers/{id}/archive", tags, summary: "What a closed project keeps in the archive, to read: its spec as it was when it was closed and the blocks of its document (409 `not_closed` for an open project)", request: { params: IdParam }, responses: { 200: jsonRes(ContainerArchive), ...errorResponses } });
const outputs = createRoute({ method: "get", path: "/containers/{id}/outputs", tags, summary: "Made by this project: the monitors its agent made that are not merged into the workspace yet, with their linked files and what each still needs, and the document a merge would use", request: { params: IdParam }, responses: { 200: jsonRes(ContainerOutputs), ...errorResponses } });
const mergeOutputs = createRoute({ method: "post", path: "/containers/{id}/merge-outputs", tags, summary: "Merge into the workspace: the project's ready monitors (or the ready ones among `ids`) are turned on and get a block in a document of the workspace; the others stay in the project", request: { params: IdParam, body: jsonBody(MergeOutputsBody) }, responses: { 200: jsonRes(MergeOutputsResult), ...errorResponses } });
const purgeClosed = createRoute({ method: "post", path: "/workspaces/{ws}/containers/purge-closed", tags, summary: "Delete every closed container of the workspace for good", request: { params: WsParam }, responses: { 200: jsonRes(z.object({ deleted: z.number().int() })), ...errorResponses } });
const checkOnBase = createRoute({
	method: "post",
	path: "/containers/{id}/test-runs/{runId}/base",
	tags,
	summary:
		"Run a failed test run of the agent's (`yard run`) again on the base branch, as `yard tests base` does, to tell which failures were there before this project. Answers once it is checking, with the run (`base.state` `checking`); the result arrives with the project's runs. 404 `no_test_run` for a run that did not fail with its failures named, 409 `no_setup` without a setup to install the base with, 409 `already_checking`.",
	request: { params: IdParam.extend({ runId: z.string().max(100) }) },
	responses: { 200: jsonRes(TestRun), ...errorResponses },
});
const reopen = one("post", "/containers/{id}/reopen", "Reopen a closed container");
const children = createRoute({
	method: "post",
	path: "/containers/{id}/children",
	tags,
	summary: "Sub-projects of this project, made in one call (at most 50): each set up but not started, its instructions as its spec draft, with the parent's repositories (from the parent's branch unless `base: main`), linked blocks and agent choice. No agent turn runs for any of them",
	request: { params: IdParam, body: jsonBody(CreateSubProjectsBody) },
	responses: { 200: jsonRes(SubProjects), ...errorResponses },
});
const childList = createRoute({ method: "get", path: "/containers/{id}/children", tags, summary: "This project's open sub-projects", request: { params: IdParam }, responses: { 200: jsonRes(SubProjects), ...errorResponses } });
const chatLogBlock = one("post", "/containers/{id}/chat-log-block", "Put the conversation on the workspace canvas as a chat-log block");
const remove = createRoute({ method: "delete", path: "/containers/{id}", tags, summary: "Delete a container (its chat log stays). With unmerged monitors it needs `outputs=merge|delete` (409 `unmerged_outputs` without)", request: { params: IdParam, query: z.object({ force: z.enum(["true", "false"]).optional(), outputs: OutputsChoice }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export function registerContainerRoutes(v1: App, deps: AppDeps): void {
	const { containers, links, limiter, testBaselines, testRuns } = deps;

	/** A container is reached through its workspace: no access to the workspace, no container (404). */
	async function open(c: Context<AppEnv>, id: string, need: Need, live = need !== "view", options: { closed?: boolean; deleting?: boolean } = {}) {
		const row = await containers.byId(id);
		if (!row) throw new RequestError(404, "container_not_found");
		const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "container_not_found");
			throw err;
		});
		if (live) requireLive(scope, (rid) => links.isOnline(rid));
		// A closed container can be looked at and reopened; everything else waits for that.
		if (row.closedAt && !options.closed) throw new RequestError(409, "container_closed", "This project is closed. Reopen it first.");
		// One being deleted can only be looked at while its files go.
		if (row.deletingAt && need !== "view" && !options.deleting) throw new RequestError(409, "container_deleting", "This project is being deleted.");
		return { row, scope };
	}

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const query = c.req.valid("query");
		const all = query.closed === "true" ? await containers.listClosed(scope.workspace.id) : await containers.list(scope.workspace.id);
		const rows = query.parentId ? all.filter((r) => r.parentId === query.parentId) : all;
		return c.json({ containers: await containers.toDtos(rows) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		requireLive(scope, (rid) => links.isOnline(rid));
		await limiter.hit(`container:${scope.auth.user.id}`, LIMITS.containerCreate);
		return c.json(await containers.toDto(await containers.create(scope.workspace, scope.auth.user, c.req.valid("json"))), 200);
	});

	v1.openapi(purgeClosed, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		requireLive(scope, (rid) => links.isOnline(rid));
		return c.json({ deleted: await containers.purgeClosed(scope.workspace.id) }, 200);
	});

	v1.openapi(bySlug, async (c) => {
		const { ws, slug } = c.req.valid("param");
		const scope = await requireWorkspace(c, ws);
		const row = await containers.bySlug(scope.workspace.id, slug);
		if (!row) throw new RequestError(404, "container_not_found");
		// Opening a project reads it fresh, as `GET /containers/{id}` does: checkouts made without Yard are picked up here too.
		return c.json(await containers.toDto(row.closedAt ? row : await containers.refresh(row).catch(() => row)), 200);
	});

	v1.openapi(chatLogs, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ logs: await containers.chatLogs(scope.workspace.id) }, 200);
	});

	v1.openapi(get, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "view", false, { closed: true });
		if (row.closedAt) return c.json(await containers.toDto(row), 200);
		await containers.syncPrs(row, scope.auth.user.id).catch(() => {});
		return c.json(await containers.toDto(await containers.refresh(row).catch(() => row)), 200);
	});

	v1.openapi(close, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", true, { closed: true });
		const query = c.req.valid("query");
		return c.json(await containers.toDto(await containers.close(row, { force: query.force === "true", outputs: query.outputs, actorId: scope.auth.user.id, children: query.children })), 200);
	});

	v1.openapi(children, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		await limiter.hit(`container-bulk:${scope.auth.user.id}`, LIMITS.containerBulkCreate);
		const body = c.req.valid("json");
		const made = await containers.createChildren(row, scope.auth.user, body.items, { base: body.base });
		return c.json({ containers: await containers.toDtos(made) }, 200);
	});

	v1.openapi(childList, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view", false, { closed: true });
		const rows = (await containers.list(row.workspaceId)).filter((r) => r.parentId === row.id);
		return c.json({ containers: await containers.toDtos(rows) }, 200);
	});

	v1.openapi(outputs, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "view", false, { closed: true });
		return c.json(await deps.monitors.drafts.outputsOf(row, scope.auth.user.id), 200);
	});

	v1.openapi(mergeOutputs, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", true, { closed: true });
		return c.json(await deps.monitors.drafts.merge(row, scope.auth.user.id, c.req.valid("json")), 200);
	});

	v1.openapi(reopen, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", true, { closed: true });
		return c.json(await containers.toDto(await containers.reopen(row, scope.auth.user)), 200);
	});

	v1.openapi(chatLogBlock, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", true, { closed: true });
		return c.json(await containers.toDto(await containers.exportChatLog(row, scope.auth.user)), 200);
	});

	v1.openapi(update, async (c) => {
		const body = c.req.valid("json");
		// Limits are the workspace owners', as the workspace's own are.
		let { row } = await open(c, c.req.valid("param").id, body.limits ? "own" : "edit", false);
		if (body.limits) row = await containers.setLimits(row, body.limits);
		if (body.title !== undefined) row = await containers.rename(row, body.title);
		if (body.verificationDepth !== undefined) row = await containers.setVerificationDepth(row, body.verificationDepth);
		if (body.parentId !== undefined) row = await containers.setParent(row, body.parentId);
		if (body.readyToMerge !== undefined) row = await containers.setReadyToMerge(row, body.readyToMerge);
		return c.json(await containers.toDto(row), 200);
	});

	v1.openapi(retry, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.retry(row, scope.auth.user)), 200);
	});

	v1.openapi(attachRepos, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.attachRepos(row, scope.auth.user, c.req.valid("json").repos)), 200);
	});

	v1.openapi(start, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.start(row, scope.auth.user, c.req.valid("json"))), 200);
	});

	v1.openapi(stop, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.stop(row)), 200);
	});

	v1.openapi(checkOnBase, async (c) => {
		const { id, runId } = c.req.valid("param");
		const { row } = await open(c, id, "edit");
		const run = await testRuns.failedRun(row.id, runId);
		if (!run?.repo) throw new RequestError(404, "no_test_run", "This run did not fail with its failures named, or the project no longer keeps it, so there is nothing to check on the base.");
		const started = await testBaselines.startOnBase(row, run.repo, { runId }).catch((err) => {
			// The box command's advice (`--setup`) means nothing here: the way out is a test config with a setup.
			if (err instanceof RequestError && err.code === "no_setup") throw new RequestError(409, "no_setup", `Yard does not know how to install ${run.repo}'s dependencies on the base. Give ${run.repo} a test config with a setup, or ask the agent to run yard tests base with --setup.`);
			throw err;
		});
		started.done.catch((err) => console.error(JSON.stringify({ tag: "test_base_check_failed", containerId: row.id, runId, error: String(err instanceof Error ? err.message : err) })));
		return c.json(started.run, 200);
	});

	v1.openapi(done, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.markDone(row)), 200);
	});

	v1.openapi(acceptCriteria, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.acceptCriteria(row, scope.auth.user.id)), 200);
	});

	v1.openapi(skipCriterion, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", false);
		const body = c.req.valid("json");
		return c.json(await containers.toDto(await containers.skipCriterion(row, body.text, body.reason, scope.auth.user)), 200);
	});

	v1.openapi(restoreCriterion, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.restoreCriterion(row, c.req.valid("json").text, scope.auth.user.id)), 200);
	});

	v1.openapi(push, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.push(row, scope.auth.user)), 200);
	});

	v1.openapi(pushDirect, async (c) => {
		const { id, repo } = c.req.valid("param");
		const { row, scope } = await open(c, id, "edit");
		// A person's button: an API key (the CLI, an agent with one) cannot push the workspace branch.
		if (scope.auth.apiKey || !scope.auth.sessionId) throw new RequestError(403, "people_only", "Only a person signed in to Yard pushes to main, from the project's Changes tab.");
		return c.json(await containers.toDto(await containers.pushDirect(row, scope.auth.user, repo, c.req.valid("json").confirm)), 200);
	});

	v1.openapi(switchToWorktree, async (c) => {
		const { id, repo } = c.req.valid("param");
		const { row } = await open(c, id, "edit");
		return c.json(await containers.toDto(await containers.switchToWorktree(row, repo)), 200);
	});

	v1.openapi(renameWorktreeBranch, async (c) => {
		const { id, repo } = c.req.valid("param");
		const { row } = await open(c, id, "edit");
		return c.json(await containers.toDto(await containers.renameWorktreeBranch(row, repo, c.req.valid("json").branch)), 200);
	});

	v1.openapi(removeWorktree, async (c) => {
		const { id, repo } = c.req.valid("param");
		const { row } = await open(c, id, "edit");
		return c.json(await containers.toDto(await containers.removeOwnWorktree(row, repo, c.req.valid("json").force ?? false)), 200);
	});

	v1.openapi(checkUnmanaged, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.removeUnmanagedWorktree(row, c.req.valid("json").path, true), 200);
	});

	v1.openapi(removeUnmanaged, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.removeUnmanagedWorktree(row, c.req.valid("json").path, false)), 200);
	});

	v1.openapi(prs, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.openPrs(row, scope.auth.user, c.req.valid("json"))), 200);
	});

	v1.openapi(merge, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", false);
		return c.json(await containers.toDto(await containers.mergePrs(row, scope.auth.user, c.req.valid("json").method)), 200);
	});

	v1.openapi(link, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		// Blocks of a sheet are only copied for someone who may open it.
		if (body.sheetId && !(await sheetPlace(deps.db, scope.auth.user.id, row.workspaceId, body.sheetId))) throw new RequestError(404, "sheet_not_found");
		return c.json({ copied: await containers.link(row, scope.auth.user, body) }, 200);
	});

	v1.openapi(forget, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json({ removed: await containers.forget(row, c.req.valid("json").keys) }, 200);
	});

	v1.openapi(unlink, async (c) => {
		const { id, block } = c.req.valid("param");
		const { row } = await open(c, id, "edit");
		await containers.unlink(row, block);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(attachments, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "view", false, { closed: true });
		return c.json({ attachments: await listAttachments(deps.db, row.id) }, 200);
	});

	v1.openapi(repoOrder, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.setRepoOrder(row, c.req.valid("json").repos)), 200);
	});

	v1.openapi(addFollowUp, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		requireLive(scope, (rid) => links.isOnline(rid));
		return c.json(await containers.toDto(await containers.addFollowUp(row, scope.auth.user, c.req.valid("json").linkId)), 200);
	});

	v1.openapi(patchFollowUp, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.toDto(await containers.setFollowUpRebase(row, c.req.valid("param").linkId, c.req.valid("json").autoRebase)), 200);
	});

	v1.openapi(attachOriginRoute, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const listed = await attachOrigin(deps, row, requireLive(scope, (rid) => links.isOnline(rid)), scope.auth.user, c.req.valid("json"));
		containers.announceRow(row);
		return c.json({ attachments: listed }, 200);
	});

	v1.openapi(since, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "view", false, { closed: true });
		return c.json(await attachmentsSince(deps, row, scope.workspace.runnerId), 200);
	});

	v1.openapi(patchAttachment, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		const listed = await setKeptAs(deps, row, c.req.valid("param").attachmentId, c.req.valid("json"));
		containers.announceRow(row);
		return c.json({ attachments: listed }, 200);
	});

	v1.openapi(refreshAttachment, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const listed = await updateFromOrigin(deps, row, requireLive(scope, (rid) => links.isOnline(rid)), c.req.valid("param").attachmentId, !!c.req.valid("json").force);
		containers.announceRow(row);
		return c.json({ attachments: listed }, 200);
	});

	v1.openapi(attach, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		const listed = await attachFile(deps, row, requireLive(scope, (rid) => links.isOnline(rid)), scope.auth.user, c.req.valid("json"));
		// Everyone on the project's page reads it again, and sees the file under Context.
		containers.announceRow(row);
		return c.json({ attachments: listed }, 200);
	});

	v1.openapi(detach, async (c) => {
		const { id, attachmentId } = c.req.valid("param");
		const { row, scope } = await open(c, id, "edit", false);
		await detachFile(deps, row, scope.workspace.runnerId, attachmentId);
		containers.announceRow(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(syncBack, async (c) => {
		const { row, scope } = await open(c, c.req.valid("param").id, "edit");
		return c.json(await containers.copy(row, "syncBack", c.req.valid("json").blockIds, scope.auth.user), 200);
	});

	v1.openapi(discard, async (c) => {
		const { row } = await open(c, c.req.valid("param").id, "edit");
		return c.json({ copied: (await containers.copy(row, "discard", c.req.valid("json").blockIds)).copied }, 200);
	});

	v1.openapi(report, async (c) => {
		// Kept on the API, so it needs no runner; anyone who may open the workspace may read it, of a closed project too.
		const { row } = await open(c, c.req.valid("param").id, "view", false, { closed: true });
		return c.json(await containers.report(row), 200);
	});

	v1.openapi(followUpsToFeedback, async (c) => {
		// Kept on the API too: a closed project's follow-ups reach the workspace's feedback without its runner.
		const { row } = await open(c, c.req.valid("param").id, "edit", false, { closed: true });
		return c.json({ entries: await addFollowUps(deps, row) }, 200);
	});

	v1.openapi(archive, async (c) => {
		// Read from the runner's archive directory, so it needs the runner; anyone who may open the workspace may read it.
		const { row } = await open(c, c.req.valid("param").id, "view", true, { closed: true });
		return c.json(await containers.archive(row), 200);
	});

	v1.openapi(remove, async (c) => {
		// A closed project can be deleted for good from the Closed list.
		const { row, scope } = await open(c, c.req.valid("param").id, "edit", false, { closed: true, deleting: true });
		const query = c.req.valid("query");
		await containers.remove(row, { force: query.force === "true", outputs: query.outputs, actorId: scope.auth.user.id });
		return c.json({ ok: true as const }, 200);
	});
}
