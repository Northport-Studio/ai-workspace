/** The panel under the work: the terminals of the project on screen or of the workspace, and the worktrees. What `TerminalPanel` draws. */
import { untrack } from "svelte";
import { criteriaSentence } from "@yard/shared/ui";
import { openCriteria } from "#lib/state/containers.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { ChatController } from "#lib/chat/chat.svelte.ts";
import { TerminalList, agentTerminalRequest, type TerminalTab } from "./list.svelte.ts";
import { terminalSetup } from "./terminal-setup.ts";

export interface TerminalPanelProps {
	session: WorkspaceSession;
	panel: "terminal" | "git";
	/** The project whose terminals these are; none is the workspace's. */
	project: string | null;
	/** A phone: a sheet over the page instead of a panel under it. */
	phone: boolean;
	/** The panel was opened just now, not put back with the page: its terminal takes the keyboard. */
	asked: boolean;
	height: number;
	minHeight: number;
	onclose: () => void;
	onresize: (height: number) => void;
	onresizeend: () => void;
	onresizereset: () => void;
}

/** Call while the component starts: the effects run for as long as it is there. */
export function terminalPanel(props: () => TerminalPanelProps) {
	const session = $derived(props().session);
	const panel = $derived(props().panel);
	const projectSlug = $derived(props().project);

	const workspace = $derived(session.workspace!);
	const workspaceId = $derived(workspace.id);
	const project = $derived(projectSlug ? (session.containerState?.bySlug(projectSlug) ?? null) : null);
	const place = $derived(projectSlug);
	/** The project is still set up, or its setup failed: no terminal yet, and the panel says which. */
	const setup = $derived(terminalSetup(project));
	const settingUp = $derived(!!setup);
	const list = $derived(new TerminalList(workspaceId, place));
	const current = $derived(list.current);

	/** The chats here whose agent runs in a terminal session: when one starts or ends, its tab comes or goes, for everyone. */
	const agentChats = $derived(
		session.chatTabs.chats
			.filter((chat) => chat.status === "terminal")
			.map((chat) => chat.id)
			.join(),
	);

	$effect(() => {
		void agentChats;
		if (panel === "terminal" && session.runnerOnline && !settingUp) void list.load();
	});

	// "Show terminal" in a chat: the panel opens on that agent's tab.
	$effect(() => {
		const wanted = agentTerminalRequest.current;
		if (panel !== "terminal" || !wanted || wanted.workspaceId !== workspaceId) return;
		const current = list;
		untrack(() => {
			agentTerminalRequest.current = null;
			current.showAgent(wanted.terminalId, wanted.chatId, wanted.container);
			void current.load();
		});
	});

	/** Delete on a terminal's tab closes it, as its × does: a shell while there is more than one, an agent's always (it only detaches). */
	function closeKey(event: KeyboardEvent, tab: TerminalTab) {
		if ((event.key !== "Delete" && event.key !== "Backspace") || !list.closable(tab)) return;
		event.preventDefault();
		void list.close(tab.key);
	}

	/** The chat of an agent's terminal, for its state and for "End session". */
	function chatOf(tab: TerminalTab) {
		if (!tab.agent) return null;
		const containerId = tab.container ? (session.containerState?.bySlug(tab.container)?.id ?? null) : null;
		return session.chats.peek(tab.agent.chatId) ?? session.chats.controller(tab.agent.chatId, containerId);
	}

	/** The agent answers in its terminal right now: the tab's running indicator. */
	function agentWorking(tab: TerminalTab): boolean {
		const live = tab.agent ? session.chats.peek(tab.agent.chatId)?.live : null;
		return !!live && (!!live.text || live.activity.some((step) => !step.done));
	}

	/** An agent's tab's menu: where it hangs from, and which tab. */
	let agentMenu = $state.raw<{ anchor: HTMLElement; tab: TerminalTab; chat: ChatController | null } | null>(null);

	function openAgentMenu(anchor: HTMLElement, tab: TerminalTab) {
		if (agentMenu?.tab.key === tab.key) return void (agentMenu = null);
		const chat = chatOf(tab);
		if (chat && !chat.loaded && !chat.loading) void chat.load();
		agentMenu = { anchor, tab, chat };
	}

	async function endSession(chat: ChatController | null) {
		agentMenu = null;
		if (chat && (await chat.endTerminal())) session.toast("Ending the agent's terminal session…");
	}

	async function addTerminal() {
		const error = await list.add();
		if (error) session.toast(error, "error");
	}

	// One row per worktree a container works in.
	const worktrees = $derived(session.containers.flatMap((container) => container.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved).map((repo) => ({ container, repo }))));

	type Worktree = (typeof worktrees)[number];
	/** A finished container's pushed branch without a pull request can get one from here. */
	const needsPr = ({ container, repo }: Worktree) => container.status === "done" && repo.pushed && repo.commits > 0 && repo.pr?.state !== "open" && repo.pr?.state !== "merged";

	/** The worktree whose "Open PR" waits for a confirmation: its project has spec criteria open, so the pull requests would be drafts. */
	let confirming = $state<Worktree | null>(null);

	async function openPr(worktree: Worktree, confirmed = false) {
		const containers = session.containerState;
		if (!containers) return;
		const { container } = worktree;
		if (!confirmed && openCriteria(container) > 0) {
			confirming = worktree;
			return;
		}
		if (await containers.openPrs(container.id, confirmed ? { allowOpenCriteria: true } : {})) session.toast(confirmed ? "Draft pull requests opened" : "Pull requests opened");
		else session.toast(containers.error ?? "The pull request could not be opened.", "error");
	}

	

	return {
		get session() { return session; },
		get workspace() { return workspace; },
		get workspaceId() { return workspaceId; },
		get place() { return place; },
		get settingUp() { return settingUp; },
		get setup() { return setup; },
		/** Retry a failed setup (whoever may edit the project). */
		get canRetrySetup() { return setup?.state === "failed" && !!project && session.canEdit; },
		retrySetup: () => (project ? void session.containerState?.retry(project.id) : undefined),
		get list() { return list; },
		get current() { return current; },
		get worktrees() { return worktrees; },
		get agentMenu() { return agentMenu; },
		set agentMenu(value) { agentMenu = value; },
		get confirming() { return confirming; },
		set confirming(value) { confirming = value; },
		get sentence() { return confirming ? criteriaSentence(confirming.container.criteria, confirming.container.criteria.open) : ""; },
		closeKey, agentWorking, openAgentMenu, endSession, addTerminal, needsPr, openPr,
	};
}
export type { TerminalTab };
