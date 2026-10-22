<script lang="ts">
	import type { ChatPin } from "./chat-pin.ts";
	import { selectionRefs, workRef } from "#lib/workspace/context-ref.ts";
	import { onMount, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { openSettings, projectResourcesUrl, settingsUrl } from "#lib/settings/tabs.ts";
	import { Banner, ChatForkConfirm, ChatList, ChatOwnerNote, ChatRail, ChatRoomSwitch, ChatScopeBand, ChatTabs, ChatTerminalBanner, ConfirmDialog, Icon, IconButton, Menu, MenuItem, PlanChangeCard, Popover, Spinner, Status, type ComposerChip, type ComposerCommand } from "@yard/shared/ui";
	import { workspaceAgent } from "#lib/chat/agent-choice.svelte.ts";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import { chatCommands, COMPACT_PROMPT, compactedStart } from "#lib/chat/composer-commands.ts";
	import type { AgentProvider } from "#lib/state/agent-accounts.svelte.ts";
	import AgentConnectDialogs from "#lib/chat/AgentConnectDialogs.svelte";
	import { ChatActionsState } from "#lib/chat/chat-actions.svelte.ts";
	import ChatFeed from "#lib/chat/ChatFeed.svelte";
	import { offersTerminal, showChatTerminal } from "#lib/chat/chat-terminal.ts";
	import { projectPreviews } from "#lib/container/previews.svelte.ts";
	import { projectViewHref } from "#lib/workspace/view-tabs.ts";
	import ConnectAgentCard from "#lib/chat/ConnectAgentCard.svelte";
	import SubagentView from "#lib/chat/SubagentView.svelte";
	import CompletedAgentsView from "#lib/chat/CompletedAgentsView.svelte";
	import MessageActions from "#lib/chat/MessageActions.svelte";
	import { chatFilesOf, fileHref } from "#lib/chat/file-links.svelte.ts";
	import { FilePeek } from "#lib/chat/file-peek.svelte.ts";
	import { chatRelativePath } from "#lib/chat/file-refs.ts";
	import { githubLinksOf } from "#lib/github/links.svelte.ts";
	import { usePeekLayer } from "#lib/github/peek-layer.ts";
	import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
	import { homePath, type CodeRoot } from "#lib/code/roots.ts";
	import { withImageComment } from "#lib/chat/image-viewer.svelte.ts";
	import { fileName } from "#lib/chat/feed.ts";
	import { isWorkspacePath } from "@yard/shared/doc";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { contextDefaults } from "#lib/state/default-context.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { WorkRef } from "@yard/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import { dropIntoChat, refusedText } from "#lib/chat/drop-context.ts";
	import { attachables } from "#lib/chat/attachables.ts";
	import { DROPPED_ICONS } from "#lib/chat/chat-room.ts";
	import PlaceComposer from "#lib/chat/PlaceComposer.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import ContextPickerDialog from "./ContextPickerDialog.svelte";
	import type { ContextRef } from "./context-ref.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		session: WorkspaceSession;
		/** The bar of the head (or ⇧⌘J): the panel is put away, leaving the chat button in the bottom bar. */
		onminimise: () => void;
		/** Shown as a phone's full-screen sheet: a larger close button, and the chat tabs above the feed. */
		sheet?: boolean;
		/** Nothing on screen: the chat keeps loading and following its agent behind the chat button in the bottom bar. */
		headless?: boolean;
		/** The shortcut that minimises it, as this machine writes it. */
		shortcut?: string;
		/** The panel is expanded: wider, from under the toolbar row. */
		expanded?: boolean;
		/** Expand / Shrink. */
		ontogglefull?: () => void;
		/** Where the person is, as the context line says it after "Context: " ("this project", "what you select"). */
		place?: string;
		/** The page has this chat as part of it: its own title, and (as a column) no way to put it away. */
		pin?: ChatPin | null;
		/** A fixed column of the page: there is no minimise button. */
		fixed?: boolean;
		/** Collapsed to a rail of its chats, as the left sidebar collapses (`ChatRail`). */
		collapsed?: boolean;
		/** The collapse button in the head (a docked column); `false` opens it again. Without it there is none. */
		oncollapse?: (collapsed: boolean) => void;
		/** The keys that collapse and open it, for the tooltips. */
		collapseShortcut?: string;
	}

	let { session, onminimise, shortcut, sheet = false, headless = false, expanded = false, ontogglefull, place, pin = null, fixed = false, collapsed = false, oncollapse, collapseShortcut }: Props = $props();

	const workspace = $derived(session.workspace!);
	/** The open project whose chats are shown: null on the workspace's side of the room switch. */
	const scope = $derived(session.chatProject);
	/** Everyone's chats of the room shown (the workspace's, or the open place's), and the one shown. Each keeps its own messages and composer. */
	const tabs = $derived(session.chatTabs);
	const chat = $derived(session.chat);
	$effect(() => {
		const current = tabs;
		untrack(() => {
			if (!current.loaded) void current.load();
		});
	});
	/** A block's log ("Open its log" on a stat or a prototype): a room of its own, shown over the chats here until its back arrow. */
	const log = $derived(session.chatScope ? null : session.blockLog);
	/** On a goal's page: the goal whose agent this is, and the plan changes its turns made (shown under their message). */
	const goalOfLog = $derived(log?.kind === "goal" ? (session.goals?.byId(log.blockId) ?? null) : null);
	const goalChanges = $derived((goalOfLog?.changes ?? []).filter((c) => c.kind === "plan" && c.chatMessageId && c.diff.length));
	const tabList = $derived([
		...tabs.room.map((entry) => {
			const owner = entry.owner?.name ?? "Someone";
			const mine = entry.owner?.id === session.user.id;
			const running = entry.status === "running";
			const terminal = entry.status === "terminal";
			const attention = entry.status === "awaiting_input" ? ("waiting" as const) : entry.status === "error" ? ("error" as const) : null;
			return { id: entry.id, label: mine ? (entry.title ?? "New chat") : owner, title: entry.title, owner: mine ? session.user.name : owner, ownerId: entry.owner?.id ?? entry.id, mine, running, terminal, attention, unread: entry.id === tabs.selectedId ? 0 : tabs.unread(entry.id), when: relativeTime(entry.lastActivityAt), from: entry.forkedFrom ? (entry.forkedFrom.owner?.name ?? "someone") : null, closable: mine && !running };
		}),
	]);
	/** The tab of the chat shown; none while a block's chat is shown over the room. */
	const selectedTab = $derived(log ? null : (chat?.id ?? tabs.selectedId));
	function selectTab(id: string) {
		listing = false;
		session.closeBlockLog();
		tabs.select(id);
	}
	/** Every chat as a list in place of the feed (the list button at the end of the tabs), until one is opened. */
	let listing = $state(false);
	function newChat() {
		listing = false;
		void tabs.create();
	}

	// Several chats of one's own: a new tab, closing one, and clearing the conversation shown.
	/** There is something in the chat shown that clearing would take away. */
	const clearable = $derived(!!chat && chat.mine && chat.loaded && !chat.running && (chat.messages.length > 0 || chat.queue.length > 0));
	/** Closing or clearing a chat with a conversation in it is asked first. */
	let confirming = $state<{ kind: "close" | "clear"; id: string } | null>(null);

	function closeTab(id: string) {
		const entry = tabs.chats.find((item) => item.id === id);
		if (entry && entry.messages > 0) confirming = { kind: "close", id };
		else void tabs.close(id);
	}

	function clearChat() {
		if (!chat?.id || !clearable) return;
		confirming = { kind: "clear", id: chat.id };
	}

	let compacting = $state(false);
	const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	/** `/compact`: the agent summarizes this chat, then the conversation is cleared and the summary opens the next one. */
	async function compactChat() {
		const current = chat;
		const id = current?.id;
		if (!current || !id || !clearable || compacting) return;
		compacting = true;
		try {
			const after = current.messages.at(-1)?.seq ?? 0;
			if (!(await current.send(COMPACT_PROMPT))) return;
			session.toast("Summarizing this conversation…");
			let summary = "";
			for (let waited = 0; waited < 600_000 && !summary; waited += 500) {
				await sleep(500);
				const reply = current.messages.findLast((message) => message.role === "agent" && message.seq > after && message.text.trim());
				if (reply && !current.running && current.queue.length === 0) summary = reply.text;
			}
			if (!summary) return session.toast("The summary did not arrive, so the chat was kept.", "error");
			if (!(await tabs.clear(id))) return;
			for (let waited = 0; waited < 5_000 && (!session.chat?.id || session.chat.id === id); waited += 100) await sleep(100);
			const next = session.chat;
			if (!next || next.id === id) return session.toast("The chat was cleared, but the new one could not be opened.", "error");
			await next.send(compactedStart(summary));
		} finally {
			compacting = false;
		}
	}

	async function confirmed() {
		const ask = confirming;
		if (!ask) return;
		await (ask.kind === "clear" ? tabs.clear(ask.id) : tabs.close(ask.id));
		confirming = null;
	}
	const me = $derived(session.user.id);

	// What the conversation used, and the owner's plan limits (the API leaves those out for anyone else).
	let usageOpen = $state(false);
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	/**
	 * With nothing selected the agent reads what the account says it does then (Account settings → Agent context): the
	 * line says which. A chat narrowed to one thing (a stat, a prototype) reads that thing, whatever the account says.
	 */
	const defaults = $derived(contextDefaults(preferences.value));

	// Which agent messages go to. The sidebar is recreated with the session, so the workspace is fixed for its lifetime.
	const agent = untrack(() => workspaceAgent(session));
	let pickerAnchor = $state<HTMLElement | null>(null);

	onMount(() => void agent.load());
	// A "needs signing in again" notice turns into "Signed in again" as soon as the account is, also from another tab.
	onMount(() => agent.accounts.follow());

	/**
	 * The account the usage popover names: the one the plan limits were read for, else the one this chat's agent runs
	 * with here (pinned to the workspace, or the one in use).
	 */
	const usageAccount = $derived.by(() => {
		const accounts = agent.accounts.accounts;
		const id = chat?.usage?.limits?.accountId;
		const found = (id ? accounts.find((a) => a.id === id) : null) ?? (agent.provider ? agent.accounts.activeFor(agent.provider, session.workspace!.id) : null);
		return found ? { label: found.label, email: found.email } : null;
	});

	/** The account a refused turn ran with is signed in again; unknown, the agent's account in use here is. */
	function signedIn(provider: string | null, accountId: string | null): boolean {
		const accounts = agent.accounts;
		if (!accounts.loaded) return false;
		if (accountId) return accounts.accounts.some((a) => a.id === accountId && a.status === "active");
		return !!provider && !!accounts.activeFor(provider, session.workspace!.id);
	}

	// The cards under agent replies (suggest it, connect what is missing, create a project), and connecting an agent right here.
	const actionsState = untrack(
		() =>
			new ChatActionsState({
				workspaceId: () => session.workspace?.id ?? "",
				orgId: () => session.workspace?.orgId ?? null,
				orgSlug: () => session.orgSlug,
				runnerOnline: () => session.runnerOnline,
				canManage: () => session.isOwner,
				accounts: agent.accounts,
				inProject: () => !!session.chatScope,
				projectSlug: () => (session.chatScope ? (session.containerState?.byId(session.chatScope.containerId)?.slug ?? null) : null),
				proposeSpec: (action, source) => session.proposeSpec(action, source),
				blockTitle: (id) => session.blockTitle(id),
				showOnCanvas: (id) => session.showOnCanvas(id, { keepSelection: true }),
				project: (id) => {
					const containers = session.containerState;
					const open = containers?.byId(id);
					if (open) return { id, slug: open.slug, title: open.title, closed: false };
					const closed = containers?.closed.find((item) => item.id === id);
					if (closed) return { id, slug: closed.slug, title: closed.title, closed: true };
					return containers?.loaded ? null : undefined;
				},
				openProject: (id, slug) => session.openContainer(id, slug),
				projectBySlug: (slug) => {
					const containers = session.containerState;
					const found = containers?.bySlug(slug);
					if (found && !found.closedAt) return { id: found.id, slug: found.slug, title: found.title };
					return containers?.loaded ? null : undefined;
				},
				chatProject: () => {
					const found = session.chatScope ? session.containerState?.byId(session.chatScope.containerId) : null;
					return found ? { id: found.id, slug: found.slug, title: found.title } : null;
				},
				openApps: (project) => (project ? session.openContainer(project.id, project.slug, "apps") : void goto(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/apps`)),
				monitorsBase: () => `/${session.orgSlug}/w/${session.workspace?.slug ?? ""}/monitors`,
				navigate: (href) => void goto(href),
			}),
	);
	// A project made from a spec card in this tab: the card says so before the chat hears it from the API.
	$effect(() => session.onSpecCreated((source, container) => actionsState.markCreated(source, container.id)));
	// The project's own "needs signing in again" bar signs in through this sidebar's dialog too.
	$effect(() => {
		session.agentSignIn = { signIn: (provider, accountId) => actionsState.signIn(provider as AgentProvider, accountId ?? undefined), accounts: agent.accounts };
		return () => (session.agentSignIn = null);
	});
	const canAct = $derived(workspace.role !== "viewer");
	const org = getOrgState();
	/** Whose room the panel shows: the band, the room switch and the composer's words. */
	const room = $derived(session.chatRoomOf(org.org?.name ?? null));
	// A turn that waits in the runner's queue. An organization's or a person's own runner is theirs to load; an
	// official one is shared, so only an instance admin starts a turn ahead of its queue or changes its limit.
	const hostKind = $derived(workspace.runner?.kind ?? null);
	const official = $derived(hostKind === "official" || hostKind === "official-pro");
	const canStartNow = $derived(canAct && !!hostKind && (!official || !!auth.user?.isAdmin));
	const limitHref = $derived(
		!workspace.runner
			? null
			: official
				? auth.user?.isAdmin
					? `/admin/runners?settings=${workspace.runner.id}`
					: null
				: hostKind === "org"
					? org.isAdmin
						? `/${session.orgSlug}/runners?runner=${workspace.runner.id}&runner-tab=agents`
						: null
					: // Only its owner finds a personal runner in their list; for anyone else the page just opens.
						`/${session.orgSlug}/runners?runner=${workspace.runner.id}&runner-tab=agents`,
	);
	// A runner without vault access cannot open the agent's sign-in: org admins approve it on the Runners page.
	const vaultHref = $derived(workspace.runner && hostKind !== "official" && hostKind !== "official-pro" && org.isAdmin ? `/${session.orgSlug}/runners?runner=${workspace.runner.id}` : null);
	// A command killed for memory, or a box said to be small: the limits are on Settings → Resources, which owners
	// change; in a project's chat, at that project's own limits.
	const memoryHref = $derived.by(() => {
		if (!session.isOwner) return null;
		const slug = session.chatScope ? (session.containerState?.byId(session.chatScope.containerId)?.slug ?? null) : null;
		return slug ? projectResourcesUrl(page.url.href, slug) : settingsUrl(page.url.href, "resources");
	});
	// An agent connected from a card is the one the chat uses, unless the one picked is connected already.
	$effect(() => {
		const wanted = actionsState.connecting;
		if (!wanted || !agent.accounts.activeFor(wanted, session.workspace!.id)) return;
		untrack(() => {
			if (!agent.connected(agent.provider ?? "")) agent.select(wanted, "");
			actionsState.connecting = null;
		});
	});
	/** The agent the refused message would go to is connected now: the card asks whether to send it. */
	const agentReady = $derived(agent.accounts.loaded && !!agent.provider && agent.connected(agent.provider));
	const readyName = $derived(agent.accounts.catalog.find((entry) => entry.provider === agent.provider)?.name ?? "The agent");

	$effect(() => {
		const current = chat;
		untrack(() => {
			if (current && !current.loaded && !current.loading) void current.load();
		});
	});

	// The canvas selection is the chat's context. A page change empties the selection (its canvas goes away);
	// that is not the person deselecting, so the chips of each chat stay until the selection changes again.
	let navigating = false;
	// True from the start: a column that is drawn anew (a page with its own chat was left) finds the selection empty too.
	let keepOnEmpty = true;
	beforeNavigate(() => {
		navigating = true;
	});
	afterNavigate(() => {
		navigating = false;
		keepOnEmpty = true;
	});
	$effect(() => {
		const blocks = session.contextBlocks;
		const current = chat;
		untrack(() => {
			if (!current || navigating || (blocks.length === 0 && keepOnEmpty)) return;
			keepOnEmpty = false;
			current.setContext(blocks.map((block) => ({ id: block.id, label: session.titleOf(block).slice(0, 22) || "Untitled" })));
		});
	});

	// File names in the agent's messages open the file. Which names are files is read from the chat's
	// directory: the container's (with its worktrees), or the workspace home.
	const scopeContainer = $derived(scope ? (session.containerState?.byId(scope.containerId) ?? null) : null);
	/** A project's ports, read while the agent has work running in its box: what listens gets an Open button. */
	const previews = $derived(scope ? projectPreviews(scope.containerId) : null);
	const backgroundRunning = $derived(!!chat?.background.some((p) => p.state === "running"));
	/** Where the publish dialog sends someone: the runner's hosting settings, and the project's apps. */
	const publishHrefs = $derived({
		runners: `/${session.orgSlug}/runners${workspace.runner ? `?runner=${workspace.runner.id}&runner-tab=hosting` : ""}`,
		apps: scopeContainer ? projectViewHref(`/${session.orgSlug}/w/${workspace.slug}`, scopeContainer.slug, "apps") : undefined,
	});
	$effect(() => {
		if (previews && backgroundRunning) return previews.watch();
	});
	// A container chat without its container (deleted, or not loaded yet) has no directory to look in.
	// Nor has one the runner is still setting up: its directory and worktrees are asked for once its agent is at work.
	const scopeReady = $derived(!scopeContainer || scopeContainer.status !== "creating" || scopeContainer.agentState === "running" || scopeContainer.agentState === "awaiting_input");
	/** The project is still being set up (no agent at work yet): what is sent waits for its worktrees, and the composer says so. */
	const settingUp = $derived(!!scopeContainer && !scopeReady && !scopeContainer.error);
	const files = $derived(scope && (!scopeContainer || !scopeReady) ? null : chatFilesOf(workspace.id, scopeContainer?.slug ?? null));
	const worktrees = $derived((scopeContainer?.repos ?? []).filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved).map((repo) => repo.slug).join("\n"));
	$effect(() => {
		const current = files;
		const repos = worktrees ? worktrees.split("\n") : [];
		if (!current) return;
		return untrack(() => {
			current.setWorktrees(repos);
			return current.use();
		});
	});
	// A finished turn is when new files get mentioned: the lists are read again in case a change was not announced.
	let wasRunning = false;
	$effect(() => {
		const running = !!chat?.running;
		const current = files;
		untrack(() => {
			if (wasRunning && !running) current?.refresh();
			wasRunning = running;
		});
	});
	const filesBase = $derived(`/${session.orgSlug}/w/${workspace.slug}`);
	const hrefOf = $derived.by(() => {
		const current = files;
		const base = filesBase;
		const container = scopeContainer?.slug ?? null;
		if (!current) return undefined;
		return (text: string) => {
			const target = current.resolve(text);
			return target ? fileHref(base, container, target) : null;
		};
	});
	// A file link shows a short preview while the pointer rests on it.
	// Keyed on the slug, not the container: its other fields change while a card is open.
	const peekContainer = $derived(scopeContainer?.slug ?? null);
	const peek = $derived(files ? new FilePeek(workspace.id, peekContainer) : undefined);
	$effect(() => {
		const current = peek;
		return () => current?.dispose();
	});
	// Links to the workspace's repositories on GitHub show as chips with a card on hover.
	const github = $derived(githubLinksOf(workspace.id));
	$effect(() => {
		const current = github;
		return untrack(() => usePeekLayer(current));
	});
	const githubPlace = $derived({ base: filesBase, container: scopeContainer?.slug ?? null, worktrees: worktrees ? worktrees.split("\n") : [] });
	// Images and other media in a reply load from the chat's own directory, through the API, never from an address the reply names.
	const srcOf = $derived.by(() => {
		const current = files;
		const container = scopeContainer?.slug ?? null;
		if (scope && !scopeContainer) return undefined;
		return (text: string) => {
			const target = current?.resolve(text) ?? null;
			if (target) return target.root === "" ? session.fileUrl(target.path, container) : null;
			// Not in the lists (ignored by git, or written a moment ago): the path, absolute in the box or relative, is still read from the directory.
			const path = chatRelativePath(text, container);
			return path && isWorkspacePath(path) ? session.fileUrl(path, container) : null;
		};
	});

	/**
	 * A picture of a reply, as the next message gives it to the agent: its path in the box (attached) and the path a
	 * comment names, relative to the chat's directory (a worktree's under its repo).
	 */
	function pictureOf(path: string): { name: string; home: string; shown: string } {
		const container = scopeContainer?.slug ?? null;
		const own: CodeRoot = container ? { scope: "container", container } : { scope: "workspace" };
		const target = files?.resolve(path) ?? null;
		const name = fileName(path);
		if (target) return { name, home: homePath(container && target.root ? { scope: "worktree", container, repo: target.root } : own, target.path), shown: target.root ? `${target.root}/${target.path}` : target.path };
		const home = /^(?:\/home\/[^/]+|~)\/workspace\//.test(path) ? path.replace(/^\/home\/[^/]+/, "~") : homePath(own, path.replace(/^(\.\/)+/, ""));
		return { name, home, shown: path };
	}
	// The lightbox puts a picture, or a comment on it, in the message being written.
	const imageActions = $derived.by(() => {
		const current = chat;
		if (!current || blocked !== null) return undefined;
		const reference = (path: string) => {
			const picture = pictureOf(path);
			current.addPaths([{ name: picture.name, path: picture.home }]);
			return picture;
		};
		return {
			reference: (path: string) => void reference(path),
			comment: (path: string, text: string) => (current.draft = withImageComment(current.draft, reference(path).shown, text)),
			referenced: (path: string) => current.attachments.some((entry) => entry.path === pictureOf(path).home),
		};
	});

	/** On a small window the chat would cover the file that was just opened: it minimises. */
	function fileOpened() {
		if (viewport.narrow) onminimise();
	}

	/** Someone else's chat, for a person who may write: only its owner carries it on, so a note takes the composer's place. */
	const othersChat = $derived(!!chat?.othersChat && canAct);

	/** Why nothing can be sent, or null when it can. */
	const blocked = $derived(
		!chat
			? "Loading the chat…"
			: chat.deleted
			? "This project was deleted. Its chat is read-only."
			: workspace.role === "viewer"
				? "Viewers can read the chat but not send messages."
				: workspace.status !== "ready"
					? "The workspace is not ready yet."
					: !session.runnerOnline
						? "The runner is offline, so the agent cannot run. The chat is read-only."
						: null,
	);


	const queued = $derived(
		(chat?.queue ?? []).map((item) => ({
			id: item.id,
			text: `${item.held ? "Waiting for AI usage: " : ""}${item.author.id === me ? item.text : `${item.author.name}: ${item.text}`}`,
			// People take back their own; owners can clear anyone's.
			removable: item.author.id === me || session.isOwner,
			// The same people push one into the running turn, when the turn takes it and it is a plain chat message.
			steerable: !!chat?.live?.canSteer && item.steerable && !item.pending && (item.author.id === me || session.isOwner),
			steering: item.steering,
			// Its author edits it while it waits, or an owner; not what Yard queued itself.
			editable: item.editable && !item.pending && (item.author.id === me || session.isOwner),
			editing: chat?.editing?.id === item.id,
		})),
	);

	// A project's conversation can be put on the workspace canvas as a chat-log block. Nothing does that by itself.
	// The text box grows to 40% of the window at most, and never so far that the feed gets less than 96px or Send is hidden.
	let frameHeight = $state(0);
	let headHeight = $state(0);
	let tabsHeight = $state(0);
	/** What the composer area takes besides its text box: padding, the toolbar row and a line of context. */
	const COMPOSER_CHROME = 24 + 46 + 28;
	const composerMax = $derived(frameHeight > 0 ? Math.min(Math.round(frameHeight * 0.4), frameHeight - headHeight - tabsHeight - 96 - COMPOSER_CHROME) : undefined);

	/** The head's "…" menu: clearing the conversation, and starting one's own chat from someone else's. */
	let moreAnchor = $state.raw<HTMLElement | null>(null);
	const canStartOwn = $derived(canAct && !!chat && !chat.mine && chat.loaded);
	const canClear = $derived(canAct && !!chat?.mine);

	// ── The agent as its own CLI in a terminal session ("Open in terminal") ──
	/**
	 * The person's own chat, floating or pinned to a page (a project, a spec, Insights): "Open in terminal" is offered.
	 * A block's log is the block's chat, everyone's.
	 */
	const canTerminal = $derived(canAct && !log && blocked === null && offersTerminal(chat, agent.provider));

	/** Shows the chat's terminal session in the bottom panel: the one its turns run in, or one opened now. */
	async function showTerminal() {
		const current = chat;
		if (!current?.id) return;
		if (!(await showChatTerminal(session, current, agent.body, scopeContainer?.slug ?? null))) return;
		// A sheet (a phone, a pinned chat below its width) covers the panel: it is put away.
		if (viewport.narrow && !fixed) onminimise();
	}

	// ── A project chat adds context: blocks from a board, a repository ──
	/** "Repository…": the paperclip its menu hangs from. */
	let repoMenuAnchor = $state.raw<HTMLElement | null>(null);
	const projectSources = $derived(scopeContainer ? sourcesOf(scopeContainer.workspaceId) : null);
	$effect(() => projectSources?.use());
	/** The workspace's repositories the project does not have yet. */
	const addableRepos = $derived(
		scopeContainer && projectSources ? projectSources.repos.filter((mounted) => mounted.status !== "error" && !scopeContainer.repos.some((repo) => repo.repoId === mounted.repo.id)).map((mounted) => ({ repoId: mounted.repo.id, fullName: mounted.repo.fullName })) : [],
	);
	/** A project chat that can take more context: one this person may write in, of a project past its setting up. */
	const canAddContext = $derived(!!scopeContainer && canAct && scopeContainer.status !== "creating");

	/** "Check on main" on the agent's failed test runs, for someone who may run work in the project. */
	const checkBase = $derived.by(() => {
		const containers = session.containerState;
		if (!scopeContainer || !containers || blocked !== null) return null;
		const id = scopeContainer.id;
		return {
			branches: Object.fromEntries(scopeContainer.repos.filter((repo) => repo.mode === "worktree").map((repo) => [repo.slug, repo.base.replace(/^origin\//, "")])),
			checking: scopeContainer.testRuns.filter((run) => containers.isBusy(id, `base:${run.id}`)).map((run) => run.id),
			oncheck: async (runId: string) => {
				if (!(await containers.checkOnBase(id, runId))) session.toast(containers.error ?? "The run could not be checked on its base branch.", "error");
			},
		};
	});

	/** "Blocks into this project": the picker is open. */
	let pickingBlocks = $state(false);
	const linkingBlocks = $derived(!!scopeContainer && !!session.containerState?.isBusy(scopeContainer.id, "link"));

	function addContext(kind: "blocks" | "repository", anchor: HTMLElement) {
		if (kind === "blocks") pickingBlocks = true;
		else repoMenuAnchor = anchor;
	}

	/** Links the picked blocks to the project, tab by tab, as the project page does; each is a chip until the next message. */
	async function linkBlocks(refs: ContextRef[]) {
		const containers = session.containerState;
		const current = chat;
		if (!scopeContainer || !containers || !current || refs.length === 0) return;
		const bySheet = new Map<string | null, ContextRef[]>();
		for (const ref of refs) bySheet.set(ref.sheetId, [...(bySheet.get(ref.sheetId) ?? []), ref]);
		const linked: ContextRef[] = [];
		for (const [sheetId, group] of bySheet) {
			if (await containers.link(scopeContainer.id, group.map((ref) => ref.id), sheetId)) linked.push(...group);
			else session.toast(containers.error ?? "The blocks could not be added.", "error");
		}
		if (!linked.length) return;
		pickingBlocks = false;
		current.addLinked(linked.map((ref) => ({ kind: "block", id: ref.id, label: ref.title.slice(0, 22) || "Untitled" })));
		session.toast(linked.length === 1 ? "Added 1 block to the project" : `Added ${linked.length} blocks to the project`);
	}

	async function attachRepo(repoId: string, fullName: string, mode: "worktree" | "readonly") {
		const containers = session.containerState;
		const current = chat;
		repoMenuAnchor = null;
		if (!scopeContainer || !containers || !current) return;
		if (!(await containers.attachRepos(scopeContainer.id, [{ repoId, mode }]))) return session.toast(containers.error ?? "The repository could not be added.", "error");
		current.addLinked([{ kind: "repository", id: repoId, label: fullName.split("/").pop() ?? fullName, name: fullName }]);
		session.toast(mode === "worktree" ? "Worktree ready" : "Repository added, read-only");
	}

	/** The room as the composer says it; the workspace's reads what the account's defaults say (`place`), but not on a project's page, whose words are the project's. */
	const shownRoom = $derived(room.kind === "workspace" && place && !session.chatScope ? { ...room, reads: { what: place, after: place.startsWith("the whole workspace") ? ". Not a project's or a block's chat." : "." } } : room.kind === "project" && place && place !== "this project" ? { ...room, reads: { what: "this project", after: `: ${place}.` } } : room);

	/** What the project of this room holds: its own blocks and repositories, which are not attached as links. */
	const roomHas = $derived(scopeContainer ? { blocks: new Set(scopeContainer.links), repos: new Set(scopeContainer.repos.map((repo) => repo.repoId)) } : {});

	/**
	 * Things dropped on the composer, from a browser drag or the canvas, or picked from its attach menu: context of the
	 * next message. Nothing is refused; what is not part of this room is attached as a link and stays where it is.
	 */
	function dropRefs(refs: WorkRef[]) {
		const current = chat;
		if (!current || blocked !== null || refs.length === 0) return;
		const refused = dropIntoChat(current, refs.map((ref) => ((ref.kind === "block" || ref.kind === "prototype") && ref.sheetId === undefined ? { ...ref, sheetId: session.sheetId ?? null } : ref)), shownRoom, roomHas, (repoId) => sourcesOf(session.workspace!.id).repos.find((mounted) => mounted.repo.id === repoId)?.repo.slug);
		if (refused.length) session.toast(refusedText(refused));
	}

	/** The room's things the attach menu's search offers, the place's first. */
	const attach = $derived(
		attachables(shownRoom, {
			docs: session.library?.library.docs ?? [],
			blocks: session.canvasBlocks ? { entries: session.canvasBlocks, sheetId: session.chatLocation?.page === "canvas" ? (session.sheetId ?? null) : null, sheetName: session.chatLocation?.page === "canvas" && session.sheet?.name ? session.sheet.name : "Canvas" } : null,
			canvases: (session.sheets?.canvases ?? []).flatMap((sheet) => (sheet.id ? [{ id: sheet.id, name: sheet.name }] : [])),
			goals: session.goals?.items ?? [],
			projects: session.containers.filter((c) => !c.closedAt).map((c) => ({ id: c.id, title: c.title, links: c.links, repoIds: c.repos.map((repo) => repo.repoId) })),
		}),
	);

	/** The chips of the next message besides the room's own; what came from elsewhere is drawn as a link. */
	const composerChips = $derived<ComposerChip[]>(
		chat
			? [
					...(pin?.chips ?? []).map((chip) => ({ id: chip.id, label: chip.label })),
					...chat.monitors.map((m) => ({ id: m.id, label: m.label, icon: "activity" as const })),
					...chat.context.map((b) => ({ id: b.id, label: b.label, icon: "square-dashed" as const, ...(b.from ? { linked: { from: b.from } } : {}) })),
					...chat.dropped.map((d) => ({ id: d.id, label: d.label, icon: DROPPED_ICONS[d.kind], ...(d.from ? { linked: { from: d.from } } : {}) })),
					...chat.added.map((a) => ({ id: a.id, label: a.label, icon: a.kind === "repository" ? ("repo" as const) : ("square-dashed" as const), kind: "Added" })),
				]
			: [],
	);

	function removeChip(id: string) {
		if (pin?.chips?.some((chip) => chip.id === id)) return pin.onremovechip?.(id);
		chat?.removeContext(id);
		session.deselect(id);
	}

	// ── Composer extras: /commands, @files, dictation ───────────────────
	const dictation = new Dictation(() => session.workspace?.orgId ?? null);
	$effect(() => () => dictation.stop());
	/** The composer's own buttons, for the commands that stand for them. */
	const composerButton = (name: string) => document.querySelector<HTMLElement>(`[data-sidebar='right'] [data-composer-${name}]`);
	const commands = $derived.by((): ComposerCommand[] => {
		if (!chat) return [];
		const current = chat;
		return chatCommands({
			running: current.running,
			stop: () => void current.stop(),
			model: () => (pickerAnchor = composerButton("model")),
			attach: () => composerButton("picker")?.click(),
			spec: session.canEdit ? () => specFromDraft() : undefined,
			newChat: canAct ? () => void tabs.create() : undefined,
			fork: canAct && !current.mine ? () => current.startOwn(agent.choice) : undefined,
			clear: clearable ? () => clearChat() : undefined,
			compact: clearable && canAct && !compacting ? () => void compactChat() : undefined,
			discard: () => clearComposer(),
		});
	});

	/** `/spec …`: the work composer with a spec first, what follows the command as its text and the selection as context. */
	function specFromDraft() {
		if (!chat) return;
		session.work?.start({ mode: "work", specFirst: true, text: chat.draft.trim() || undefined, refs: selectionRefs(session).map((ref) => workRef(ref)) });
		chat.draft = "";
	}

	function clearComposer() {
		if (!chat) return;
		chat.draft = "";
		for (const entry of chat.attachments) chat.removeAttachment(entry.id);
		for (const block of [...chat.monitors, ...chat.context, ...chat.dropped]) removeChip(block.id);
	}

	function mention(path: string) {
		const root = scopeContainer ? ({ scope: "container", container: scopeContainer.slug } as const) : ({ scope: "workspace" } as const);
		chat?.addPaths([{ name: path.split("/").pop() || path, path: homePath(root, path) }]);
	}

	function dictate() {
		const current = chat;
		if (current) dictation.toggle((phrase) => (current.draft = appendDictated(current.draft, phrase)));
	}

	function answer() {
		const asking = chat?.openQuestions;
		if (chat && asking) void chat.answer(asking.questions, chat.answers, agent.choice, chat.note);
	}
</script>

{#if headless}
	<!-- The chat button is drawn by the bottom bar (CanvasDock); this keeps the chat loaded behind it. -->
{:else if collapsed && oncollapse}
	<!-- Collapsed: a rail of its chats, each with what its agent is doing. A chat opens the column on it. -->
	<ChatRail tabs={tabList} selected={selectedTab} shortcut={collapseShortcut} busy={tabs.working} onexpand={() => oncollapse(false)} onselect={(id) => (selectTab(id), oncollapse(false))} onnew={canAct ? () => (newChat(), oncollapse(false)) : undefined} />
{:else}
<div class="flex h-full min-h-0 w-full flex-col bg-surface" bind:clientHeight={frameHeight} data-sidebar="right" data-chat-status={chat?.status} data-chat-id={chat?.id} data-chat-mine={chat?.mine ? "" : undefined}>
	<!-- The band says whose room this is and holds the panel's buttons. It does not move the panel. -->
	<div class="flex-none" bind:clientHeight={headHeight}>
	<ChatScopeBand kind={room.kind} tag={room.tag} name={room.name} path={room.path} placeId={room.id} subtitle={room.kind === "workspace" ? (pin?.title ?? room.subtitle) : room.subtitle} live={!!chat?.running} {sheet} onback={room.back ? () => session.closeBlockLog() : undefined}>
		{#snippet extra()}
			{#if pin?.mark && pin.mark !== room.tag}<span class="flex-none rounded-control border border-line px-1.5 text-small text-fg-muted" data-chat-mark>{pin.mark}</span>{/if}
			{#if pin?.status && !log}<span class="flex flex-none pr-1" data-chat-pin-status><Status variant="plain" label={pin.status.label} tone={pin.status.tone} /></span>{/if}
		{/snippet}
		{#snippet actions()}
			{#if chat && (canTerminal || (chat.inTerminal && chat.mine))}
				<span data-chat-open-terminal><IconButton label={chat.inTerminal ? "Show the terminal" : chat.terminalPending ? "Terminal opens after this turn" : "Open in terminal"} disabled={chat.openingTerminal} active={chat.inTerminal || chat.terminalPending} onclick={() => void showTerminal()}><Icon name="terminal" size={18} /></IconButton></span>
			{/if}
			{#if (canStartOwn || canClear) && !log}
				<span data-chat-more><IconButton label="More chat actions" active={!!moreAnchor} onclick={(event) => (moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>
			{/if}
			{#if oncollapse}
				<span class="flex" data-chat-collapse><IconButton label="Collapse the chat" shortcut={collapseShortcut} onclick={() => oncollapse(true)}><Icon name="panel-right" size={16} /></IconButton></span>
			{/if}
			{#if !sheet && !fixed}
				<!-- The bar puts the panel away, whatever chat it shows: it is not a close. A chat is closed for good by the × on its tab below. -->
				<IconButton label="Minimise chat" {shortcut} onclick={onminimise}><Icon name="minus" size={20} /></IconButton>
			{/if}
			{#if ontogglefull}
				<IconButton label={expanded ? "Shrink chat" : "Expand chat"} onclick={ontogglefull}><Icon name={expanded ? "restore" : "maximize"} size={18} /></IconButton>
			{/if}
			{#if sheet}
				<IconButton label="Close chat" size={44} onclick={onminimise}><Icon name="close" size={20} /></IconButton>
			{/if}
		{/snippet}
	</ChatScopeBand>
	{#if room.switchLabel}
		<ChatRoomSwitch label={room.switchLabel} kind={session.chatScope ? "project" : "canvas"} side={session.chatSide} onchange={(side) => ((listing = false), session.setChatSide(side))} />
	{/if}
	</div>

	{#if !log && !pin?.single && (tabList.length > 1 || (canAct && tabList.length > 0))}
		<div class="flex-none" bind:clientHeight={tabsHeight}>
			<ChatTabs tabs={tabList} selected={selectedTab} busy={tabs.working} onselect={selectTab} onclose={canAct ? closeTab : undefined} onnew={canAct ? newChat : undefined} onlist={() => (listing = !listing)} {listing} refOf={(id) => ({ kind: "chat", id, label: tabList.find((tab) => tab.id === id)?.label ?? "Chat" })} />
		</div>
	{/if}

	{#if listing && tabList.length > 0}
		<ChatList tabs={tabList} selected={selectedTab} busy={tabs.working} onselect={selectTab} onclose={canAct ? closeTab : undefined} onnew={canAct ? newChat : undefined} />
	{:else if !chat}
		<div class="flex flex-1 items-center justify-center text-fg-muted" data-chat-loading>
			{#if log?.error ?? tabs.error}<span class="px-[16px] text-center text-small">{log?.error ?? tabs.error}</span>{:else}<Spinner size={12} />{/if}
		</div>
	{:else}
	<!-- A subagent's thread lies over the feed, which stays where it was scrolled to underneath. Some of it always shows. -->
	<div class="relative flex min-h-24 flex-1 flex-col" data-chat-feed-area>
	<div class="flex min-h-0 flex-1 flex-col" inert={!!chat.openSubagent || chat.completedOpen}>
	{#key chat}
		<ChatFeed {chat} {me} intro={shownRoom.intro} onanswer={answer} fileHref={hrefOf} fileSrc={srcOf} onfileopen={fileOpened} {peek} {github} {githubPlace} {canStartNow} {limitHref} {memoryHref} canStopSubagents={blocked === null} runnerOnline={session.runnerOnline} testRuns={scopeContainer?.testRuns ?? []} {checkBase} {previews} {publishHrefs} images={imageActions} onsignin={(provider, accountId) => provider && actionsState.signIn(provider as AgentProvider, accountId ?? undefined)} {signedIn}>
			{#snippet actions(message)}<MessageActions {message} state={actionsState} {canAct} />{/snippet}
			{#snippet after(message)}
				<!-- A goal's agent changed the plan in this turn: the change, with Undo. -->
				{#each goalChanges.filter((c) => c.chatMessageId === message.id) as change (change.id)}
					<div class="mt-2" data-goal-plan-change={change.id}>
						<PlanChangeCard title={change.summary === "First plan" ? "The plan" : "Plan change"} note={change.summary === "First plan" ? "Written from the decisions so far." : undefined} lines={change.diff} undone={!!change.undoneAt} onundo={canAct && goalOfLog ? () => void session.goals?.undo(goalOfLog.id, change.id).catch((err) => session.toast(errorText(err), "error")) : undefined} />
					</div>
				{/each}
			{/snippet}
			{#snippet notice()}
				{#if chat.problem?.code === "agent_not_connected"}
					<ConnectAgentCard state={actionsState} ready={agentReady} agentName={readyName} draft={chat.draft} sending={actionsState.sendingNow} error={actionsState.sendNowError} onsend={() => void actionsState.sendNow(chat, agent.choice)} ondismiss={() => actionsState.dismissNow(chat)} />
				{/if}
			{/snippet}
		</ChatFeed>
	{/key}
	</div>
	{#if chat.completedOpen}
		<!-- The agents that have ended, each on a row of its own; a thread opened from here lies over the list and comes back to it. -->
		<div class="absolute inset-0 z-10 flex flex-col bg-surface" inert={!!chat.openSubagent} data-completed-view>
			<CompletedAgentsView {chat} />
		</div>
	{/if}
	{#if chat.openSubagent}
		<div class="absolute inset-0 z-[11] flex flex-col bg-surface" data-subagent-view>
			<SubagentView {chat} id={chat.openSubagent} canStop={blocked === null} fileHref={hrefOf} fileSrc={srcOf} githubPill={githubPlace ? (url, text) => github.pill(url, text, githubPlace) : undefined} referencePill={githubPlace ? (source) => github.referencePill(source, githubPlace) : undefined} />
		</div>
	{/if}
	</div>
	{/if}

	{#if chat && !listing}
	<!-- Shrinks before the feed does: notes and context scroll in what is left, the box and its Send button always show. -->
	<div class="flex min-h-0 flex-col gap-[8px] border-t border-line p-[12px]" data-chat-composer-area>
		<div class="flex min-h-0 shrink flex-col gap-[8px] overflow-y-auto empty:hidden">
			{#if chat.forkAsk}
				{@const ask = chat.forkAsk}
				<ChatForkConfirm owner={ask.owner} answering={ask.kind === "answer"} busy={chat.forking} oncancel={() => chat.cancelFork()} onconfirm={() => void chat.confirmFork()} />
			{/if}
			{#if chat.problem && chat.problem.code !== "agent_not_connected" && chat.problem.code !== "container_deleted"}
				<Banner tone="red">
					{chat.problem.message}
					{#if chat.problem.code === "vault_missing" && vaultHref}<a href={vaultHref} class="underline hover:text-fg" data-chat-vault-approve>Approve it on the Runners page</a>{/if}
					{#snippet action()}
						<IconButton label="Dismiss" size={24} onclick={() => chat.dismissProblem()}><Icon name="close" size={16} /></IconButton>
					{/snippet}
				</Banner>
			{/if}
			{#if chat.inTerminal || chat.terminalPending}
				<ChatTerminalBanner onshow={chat.terminalId ? () => void showTerminal() : undefined} onend={chat.mine && canAct ? () => void chat.endTerminal() : undefined} ending={chat.endingTerminal} pending={!chat.inTerminal && chat.terminalPending} />
			{/if}
			{#if blocked}
				<p class="m-0 text-small text-fg-muted" role="note" data-chat-blocked>{blocked}</p>
			{/if}
			{#if !othersChat && pin?.oneditcontext && !blocked}
				<button type="button" class="flex min-h-8 flex-none items-center gap-1.5 self-start rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover max-sm:min-h-11" data-chat-edit-context onclick={pin.oneditcontext}><Icon name="sliders" size={16} class="text-fg-muted" />Edit context</button>
			{/if}
		</div>
		{#if othersChat}
		<!-- While "Start my chat" is asked (over this area), it is the one question: the note waits underneath. -->
		{#if !chat.forkAsk}<ChatOwnerNote owner={chat.owner?.name ?? null} busy={chat.continuing} disabled={blocked !== null || chat.forking} oncontinue={() => void chat.continueInNew(agent.choice)} />{/if}
		{:else}
		<PlaceComposer
			room={shownRoom}
			chips={composerChips}
			onremovechip={removeChip}
			{attach}
			onrepository={canAddContext && blocked === null ? (anchor) => addContext("repository", anchor) : undefined}
			sources={canAddContext && blocked === null ? [{ id: "blocks", label: "Blocks into this project", icon: "square-dashed", run: () => addContext("blocks", composerButton("attach")!) }] : []}
			onrefs={dropRefs}
			droppable={blocked === null}
			value={chat.draft}
			sendLabel={pin?.sendLabel}
			placeholder={blocked ? "Chat is read-only" : !chat.mine ? `Continue ${chat.owner?.name ?? "their"}'s chat…` : shownRoom.kind === "workspace" && !session.chatScope && pin?.placeholder ? pin.placeholder : shownRoom.kind === "workspace" && session.view === "start" ? "Ask how something works, or tell the agent to do a step" : undefined}
			working={chat.working && blocked === null}
			disabled={blocked !== null}
			busy={chat.live?.queuedReason === "load" ? "Runner busy" : settingUp ? "Setting up the project…" : null}
			busyText={settingUp && chat.live?.queuedReason !== "load" ? "Messages wait until its worktrees are ready, then go to the agent in order." : undefined}
			modelLabel={agent.label}
			attachments={chat.attachments}
			{queued}
			oninput={(value) => (chat.draft = value)}
			onsend={() => chat.submit(agent.choice)}
			onstop={() => chat.stop()}
			onattach={(files) => chat.attach(files)}
			onremoveattachment={(id) => chat.removeAttachment(id)}
			onpickmodel={(anchor) => (pickerAnchor = pickerAnchor ? null : anchor)}
			onremovequeued={blocked ? undefined : (id) => chat.unqueue(id)}
			onclearqueued={blocked ? undefined : () => chat.clearQueue(session.isOwner)}
			onsteerqueued={blocked ? undefined : (id) => void chat.steer(id)}
			oneditqueued={blocked ? undefined : (id) => chat.editQueued(id)}
			editing={!!chat.editing}
			oncanceledit={() => chat.cancelEdit()}
			onsteer={blocked || !chat.mine || chat.inTerminal || !chat.live?.canSteer ? undefined : () => void chat.steerDraft(agent.choice)}
			{commands}
			maxHeight={composerMax}
			files={files?.paths ?? []}
			onmention={mention}
			dictation={{ listening: dictation.listening, supported: dictation.supported, busy: dictation.transcribing, ontoggle: dictate }}
			usage={chat.usage ? { totals: chat.usage.totals, windows: chat.usage.limits?.windows ?? [], observedAt: chat.usage.limits?.observedAt ?? null, now, open: usageOpen, ontoggle: (open) => ((usageOpen = open), open && (now = Date.now())), account: usageAccount } : undefined}
		/>
		{/if}
	</div>
	{/if}
</div>
{/if}

<svelte:window onfocus={() => actionsState.refresh()} />

{#if repoMenuAnchor && scopeContainer}
	<Menu anchor={repoMenuAnchor} placement="top-start" width={340} label="Add a repository" onclose={() => (repoMenuAnchor = null)}>
		{#each addableRepos as repo (repo.repoId)}
			<MenuItem onselect={() => void attachRepo(repo.repoId, repo.fullName, "worktree")}><span data-chat-add-repo={repo.fullName}><span class="font-mono">{repo.fullName}</span>, as a worktree</span></MenuItem>
			<MenuItem onselect={() => void attachRepo(repo.repoId, repo.fullName, "readonly")}><span><span class="font-mono">{repo.fullName}</span>, read-only</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">Every repository of the workspace is in this project. Connect more from Pinned, a doc or a canvas.</p>
		{/each}
	</Menu>
{/if}

{#if pickingBlocks && scopeContainer}
	<ContextPickerDialog {session} title="Add blocks" description="Pick the blocks this project should work from. Your next message tells the agent they were added." initial={[]} taken={scopeContainer.links} confirm={(count) => (count === 1 ? "Add 1 block" : `Add ${count} blocks`)} busy={linkingBlocks} onconfirm={(refs) => void linkBlocks(refs)} onclose={() => (pickingBlocks = false)} />
{/if}

<AgentConnectDialogs state={actionsState} runnersHref={`/${session.orgSlug}/runners`} />

{#if moreAnchor && chat}
	{@const current = chat}
	<Menu anchor={moreAnchor} placement="bottom-end" width={240} label="Chat actions" onclose={() => (moreAnchor = null)}>
		{#if canStartOwn}
			<MenuItem disabled={blocked !== null || current.forking || current.continuing} onselect={() => current.startOwn(agent.choice)}>Start my own chat from this one</MenuItem>
		{/if}
		{#if canClear}
			<MenuItem tone="danger" disabled={!clearable || tabs.working} onselect={clearChat}>Clear conversation</MenuItem>
		{/if}
	</Menu>
{/if}


{#if confirming}
	<ConfirmDialog
		title={confirming.kind === "clear" ? "Clear this conversation?" : "Close this chat?"}
		body={confirming.kind === "clear" ? "The chat starts empty and the agent no longer knows what was said. Files and changes it made stay." : "Its tab goes away, for you and everyone else here. Files and changes the agent made stay."}
		confirmLabel={confirming.kind === "clear" ? "Clear" : "Close chat"}
		tone="danger"
		busy={tabs.working}
		onconfirm={() => void confirmed()}
		oncancel={() => (confirming = null)}
	/>
{/if}

{#if pickerAnchor}<AgentPickerPopover {agent} anchor={pickerAnchor} onclose={() => (pickerAnchor = null)} />{/if}
