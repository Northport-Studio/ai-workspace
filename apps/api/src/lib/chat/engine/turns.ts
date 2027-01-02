import { DIFF_REVIEW_MARK } from "../../diff-reviewer.ts";
import { compareVersions, effectiveLimits, needLabel, RequestError, runnerMeets } from "@yard/shared";
import { blockTitle, keepsDocs, docIds, getBlock, hasNoteText, isMonitorBlock, monitorIdOf, noteFragmentName, prototypePrefsText, readSettings, SPEC_FRAGMENT, titleOfBlock } from "@yard/shared/canvas";
import { GENERATED_DIR, type Given } from "@yard/shared/entity";
import { AGENT_CATALOG, joinAsks } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { AgentTurnParams, RemoteSessionParams, RootRef, RunnerCapabilities } from "@yard/shared/protocol";
import { REMOTE_SESSION_RUNNER_VERSION } from "@yard/shared/protocol";
import { and, asc, eq, gt, inArray, ne, or, sql } from "drizzle-orm";
import { chatMessage, type ChatMessageMeta, chatQueue, container, containerRepo, item as itemRow, org, repo, runner, user, userPreference, workspace, workspaceRepo } from "../../../db/schema/index.ts";
import type { ResolvedAgent } from "../../agents.ts";
import { BOX_SESSION_TTL } from "../../box-session.ts";
import { docsPlace, otherTabs, sheetPlace } from "../../sheets.ts";
import { runnerKind, visibleSheets, workspaceAccess } from "../../workspace-scope.ts";
import { containerLimitsOf, limitsOf } from "../../workspaces.ts";
import { describeMonitors, describeStats, existingMonitorLines, monitorRefs } from "../../monitors/context.ts";
import { byTab, defaultContext, givenOfSheet, turnContext } from "../context.ts";
import { DOC_LAYOUT_V1, type DocLayout, docLayoutOf } from "../../make-doc.ts";
import { DocsHost, snapshotOf } from "../context-host.ts";
import { conversationContext } from "../conversation-context.ts";
import { entitiesOfBody } from "../entities/of-body.ts";
import type { Investigations } from "../investigations.ts";
import { attachmentPaths, refreshLive } from "../../container-attachments.ts";
import { readQuickStart } from "../../quick-start.ts";
import { activeMods, featuresOff, type ModPlace } from "../../mods/catalog.ts";
import { loadProjectMods } from "../../mods/project-mods.ts";
import { buildPrompt, type PromptActionTools, type PromptMods, type PromptModSuggest, type PromptCrew, type PromptLibrary, type PromptEnvironment, type PromptInput, type PromptInvestigation, type PromptRepo } from "../prompt.ts";
import { requestedBy } from "../../requested-by.ts";
import { agentSlug } from "../../crew.ts";
import { relationOf } from "../../sub-projects.ts";
import { ChatEngineEvents } from "./events.ts";
import { automationNotes } from "../../automations/draft.ts";
import { reportTurnRun } from "../../runs/chat-turns.ts";
import { runLocation } from "../../runs/move.ts";
import { type ChatRow, type QueueRow, HISTORY_MESSAGES, HISTORY_CHARS, TURN_TERMINAL_SIZE, loadPolicyOf, usageKey, runningBackground, CARRY_ON_MARK, RESUME_LINES, RESUME_MESSAGE, USAGE_CARRY_ON_MARK, USAGE_RESUME_LINE, type LiveTurn, filedFolders, docsLibrary, isSheetChat, agentKey, handoffText, cliSessionParams } from "./helpers.ts";

/** Starting a turn: where it runs, on which agent, and the prompt it is given. */
export abstract class ChatEngineTurns extends ChatEngineEvents {
	abstract readonly investigations: Investigations;

	protected async startTurn(row: ChatRow, item: QueueRow): Promise<void> {
		const { db, links, rooms, agents, githubUsers } = this.deps;
		const turn = this.newTurn(row, item.userId, item.mode, item);
		const [sender] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, item.userId));
		const [home] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		// A chat whose run was moved to another machine (DM34) runs its turns there: that machine stands for the home here.
		const ws = home && { ...home, runnerId: home.runnerId ? await runLocation(db, row.id, home.runnerId) : null };
		const [ctr] = row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		if (!sender || !ws) return;
		// Sent by another project's agent: that project, as the message is marked and the prompt names it.
		const [fromCtr] = item.fromContainerId ? await db.select().from(container).where(eq(container.id, item.fromContainerId)) : [];
		const [toCtr] = fromCtr && row.containerId ? await db.select().from(container).where(eq(container.id, row.containerId)) : [];
		const relation = fromCtr && toCtr ? relationOf(fromCtr, toCtr) : null;
		const fromProject = fromCtr ? { containerId: fromCtr.id, slug: fromCtr.slug, title: fromCtr.title, href: await this.deps.containers.href(fromCtr), ...(relation ? { relation } : {}) } : null;

		/** The chat's live terminal session, when it takes this turn. */
		let session: LiveTurn | null = null;
		let posted = false;
		const postUser = async (context: ChatMessageMeta["context"] = []) => {
			if (posted) return;
			posted = true;
			if (item.resumesTurnId && item.text.startsWith(CARRY_ON_MARK)) await this.post(row, { role: "system", text: "The agent carries on with what is still open.", meta: { mode: item.mode, resume: true } });
			else if (item.resumesTurnId && item.text.startsWith(USAGE_CARRY_ON_MARK)) await this.post(row, { role: "system", text: USAGE_RESUME_LINE, meta: { mode: item.mode, resume: true } });
			else if (item.resumesTurnId && item.text) await this.post(row, { role: "system", text: RESUME_LINES[1]!, meta: { mode: item.mode, resume: true } });
			else if (item.resumesTurnId) await this.post(row, { role: "system", text: RESUME_LINES[0]!, meta: { mode: item.mode, resume: true } });
			// The workspace's reviewer asked to read the diff: one line, not the request it carries.
			else if (item.text.startsWith(DIFF_REVIEW_MARK)) await this.post(row, { role: "system", text: "Yard asked the reviewer to read the diff and comment on its lines.", meta: { mode: item.mode } });

			else if (item.text.trim()) await this.post(row, { role: "user", userId: sender.id, text: item.text, fromAgentId: item.fromChat?.agentId, toAgentId: item.fromChat?.agentId ? item.workspaceAgentId : null, meta: { context, attachments: item.attachments, mode: item.mode, ...(fromProject ? { fromProject } : {}), ...(item.fromChat ? { fromChat: item.fromChat } : {}), ...(item.draftMonitors ? { draftMonitors: item.draftMonitors } : {}), ...(item.monitorIds.length ? { monitorIds: item.monitorIds } : {}), ...(item.statIds.length ? { statIds: item.statIds } : {}), ...(item.allStats ? { allStats: true } : {}), ...(item.contextDocs?.length ? { contextDocs: item.contextDocs } : {}), ...(item.contextLinks?.length ? { contextLinks: item.contextLinks } : {}), ...(item.context?.length ? { given: item.context } : {}), ...(item.contextPaths?.length ? { givenPaths: item.contextPaths } : {}), ...(item.prototypePrefs ? { prototypePrefs: item.prototypePrefs } : {}) } });
			else if (item.mode === "implement") await this.post(row, { role: "system", text: `${sender.name} started work on the spec.`, meta: { mode: item.mode } });
		};

		try {
			if (ws.status !== "ready" || !ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
			if (row.containerId && (!ctr || ctr.deletedAt)) throw new RequestError(404, "container_not_found", "This project no longer exists.");
			if (ctr?.deletingAt) throw new RequestError(409, "container_deleting", "This project is being deleted.");
			if (ctr?.closedAt) throw new RequestError(409, "container_closed", "This project is closed. Reopen it to keep working.");
			turn.agent = await agents.resolve(sender.id, this.choiceOf(item), await agents.defaultsFor(ws, ctr));
			// Out of AI usage: it waits for the account rather than failing (and the runner never sees it).
			if (await this.holdIfLimited(row, item, usageKey(sender.id, turn.agent), turn.agent.noOneLeft)) return;
			// A checkout removed when its pull request merged comes back for a follow-up turn, as it does on Start.
			if (ctr) await this.deps.containers.restoreWorktrees(ctr).catch((err) => console.warn(JSON.stringify({ tag: "worktree_restore_failed", containerId: ctr.id, error: String(err instanceof Error ? err.message : err) })));
			// The chat's terminal session takes the turn: the one that lives (`drain` only gets here with one that can
			// take it), or one started for it. Another agent, account or model than the live session's ends that one,
			// and the message starts the next.
			const live = this.live.get(row.id);
			session = !row.remoteSession && this.takesTurns(live) ? live : null;
			if (session && (session.agent?.provider !== turn.agent.provider || session.agent?.accountId !== turn.agent.accountId || (session.agent?.model ?? null) !== (turn.agent.model ?? null))) {
				await db.insert(chatQueue).values(item);
				this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
				session = null;
				await this.endTerminal(row);
				return;
			}
			// A remote session (plan 20) runs headless on its computer, never in this runner's terminal.
			const viaTerminal = !row.remoteSession && (!!session || this.startsTerminal(row, item, turn.agent));

			// What the agent is told about: repositories, the selected blocks, the spec, and the conversation so far.
			let repos: PromptRepo[];
			if (ctr) {
				const rows = await db
					.select({ slug: sql<string>`coalesce(nullif(${containerRepo.dir}, ''), ${repo.slug})`, fullName: repo.fullName, branch: containerRepo.branch, base: containerRepo.base, mode: containerRepo.mode, readOnly: workspaceRepo.readOnly })
					.from(containerRepo)
					.innerJoin(repo, eq(repo.id, containerRepo.repoId))
					.leftJoin(workspaceRepo, and(eq(workspaceRepo.repoId, containerRepo.repoId), eq(workspaceRepo.workspaceId, ws.id)))
					.where(eq(containerRepo.containerId, ctr.id));
				// Files are linked on GitHub at the base branch: the project's own branch may not be pushed yet.
				repos = rows.map(({ base, readOnly, ...r }) => ({ ...r, readOnly: !!readOnly, linkBranch: base.replace(/^origin\//, "") }));
			} else {
				const rows = await db.select({ slug: repo.slug, fullName: repo.fullName, branch: sql<string>`coalesce(${workspaceRepo.branch}, ${repo.defaultBranch})`, readOnly: workspaceRepo.readOnly }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.status, "ready")));
				repos = rows;
			}
			// A workspace message takes its context from the sheet it was sent from (the first sheet when that one is gone or no longer theirs).
			// A block's own chat works on its block's tab, whoever writes in it.
			// An investigation's chat works on its own tab, like a block's chat.
			const investigates = isSheetChat(row);

			// A chat scoped to an item reads that item only.
			const scoped = !ctr;
			const fromSheet = row.blockId || investigates ? row.sheetId : item.sheetId;
			const place = ctr ? null : ((fromSheet ? await sheetPlace(db, sender.id, ws.id, fromSheet) : null) ?? (await sheetPlace(db, sender.id, ws.id, null)));
			if (row.blockId && (place?.sheetId ?? null) !== (row.sheetId ?? null)) throw new RequestError(404, "sheet_not_found", "The tab this block is on is gone, or you may not open it.");
			if (investigates && place?.sheetId !== row.sheetId) throw new RequestError(404, "sheet_not_found", "The investigation's tab is gone, or you may not open it.");
			const docId = ctr ? docIds.container(ws.id, ctr.slug) : (place?.docId ?? docIds.workspace(ws.id));
			const runnerId = ws.runnerId;
			// Context blocks named with their tab: those of this tab are picked like the others, the rest are read from their own tabs.
			const byPlace = ctr ? { own: item.contextBlockIds, others: [] } : byTab(place?.sheetId ?? null, item.contextBlockIds, item.contextBlocks);
			// A doc's chat takes no block of another tab as context. A block's own chat (a prototype's,
			// a goal's) and an investigation read everything they are sent: what they were made from is their input.
			const picked = scoped && !investigates && !row.blockId ? { own: byPlace.own, others: [] } : byPlace;
			const repoPath = (slug: string) => (ctr ? (repos.some((r) => r.slug === slug) ? slug : null) : `repos/${slug}`);
			// Nothing picked for a message a person wrote in a workspace or project chat: the context is what their account says it
			// is then (`Preferences.context`). A selection wins over it; a block's own chat, an investigation, a turn that
			// writes or carries out a spec, one Yard starts itself and a message from another project's agent read what they always did.
			const unpicked = picked.own.length === 0 && picked.others.length === 0 && !item.context?.length && !item.contextPaths?.length && item.monitorIds.length === 0 && item.statIds.length === 0 && !item.allStats;
			const chosen = unpicked && item.mode === "chat" && !row.blockId && !investigates && !scoped && !item.fromContainerId && !item.fromChat && !item.resumesTurnId && !item.draftMonitors;
			const [stored] = chosen ? await db.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, sender.id)) : [];
			const unselected = defaultContext(stored?.prefs.context, !!ctr);
			const all = unselected === "all";
			// The document that keeps the docs of the place the message was sent from: the workspace's own, or one kept apart.
			const home = ctr || investigates ? null : await docsPlace(db, sender.id, ws.id, place?.sheetId ?? null);
			let library: PromptLibrary | null = null;

			// What the turn is given, as things: the resolver turns them into the files the agent reads (`resolveContext`).
			const homeSheet = ctr ? null : (place?.sheetId ?? null);
			const wsRepos = await db.select({ repoId: repo.id, slug: repo.slug }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, ws.id));
			const statsGiven = new Map<string, { path: string; text: string }>();
			// Where the docs' files are, read once for the turn.
			let docsRead: Promise<DocLayout> | null = null;
			const docsLayout = (sheetId: string | null) => (sheetId || ctr ? DOC_LAYOUT_V1 : (docsRead ??= docLayoutOf(this.deps, { workspaceId: ws.id, runnerId })));
			const host = new DocsHost(
				async (sheetId) => {
					if (ctr) return sheetId === null ? rooms.read(docId, runnerId, (doc) => snapshotOf(doc, { sheetId: null, prefix: "", name: ctr.title })) : null;
					const at = await sheetPlace(db, sender.id, ws.id, sheetId);
					if (!at) return null;
					const docsAt = await docsLayout(at.sheetId);
					return rooms.read(at.docId, runnerId, (doc) => snapshotOf(doc, { sheetId: at.sheetId, prefix: at.prefix, name: at.name }, docsAt));
				},
				{
					home: homeSheet,
					// The docs of the place first, then the workspace's own.
					docSheets: [...new Set([home?.sheetId ?? null, null])],
					...(ctr ? { copies: ctr.context } : {}),
					repos: wsRepos,
					// A task given to the turn: its text, and what is attached to it.
					rows: { db, workspaceId: ws.id, userId: sender.id, chatId: row.id },
					generate: async (ref, block) => {
						if (ref.kind === "conversation") return conversationContext(db, { userId: sender.id, workspaceId: ws.id }, ref);
						const kind = ref.kind === "block" ? block?.type : ref.kind;
						if (kind === "stat" || block?.type === "stat") {
							const cardId = block?.type === "stat" ? block.cardId : ref.id;
							if (!cardId) return null;
							if (statsGiven.has(cardId)) return statsGiven.get(cardId)!;
							const mine = await workspaceAccess(db, sender.id, ws.id);
							const given = mine ? await describeStats(this.deps, ws.id, new Set((await visibleSheets(db, sender.id, { workspaceId: ws.id, role: mine.role })).map((s) => s.sheet.id)), { statIds: [cardId] }) : null;
							const note = given?.notes[0];
							if (!given || !note) return null;
							turn.statsRead = { read: [...new Set([...(turn.statsRead?.read ?? []), ...given.read.read])], withheld: [...new Set([...(turn.statsRead?.withheld ?? []), ...given.read.withheld])] };
							return { path: `stat/${cardId}.md`, text: note.text };
						}
						const monitor = block && isMonitorBlock(block) ? { type: block.type, id: monitorIdOf(block), title: titleOfBlock(block) } : ref.kind === "monitor" ? (await monitorRefs(this.deps, ws.id, [ref.id]))[0] : undefined;
						if (!monitor) return null;
						const [note] = await describeMonitors(this.deps, ws.id, [monitor]);
						return note ? { path: `monitor/${monitor.id}.md`, text: note.text } : null;
					},
				},
			);
			const homeSnap = await host.sheet(homeSheet);
			const ownBlocks = homeSnap ? [...homeSnap.blocks.values()] : [];
			const given: Given[] = [];
			// The whole workspace: the top-level blocks of every other document the sender may open.
			if (!ctr && chosen && all) {
				for (const other of await otherTabs(db, sender.id, ws.id, docId)) {
					const snap = await host.sheet(other.sheetId);
					if (snap) given.push(...givenOfSheet([...snap.blocks.values()], other.sheetId, [], { everything: true }).map((g) => ({ ...g, implicit: "default" as const })));
				}
			}
			// Files given by their paths are the things they are (a note, a doc, a prototype): found in the documents read here.
			const lookup = await host.lookup();
			// Everything else the message gives, from whichever field it came in: blocks of other tabs, docs,
			// monitors ("Ask the agent to check"), and the things and files given as such.
			const monitorNames = new Map((await monitorRefs(this.deps, ws.id, item.monitorIds)).map((m) => [m.id, m.title]));
			// A project's own context is what it was given: the docs and files copied into it are named with its blocks.
			if (ctr) for (const entry of ctr.context) if (!entry.via && /^(doc|file):/.test(entry.key)) given.push({ ref: entry.key.startsWith("doc:") ? { kind: "doc", id: entry.key.slice(4).split("@")[0]!, label: entry.title } : { kind: "file", id: entry.files[0] ?? entry.key.slice(5), label: entry.title }, implicit: "default" });
			for (const ref of entitiesOfBody({ others: picked.others, contextDocs: item.contextDocs, monitorIds: [...monitorNames.keys()], context: item.context, contextPaths: item.contextPaths }, { lookup })) {
				// A whole extra canvas, given as context before a workspace had only its main canvas: there is none now.
				if (ref.kind === "canvas") continue;
				if (ref.kind === "monitor") given.push({ ref: { ...ref, label: ref.label ?? monitorNames.get(ref.id) } });
				else given.push({ ref });
			}
			// Stats given with the message (Insights): each one's query and last result, only as `forAgent` gives it.
			if (!ctr && (item.allStats || item.statIds.length)) {
				const mine = await workspaceAccess(db, sender.id, ws.id);
				const stats = mine ? await describeStats(this.deps, ws.id, new Set((await visibleSheets(db, sender.id, { workspaceId: ws.id, role: mine.role })).map((s) => s.sheet.id)), { statIds: item.statIds, allStats: item.allStats }) : null;
				for (const [i, ref] of (stats?.refs ?? []).entries()) {
					statsGiven.set(ref.id, { path: `stat/${ref.id}.md`, text: stats!.notes[i]!.text });
					given.push({ ref: { kind: "stat", id: ref.id, label: ref.title } });
				}
				if (stats) turn.statsRead = stats.read;
			}
			const { plan, context } = await turnContext(host, { home: { sheetId: homeSheet, blocks: ownBlocks }, picked: picked.own, everything: all, extra: given }, repoPath);
			// What has no file of its own is written where the agent reads it: the project's directory, or the home.
			const root: RootRef = ctr ? { workspaceId: ws.id, scope: "container", container: ctr.slug } : { workspaceId: ws.id, scope: "workspace" };
			// What is kept live is copied again now, unless the copy was edited here.
			if (ctr) {
				const renewed = await refreshLive(this.deps, ctr, runnerId).catch((err) => {
					console.warn(JSON.stringify({ tag: "live_refresh_failed", containerId: ctr.id, error: String(err instanceof Error ? err.message : err) }));
					return [];
				});
				if (renewed.length) await this.post(row, { role: "system", text: `Updated from where ${renewed.length === 1 ? "it" : "they"} came from: ${renewed.join(", ")}.` });
			}
			for (const file of plan.generated) await links.call(runnerId, "fs.write", { root, path: file.path, content: file.text }).catch((err: unknown) => console.warn(JSON.stringify({ tag: "context_file_failed", path: file.path, error: String(err instanceof Error ? err.message : err) })));
			const { spec, ownBlock, addedBlocks } = await rooms.read(docId, runnerId, (doc) => ({
				spec: ctr ? fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)) : "",
				ownBlock: row.blockId ? getBlock(doc, row.blockId) : null,
				// Blocks linked from a project's chat since its last message: named to the agent as newly added.
				addedBlocks: ctr && item.added ? item.added.blockIds.flatMap((id) => { const b = getBlock(doc, id); return b ? [{ id, title: titleOfBlock(b, hasNoteText(b) ? fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(b.id))) : null) }] : []; }) : [],
			}));
			// The docs of the place: told to the agent so it can file what it makes. A turn there also notes where its blocks are
			// filed, to say afterwards what it filed.
			const docsHome = home;
			if (docsHome && !row.blockId) {
				const workspaceRules = await rooms.read(docIds.workspace(ws.id), runnerId, (home) => readSettings(home).filingRules ?? "").catch(() => "");
				const docsAt = await docsLayout(docsHome.sheetId);
				const read = await rooms.read(docsHome.docId, runnerId, (doc) => ({ library: docsLibrary(doc, docsHome.prefix, workspaceRules, docsAt), folders: keepsDocs(doc) ? filedFolders(doc) : null })).catch(() => null);
				if (read?.library) library = { ...read.library, chat: row.id };
				if (read?.folders) turn.filing = { docId: docsHome.docId, runnerId, before: read.folders, chatDocId: row.docId ?? item.contextDocs?.[0]?.docId ?? null };
			}
			const investigation: PromptInvestigation | undefined = investigates && place?.sheetId ? await this.investigations.promptFor(row, place, docId, runnerId) : undefined;

			// A block's own chat: the agent is told which block and tab it works for, and what that kind of block asks of it.
			const stat = row.blockId ? await this.deps.monitors.insights.promptFor(ws.id, row.sheetId, row.blockId) : null;
			const block: PromptInput["block"] = row.blockId ? { id: row.blockId, type: ownBlock?.type ?? (stat ? "stat" : "block"), title: (ownBlock ? blockTitle(ownBlock) : "") || row.blockTitle || "", sheetId: row.sheetId, ...(stat ? { stat } : {}), ...(ownBlock?.type === "prototype" ? { prototype: { dir: ownBlock.dir, round: ownBlock.round, phone: !!ownBlock.request?.phone } } : {}) } : undefined;
			// The prompt's guide section still names the five steps of the old page: the ten are mapped onto them until it is rewritten (pinning is no step any more).
			const guide = !ctr && !row.blockId && item.place === "quick-start" ? (await readQuickStart(this.deps, ws)).steps : undefined;
			const quickStart = guide;
			// Git lines (a push, a merged pull request) and memory kills are told to the agent too; other system lines are not.
			const earlier = await this.historyOf(row, HISTORY_MESSAGES);
			const names = await this.names(earlier.map((m) => m.userId));
			// Projects made from this chat's spec cards: told after the card's message and kept as a list beside the history, which is cut.
			const madeProjects = ctr ? [] : await this.projectsFromCards(row);
			// A sub-project, or a project with sub-projects: its agent is told its family, and how to reach it.
			const family = ctr ? await this.familyForPrompt(ctr) : undefined;
			const projectLine = new Map<string, string>();
			for (const m of madeProjects) {
				const line = `Yard: project “${m.title}” was created from the card “${m.card}” — id ${m.id}, slug ${m.slug}; send follow-ups with \`yard chat message project:${m.slug}\`.`;
				projectLine.set(m.messageId, [projectLine.get(m.messageId), line].filter(Boolean).join("\n"));
			}
			const history = earlier.filter((m) => m.text.trim()).map((m) => {
				const text = m.text.length > HISTORY_CHARS ? `${m.text.slice(0, HISTORY_CHARS)}…` : m.text;
				const added = projectLine.get(m.id);
				return { who: m.role === "agent" ? "Agent" : m.role === "system" ? "Yard" : (names.get(m.userId ?? "") ?? "Someone"), text: added ? `${text}\n\n${added}` : text };
			});

			// What the box can do, and what the sender may change about it: the agent points to a setting or suggests an environment fix.
			const [limit] = await db.select().from(runner).where(eq(runner.id, ws.runnerId));
			const caps = limit ? (links.capabilities(limit.id) ?? limit.capabilities) : null;
			const gpuOnRunner = (caps?.gpu.length ?? 0) > 0;
			const access = await workspaceAccess(db, sender.id, ws.id);
			// Without Sysbox here, the runners the workspace could move to that have it (online, as the Runner tab lists them).
			const dockerElsewhere = caps?.driver === "docker" && !caps.sandboxedDocker && !ws.useDocker ? await this.runnersWith(ws, sender.id, (caps) => !!caps.sandboxedDocker) : [];
			// Likewise for an Android emulator: where it could run when this runner's machine has no KVM.
			const kvmOnRunner = caps && caps.kvm !== undefined ? !!caps.kvm : undefined;
			const kvmElsewhere = caps?.driver === "docker" && kvmOnRunner === false && !ws.useKvm ? await this.runnersWith(ws, sender.id, (c) => !!c.kvm) : [];
			// The box's size, as the runner makes it: a limit that is not set is the machine's.
			const size = effectiveLimits(limitsOf(ws), ctr ? containerLimitsOf(ctr) : null);
			const environment: PromptEnvironment = {
				runnerKind: runnerKind(limit),
				driver: caps?.driver ?? "docker",
				os: caps?.os,
				gpu: ws.useGpu && gpuOnRunner,
				gpuOnRunner,
				canManageWorkspace: access?.role === "owner",
				cpus: size.cpus ?? caps?.cpus ?? null,
				memoryMb: size.memoryMb ?? (caps ? Math.floor(caps.memBytes / 1024 ** 2) : null),
				shmMb: caps?.driver === "process" ? null : size.shmMb,
				project: !!ctr,
				agentFeedback: await this.agentFeedbackOf(ws.orgId),
				docker: ws.useDocker && !!caps?.sandboxedDocker,
				dockerOnRunner: !!caps?.sandboxedDocker,
				dockerElsewhere,
				kvm: ws.useKvm && !!kvmOnRunner,
				kvmOnRunner,
				kvmElsewhere,
				hosting: !!limit?.hostingEnabled,
				need: ctr?.needs ? { label: needLabel(ctr.needs), metHere: !!caps && runnerMeets(caps, ctr.needs).ok, chosen: ctr.remoteRunnerId ? ((await db.select({ name: runner.name }).from(runner).where(eq(runner.id, ctr.remoteRunnerId)))[0]?.name ?? null) : null } : null,
				runsOn: !ctr?.needs && ctr?.remoteRunnerId ? ((await db.select({ name: runner.name }).from(runner).where(eq(runner.id, ctr.remoteRunnerId)))[0]?.name ?? null) : null,
			};

			// Another agent or account worked here since this one last did: it is told what it has not seen.
			const handoff = await this.handoffFor(row, turn.agent);
			// Layout v2: a migrated project's folder is its item bundle, its checkouts in `.yard/worktrees/<KEY-n>--<repo>`.
			const [bundle] = ctr ? await db.select({ path: itemRow.bundlePath }).from(itemRow).where(eq(itemRow.containerId, ctr.id)) : [];
			const layout = bundle?.path?.endsWith(".item") ? { dir: bundle.path, worktreePrefix: `.yard/worktrees/${bundle.path.slice(bundle.path.lastIndexOf("/") + 1, -".item".length)}--` } : {};
			const prompt = buildPrompt({
				mode: investigation ? "investigate" : item.mode,
				...(investigation ? { investigation } : {}),
				workspaceName: ws.name,
				container: ctr ? { slug: ctr.slug, title: ctr.title, status: ctr.status, instructions: ctr.instructions, spec, autoPush: ws.autoPush, autoOpenPr: ws.autoPush && ws.autoOpenPr, unmanaged: ctr.unmanagedWorktrees ?? [], ...layout } : undefined,
				repos,
				// An investigation that answers in a doc has no tab to send from: its record is no canvas.
				sheet: place?.sheetId && !investigation?.doc ? { name: place.name, dir: place.prefix } : undefined,
				...(scoped && !row.blockId && !investigates ? { scope: { kind: "doc" as const, ...((t) => (t ? { title: t } : {}))(library?.docs.find((d) => d.id === row.docId)?.title) } } : {}),
				...(!ctr && !row.blockId && !investigates ? { where: await this.whereOf(sender.id, ws.id, item.location ?? null, place, home, library, scoped) } : {}),
				block,
				quickStart,
				...(item.draftMonitors && !row.blockId ? { draftMonitors: { ...item.draftMonitors, inProject: !!ctr, existing: await existingMonitorLines(this.deps, ws.id) } } : {}),
				context,
				...(chosen ? { unselected } : {}),
				// A project's attached files are told with every turn, like its linked blocks: one attached while the agent worked reaches it at its next step.
				attachments: ctr ? [...new Set([...(await attachmentPaths(db, ctr.id)), ...item.attachments])] : item.attachments,
				// A live terminal session has the conversation already.
				history: session ? [] : history,
				...(madeProjects.length ? { madeProjects: madeProjects.map(({ id, slug, title, status }) => ({ id, slug, title, status })) } : {}),
				...(family ? { family } : {}),
				sender: item.resumesTurnId ? "Yard" : item.fromChat?.agentName ? `${item.fromChat.agentName}, another agent of this workspace,` : sender.name,
				// The composer's prototype mode is told with the message, not shown in the chat.
				message: item.resumesTurnId ? item.text || RESUME_MESSAGE : prototypePrefsText(item.prototypePrefs) ? `${item.text}\n\n${prototypePrefsText(item.prototypePrefs)}` : item.text,
				...(fromProject && !item.resumesTurnId ? { fromProject: { slug: fromProject.slug, title: fromProject.title } } : {}),
				...(item.fromChat && !item.fromChat.agentId && !item.resumesTurnId ? { fromChat: { title: item.fromChat.title, scope: item.fromChat.scope } } : {}),
				...(handoff ? { handoff: handoff.text } : {}),
				environment,
				// How far it verifies its work: the project's own depth, else the workspace's.
				verification: { depth: ctr?.verificationDepth ?? ws.verificationDepth, from: ctr?.verificationDepth ? "project" : "workspace" },
				background: runningBackground(row.background).map((p) => ({ command: p.command, startedAt: p.startedAt })),
				usage: await this.usageLeft(usageKey(sender.id, turn.agent), sender.id),
				...(ctr ? { testRuns: await this.deps.testRuns.forContainer(ws.id, ctr.id) } : {}),
				...(ctr && item.added && (addedBlocks.length || item.added.repos.length) ? { added: { blocks: addedBlocks, repos: item.added.repos } } : {}),
				...(item.contextLinks?.length ? { links: await this.linksOf(ws.id, item.contextLinks) } : {}),
				crew: await this.crewPrompt(ws.id, ctr?.id ?? null, turn.agent),
				actionTools: await this.actionToolsPrompt(ws.id, ctr?.id ?? null, row.id),
				mods: await this.modsPrompt({ orgId: ws.orgId, workspaceId: ws.id, userId: sender.id, projectId: ctr?.id ?? null }),
				modSuggest: await this.modSuggestPrompt(sender.id),
				...((notes) => (notes ? { automation: notes } : {}))(await automationNotes(this.deps.db, row.id)),
				featuresOff: await featuresOff(this.deps.db, { orgId: ws.orgId, workspaceId: ws.id, userId: sender.id, projectId: ctr?.id ?? null }).catch(() => []),
				// What the project's agent stops and asks about: the workspace's "Ask before".
				...(ctr ? { askBefore: joinAsks(ws.askBefore) } : {}),
			});
			// The work it picks up is done with: ended and stopped entries go; anything still running stays followed.
			if (item.resumesTurnId && item.text) await this.setBackground(row, runningBackground(row.background));

			// What the session's agent said since its last prompt (an answer that was interrupted) is its message, before this one.
			if (session) {
				const live = session;
				live.events = (live.events ?? Promise.resolve()).then(() => this.postTerminalReply(live)).catch((err) => console.error(JSON.stringify({ tag: "chat_terminal_event_failed", chatId: row.id, error: String(err) })));
				await live.events;
			}
			await postUser(context.refs);
			await this.noteFallthrough(row, turn.agent).catch(() => {});
			if (handoff) await this.post(row, { role: "system", text: `${handoff.to} takes over here. It was told the ${handoff.messages} message${handoff.messages === 1 ? "" : "s"} it had not seen.`, meta: { handoff: { to: handoff.to, messages: handoff.messages } } }).catch(() => {});
			// The model asked for is not one this account's CLI offers: its default runs instead, and the chat says so.
			if (turn.agent.droppedModel) await this.post(row, { role: "system", text: `${turn.agent.droppedModel} is not offered to this ${AGENT_CATALOG.find((a) => a.provider === turn.agent?.provider)?.name ?? "agent"} account, so this turn runs on its default model. Pick another model to change it.` }).catch(() => {});
			if (viaTerminal) return this.typePrompt(session ?? (await this.startSession(row, sender, turn.agent, ws, ctr, TURN_TERMINAL_SIZE, true)), prompt);

			this.live.set(row.id, turn);
			await this.setStatus(row, "running");
			// The run index (W40): one agent run row per turn.
			void reportTurnRun(this.deps, turn, "running");

			const author = await githubUsers.author(sender);
			// Another turn of the same account that just started may be refreshing its tokens: this one starts from those.
			turn.agent = await agents.beginTurn(turn.turnId, sender.id, turn.agent);
			// The limit saved for the runner goes with every turn: a runner that restarted, or was offline when it changed, has it again.
			// `git fetch` in the turn: read-only on the mounted repositories, never the sender's own token (a turn can be
			// steered by what it reads; pushing goes through Yard). In the process's environment only.
			const github = await this.deps.repos.turnGithub(ws.orgId, ws.id).catch(() => undefined);
			const remote = row.remoteSession && ctr ? await this.remoteSessionTarget(row, ws, ctr) : null;
			if (remote) {
				// On another computer of the org: its own folder there, nothing of this workspace's box. Same stream, same events.
				const params: AgentTurnParams = { workspaceId: ws.id, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, ...(await agents.turnSecrets(turn.agent, sender.id, ws.orgId, remote.runnerId)), author, mode: item.mode, session: remote.session, ...(turn.agent.discoverModels ? { discoverModels: true } : {}), ...cliSessionParams(row, turn.agent, null) };
				Object.assign(turn, { runnerId: remote.runnerId, params });
				const stream = await links.openStream(remote.runnerId, "agent.turn", params, { timeoutMs: 60_000 });
				turn.stream = stream;
				this.wire(turn, stream);
				if (turn.cancelled) stream.write({ type: "cancel" });
				return;
			}
			const params: AgentTurnParams = { github, workspaceId: ws.id, container: ctr?.slug, turnId: turn.turnId, provider: turn.agent.provider, model: turn.agent.model ?? undefined, effort: turn.agent.effort ?? undefined, prompt, ...(await agents.turnSecrets(turn.agent, sender.id, ws.orgId, ws.runnerId ?? "")), author, member: sender.id, requestedBy: await requestedBy(this.deps.db, sender.id), boxSession: this.deps.boxSessions.issue({ userId: turn.userId, workspaceId: ws.id, container: ctr?.slug ?? null, kind: "turn", ref: turn.turnId, ttlMs: BOX_SESSION_TTL.turn }), concurrency: limit?.agentConcurrency ?? undefined, loadPolicy: limit ? loadPolicyOf(limit) : undefined, mode: item.mode, supersedes: item.resumesTurnId ?? undefined, keepBackground: await this.keepBackground(row), ...(turn.agent.discoverModels ? { discoverModels: true } : {}), ...cliSessionParams(row, turn.agent, (turn.phase = ctr?.progress?.currentPhase ?? null)) };
			Object.assign(turn, { runnerId: ws.runnerId, params });
			const stream = await links.openStream(ws.runnerId, "agent.turn", params, { timeoutMs: 60_000 });
			turn.stream = stream;
			this.wire(turn, stream);
			if (turn.cancelled) stream.write({ type: "cancel" });
		} catch (err) {
			await postUser();
			// The live terminal session goes on: only this message failed.
			if (session && this.live.get(row.id) === session) {
				if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "terminal_turn_failed", chatId: row.id, error: String(err) }));
				await this.post(row, { role: "system", text: `The message could not go to the agent: ${err instanceof Error ? err.message : String(err)}`, meta: { mode: item.mode } }).catch(() => {});
				return;
			}
			const code = (err as { code?: string }).code;
			turn.error = { message: err instanceof Error ? err.message : "The agent could not be started.", auth: code === "agent_not_connected" };
			// The code says what to fix: a runner without vault access (or too old to open it) is approved or updated on the Runners page.
			if (err instanceof RequestError && code) {
				turn.error.code = code;
				if ((code === "vault_missing" || code === "runner_outdated") && ws.runnerId) turn.error.runnerId = ws.runnerId;
			}
			// The runner went away before the turn got going ("The runner disconnected."): carried on as a cut-off turn is.
			// A spec draft is not: its project starts the draft again itself (as after a restart, see `recover`).
			if (code === "runner_offline" && item.mode !== "spec-draft") turn.interrupted = true;
			if (!(err instanceof RequestError)) console.error(JSON.stringify({ tag: "turn_start_failed", chatId: row.id, error: String(err) }));
			this.live.set(row.id, turn);
			await this.finish(turn, 1);
		}
	}

	/**
	 * Where a remote session's turn goes (plan 20): its computer, online and new enough, and what its folder starts
	 * from. The first turn packs the project's worktrees; later ones find the folder made and send none.
	 */
	protected async remoteSessionTarget(row: ChatRow, ws: typeof workspace.$inferSelect, ctr: typeof container.$inferSelect): Promise<{ runnerId: string; version: string; session: RemoteSessionParams }> {
		const { links } = this.deps;
		const remote = row.remoteSession!;
		if (!links.isOnline(remote.runnerId)) throw new RequestError(409, "runner_offline", `${remote.runnerName}, the computer this session works on, is offline. Send the message again once it is back.`);
		const version = links.version(remote.runnerId) ?? "0.0.0";
		if (compareVersions(version, REMOTE_SESSION_RUNNER_VERSION) < 0) throw new RequestError(409, "runner_outdated", `${remote.runnerName} runs Yard ${version}; remote sessions need ${REMOTE_SESSION_RUNNER_VERSION} or later. Update it (yard update).`);
		if (remote.permission && remote.permission.state !== "allowed") throw new RequestError(409, "session_not_allowed", `${remote.runnerName}'s owner has not allowed this session${remote.permission.why ? `: ${remote.permission.why}` : ""}.`);
		// What the permission prompt showed, packed then; a session from before the prompt packs now.
		const sources = remote.folder ? [] : remote.packed ? await this.deps.remoteRuns.signedSources(ws, row.id, remote.packed) : await this.deps.remoteRuns.packSources(ws, ctr, row.id);
		return { runnerId: remote.runnerId, version, session: { id: row.id, sources, ...(remote.gpu ? { gpu: true } : {}), ...(remote.kvm ? { kvm: true } : {}) } };
	}

	/** What `agent` has not seen of this chat, when someone else worked here since it last did. */
	protected async handoffFor(row: ChatRow, agent: ResolvedAgent): Promise<{ text: string; to: string; messages: number } | null> {
		const { db } = this.deps;
		const sessions = (await this.byId(row.id))?.cliSessions ?? {};
		const key = agentKey(agent);
		const seen = sessions[key]?.seq ?? 0;
		if (!Object.entries(sessions).some(([other, s]) => other !== key && s.seq > seen)) return null;
		const rows = await db.select().from(chatMessage).where(and(eq(chatMessage.chatId, row.id), gt(chatMessage.seq, seen), inArray(chatMessage.role, ["user", "agent"]))).orderBy(asc(chatMessage.seq));
		if (!rows.length) return null;
		const names = await this.names(rows.map((m) => m.userId));
		const text = handoffText(rows.map((m) => ({ who: m.role === "agent" ? "Agent" : m.meta?.fromChat?.agentName ?? (names.get(m.userId ?? "") ?? "Someone"), text: m.text, activity: m.meta?.activity ?? [] })));
		const to = agent.agentName ?? AGENT_CATALOG.find((a) => a.provider === agent.provider)?.name ?? agent.provider;
		return text ? { text, to, messages: rows.length } : null;
	}

	/** What the prompt says of who is running and of the workspace's rules. */
	/** The "This could be a mod" topics the sender said Never or Not now (still running) to, for its prompt. */
	protected async modSuggestPrompt(userId: string): Promise<PromptModSuggest | undefined> {
		try {
			const [stored] = await this.deps.db.select({ prefs: userPreference.prefs }).from(userPreference).where(eq(userPreference.userId, userId));
			const prefs = stored?.prefs.modSuggest;
			if (!prefs) return undefined;
			const now = Date.now();
			const later = Object.entries(prefs.later ?? {}).flatMap(([topic, until]) => (Date.parse(until) > now ? [topic] : []));
			return { never: prefs.never ?? [], later };
		} catch {
			return undefined;
		}
	}

	/** The mods on where this turn runs (for the person who sent it), for its prompt: their rules and tools. */
	protected async modsPrompt(place: ModPlace): Promise<PromptMods | undefined> {
		try {
			// A project's own `.yard/mods` (read from its computer, cached a minute) count for its chat too.
			if (place.projectId) await loadProjectMods(this.deps, place);
			const on = await activeMods(this.deps.db, place);
			if (!on.length) return undefined;
			return {
				mods: on.map((m) => ({ id: m.id, name: m.checked.manifest!.name, rules: m.checked.rules })),
				tools: on.flatMap((m) =>
					Object.entries(m.checked.manifest!.actions)
						.filter(([, a]) => a.tool)
						.map(([name, a]) => ({ name, description: a.description ?? a.label ?? "", write: a.write, params: Object.entries(a.params).map(([p, d]) => ({ name: p, type: d.type, required: d.required, ...(d.options ? { options: d.options } : {}) })) })),
				),
			};
		} catch {
			return undefined;
		}
	}

	/** The workspace's actions this turn's agent may call, for its prompt; none when it has none and may make none. */
	protected async actionToolsPrompt(workspaceId: string, containerId: string | null, chatId: string): Promise<PromptActionTools | undefined> {
		try {
			const tools = await this.deps.actions.toolsFor(workspaceId, { containerId, chatId });
			const mayEdit = (await this.deps.actions.settings(workspaceId)).agentsMayEdit;
			if (!tools.length && (containerId || !mayEdit)) return undefined;
			return { tools, workspaceBox: !containerId, mayEdit };
		} catch {
			return undefined;
		}
	}

	protected async crewPrompt(workspaceId: string, containerId: string | null, agent: ResolvedAgent): Promise<PromptCrew | undefined> {
		const { crew } = this.deps;
		const [agents, rules] = await Promise.all([crew.agents(workspaceId), crew.rules(workspaceId, containerId)]);
		const enabled = agents.filter((a) => a.enabled);
		// One agent and no rules: nobody to hand work to, and nothing to say.
		if (!rules.length && enabled.length < 2) return undefined;
		const nameOf = (id: string) => enabled.find((a) => a.id === id)?.name;
		const own = agents.find((a) => a.id === agent.agentId);
		const rule = rules.find((r) => r.id === agent.ruleId);
		return {
			...(own ? { agent: { name: own.name, instructions: own.instructions } } : {}),
			...(rule ? { rule: { name: rule.name, instructions: rule.instructions } } : {}),
			rules: rules.map((r) => ({ name: r.name, mode: r.mode, isDefault: r.isDefault, agents: r.agentIds.flatMap((id) => nameOf(id) ?? []) })),
			agents: enabled.map((a) => ({ name: agentSlug(a.name), cli: a.provider, lead: a.lead, tags: a.tags, firstFor: a.firstFor, computer: a.computer, self: a.id === agent.agentId })),
		};
	}


	/** The online runners other than the workspace's own it could move to that offer something, by name, as the Runner tab lists them. */
	protected async runnersWith(ws: { orgId: string; runnerId: string | null }, userId: string, has: (caps: RunnerCapabilities) => boolean): Promise<string[]> {
		const { db, links } = this.deps;
		const rows = await db
			.select({ id: runner.id, name: runner.name, scope: runner.scope, tier: runner.tier })
			.from(runner)
			.where(and(or(eq(runner.orgId, ws.orgId), eq(runner.scope, "official"), and(eq(runner.scope, "personal"), eq(runner.ownerId, userId))), eq(runner.acceptsWorkspaces, true), eq(runner.hostingEdge, false), ws.runnerId ? ne(runner.id, ws.runnerId) : undefined));
		return rows.filter((row) => {
			const caps = links.capabilities(row.id);
			return !!caps && has(caps);
		}).map((row) => row.name);
	}

	/** Whether the organization lets its agents send environment feedback themselves (`yard feedback`). */
	protected async agentFeedbackOf(orgId: string): Promise<boolean> {
		const [row] = await this.deps.db.select({ on: org.agentFeedback }).from(org).where(eq(org.id, orgId));
		return !!row?.on;
	}
}
