import { canEditWorkspace, canvasHref, compareVersions, feedbackHref, memorySize, RequestError } from "@yard/shared";
import { ContextPath, CreateContainerBody, PublishPortBody } from "@yard/shared/contract";
import { addBlock, docIds, nearestFreeSpot, noteFilePath, noteFragmentName, noteHeightFor, noteSizeFor, readBlocks, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { BoxSessionClaims } from "./box-session.ts";
import { appConfig, canvasSheet, chat, container, containerRepo, org, repo, user, workspaceRepo } from "../db/schema/index.ts";
import { formDto, formOf, madeFromFeedback } from "./feedback-inbox.ts";
import type { AppDeps } from "../deps.ts";
import { storeFeedback } from "./feedback.ts";
import { LIMITS } from "./rate-limit.ts";
import { repoState } from "./repos.ts";
import { progressLines } from "./test-runs.ts";
import { configsChanged, saveConfig } from "./apps/configs.ts";
import { layerOf, layerRows, mergeLayers } from "./apps/resolve.ts";
import { workspaceAccess } from "./workspace-scope.ts";
import { agentSlug } from "./crew.ts";
import { canvasPlace } from "./sheets.ts";
import { createCanvas, placeCanvas } from "./canvases.ts";
import { makeDocEdit } from "./doc-edits.ts";
import { chatScopeOf, type ChatRow, isSheetChat } from "./chat/engine.ts";
import { isMonitorOp, monitorBoxOp } from "./monitors/box-ops.ts";
import { actionBoxOp, isActionOp } from "./actions/box-ops.ts";
import { featureOffMessage, featureOfOp } from "@yard/shared/mod";
import { isModOp, modBoxOp } from "./mods/box-ops.ts";
import { featuresOff } from "./mods/catalog.ts";

import { qrText } from "./apps/qr-text.ts";
import { familyOf, relationOf } from "./sub-projects.ts";
import { commentsBoxOp, isCommentsOp } from "./comments-box.ts";
import { isTaskOp, taskBoxOp } from "./tasks-box.ts";

/** Runners from this version raise a box's memory for a check run (`box.memory`). */
export const MIN_BOX_MEMORY_VERSION = "0.16.0";

/** How many feedback items one agent turn (or terminal) may send with `yard feedback`. */
export const FEEDBACK_PER_TURN = 5;

/**
 * The runner that sweeps each box's own folder of a member's `yard` requests (`run/cli/<box id>`, #540). An older one
 * swept one folder per member for every box they were in, and could hand a request to the API as from the wrong box.
 */
export const MEMBER_CLI_RUNNER_VERSION = "0.56.0";

/** The one variable an app connected to a workspace's Feedback inbox runs with: the form's `submitUrl`. */
export const FEEDBACK_URL_VARIABLE = "YARD_FEEDBACK_URL";

/** The fields `POST <submitUrl>` takes, as `yard feedback connect` lists them (`SubmitFeedbackBody`). */
export const FEEDBACK_SUBMIT_FIELDS = [
	{ name: "kind", type: "feature | bug | other", required: false, note: "What it is about: an idea, a problem, or anything else" },
	{ name: "title", type: "string, up to 140", required: false, note: "A title or a body (or both) is needed" },
	{ name: "body", type: "string, up to 5000", required: false, note: "The details" },
	{ name: "name", type: "string, up to 120", required: false, note: "Who sent it, if they give it" },
	{ name: "email", type: "email", required: false, note: "Required when the form asks for it (form.email is required); dropped when it is off" },
	{ name: "page", type: "string, up to 300", required: false, note: "The page of the app it was sent from" },
] as const;

/** How many projects one agent turn (or terminal) may create with `yard project create`. */
export const PROJECTS_PER_TURN = 3;

/**
 * How many sub-projects one agent turn (or terminal) may create (`yard project create` under a parent, and
 * `--batch`): they are unstarted, so no agent runs for them until someone opens one.
 */
export const SUBPROJECTS_PER_TURN = 100;

/** How many messages one agent turn (or terminal) may send to other projects with `yard project message`. */
export const MESSAGES_PER_TURN = 10;

/** How many notes one agent turn (or terminal) may put on other projects' canvases with `yard project note`. */
export const NOTES_PER_TURN = 10;

/** How many canvases one agent turn (or terminal) may create with `yard canvas create`. */
export const CANVASES_PER_TURN = 10;

/** How long `box.call` waits for a slow operation before telling the box it goes on (the link gives a call 30 s). */
const ANSWER_WITHIN_MS = 20_000;

/**
 * What the `yard` command in a box may do (`packages/shared/src/protocol/box-cli.ts`).
 * A request reaches the API only as `box.call` from a runner, which names the
 * workspace and project of the box it came from. It is answered only when
 * that runner hosts the workspace, the box session is genuine and was handed
 * out for that workspace and project, and its person still has the access
 * the operation needs. Everything else is refused as if it did not exist.
 */
export class BoxCli {
	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.handle("box.call", async (runnerId, params) => {
			try {
				return { ok: true as const, data: await this.run(runnerId, params) };
			} catch (err) {
				if (err instanceof RequestError) return { ok: false as const, code: err.code, error: err.message };
				console.error(JSON.stringify({ tag: "box_call_failed", workspaceId: params.workspaceId, error: String(err) }));
				return { ok: false as const, code: "internal", error: "Something went wrong in Yard; try again." };
			}
		});
	}

	/** A repository of the workspace by its slug. */
	private async mounted(workspaceId: string, slug: string) {
		const [found] = await this.deps.db.select({ repo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(repo.slug, slug)));
		if (!found) throw new RequestError(404, "repo_not_found", `No repository ${slug} is mounted in this workspace (yard repo list shows them).`);
		return found.repo;
	}

	/** The branch the workspace keeps as a repository's main branch: the one it reads and projects start from and merge into. */
	private async mainBranch(workspaceId: string, row: { id: string; defaultBranch: string }): Promise<string> {
		const [found] = await this.deps.db.select({ branch: workspaceRepo.branch }).from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(workspaceRepo.repoId, row.id)));
		return found?.branch ?? row.defaultBranch;
	}

	/**
	 * A turn's session past its expiry holds for as long as that turn runs: a long turn keeps `yard` (and with it ticking
	 * criteria, test runs and fetching) to its end. Once the turn has ended, it is refused for what it is.
	 */
	private async stillRunning(session: string, workspaceId: string): Promise<BoxSessionClaims | null> {
		const claims = this.deps.boxSessions.lapsed(session);
		if (!claims || claims.workspaceId !== workspaceId) return null;
		const [live] = await this.deps.db
			.select({ id: chat.id })
			.from(chat)
			.where(and(eq(chat.workspaceId, workspaceId), eq(chat.turnId, claims.ref), inArray(chat.status, ["running", "background", "terminal"])))
			.limit(1);
		if (!live) throw new RequestError(401, "session_expired", "This box's Yard session has expired: the turn it was handed to has ended. The next turn or terminal gets a new one.");
		return claims;
	}

	private async run(runnerId: string, params: { workspaceId: string; container: string | null; session?: string; proof?: { claims: string; nonce: string; mac: string; digest: string }; request: BoxCliOp }): Promise<unknown> {
		const { db, boxSessions, containers, terminals } = this.deps;
		const notHere = () => new RequestError(404, "not_found", "Yard does not know this box's session. Run the command in a Yard terminal or agent turn.");
		// A `yard` of now writes a proof, never the session itself (`BoxCliProof`); an older one the session.
		const session = params.proof ? boxSessions.fromProof(params.proof) : (params.session ?? null);
		if (!session) throw notHere();
		const claims = boxSessions.verify(session) ?? (await this.stillRunning(session, params.workspaceId));
		if (!claims || claims.workspaceId !== params.workspaceId) throw notHere();
		// A terminal's session lives as long as its terminal: once that ends, a copy read off the box is no use.
		if (claims.kind === "terminal") {
			const open = terminals.get(claims.ref);
			if (!open || open.userId !== claims.userId || open.workspaceId !== claims.workspaceId) throw new RequestError(401, "session_expired", "This terminal has ended, and its Yard session with it. Open a new terminal.");
		}
		const access = await workspaceAccess(db, claims.userId, params.workspaceId);
		if (!access || access.workspace.runnerId !== runnerId) throw notHere();
		// A session from a project's box works only there; one from the workspace's box only in the workspace's box.
		// A good session of this workspace from another box was picked up by the wrong box's relay: still refused, but
		// said for what it is (an outdated runner shares one request folder between a member's boxes).
		if ((claims.container ?? null) !== (params.container ?? null)) {
			const version = this.deps.links.version(runnerId);
			if (version && compareVersions(version, MEMBER_CLI_RUNNER_VERSION) < 0) {
				throw new RequestError(409, "runner_outdated", `This workspace's computer (${version}) hands a member's yard requests to the wrong box. Update the computer to ${MEMBER_CLI_RUNNER_VERSION} or newer (yard update on its machine), then run the command again.`);
			}
			throw new RequestError(409, "wrong_box", "This request reached Yard from another box of yours. Run it again.");
		}
		const ws = access.workspace;
		const request = params.request;

		/** The project a request is about: always the box's own in a project, else the one it names. */
		const projectOf = async (named: string | undefined) => {
			const slug = params.container ?? named;
			if (!slug) throw new RequestError(400, "project_required", "Name the project: --project <name> (yard project list shows them).");
			if (params.container && named && named !== params.container) throw new RequestError(403, "forbidden", `This box belongs to the project ${params.container}; it can only change that one.`);
			const row = await containers.bySlug(ws.id, slug);
			if (!row || row.closedAt) throw new RequestError(404, "project_not_found", `There is no open project ${slug} in this workspace.`);
			return row;
		};

		/**
		 * Another open project of this workspace, named by `yard project message|note`: the only ops that reach past the
		 * box's own project, and only to deliver something to it.
		 */
		const targetOf = async (slug: string, verb: string) => {
			if (!params.container) throw new RequestError(400, "project_box_only", `Only a project's agent can ${verb} another project; run it in a project's box.`);
			if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", `You can only read this workspace, so you cannot ${verb} another project.`);
			if (slug === params.container) throw new RequestError(400, "same_project", `${slug} is this project; name another one (yard project list shows them).`);
			const row = await containers.bySlug(ws.id, slug);
			if (!row || row.closedAt || row.deletedAt) throw new RequestError(404, "project_not_found", `There is no open project ${slug} in this workspace (yard project list shows them).`);
			const source = await projectOf(undefined);
			return { row, source };
		};
		/**
		 * Who `yard project message|note` reaches: the project it names, or (`--parent`, `--siblings`, `--children`) this
		 * project's family, as `familyOf` reads it. Family messages keep to the workspace's crew setting that lets agents
		 * message each other. `relation` says what each one is to the sender, as the receiving chat shows it.
		 */
		const recipients = async (asked: { to?: string; family?: "parent" | "siblings" | "children" }, verb: string) => {
			if (!asked.family) {
				if (!asked.to) throw new RequestError(400, "project_required", "Name the project, or --parent, --siblings or --children (yard project family shows them).");
				const { row, source } = await targetOf(asked.to, verb);
				return { targets: [row], source, relation: (target: typeof row) => relationOf(source, target) };
			}
			if (!params.container) throw new RequestError(400, "project_box_only", `Only a project's agent can ${verb} its family; run it in a project's box.`);
			if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", `You can only read this workspace, so you cannot ${verb} another project.`);
			if (!ws.agentsMayMessage) throw new RequestError(409, "agents_may_not_message", "Agents may not message each other in this workspace.");
			const source = await projectOf(undefined);
			const family = await familyOf(db, source);
			const targets = asked.family === "parent" ? (family.parent && !family.parent.closedAt ? [family.parent] : []) : asked.family === "siblings" ? family.siblings : family.children;
			if (!targets.length) throw new RequestError(404, "no_family", asked.family === "parent" ? `${source.title} is not a sub-project of an open project.` : `${source.title} has no open ${asked.family === "siblings" ? "sibling projects" : "sub-projects"}.`);
			return { targets, source, relation: (target: typeof source) => relationOf(source, target) };
		};
		/** Any open project of this workspace, by name (`--parent`). */
		const openProject = async (slug: string) => {
			const row = await containers.bySlug(ws.id, slug);
			if (!row || row.closedAt) throw new RequestError(404, "project_not_found", `There is no open project ${slug} in this workspace (yard project list shows them).`);
			return row;
		};
		const sourceRef = async (row: Awaited<ReturnType<typeof projectOf>>) => ({ containerId: row.id, slug: row.slug, title: row.title, href: await containers.href(row) });
		const webUrl = (href: string) => `${this.deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}${href}`;
		/**
		 * A note on another project's canvas, titled and ending with the project it came from. Yard's own edit: it never
		 * starts a project created without starting, as a message from another project does not.
		 */
		const noteOn = async (target: Awaited<ReturnType<typeof projectOf>>, from: Awaited<ReturnType<typeof sourceRef>>, me: { id: string; name: string; email: string }, title: string, text: string) => {
			if (!ws.runnerId) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
			// Titled in its text too, as the canvas and the note's file show a note by its first heading.
			const body = /^#{1,6}\s/.test(text.trim()) ? text.trim() : `# ${title}\n\n${text.trim()}`;
			const markdown = `${body}\n\nFrom the project [${from.title.replace(/[[\]]/g, "")}](${webUrl(from.href)})\n`;
			const author = await this.deps.githubUsers.author(me);
			return this.deps.rooms.edit(
				docIds.container(ws.id, target.slug),
				ws.runnerId,
				(doc) => {
					const blocks = readBlocks(doc);
					// Other notes are as tall as their text: placed by it, the new one covers none of them.
					const measure = (b: (typeof blocks)[number]) => (b.type === "note" ? noteHeightFor(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))), b.w) : undefined);
					const size = noteSizeFor(markdown);
					const spot = nearestFreeSpot(blocks, size.w, size.h ?? noteHeightFor(markdown, size.w), { x: 60, y: 60 }, { measure });
					const made = addBlock(doc, { type: "note", x: spot.x, y: spot.y, ...size, title, by: me.name }, "api");
					applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(made.id)), markdown, "api");
					containers.editedByYard(ws.id, target.slug, fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
					return made;
				},
				author,
			);
		};

		// A command of one of Yard's features (plan 05) is refused where that feature's mod is off.
		const feature = featureOfOp(request.op);
		if (feature) {
			const ctr = params.container ? await this.deps.containers.bySlug(ws.id, params.container) : null;
			const off = await featuresOff(this.deps.db, { orgId: ws.orgId, workspaceId: ws.id, userId: claims.userId, projectId: ctr?.id ?? null });
			if (off.includes(feature)) throw new RequestError(409, "feature_off", featureOffMessage(feature));
		}

		if (isMonitorOp(request)) return monitorBoxOp(this.deps, { workspaceId: ws.id, orgId: ws.orgId, role: access.role, userId: claims.userId, kind: claims.kind, container: params.container, ref: claims.ref }, request);

		if (isModOp(request)) return modBoxOp(this.deps, { workspaceId: ws.id, orgId: ws.orgId, role: access.role, userId: claims.userId, container: params.container }, request);

		if (isActionOp(request)) return actionBoxOp(this.deps, { workspaceId: ws.id, orgId: ws.orgId, role: access.role, userId: claims.userId, kind: claims.kind, container: params.container, ref: claims.ref }, request);

		if (isCommentsOp(request)) return commentsBoxOp(this.deps, { workspace: ws, role: access.role, userId: claims.userId, kind: claims.kind, ref: claims.ref, container: params.container }, request);

		if (isTaskOp(request)) return taskBoxOp(this.deps, { workspace: ws, role: access.role, userId: claims.userId, kind: claims.kind, ref: claims.ref, container: params.container }, request);

		// Agents asked in a conversation (`@claude`): read more of it, or propose instead of acting.
		if (request.op === "conversation.read") return this.deps.conversationAgents.read({ workspaceId: ws.id, userId: claims.userId, kind: claims.kind, ref: claims.ref }, request);
		if (request.op === "proposal.create") return this.deps.conversationAgents.propose({ workspaceId: ws.id, userId: claims.userId, kind: claims.kind, ref: claims.ref }, request);
		if (request.op === "proposal.update") return this.deps.conversationAgents.update({ workspaceId: ws.id, userId: claims.userId, kind: claims.kind, ref: claims.ref }, request);

		if (request.op.startsWith("goal.")) throw new RequestError(410, "goals_removed", "Goals were removed from Yard.");

		// Remote runs (docs/runner.md → Remote runs): always about the box's own project, as the person it acts for.
		if (request.op === "needs.set" || request.op === "needs.show" || request.op.startsWith("remote.")) {
			if (!params.container) throw new RequestError(400, "project_box_only", "Needs and remote runs belong to a project: run this in a project's box.");
			const row = await projectOf(undefined);
			const actor = { userId: claims.userId, role: access.role };
			const remote = this.deps.remoteRuns;
			switch (request.op) {
				case "needs.set":
					return remote.setNeed(ws, row, request.need, actor);
				case "needs.show":
				case "remote.runners":
					return remote.needsOf(ws, row, actor);
				case "remote.run": {
					// Packing a large worktree can outlast a box call: past that the box follows the project's latest run.
					const work = remote.start(ws, row, { command: request.command, timeoutMinutes: request.timeoutMinutes }, actor).then((run) => ({ run }));
					let timer: ReturnType<typeof setTimeout> | undefined;
					const late = new Promise<{ pending: true }>((resolve) => {
						timer = setTimeout(() => resolve({ pending: true }), ANSWER_WITHIN_MS);
					});
					work.catch(() => {});
					return Promise.race([work, late]).finally(() => clearTimeout(timer));
				}
				case "remote.status":
					return remote.log(row, request.run, request.since ?? 0);
				case "remote.cancel":
					return { run: await remote.cancel(row, request.run, actor) };
			}
		}

		switch (request.op) {
			case "whoami": {
				const [me] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				return { user: me?.name ?? null, email: me?.email ?? null, workspace: ws.slug, workspaceName: ws.name, project: params.container, role: access.role };
			}
			case "repos.list": {
				const rows = await db.select({ repo, mount: workspaceRepo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id)).orderBy(repo.slug);
				const online = !!ws.runnerId && this.deps.links.isOnline(ws.runnerId);
				// `status` is the state the canvas repo block shows, so the two always agree.
				return {
					repos: rows.map((r) => {
						const status = repoState(r.mount, online);
						return { repo: r.repo.slug, fullName: r.repo.fullName, status, branch: r.mount.branch ?? r.repo.defaultBranch, error: status === "error" ? r.mount.error : null, errorAt: status === "error" ? (r.mount.errorAt?.toISOString() ?? null) : null, checkedAt: r.mount.checkedAt?.toISOString() ?? null };
					}),
				};
			}
			case "projects.list": {
				const rows = await db.select().from(container).where(and(eq(container.workspaceId, ws.id), isNull(container.deletedAt), isNull(container.closedAt))).orderBy(container.createdAt);
				// As a tree: each project followed by its sub-projects, `depth` deep. A child whose parent is not listed (closed) is at the top.
				const open = new Set(rows.map((r) => r.id));
				const slugOf = new Map(rows.map((r) => [r.id, r.slug]));
				const out: { project: string; title: string; status: string; parent: string | null; depth: number }[] = [];
				const walk = (parentId: string | null, depth: number) => {
					for (const r of rows.filter((one) => (parentId ? one.parentId === parentId : !one.parentId || !open.has(one.parentId)))) {
						out.push({ project: r.slug, title: r.title, status: r.status, parent: r.parentId ? (slugOf.get(r.parentId) ?? null) : null, depth });
						if (depth < 5) walk(r.id, depth + 1);
					}
				};
				walk(null, 0);
				return { projects: out };
			}
			case "projects.family": {
				const row = await projectOf(request.project);
				const family = await familyOf(db, row);
				const entry = async (r: typeof row) => {
					const repos = await db.select({ branch: containerRepo.branch, mode: containerRepo.mode }).from(containerRepo).where(eq(containerRepo.containerId, r.id));
					const about = r.instructions.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
					return { project: r.slug, title: r.title, status: r.status, agent: r.agentState, branch: repos.find((one) => one.mode === "worktree")?.branch ?? null, about: about.slice(0, 160), url: webUrl(await containers.href(r)) };
				};
				return {
					project: row.slug,
					parent: family.parent ? await entry(family.parent) : null,
					siblings: await Promise.all(family.siblings.map(entry)),
					children: await Promise.all(family.children.map(entry)),
				};
			}
			case "projects.createBatch": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot create a project.");
				const parent = request.parent ? await openProject(request.parent) : params.container ? await projectOf(undefined) : null;
				if (!parent) throw new RequestError(400, "project_required", "Name the parent project: --parent <name> (yard project list shows them).");
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const capKey = `box-subproject:${claims.ref}`;
				const used = await this.deps.limiter.count(capKey, 24 * 3600_000);
				if (used + request.items.length > SUBPROJECTS_PER_TURN) throw new RequestError(429, "subproject_limit", `This ${claims.kind} may create ${SUBPROJECTS_PER_TURN} sub-projects; it has created ${used}, and ${request.items.length} more would pass that. Group related items into one sub-project.`);
				await this.deps.limiter.hit(`container-bulk:${claims.userId}`, LIMITS.containerBulkCreate);
				const byRepos = new Map<string, typeof request.items>();
				for (const item of request.items) byRepos.set(JSON.stringify(item.repos ?? null), [...(byRepos.get(JSON.stringify(item.repos ?? null)) ?? []), item]);
				const made = [];
				for (const [key, items] of byRepos) {
					const slugs = JSON.parse(key) as string[] | null;
					const repoIds = slugs ? await Promise.all(slugs.map(async (slug) => (await this.mounted(ws.id, slug)).id)) : undefined;
					made.push(...(await containers.createChildren(parent, me, items, { base: request.base ?? "parent", fromBox: true, ...(repoIds ? { repos: repoIds } : {}) })));
				}
				for (let i = 0; i < made.length; i++) await this.deps.limiter.record(capKey);
				const href = await containers.href(parent);
				const { chats } = this.deps;
				const turnChat = claims.kind === "turn" ? chats.chatOfTurn(claims.ref) : null;
				const chatRow = turnChat ? await chats.byId(turnChat) : await chats.primary(ws.id, parent.id, parent.createdBy);
				// One line for the whole batch, linking to the parent's Sub-projects card: not one per project.
				if (chatRow && !chatRow.closedAt)
					await chats
						.post(chatRow, { role: "system", text: `${made.length} sub-project${made.length === 1 ? "" : "s"} of ${parent.title} created.`, meta: { followUp: { containerId: parent.id, slug: parent.slug, title: `${parent.title}: ${made.length} sub-projects`, href: `${href}#sub-projects` } } })
						.catch((err) => console.error(JSON.stringify({ tag: "follow_up_post_failed", containerId: parent.id, error: String(err) })));
				console.log(JSON.stringify({ tag: "box_subprojects_created", parent: parent.id, count: made.length, by: claims.kind }));
				return { parent: parent.slug, created: await Promise.all(made.map(async (r) => ({ project: r.slug, title: r.title, url: webUrl(await containers.href(r)) }))) };
			}
			case "projects.create": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot create a project.");
				// The project it follows up: always the box's own in a project's box; named, or none, in the workspace's.
				const caller = params.container || request.followUpOf ? await projectOf(request.followUpOf) : null;
				// A sub-project of the caller by default, of `--parent` when named, of nothing with `--top-level`.
				const parent = request.topLevel ? null : request.parent ? await openProject(request.parent) : caller;
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				// Sub-projects have a limit of their own; the 3-per-turn one is for top-level projects.
				const capKey = parent ? `box-subproject:${claims.ref}` : `box-project:${claims.ref}`;
				const max = parent ? SUBPROJECTS_PER_TURN : PROJECTS_PER_TURN;
				await this.deps.limiter.check(capKey, { max, windowMs: 24 * 3600_000 }).catch(() => {
					throw new RequestError(429, parent ? "subproject_limit" : "project_limit", parent ? `This ${claims.kind} has created ${SUBPROJECTS_PER_TURN} sub-projects already. Group related items into one sub-project.` : `This ${claims.kind} has created ${PROJECTS_PER_TURN} projects already; offer a spec card for anything else.`);
				});
				await this.deps.limiter.hit(`container:${claims.userId}`, LIMITS.containerCreate);
				// A plain sub-project (no repositories, branches or bases named): made as the bulk ones are, on the parent's branch.
				if (parent && !request.repos && !request.onBranch && !request.base) {
					const [made] = await containers.createChildren(parent, me, [{ title: request.title, instructions: request.instructions }], { fromBox: true, attachments: request.attachments ?? [], ...(request.blockIds ? { blockIds: request.blockIds } : {}) });
					await this.deps.limiter.record(capKey);
					const dto = await containers.toDto(made!);
					const href = await containers.href(made!);
					const { chats } = this.deps;
					const turnChat = claims.kind === "turn" ? chats.chatOfTurn(claims.ref) : null;
					const chatRow = turnChat ? await chats.byId(turnChat) : caller ? await chats.primary(ws.id, caller.id, caller.createdBy) : null;
					if (chatRow && !chatRow.closedAt)
						await chats
							.post(chatRow, { role: "system", text: `Sub-project created: ${made!.title}.`, meta: { followUp: { containerId: made!.id, slug: made!.slug, title: made!.title, href } } })
							.catch((err) => console.error(JSON.stringify({ tag: "follow_up_post_failed", containerId: made!.id, error: String(err) })));
					console.log(JSON.stringify({ tag: "box_project_created", containerId: made!.id, followUpOf: caller?.id ?? null, parent: parent.id, by: claims.kind }));
					return { project: made!.slug, title: made!.title, url: webUrl(href), followUpOf: caller?.slug ?? null, parent: parent.slug, worktrees: dto.repos.map((r) => ({ repo: r.slug, mode: r.mode, branch: r.branch, base: r.base })) };
				}
				const callerRepos = caller ? (await containers.toDto(caller)).repos.filter((r) => !r.worktreeRemoved) : [];
				const slugs = [...new Set([...(request.repos ?? callerRepos.map((r) => r.slug)), ...Object.keys(request.onBranch ?? {})])];
				const repos = [];
				for (const slug of slugs) {
					const found = await this.mounted(ws.id, slug);
					const main = await this.mainBranch(ws.id, found);
					// A fresh branch from the workspace's main branch of the repository (fetched before the branch is made), not
					// from the calling project's branch: a follow-up starts after the merge, which went into that main branch.
					// `--repo <repo>@<branch>`: that existing branch, worked on as it is; its pull request goes to the main branch.
					const existing = request.onBranch?.[slug];
					if (existing) repos.push({ repoId: found.id, mode: "worktree" as const, branch: existing, base: main });
					else repos.push({ repoId: found.id, mode: callerRepos.find((r) => r.slug === slug)?.mode ?? ("worktree" as const), base: request.base ?? main });
				}
				const choice = caller ? { ...(caller.provider ? { provider: caller.provider } : {}), ...(caller.model ? { model: caller.model } : {}), ...(caller.effort ? { effort: caller.effort } : {}) } : {};
				const body = CreateContainerBody.parse({ title: request.title, instructions: request.instructions, start: false, flow: "spec", repos, blockIds: request.blockIds ?? caller?.links ?? [], attachments: request.attachments ?? [], ...(parent ? { parentId: parent.id } : {}), ...choice });
				// Its instructions are its spec draft from the start: people see them on its spec page before anyone starts it.
				const made = await containers.create(ws, me, body, { instructionsAsSpec: true, fromBox: true });
				await this.deps.limiter.record(capKey);
				const dto = await containers.toDto(made);
				const href = await containers.href(made);
				const url = `${this.deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}${href}`;
				// A line in the chat it was asked from (the turn's own, else the calling project's first) that links to it.
				const { chats } = this.deps;
				const turnChat = claims.kind === "turn" ? chats.chatOfTurn(claims.ref) : null;
				const chatRow = turnChat ? await chats.byId(turnChat) : caller ? await chats.primary(ws.id, caller.id, caller.createdBy) : null;
				if (chatRow && !chatRow.closedAt)
					await chats
						.post(chatRow, { role: "system", text: `${parent ? "Sub-project" : "Follow-up project"} created: ${made.title}.`, meta: { followUp: { containerId: made.id, slug: made.slug, title: made.title, href } } })
						.catch((err) => console.error(JSON.stringify({ tag: "follow_up_post_failed", containerId: made.id, error: String(err) })));
				console.log(JSON.stringify({ tag: "box_project_created", containerId: made.id, followUpOf: caller?.id ?? null, by: claims.kind }));
				return { project: made.slug, title: made.title, url, followUpOf: caller?.slug ?? null, parent: parent?.slug ?? null, worktrees: dto.repos.map((r) => ({ repo: r.slug, mode: r.mode, branch: r.branch, base: r.base })) };
			}
			case "projects.message": {
				const { targets, source, relation } = await recipients(request, "message");
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const capKey = `box-message:${claims.ref}`;
				await this.deps.limiter.check(capKey, { max: MESSAGES_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
					throw new RequestError(429, "message_limit", `This ${claims.kind} has sent ${MESSAGES_PER_TURN} messages to other projects already; put the rest in one message, or in a note.`);
				});
				// To the family (`--parent`, `--siblings`, `--children`): one message, delivered to each of them.
				const sent: Record<string, unknown>[] = [];
				for (const target of targets) sent.push(await (async () => {
				const { chats } = this.deps;
				const first = await chats.primary(ws.id, target.id, target.createdBy);
				const chatRow = first.closedAt ? await chats.ensure(ws.id, target.id, target.createdBy) : first;
				const from = { ...(await sourceRef(source)), ...(relation(target) ? { relation: relation(target)! } : {}) };
				// A turn that a project message started may answer, but never wakes the other agent: two agents cannot keep
				// each other running. Nor does a turn of a project made from feedback: what a public form said could
				// otherwise set other projects' agents to work.
				const echo = claims.kind === "turn" && (!!chats.turnFromProject(claims.ref) || (await madeFromFeedback(this.deps, source)));
				// A project not started yet only gets the message: a message from another project neither starts it nor drafts its spec.
				const waiting = target.unstarted || target.status === "creating";
				let delivered: "posted" | "queued" | "started";
				let noted: string | null = null;
				if (waiting || request.wake === false || echo) {
					await chats.post(chatRow, { role: "user", userId: me.id, text: request.text, meta: { fromProject: from } });
					delivered = "posted";
					// Kept on its canvas too: its first turn, whoever starts it and in whichever chat, has it in full with the
					// project's other blocks, and people see it beside the spec before they start it.
					if (waiting)
						noted = await noteOn(target, from, me, `Message from ${from.title}`, request.text).then(
							(block) => noteFilePath(block),
							(err) => {
								console.error(JSON.stringify({ tag: "message_note_failed", containerId: target.id, error: String(err instanceof Error ? err.message : err) }));
								return null;
							},
						);
				} else {
					const busy = chats.isRunning(chatRow.id) || (await chats.queue(chatRow.id)).length > 0;
					await chats.send(chatRow, me, { text: request.text, fromContainerId: source.id }, "chat");
					delivered = busy ? "queued" : "started";
				}
				const to = await sourceRef(target);
				// A line in the chat it was sent from (the turn's own, else the project's first) that links to the other project.
				const turnChat = claims.kind === "turn" ? chats.chatOfTurn(claims.ref) : null;
				const ownChat = turnChat ? await chats.byId(turnChat) : await chats.primary(ws.id, source.id, source.createdBy);
				if (ownChat && !ownChat.closedAt)
					await chats
						.post(ownChat, { role: "system", text: `Message sent to ${target.title}.`, meta: { sentTo: to } })
						.catch((err) => console.error(JSON.stringify({ tag: "sent_to_post_failed", containerId: target.id, error: String(err) })));
				console.log(JSON.stringify({ tag: "box_project_message", from: source.id, to: target.id, delivered, by: claims.kind }));
				return {
					project: target.slug,
					title: target.title,
					url: webUrl(to.href),
					delivered,
					waiting,
					...(noted ? { file: noted } : {}),
					...(echo && !waiting && request.wake !== false ? { note: "Delivered; it was not woken, because this turn was started by a message from another project, or works from feedback sent in a form." } : {}),
				};
				})());
				await this.deps.limiter.record(capKey);
				return request.family ? { family: request.family, sent } : sent[0]!;
			}
			case "chat.list": {
				const { db: database } = this.deps;
				const rows = await database.select().from(chat).where(and(eq(chat.workspaceId, ws.id), isNull(chat.containerId), eq(chat.kind, "main"), isNull(chat.closedAt))).orderBy(chat.createdAt);
				const mine = rows.filter((r) => r.userId === claims.userId || r.blockId || isSheetChat(r));
				const out = [];
				for (const r of mine) {
					const d = await this.deps.chats.describe(r);
					out.push({ chat: r.id, title: d.title, scope: d.scope, item: chatScopeOf(r).id, status: r.status, own: r.userId === claims.userId });
				}
				return { chats: out };
			}
			case "crew.run": {
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				return this.deps.delegation.run(ws, access.role, me, claims.ref, claims.kind, request);
			}
			case "agent.call": {
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				return this.deps.delegation.call(ws, access.role, me, claims.ref, claims.kind, request);
			}
			case "agent.list":
				return this.deps.delegation.list(ws);
			case "crew.status":
				return this.deps.delegation.status(claims.ref, claims.kind, request);
			case "crew.cancel":
				return this.deps.delegation.cancel(claims.ref, claims.kind, request.child);
			case "chat.message": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot message a chat.");
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const { chats } = this.deps;
				// To another agent in this chat: it stays in the chat, and the reply wakes the sender up to the workspace's limit.
				if (request.to.startsWith("agent:")) {
					const running = claims.kind === "turn" ? chats.turnOf(claims.ref) : null;
					const here = running ? await chats.byId(running.chatId) : null;
					if (!running || !here) throw new RequestError(400, "turn_only", "An agent's message is sent from a running agent turn.");
					if (!ws.agentsMayMessage) throw new RequestError(409, "agents_may_not_message", "Agents may not message each other in this workspace.");
					const wanted = agentSlug(request.to.slice("agent:".length));
					const crewAgents = await this.deps.crew.agents(ws.id);
					const to = crewAgents.find((a) => a.enabled && (a.id === wanted || agentSlug(a.name) === wanted));
					if (!to) throw new RequestError(404, "workspace_agent_not_found", `There is no agent ${request.to.slice("agent:".length)} here: ${crewAgents.filter((a) => a.enabled).map((a) => a.name).join(", ") || "none"}.`);
					if ((await chats.agentTurnsSince(here)) >= ws.agentTurnLimit) {
						await chats.post(here, { role: "system", text: `The agents stopped here: they reached this workspace's limit of ${ws.agentTurnLimit} messages to each other. Write a message to carry on.`, meta: { turnLimit: ws.agentTurnLimit } });
						throw new RequestError(409, "agent_turn_limit", `This chat reached the limit of ${ws.agentTurnLimit} messages between agents. Finish your reply; a person carries it on.`);
					}
					const fromChat = { ...(await chats.describe(here)), ...(running.agent?.agentId ? { agentId: running.agent.agentId } : { agentId: "" }), agentName: running.agent?.agentName ?? running.agent?.provider ?? "Agent" };
					if (!fromChat.agentId) throw new RequestError(409, "no_workspace_agent", "This turn runs no agent of the workspace, so it cannot message one.");
					await chats.send(here, me, { text: request.text, agentId: to.id, attachments: request.attachments, fromChat }, "chat");
					return { chat: here.id, title: to.name, delivered: "queued" as const, note: "It runs when this turn ends, and its reply wakes you." };
				}
				const capKey = `box-chat-message:${claims.ref}`;
				await this.deps.limiter.check(capKey, { max: MESSAGES_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
					throw new RequestError(429, "message_limit", `This ${claims.kind} has sent ${MESSAGES_PER_TURN} messages to other chats already; put the rest in one message.`);
				});
				// Who it is from: the chat of the turn that sends it; from a terminal, only the person.
				const turnChat = claims.kind === "turn" ? chats.chatOfTurn(claims.ref) : null;
				const ownRow = turnChat ? await chats.byId(turnChat) : null;
				const fromChat = ownRow ? await chats.describe(ownRow) : { chatId: "", title: "a terminal", scope: "project" as const };
				const to = request.to.trim();
				let target: ChatRow | null = null;
				if (to === "workspace") throw new RequestError(410, "workspace_chat_removed", "The workspace has no chat of its own any more. Write to a project with `yard project message <slug>`, or start one with `yard project create`.");
				if (to.startsWith("canvas:")) {
					const sheetId = to.slice("canvas:".length);
					const canvas = await canvasPlace(db, me.id, ws.id, sheetId);
					if (!canvas) throw new RequestError(404, "canvas_not_found", `There is no canvas ${sheetId} you may open (yard chat list shows the chats).`);
					target = await chats.ensure(ws.id, null, me.id, sheetId);
				} else if (to.startsWith("doc:")) {
					const docId = to.slice("doc:".length);
					const [found] = await db.select().from(chat).where(and(eq(chat.workspaceId, ws.id), eq(chat.docId, docId), eq(chat.userId, me.id), isNull(chat.containerId), isNull(chat.blockId), isNull(chat.closedAt))).orderBy(desc(chat.createdAt)).limit(1);
					target = found ?? (await chats.create(ws.id, null, me.id, { docId }));
				} else if (to.startsWith("project:")) {
					const slug = to.slice("project:".length);
					const ctr = await containers.bySlug(ws.id, slug);
					if (!ctr || ctr.closedAt || ctr.deletedAt) throw new RequestError(404, "project_not_found", `There is no open project ${slug} in this workspace (yard project list shows them).`);
					if (slug === params.container) throw new RequestError(400, "same_project", `${slug} is this project; name another chat.`);
					const first = await chats.primary(ws.id, ctr.id, ctr.createdBy);
					target = first.closedAt ? await chats.ensure(ws.id, ctr.id, ctr.createdBy) : first;
				} else {
					const found = await chats.byId(to);
					if (!found || found.workspaceId !== ws.id || found.closedAt) throw new RequestError(404, "chat_not_found", `There is no open chat ${to} in this workspace (yard chat list shows them).`);
					if (found.containerId) throw new RequestError(400, "project_chat", "Use project:<slug> to write to a project's chat.");
					if (found.userId !== me.id && !found.blockId && !isSheetChat(found)) throw new RequestError(403, "forbidden", "That chat is someone else's own; you can only write to your own chats and to block and investigation chats.");
					target = found;
				}
				if (ownRow && target.id === ownRow.id) throw new RequestError(400, "same_chat", "That is this chat; name another one (yard chat list shows them).");
				const echo = claims.kind === "turn" && chats.turnFromChat(claims.ref);
				const waiting = !!target.containerId && !!(await containers.byId(target.containerId))?.unstarted;
				let delivered: "posted" | "queued" | "started";
				if (waiting || request.wake === false || echo) {
					await chats.post(target, { role: "user", userId: me.id, text: request.text, meta: { fromChat } });
					delivered = "posted";
				} else {
					const busy = chats.isRunning(target.id) || (await chats.queue(target.id)).length > 0;
					await chats.send(target, me, { text: request.text, fromChat }, "chat");
					delivered = busy ? "queued" : "started";
				}
				await this.deps.limiter.record(capKey);
				if (ownRow && !ownRow.closedAt) {
					const target_ = await chats.describe(target);
					await chats.post(ownRow, { role: "system", text: `Message sent to the chat “${target_.title}”.` }).catch((err) => console.error(JSON.stringify({ tag: "sent_to_chat_post_failed", chatId: target.id, error: String(err) })));
				}
				console.log(JSON.stringify({ tag: "box_chat_message", from: fromChat.chatId, to: target.id, delivered, by: claims.kind }));
				return { chat: target.id, title: (await chats.describe(target)).title, delivered, ...(echo && request.wake !== false ? { note: "Delivered; it was not woken, because this turn was itself started by a message from another chat." } : {}) };
			}
			case "projects.note": {
				const { targets, source } = await recipients(request, "add a note to");
				if (request.family) {
					const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
					if (!me) throw notHere();
					const capKey = `box-note:${claims.ref}`;
					await this.deps.limiter.check(capKey, { max: NOTES_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
						throw new RequestError(429, "note_limit", `This ${claims.kind} has added ${NOTES_PER_TURN} notes to other projects already; put the rest in one note.`);
					});
					const from = await sourceRef(source);
					const noted = [];
					for (const target of targets) {
						const block = await noteOn(target, from, me, request.title, request.markdown);
						noted.push({ project: target.slug, title: target.title, blockId: block.id, file: noteFilePath(block), url: webUrl(await containers.href(target)) });
					}
					await this.deps.limiter.record(capKey);
					return { family: request.family, noted };
				}
				const target = targets[0]!;
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const capKey = `box-note:${claims.ref}`;
				await this.deps.limiter.check(capKey, { max: NOTES_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
					throw new RequestError(429, "note_limit", `This ${claims.kind} has added ${NOTES_PER_TURN} notes to other projects already; put the rest in one note.`);
				});
				const from = await sourceRef(source);
				const block = await noteOn(target, from, me, request.title, request.markdown);
				await this.deps.limiter.record(capKey);
				console.log(JSON.stringify({ tag: "box_project_note", from: source.id, to: target.id, blockId: block.id, by: claims.kind }));
				return { project: target.slug, title: target.title, blockId: block.id, file: noteFilePath(block), url: webUrl(await containers.href(target)) };
			}
			case "canvases.create": {
				if (params.container) throw new RequestError(400, "workspace_box_only", "Canvases are made in the workspace, from the workspace's agent; a project keeps its own canvas.");
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot create a canvas.");
				if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
				const capKey = `box-canvas:${claims.ref}`;
				await this.deps.limiter.check(capKey, { max: CANVASES_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
					throw new RequestError(429, "canvas_limit", `This ${claims.kind} has created ${CANVASES_PER_TURN} canvases already; put more on the ones you made.`);
				});
				const made = await createCanvas(this.deps, ws.id, ws.runnerId, request.title, claims.userId);
				await this.deps.limiter.record(capKey);
				const placed = request.doc ? await placeCanvas(this.deps, ws.id, ws.runnerId, { id: made.id, title: made.name }, request.doc, request.after) : null;
				const [owner] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, ws.orgId));
				console.log(JSON.stringify({ tag: "box_canvas_created", sheetId: made.id, docId: placed?.id ?? null, by: claims.kind }));
				return { canvas: made.id, title: made.name, dir: `~/workspace/sheets/${made.id}`, url: webUrl(canvasHref(owner?.slug ?? "", ws.slug, made.id)), doc: placed ? { id: placed.id, title: placed.title || "Untitled" } : null };
			}
			case "worktrees.list": {
				const dto = await containers.toDto(await projectOf(request.project));
				return { project: dto.slug, worktrees: dto.repos.map((r) => ({ repo: r.slug, fullName: r.fullName, mode: r.worktreeRemoved ? "removed" : r.mode, branch: r.branch, base: r.base, dirty: r.dirty, commits: r.commits })) };
			}
			case "docs.edit": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot edit a doc.");
				const turnChat = claims.kind === "turn" ? this.deps.chats.chatOfTurn(claims.ref) : null;
				const chatRow = turnChat ? await this.deps.chats.byId(turnChat) : null;
				if (!chatRow) throw new RequestError(409, "not_in_a_turn", "A doc is edited from a chat's turn.");
				if (!ws.runnerId) throw new RequestError(409, "runner_offline", "The workspace has no computer.");
				const turn = this.deps.chats.turnOf(claims.ref);
				const edit = await makeDocEdit(this.deps, { workspaceId: ws.id, runnerId: ws.runnerId, doc: request.doc, chat: chatRow, turnId: claims.ref, agent: turn?.agent?.provider ?? null, userId: turn?.userId ?? claims.userId, before: request.before, after: request.after });
				return { edit: edit.id, doc: edit.docId, state: edit.state, mode: edit.mode };
			}
			case "worktrees.order": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change the order.");
				const row = await containers.setRepoOrder(await projectOf(request.project), request.repos);
				const dto = await containers.toDto(row);
				return { project: dto.slug, order: dto.repos.map((r) => r.slug) };
			}
			case "worktrees.add": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot add a worktree.");
				const row = await projectOf(request.project);
				const [mounted] = await db.select({ id: repo.id }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(repo.slug, request.repo)));
				if (!mounted) throw new RequestError(404, "repo_not_found", `No repository ${request.repo} is mounted in this workspace (yard repo list shows them; a person adds new ones in Yard).`);
				// Said straight away, not after the answer timeout: a read-only repository gets no worktree.
				if (!request.readonly) await this.deps.repos.refuseReadOnly(ws.id, { repoId: mounted.id });
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				const work = containers.attachRepos(row, me!, [{ repoId: mounted.id, mode: request.readonly ? "readonly" : "worktree", ...(request.base ? { base: request.base } : {}) }], { fromBox: true }).then(async (next) => {
					const dto = await containers.toDto(next);
					const got = dto.repos.find((r) => r.repoId === mounted.id);
					return { project: dto.slug, repo: request.repo, mode: got?.worktreeRemoved ? "removed" : (got?.mode ?? null), branch: got?.branch ?? null, path: `~/workspace/${dto.slug}/${request.repo}` };
				});
				// A clone can take minutes: the box is told it goes on, and checks `worktrees.list` until it is there.
				const late = new Promise<{ pending: true; project: string; repo: string }>((resolve) => {
					const timer = setTimeout(() => resolve({ pending: true, project: row.slug, repo: request.repo }), ANSWER_WITHIN_MS);
					void work.finally(() => clearTimeout(timer)).catch(() => {});
				});
				work.catch((err) => console.error(JSON.stringify({ tag: "box_worktree_add_failed", containerId: row.id, repo: request.repo, error: String(err instanceof Error ? err.message : err) })));
				return Promise.race([work, late]);
			}
			case "apps.config.show": {
				// The workspace box, with no project named: the workspace's own apps over the org defaults, so an agent
				// setting up apps sees what exists already.
				if (params.container || request.project) {
					const row = await projectOf(request.project);
					const view = await this.deps.apps.view(row);
					return request.repo ? { ...view, apps: view.apps.filter((a) => a.repo === request.repo) } : view;
				}
				const mounted = await db.select({ id: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
				const wanted = request.repo ? mounted.filter((r) => r.slug === request.repo) : mounted;
				const slugOf = new Map(wanted.map((r) => [r.id, r.slug]));
				const merged = mergeLayers(await layerRows(db, { orgId: ws.orgId, workspaceId: ws.id, containerId: null, repoIds: wanted.map((r) => r.id) }));
				return {
					workspace: ws.slug,
					apps: merged.apps.map((a) => ({ repo: slugOf.get(a.repoId) ?? "", name: a.name, source: layerOf(a.row.scope), overrides: a.overrides, spec: a.spec, missing: [] })).sort((a, b) => `${a.repo}/${a.name}`.localeCompare(`${b.repo}/${b.name}`)),
					hidden: merged.hidden.map((h) => ({ repo: slugOf.get(h.repoId) ?? "", name: h.name, by: h.by })),
				};
			}
			case "apps.env": {
				if (params.container || request.project) return this.deps.apps.envView(await projectOf(request.project), request.app);
				return this.deps.apps.envView({ workspace: ws }, request.app);
			}
			case "apps.list": {
				const row = await projectOf(request.project);
				return this.deps.apps.view(row);
			}
			case "apps.links": {
				const view = params.container || request.project ? await this.deps.apps.view(await projectOf(request.project)) : await this.deps.apps.workspaceView(ws);
				const app = view.apps.find((a) => a.repo === request.app.repo && a.name === request.app.name);
				if (!app) throw new RequestError(404, "app_not_found", `There is no app ${request.app.repo}/${request.app.name} (yard app list shows them).`);
				return {
					app: `${app.repo}/${app.name}`,
					configured: app.spec.deviceLinks.length,
					pending: !!app.deviceLinksPending,
					links: (app.deviceLinks ?? []).map((link) => ({ ...link, ...(request.qr ? { qr: qrText(link.url) } : {}) })),
					linkWarning: app.linkWarning ?? null,
				};
			}
			case "apps.start":
			case "apps.restart":
			case "apps.stop":
			case "apps.reset": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its apps.");
				const row = await projectOf(request.project);
				const target = request.app ?? null;
				const apps = this.deps.apps;
				const work =
					request.op === "apps.stop"
						? apps.stop(row, target)
						: request.op === "apps.reset"
							? apps.reset(row, target, { keepData: !!request.keepData }).then((v) => v!)
							: apps.start(row, target, { id: claims.userId }, { restart: request.op === "apps.restart" });
				// Packing a worktree and handing it over can outlast the link's call: the box is told it goes on and
				// reads `apps.list` until the states settle.
				const late = new Promise<{ pending: true }>((resolve) => {
					const timer = setTimeout(() => resolve({ pending: true }), ANSWER_WITHIN_MS);
					void work.finally(() => clearTimeout(timer)).catch(() => {});
				});
				work.catch((err) => console.error(JSON.stringify({ tag: "box_apps_failed", containerId: row.id, op: request.op, error: String(err instanceof Error ? err.message : err) })));
				return Promise.race([work, late]);
			}
			case "apps.logs": {
				const row = await projectOf(request.project);
				return this.deps.apps.logs(row, request.app, request.since ?? 0, request.tail ?? 200);
			}
			case "apps.db.tables":
			case "apps.db.rows":
			case "apps.db.query": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot browse its databases.");
				const row = await projectOf(request.project);
				if (request.op === "apps.db.tables") return this.deps.apps.dbTables(row, request.app);
				if (request.op === "apps.db.rows") return this.deps.apps.dbRows(row, request.app, request.table, request.offset ?? 0, request.limit ?? 50);
				return this.deps.apps.dbQuery(row, request.app, request.sql);
			}
			case "apps.config.set": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot set up its apps.");
				const row = await projectOf(request.project);
				const [mounted] = await db.select({ id: repo.id }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, row.id), eq(repo.slug, request.repo)));
				if (!mounted) throw new RequestError(404, "repo_not_found", `The project ${row.slug} has no checkout of ${request.repo} (yard worktree list shows them).`);
				const owner = { scope: "container", orgId: ws.orgId, workspaceId: ws.id, containerId: row.id } as const;
				await saveConfig(db, owner, mounted.id, request.name, request.spec, claims.userId);
				configsChanged(this.deps.apps, owner);
				return { project: row.slug, repo: request.repo, name: request.name, layer: "project" };
			}
			case "previews.list": {
				const row = await projectOf(request.project);
				return { project: row.slug, ...(await this.deps.previews.ports(row, false)) };
			}
			case "previews.publish": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot publish a port.");
				const row = await projectOf(request.project);
				if (row.closedAt) throw new RequestError(409, "project_closed", "This project is closed: nothing listens in its box.");
				const { ports, published } = await this.deps.previews.ports(row, true);
				const found = ports.find((p) => p.port === request.port);
				const current = found?.published ?? published.find((p) => p.port === request.port) ?? null;
				const proposal = found?.proposals.find((p) => !request.domain || p.domain === request.domain.toLowerCase());
				const label = request.label ?? current?.label ?? proposal?.label;
				const domain = request.domain ?? current?.domain ?? proposal?.domain;
				if (!label || !domain) throw new RequestError(409, found ? "no_hosting_runner" : "not_listening", found ? "This port cannot be published here: no address is on offer. Name one with --label and --domain, or ask a person to set up hosting." : `Nothing listens on port ${request.port} in this project's box.`);
				const body = PublishPortBody.parse({ label, domain, visibility: request.visibility ?? current?.visibility, until: request.until ?? current?.until });
				return { project: row.slug, published: await this.deps.publishedPorts.publish(claims.userId, row, request.port, body, found ?? null) };
			}
			case "previews.unpublish": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot unpublish a port.");
				const row = await projectOf(request.project);
				await this.deps.publishedPorts.unpublish(claims.userId, row, request.port);
				return { project: row.slug, port: request.port };
			}
			case "apps.ticket": {
				// Only this project's apps: a box never gets into another project's.
				const row = await projectOf(request.project);
				return this.deps.apps.mintTicket(claims.userId, request.url, row.id);
			}
			case "criteria.list": {
				return containers.criteriaList(await projectOf(request.project));
			}
			case "context.show": {
				const row = await projectOf(request.project);
				return { entries: row.context };
			}
			case "context.add": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot add to a project's context.");
				const row = await projectOf(request.project);
				const paths = request.paths.map((path) => path.replace(/^(\.\/|~\/workspace\/|~\/)/, ""));
				const bad = paths.find((path) => !ContextPath.safeParse(path).success);
				if (bad) throw new RequestError(400, "invalid_path", `${bad} is not a path inside the workspace home (write it as docs/…, canvas/…, prototypes/…, uploads/…).`);
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const before = new Set(row.context.map((entry) => entry.key));
				const copied = await containers.link(row, me, { blockIds: [], contextPaths: paths });
				const after = (await containers.byId(row.id))?.context ?? [];
				return { copied, added: after.filter((entry) => !before.has(entry.key)) };
			}
			case "criteria.tick":
			case "criteria.untick": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its spec.");
				const row = await projectOf(request.project);
				if (row.status === "creating") throw new RequestError(409, "spec_not_ready", "The spec is still being written; tick criteria once it is.");
				if (request.op === "criteria.untick") return containers.untickCriterion(row, request.index, request.reason);
				// An agent's turn ticks as the agent; a person's terminal as that person.
				return containers.tickCriterion(row, request.index, { note: request.note, commits: request.commits, by: claims.kind === "turn" ? "agent" : claims.userId });
			}
			case "spec.status": {
				return containers.specStatus(await projectOf(request.project));
			}
			case "spec.setStatus": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot change its spec.");
				const row = await projectOf(request.project);
				if (request.status === "draft") {
					// A person moves a project back with Back to draft in Yard; from a box, only the turn that wrote the plan does.
					if (claims.kind !== "turn") throw new RequestError(409, "draft_from_turn", "Only an agent's turn can put the project back to draft (after writing its plan). In Yard, use Back to draft.");
					if (!this.deps.chats.turnMode(claims.ref)) throw new RequestError(409, "turn_ended", "This agent turn has ended, so it cannot put the project back to draft.");
					return containers.requestDraft(row, { turnId: claims.ref });
				}
				if (claims.kind !== "turn") return containers.requestDone(row, null);
				// The agent's own turn is still running: the request waits for it to end. A spec is not done while it is written.
				const mode = this.deps.chats.turnMode(claims.ref);
				if (mode === "spec-draft") throw new RequestError(409, "spec_draft_turn", "A spec that is being written cannot be marked done. Finish the spec; the project is marked done once its work is.");
				if (!mode) throw new RequestError(409, "turn_ended", "This agent turn has ended, so it cannot mark the project done. Run it again in the turn that finishes the work.");
				return containers.requestDone(row, { turnId: claims.ref });
			}
			case "checks.record": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot record checks.");
				const row = await projectOf(request.project);
				return containers.recordCheck(row, request);
			}
			case "tests.config.show": {
				const r = await this.mounted(ws.id, request.repo);
				const config = await this.deps.testBaselines.config(ws.id, r.id);
				return { repo: r.slug, config: config ? this.deps.testBaselines.configDto(config, r.slug) : null, ...(await this.deps.testBaselines.latest(ws.id, r)) };
			}
			case "tests.config.set": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot set up its tests.");
				const r = await this.mounted(ws.id, request.repo);
				const row = await this.deps.testBaselines.setConfig(ws.id, r.id, request.config, claims.userId);
				return this.deps.testBaselines.configDto(row, r.slug);
			}
			case "tests.baseline": {
				const baselines = this.deps.testBaselines;
				if (request.job) return baselines.job(request.job);
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot run its tests.");
				const r = await this.mounted(ws.id, request.repo);
				const { head } = await baselines.mount(ws.id, r);
				if (!head) throw new RequestError(409, "repo_not_ready", `The workspace's copy of ${r.slug} has not been fetched yet.`);
				baselines.runnerOf(ws);
				// A whole suite outlasts the link's call: the box is told it goes on and asks for the job until it is done.
				const work = baselines.ensure(ws, r, head, { retry: true }).then((row) => ({ baseline: baselines.dto(row, r.slug, head) }));
				return baselines.start(work, ANSWER_WITHIN_MS, () => progressLines(this.deps.testRuns.forBaseline(ws.id, r.slug)));
			}
			case "tests.compare": {
				const baselines = this.deps.testBaselines;
				if (request.job) return baselines.job(request.job);
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot run its tests.");
				const row = await projectOf(request.project);
				// While it waits the command prints how far each test command is: the baseline's first (when one is taken), then the checkout's.
				const far = () => progressLines([...this.deps.testRuns.forBaseline(ws.id, request.repo), ...this.deps.testRuns.running(ws.id, row.id).filter((run) => run.origin === "compare" && run.repo === request.repo)]);
				return baselines.start(baselines.compare(row, request.repo, { cached: request.cached, criterion: request.criterion }), ANSWER_WITHIN_MS, far);
			}
			case "tests.base": {
				const baselines = this.deps.testBaselines;
				if (request.job) return baselines.job(request.job);
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot run its tests.");
				const row = await projectOf(request.project);
				// A runner older than the `base` origin reports the check as a baseline; runs on one runner go one at a time, so it is this one.
				return baselines.start(baselines.checkOnBase(row, request.repo, { command: request.command, setup: request.setup }), ANSWER_WITHIN_MS, () => progressLines(this.deps.testRuns.forBaseline(ws.id, request.repo, ["base", "baseline"])));
			}
			case "box.memory.raise":
			case "box.memory.lower": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot raise its memory.");
				const version = this.deps.links.version(runnerId);
				if (!version || compareVersions(version, MIN_BOX_MEMORY_VERSION) < 0) throw new RequestError(409, "runner_outdated", `This workspace's computer must be updated to ${MIN_BOX_MEMORY_VERSION} or newer before check runs can borrow memory.`);
				if (request.op === "box.memory.lower") return this.deps.links.call(runnerId, "box.memory", { workspaceId: ws.id, container: params.container, memoryMb: null });
				const allowed = ws.checkMemoryMb;
				// Without a memory limit there is nothing to borrow: the command already may use what the machine has.
				if (ws.limitMemoryMb === null) return { applied: false, memoryMb: null, reason: "no_limit" as const, message: "This workspace's containers have no memory limit: the command can use what the machine has." };
				if (allowed === null) throw new RequestError(403, "check_memory_off", "This workspace does not let check runs borrow memory. A workspace owner can turn it on in Settings → Resources (“Check runs may use up to”).");
				const wanted = request.memoryMb ?? allowed;
				if (wanted > allowed) throw new RequestError(403, "check_memory_too_large", `Check runs in this workspace may use up to ${memorySize(allowed * 1024 * 1024, true)}.`);
				return this.deps.links.call(runnerId, "box.memory", { workspaceId: ws.id, container: params.container, memoryMb: wanted });
			}
			case "feedback": {
				const [settings] = await db.select({ agentFeedback: org.agentFeedback }).from(org).where(eq(org.id, ws.orgId));
				if (!settings?.agentFeedback) throw new RequestError(403, "agent_feedback_off", "Sending feedback from the box is off for this organization; offer a feedback card instead.");
				await this.deps.limiter.check(`box-feedback:${claims.ref}`, { max: FEEDBACK_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
					throw new RequestError(429, "feedback_limit", `This ${claims.kind} has sent ${FEEDBACK_PER_TURN} feedback items already; offer a feedback card for anything else.`);
				});
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const project = params.container ? await containers.bySlug(ws.id, params.container) : null;
				const row = await storeFeedback(this.deps, {
					user: me,
					kind: request.area === "environment" ? "bug" : "feature",
					title: request.title,
					body: request.details,
					area: request.area,
					by: "agent",
					workspaceId: ws.id,
					context: { orgId: ws.orgId, workspaceId: ws.id, ...(project ? { containerId: project.id } : {}) },
				});
				await this.deps.limiter.record(`box-feedback:${claims.ref}`);
				return { id: row.id };
			}
			case "feedback.connect": {
				const [owner] = await db.select({ slug: org.slug }).from(org).where(eq(org.id, ws.orgId));
				const row = await formOf(this.deps, ws.id);
				const form = row ? formDto(this.deps, row) : null;
				return {
					workspace: ws.slug,
					workspaceName: ws.name,
					/** Where a person sets up or publishes the form: the Feedback page, whose Settings hold it. */
					settingsUrl: webUrl(feedbackHref(owner?.slug ?? "", ws.slug)),
					canEdit: canEditWorkspace(access.role),
					variable: FEEDBACK_URL_VARIABLE,
					form: form && { published: form.published, title: form.title, slug: form.slug, email: form.email, publicUrl: form.publicUrl, submitUrl: form.submitUrl },
					/** What a POST to `submitUrl` takes, as JSON (`SubmitFeedbackBody`). */
					fields: FEEDBACK_SUBMIT_FIELDS,
				};
			}
			case "git.push": {
				// A person pushes, after looking at the change; a turn's session is the agent's (decision 24).
				if (claims.kind !== "terminal") throw new RequestError(403, "push_needs_person", "An agent's turn cannot push: a person pushes from Yard, or with yard git push in their own terminal, after reviewing the change.");
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot push.");
				const row = await projectOf(request.project);
				const [me] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, claims.userId));
				if (!me) throw notHere();
				const pushed = await containers.toDto(await containers.push(row, me));
				return { project: pushed.slug, repos: pushed.repos.filter((r) => r.mode === "worktree" && !r.worktreeRemoved).map((r) => ({ repo: r.slug, branch: r.branch })) };
			}
			case "worktrees.fetch": {
				if (!canEditWorkspace(access.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot fetch into a worktree.");
				const row = await projectOf(request.project);
				const dto = await containers.toDto(row);
				const wanted = dto.repos.filter((r) => !r.worktreeRemoved && (!request.repo || r.slug === request.repo));
				if (wanted.length === 0) throw new RequestError(404, "worktree_not_found", request.repo ? `The project ${dto.slug} has no checkout of ${request.repo} (yard worktree list shows them).` : `The project ${dto.slug} has no checkouts to fetch.`);
				const fetched = [];
				const cloneUrls = new Map((await containers.reposOf(row.id)).map(({ repo: r }) => [r.slug, r.cloneUrl]));
				for (const r of wanted) {
					const root = { workspaceId: ws.id, scope: "worktree" as const, container: dto.slug, repo: r.slug };
					// The installation's read-only token, never the person's own: the fetch runs in the box (`boxReadToken`),
					// and it goes to the URL Yard stores, not to `origin`.
					const token = await this.deps.repos.boxReadToken(ws.orgId, r.fullName).catch(() => null);
					const url = cloneUrls.get(r.slug);
					await this.deps.links.call(runnerId, "git.fetch", { root, ...(token && url ? { auth: { token, url } } : {}) }, { timeoutMs: ANSWER_WITHIN_MS });
					const status = await this.deps.links.call(runnerId, "git.status", { root, base: r.base });
					fetched.push({ repo: r.slug, base: r.base, ahead: status.aheadBase, behind: status.behindBase });
				}
				void containers.refresh(row).catch(() => {});
				return { project: dto.slug, fetched };
			}
		}
	}
}

