import { RequestError } from "@yard/shared";
import { type BackgroundProcess, type ChatBackgroundProcess, waitsOn } from "@yard/shared/contract";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { chat, chatQueue, container, type StoredBackground, workspace } from "../../../db/schema/index.ts";
import { ChatEngineUsage } from "./usage.ts";
import { type ChatRow, shownBackground, runningBackground, isCliShell, backgroundEndedText, type LiveTurn } from "./helpers.ts";

/** Background work: what turns leave running in a box, followed until it ends. */
export abstract class ChatEngineBackground extends ChatEngineUsage {
	/**
	 * Chats still following background work have their runner watch it again (it restarted, or the API did and missed
	 * its reports). A runner too old to know the work is taken as having nothing left: the agent resumes.
	 */
	protected async watchBackground(workspaceIds: string[]): Promise<void> {
		const { db, links } = this.deps;
		const rows = await db
			.select({ chat, slug: container.slug, runnerId: workspace.runnerId })
			.from(chat)
			.innerJoin(workspace, eq(workspace.id, chat.workspaceId))
			.leftJoin(container, eq(container.id, chat.containerId))
			.where(and(inArray(chat.workspaceId, workspaceIds), isNull(chat.closedAt), sql`jsonb_array_length(${chat.background}) > 0`));
		for (const { chat: fetched, slug, runnerId } of rows) {
			if (this.live.has(fetched.id)) continue;
			// No live turn: its CLI's shells went with it and nobody is left to end them.
			const row = await this.dropShells(fetched, isCliShell);
			const turnIds = [...new Set(runningBackground(row.background).filter((p) => !isCliShell(p)).map((p) => p.turnId))];
			if (!turnIds.length || !runnerId) {
				await this.onBackgroundReport(row, null, []);
				continue;
			}
			try {
				await links.call(runnerId, "agent.background.watch", { workspaceId: row.workspaceId, ...(slug ? { container: slug } : {}), turnIds }, { timeoutMs: 15_000 });
			} catch (err) {
				console.warn(JSON.stringify({ tag: "background_watch_unavailable", chatId: row.id, error: String(err) }));
				for (const turnId of turnIds) await this.onBackgroundReport(row, turnId, []);
			}
		}
	}

	// ---- background work ---------------------------------------------------------------

	/** Background updates of one chat, one after another: two reports at once must not both resume the agent. */
	protected readonly backgroundChains = new Map<string, Promise<unknown>>();

	protected serial<T>(chatId: string, fn: () => Promise<T>): Promise<T> {
		const next = (this.backgroundChains.get(chatId) ?? Promise.resolve()).then(fn, fn);
		const kept = next.catch(() => {});
		this.backgroundChains.set(chatId, kept);
		void kept.then(() => {
			if (this.backgroundChains.get(chatId) === kept) this.backgroundChains.delete(chatId);
		});
		return next;
	}

	/**
	 * Stores the chat's background work and tells everyone watching. With `resume`, work that has now all ended (and
	 * was not collected yet) queues the turn that collects it: the agent resumes in this chat with nobody writing.
	 * Servers (`waitsOn`) are not waited for: one still serving does not hold the resume back, one that ended leaves
	 * the list with nothing to pick up, and a chat left with only servers no longer reads as in the background.
	 */
	protected async setBackground(row: ChatRow, all: StoredBackground[], resume = false): Promise<void> {
		const { db } = this.deps;
		const list = resume ? all.filter((p) => p.state === "running" || !p.ports?.length) : all;
		await db.update(chat).set({ background: list }).where(eq(chat.id, row.id));
		this.publish(row, "chat.background", { chatId: row.id, containerId: row.containerId, background: list.map(shownBackground) });
		for (const hook of this.backgroundChanged) await hook(row).catch((err) => console.error(JSON.stringify({ tag: "chat_background_hook_failed", error: String(err) })));
		if (!resume) return;
		const left = list.filter((p) => !isCliShell(p));
		if (left.some(waitsOn) || row.closedAt) return;
		const ended = left.filter((p) => p.state !== "running");
		if (!ended.length) {
			if (this.live.has(row.id)) return;
			const fresh = await this.byId(row.id);
			if (fresh?.status === "background") await this.setStatus(fresh, "idle");
			return;
		}
		const [queued] = await db.select({ id: chatQueue.id }).from(chatQueue).where(and(eq(chatQueue.chatId, row.id), isNotNull(chatQueue.resumesTurnId), sql`${chatQueue.text} <> ''`)).limit(1);
		if (queued) return;
		// The latest turn's kind, and its person: the work it left is theirs to pick up.
		const last = ended.reduce((a, b) => (Date.parse(b.startedAt) > Date.parse(a.startedAt) ? b : a));
		const userId = last.userId || row.userId;
		if (!userId) return;
		// Not counted against `MAX_AUTO_RESUMES`: nothing was cut off.
		await db.insert(chatQueue).values({ chatId: row.id, userId, text: backgroundEndedText(ended.map(shownBackground)), mode: last.mode, resumesTurnId: last.turnId });
		this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		void this.drain(row.id);
	}

	/** The turns whose background work a new turn in this chat must leave running: this chat's, and the other chats' of its project. */
	protected async keepBackground(row: ChatRow): Promise<string[]> {
		const rows = await this.deps.db
			.select({ background: chat.background })
			.from(chat)
			.where(and(eq(chat.workspaceId, row.workspaceId), row.containerId ? eq(chat.containerId, row.containerId) : eq(chat.id, row.id), isNull(chat.closedAt)));
		return [...new Set(rows.flatMap((r) => runningBackground(r.background).map((p) => p.turnId)))];
	}

	/**
	 * A turn ended: the CLI's own shells end with it, and what it left running in the box is followed from now on. Only
	 * a project's turn that ended well is followed; anything else left behind is stopped when the next session starts.
	 * Returns what still runs in the chat.
	 */
	protected afterTurn(turn: LiveTurn, ok: boolean): Promise<ChatBackgroundProcess[]> {
		return this.serial(turn.chat.id, async () => {
			const row = (await this.byId(turn.chat.id)) ?? turn.chat;
			const list = row.background.filter((p) => !(isCliShell(p) && p.turnId === turn.turnId));
			const follow = ok && !!row.containerId ? turn.leftRunning : [];
			for (const p of follow) list.push({ ...p, turnId: turn.turnId, mode: turn.mode, userId: turn.userId });
			if (list.length !== row.background.length || follow.length) await this.setBackground(row, list);
			return runningBackground(list).map(shownBackground);
		});
	}

	/** The CLI's own background shells changed; with only them at work, the chat reads as in the background. */
	protected async onShells(turn: LiveTurn, processes: BackgroundProcess[], idle: boolean): Promise<void> {
		await this.serial(turn.chat.id, async () => {
			const row = (await this.byId(turn.chat.id)) ?? turn.chat;
			const others = row.background.filter((p) => !(isCliShell(p) && p.turnId === turn.turnId));
			await this.setBackground(row, [...others, ...processes.map((p) => ({ ...p, turnId: turn.turnId, mode: turn.mode, userId: turn.userId }))]);
		});
		if (turn.finished) return;
		if (idle && processes.some((p) => p.state === "running") && !turn.waitingOnShells) {
			turn.waitingOnShells = true;
			await this.setStatus(turn.chat, "background");
		}
	}

	/** The main agent is at work again after its background shells: the chat reads as running. */
	protected async backToWork(turn: LiveTurn): Promise<void> {
		turn.waitingOnShells = false;
		if (!turn.finished) await this.setStatus(turn.chat, "running");
	}

	/** The runner reports the processes a finished turn left: only for a chat of the workspace it hosts, in that box. */
	protected async onRunnerBackground(runnerId: string, p: { workspaceId: string; container: string | null; turnId: string; processes: BackgroundProcess[] }): Promise<void> {
		const { db } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, p.workspaceId));
		if (ws?.runnerId !== runnerId) return;
		const rows = await db
			.select({ chat, slug: container.slug })
			.from(chat)
			.leftJoin(container, eq(container.id, chat.containerId))
			.where(and(eq(chat.workspaceId, p.workspaceId), sql`${chat.background} @> ${JSON.stringify([{ turnId: p.turnId }])}::jsonb`));
		for (const { chat: row, slug } of rows) if ((slug ?? null) === p.container) await this.onBackgroundReport(row, p.turnId, p.processes.filter((x) => x.id.startsWith(`${p.turnId}:`)));
	}

	/**
	 * Folds a report into the chat's list. A process the report no longer has ended; one stopped stays stopped (and by
	 * whom); a new one of the turn (a child whose parent went away) is followed too. `turnId` null: every turn's.
	 */
	protected onBackgroundReport(row: ChatRow, turnId: string | null, processes: BackgroundProcess[]): Promise<void> {
		return this.serial(row.id, async () => {
			const fresh = (await this.byId(row.id)) ?? row;
			const now = new Date().toISOString();
			const list: StoredBackground[] = fresh.background.map((entry) => {
				if ((turnId !== null && entry.turnId !== turnId) || isCliShell(entry) || entry.state !== "running") return entry;
				const reported = processes.find((p) => p.id === entry.id);
				if (!reported) return { ...entry, state: "exited", endedAt: now };
				return { ...entry, state: reported.state, ...(reported.endedAt ? { endedAt: reported.endedAt } : {}), ...(reported.stoppedBy ? { stoppedBy: reported.stoppedBy } : {}), ...(reported.ports?.length ? { ports: reported.ports } : {}) };
			});
			const base = fresh.background.find((e) => e.turnId === turnId);
			if (turnId && base) for (const p of processes) if (p.state === "running" && !list.some((e) => e.id === p.id)) list.push({ ...p, turnId, mode: base.mode, userId: base.userId });
			await this.setBackground(fresh, list, true);
		});
	}

	/**
	 * Removes the CLI shells `drop` picks (never the live turn's) from the chat's list. Ended work is collected as
	 * usual; a chat left with nothing running no longer reads as in the background. Returns the chat as it is now.
	 */
	protected dropShells(row: ChatRow, drop: (p: StoredBackground) => boolean): Promise<ChatRow> {
		return this.serial(row.id, async () => {
			const fresh = (await this.byId(row.id)) ?? row;
			const live = this.live.get(row.id);
			const keep = live && !live.finished ? live.turnId : null;
			const list = fresh.background.filter((p) => !(isCliShell(p) && p.turnId !== keep && drop(p)));
			if (list.length === fresh.background.length) return fresh;
			await this.setBackground(fresh, list, true);
			if (fresh.status === "background" && !this.live.has(row.id) && !runningBackground(list).length) await this.setStatus(fresh, "idle");
			return { ...fresh, background: list };
		});
	}

	/** The box a chat's background work runs in, and its runner. */
	protected async boxOf(row: ChatRow): Promise<{ runnerId: string; workspaceId: string; container?: string } | null> {
		const { db, links } = this.deps;
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws?.runnerId || !links.isOnline(ws.runnerId)) return null;
		const [ctr] = row.containerId ? await db.select({ slug: container.slug }).from(container).where(eq(container.id, row.containerId)) : [];
		return { runnerId: ws.runnerId, workspaceId: row.workspaceId, ...(ctr ? { container: ctr.slug } : {}) };
	}

	/**
	 * Stops one background process of the chat (SIGTERM, then SIGKILL after the runner's grace period); the others go
	 * on. Once nothing is left running, the agent resumes as when the work ends by itself. False: it no longer ran.
	 */
	async stopBackground(row: ChatRow, processId: string, by: string): Promise<boolean> {
		const fresh = (await this.byId(row.id)) ?? row;
		const entry = fresh.background.find((p) => p.id === processId);
		if (!entry) throw new RequestError(404, "process_not_found", "This chat follows no such process.");
		if (entry.state !== "running") return false;
		if (isCliShell(entry)) {
			// A shell the CLI keeps: the CLI stops it, and its turn goes on.
			const turn = this.live.get(row.id);
			if (turn?.stream && !turn.finished && turn.turnId === entry.turnId) {
				turn.stream.write({ type: "stop_task", id: entry.id.slice(entry.turnId.length + 1) });
				return true;
			}
			// Its turn is gone, and the shell with it: only the entry was left (a turn still live, waiting on its link, keeps it).
			await this.dropShells(fresh, (p) => p.id === processId);
			return false;
		}
		const box = await this.boxOf(fresh);
		if (!box) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline.");
		const { runnerId, ...ref } = box;
		let gone = false;
		try {
			await this.deps.links.call(runnerId, "agent.background.stop", { ...ref, turnId: entry.turnId, pid: entry.pid, by }, { timeoutMs: 60_000 });
		} catch (err) {
			if ((err as { code?: string }).code !== "not_found") throw err;
			gone = true;
		}
		await this.serial(row.id, async () => {
			const now = (await this.byId(row.id)) ?? fresh;
			const at = new Date().toISOString();
			const list = now.background.map((p) => (p.id === processId && p.state === "running" ? { ...p, state: gone ? ("exited" as const) : ("stopped" as const), endedAt: at, ...(gone ? {} : { stoppedBy: by }) } : p));
			await this.setBackground(now, list, true);
		});
		return !gone;
	}

	/**
	 * Stops all of a chat's background work, with its project's (Stop) or as the chat goes away. Nothing is picked up
	 * after: the list is cleared and the chat no longer waits on it.
	 */
	async stopAllBackground(row: ChatRow, by: string): Promise<number> {
		const fresh = (await this.byId(row.id)) ?? row;
		const running = runningBackground(fresh.background);
		if (!fresh.background.length) return 0;
		// Forgotten first: a report the runner sends while it stops them no longer finds them, so nothing resumes.
		await this.serial(row.id, async () => {
			await this.setBackground(fresh, []);
			const dropped = await this.deps.db.delete(chatQueue).where(and(eq(chatQueue.chatId, row.id), isNotNull(chatQueue.resumesTurnId), sql`${chatQueue.text} <> ''`)).returning({ id: chatQueue.id });
			if (dropped.length) this.publish(row, "chat.queue", { chatId: row.id, queue: await this.queue(row.id) });
		});
		const box = running.some((p) => !isCliShell(p)) ? await this.boxOf(fresh) : null;
		if (box) {
			const { runnerId, ...ref } = box;
			for (const turnId of new Set(running.filter((p) => !isCliShell(p)).map((p) => p.turnId))) {
				await this.deps.links.call(runnerId, "agent.background.stop", { ...ref, turnId, by }, { timeoutMs: 60_000 }).catch((err) => console.warn(JSON.stringify({ tag: "background_stop_failed", chatId: row.id, turnId, error: String(err) })));
			}
		}
		if (fresh.status === "background" && !this.live.has(row.id)) await this.setStatus(fresh, "idle");
		return running.length;
	}

	/** Background work still running that the project's chats follow, oldest first. */
	async containerBackground(containerId: string): Promise<ChatBackgroundProcess[]> {
		return (await this.containerBackgrounds([containerId])).get(containerId) ?? [];
	}

	/** `containerBackground` of many projects in one query; a project with none is left out. */
	async containerBackgrounds(containerIds: readonly string[]): Promise<Map<string, ChatBackgroundProcess[]>> {
		const byContainer = new Map<string, ChatBackgroundProcess[]>();
		if (!containerIds.length) return byContainer;
		const rows = await this.deps.db.select({ containerId: chat.containerId, background: chat.background }).from(chat).where(and(inArray(chat.containerId, [...containerIds]), isNull(chat.closedAt)));
		for (const r of rows) {
			const shown = runningBackground(r.background).map(shownBackground);
			if (r.containerId && shown.length) byContainer.set(r.containerId, [...(byContainer.get(r.containerId) ?? []), ...shown]);
		}
		for (const list of byContainer.values()) list.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
		return byContainer;
	}

	/** As `containerBackground`, without the servers: the work the project's agent is still waiting on. */
	async containerWaitsOn(containerId: string): Promise<ChatBackgroundProcess[]> {
		return (await this.containerBackground(containerId)).filter(waitsOn);
	}
}
