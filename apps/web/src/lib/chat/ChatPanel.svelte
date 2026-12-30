<script lang="ts">
	import ChatTabStrip from "./ChatTabStrip.svelte";
	/*
	 * The one chat panel: a project's, a page's, a sheet's, a doc's. Every chat here has the same composer, the same
	 * commands, the rings and the terminal; what differs by `doc` is its head (a doc's chats by tab) and where a message
	 * goes before its chat exists.
	 */
	import { auth, contextDefaults, getOrgState, preferences, viewport, type AgentProvider, type WorkspaceSession } from "./panel-env.ts";
	import type { ChatPin } from "#lib/workspace/chat-pin.ts";
	import MachineMenu from "#lib/workspace/MachineMenu.svelte";
	import { selectionRefs } from "#lib/workspace/context-ref.ts";
	import { onMount, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { openAccount } from "#lib/account/tabs.ts";
	import { projectResourcesUrl, settingsUrl } from "#lib/settings/tabs.ts";
	import { ChatList, ChatOwnerNote, ChatRail, ChatHead, EditProposalCard, Composer, ConfirmDialog, FiledCard, FilingRulesDialog, Icon, IconButton, PersonalDataPopover, Spinner, Status, type ComposerCommand } from "@yard/shared/ui";
	import { agentName, workspaceAgent } from "#lib/chat/agent-choice.svelte.ts";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import { chatCommands } from "#lib/chat/composer-commands.ts";
	import { ChatCompaction } from "#lib/chat/compaction.svelte.ts";
	import { chatPanelStatesOf } from "#lib/chat/chat-panel-states.ts";
	import { usageView } from "#lib/chat/usage.ts";
	import NextStepCards from "#lib/chat/NextStepCards.svelte";
	import DocChatsHead from "#lib/library/DocChatsHead.svelte";
	import { NEW_CHAT, type DocChatsState } from "#lib/library/doc-chats.svelte.ts";
	import type { LibraryState } from "#lib/library/library.svelte.ts";
	import { DEFAULT_FILING_RULES } from "@yard/shared/canvas";
	import { roomOf } from "#lib/chat/chat-room.ts";
	import AgentConnectDialogs from "#lib/chat/AgentConnectDialogs.svelte";

	import ChatFeed from "#lib/chat/ChatFeed.svelte";
	import SaveViewDialog from "#lib/views/SaveViewDialog.svelte";
	import { ViewSaver } from "#lib/views/save-view.svelte.ts";
	import { type FixPlace, updateHrefFor, type VaultFix, vaultFixFor } from "#lib/runners/settings-param.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { offersTerminal, showChatTerminal } from "#lib/chat/chat-terminal.ts";
	import { projectPreviews } from "#lib/container/previews.svelte.ts";
	import { projectViewHref } from "#lib/workspace/view-tabs.ts";
	import ConnectAgentCard from "#lib/chat/ConnectAgentCard.svelte";
	import SubagentView from "#lib/chat/SubagentView.svelte";
	import CompletedAgentsView from "#lib/chat/CompletedAgentsView.svelte";
	import MessageActions from "#lib/chat/MessageActions.svelte";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import { FilePeek } from "#lib/chat/file-peek.svelte.ts";
	import { MentionPeeks, mentionHost } from "#lib/chat/mention-peek.svelte.ts";
	import { githubLinksOf } from "#lib/github/links.svelte.ts";
	import { usePeekLayer } from "#lib/github/peek-layer.ts";
	import { Dictation } from "#lib/chat/dictation.svelte.ts";
	import { withImageComment } from "#lib/chat/image-viewer.svelte.ts";
	import { attachables } from "#lib/chat/attachables.ts";
	import { resourceMentions, studioMentions, type ResourceMention } from "#lib/chat/mentionables.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { chatComposerModel } from "#lib/chat/chat-composer.svelte.ts";
	import { DocEdits, placeBatches, type DocEdit as DocEditDto, type DocEditBatch } from "#lib/chat/doc-edits.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { ActionChatCards } from "#lib/actions/chat-cards.svelte.ts";
	import { blockedReason, checkBaseOf, fileHrefFor, fileSrcFor, limitHrefOf, pictureOf as pictureIn, signedInAgain, usageAccountOf } from "#lib/chat/chat-panel.ts";
	import ChatActionCards from "#lib/chat/ChatActionCards.svelte";
	import ChatComposerNotices from "#lib/chat/ChatComposerNotices.svelte";
	import ChatHeadActions from "#lib/chat/ChatHeadActions.svelte";
	import ChatMoreMenu from "#lib/chat/ChatMoreMenu.svelte";
	import ChatProjectContext from "#lib/chat/ChatProjectContext.svelte";
	import DocChatIntro from "#lib/chat/DocChatIntro.svelte";
	import DocRepoMenu from "#lib/chat/DocRepoMenu.svelte";
	import ChatSetupFailed from "#lib/chat/ChatSetupFailed.svelte";
	import DocProjectBar from "#lib/chat/DocProjectBar.svelte";

	interface Props {
		session: WorkspaceSession;
		/** The bar of the head (or ⇧⌘J): the panel is put away, leaving the chat button in the bottom bar. */
		onminimise?: () => void;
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
		/** A doc's chats: their tabs, each on the doc it was started on, with a new chat that exists from its first message. */
		doc?: { library: LibraryState; chats: DocChatsState; onask: (text: string) => void } | null;
		/** A phone's doc chats: full screen, with a close button. */
		onclose?: () => void;
	}

	let { session, onminimise = () => {}, shortcut, sheet = false, headless = false, expanded = false, ontogglefull, place, pin = null, fixed = false, collapsed = false, oncollapse, collapseShortcut, doc = null, onclose }: Props = $props();

	const workspace = $derived(session.workspace!);
	/** The open project whose chats are shown: null on the workspace's side of the room switch. */
	const docTab = $derived(doc?.chats.activeTab ?? null);
	const scope = $derived(doc ? (docTab?.kind === "project" ? { containerId: docTab.id } : null) : session.chatProject);
	/** Everyone's chats of the room shown (the workspace's, or the open place's), and the one shown. Each keeps its own messages and composer. */
	const tabs = $derived(session.chatTabs);
	const chat = $derived(doc ? (doc.chats.controller?.chat ?? null) : session.chat);
	/** A page with no chat of its own: what is written waits here until it starts a project. */
	let unplaced = $state(""); // ui-state: the composer's draft on a page with no chat
	/** A doc's new chat: what is written waits here until its first message makes it. */
	const draft = $derived(chat ? chat.draft : doc ? doc.chats.draft : unplaced);
	function setDraft(value: string) {
		if (chat) chat.draft = value;
		else if (doc) doc.chats.draft = value;
		else unplaced = value;
	}
	$effect(() => {
		const current = tabs;
		untrack(() => {
			if (!current.loaded) void current.load();
		});
	});
	/** A block's log ("Open its log" on a stat or a prototype): a room of its own, shown over the chats here until its back arrow. */
	const log = $derived(doc || session.chatScope ? null : session.blockLog);

	const tabList = $derived([
		...tabs.ordered.map((entry) => {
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
	let listing = $state(false); // ui-state: the chat list is shown in place of the feed
	function newChat() {
		listing = false;
		void tabs.create();
	}

	// Several chats of one's own: a new tab, closing one, and clearing the conversation shown.
	/** There is something in the chat shown that clearing would take away. */
	const clearable = $derived(!!chat && chat.mine && chat.loaded && !chat.running && (chat.messages.length > 0 || chat.queue.length > 0));
	/** Closing or clearing a chat with a conversation in it is asked first. */
	let confirming = $state<{ kind: "close" | "clear"; id: string } | null>(null); // ui-state: the confirmation that is open

	function closeTab(id: string) {
		const entry = tabs.chats.find((item) => item.id === id);
		if (entry && entry.messages > 0) confirming = { kind: "close", id };
		else void tabs.close(id);
	}

	function clearChat() {
		if (!chat?.id || !clearable) return;
		confirming = { kind: "clear", id: chat.id };
	}

	const compaction = new ChatCompaction({ toast: (text, tone) => session.toast(text, tone), clear: (id) => tabs.clear(id), controller: (id) => session.chats.controller(id, scope?.containerId ?? null), onnext: (id) => doc?.chats.show({ kind: "chat", id }) });
	const compacting = $derived(compaction.running);
	const compactChat = () => (chat && clearable ? compaction.compact(chat) : Promise.resolve());

	async function confirmed() {
		const ask = confirming;
		if (!ask) return;
		await (ask.kind === "clear" ? tabs.clear(ask.id) : tabs.close(ask.id));
		confirming = null;
	}
	const me = $derived(session.user.id);

	// What the conversation used, and the owner's plan limits (the API leaves those out for anyone else).
	let now = $state(Date.now()); // ui-state: a clock tick for the times shown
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
	// Shared by every chat panel of the workspace: the cards, the crew, agents working together and the agent accounts.
	const org = getOrgState();
	const { actions: actionsState, crew, together: togetherState, accounts } = untrack(() => chatPanelStatesOf(session, { name: () => org.org?.name ?? null, isAdmin: () => org.isAdmin }));
	const agent = untrack(() => workspaceAgent(session, accounts));
	let pickerAnchor = $state<HTMLElement | null>(null); // ui-state: the picker is open, hanging from this element

	onMount(() => void agent.load());
	// A "needs signing in again" notice turns into "Signed in again" as soon as the account is, also from another tab.
	onMount(() => agent.accounts.follow());

	/** The account the usage popover names, and whether a refused turn's account is signed in again. */
	const usageAccount = $derived(usageAccountOf(agent.accounts, chat?.usage?.limits?.accountId, agent.provider, session.workspace!.id));
	const signedIn = (provider: string | null, accountId: string | null) => signedInAgain(agent.accounts, session.workspace!.id, provider, accountId);

	// A project made from a spec card in this tab: the card says so before the chat hears it from the API.
	$effect(() => session.onSpecCreated((source, container) => actionsState.markCreated(source, container.id)));
	// The project's own "needs signing in again" bar signs in through this sidebar's dialog too.
	$effect(() => {
		if (doc) return;
		session.agentSignIn = { signIn: (provider, accountId) => actionsState.signIn(provider as AgentProvider, accountId ?? undefined), accounts: agent.accounts };
		return () => (session.agentSignIn = null);
	});
	const canAct = $derived(workspace.role !== "viewer");
	/** Whose room the panel shows: the band, the room switch and the composer's words. */
	const docTitle = $derived(doc ? (doc.library.current ? doc.library.current.title || "Untitled" : "this library") : "");
	/** The tab shown is not on the open doc: the notice over the reply box says where it is. */
	const detached = $derived(doc?.chats.detached ?? null);
	const room = $derived(doc ? roomOf({ workspace: { name: session.workspace?.name ?? "Workspace", org: org.org?.name ?? null }, doc: doc.library.current && doc.library.docId ? { id: doc.library.docId, title: docTitle } : null }) : session.chatRoomOf(org.org?.name ?? null));
	// A turn that waits in the runner's queue. An organization's or a person's own runner is theirs to load; an
	// official one is shared, so only an instance admin starts a turn ahead of its queue or changes its limit.
	const hostKind = $derived(workspace.runner?.kind ?? null);
	const official = $derived(hostKind === "official" || hostKind === "official-pro");
	const canStartNow = $derived(canAct && !!hostKind && (!official || !!auth.user?.isAdmin));
	const limitHref = $derived(limitHrefOf(workspace.runner, session.orgSlug, { instance: !!auth.user?.isAdmin, org: org.isAdmin }));
	// A runner without vault access cannot open the agent's sign-in: org admins approve it on the Runners page.
	// Official runners are granted on the spot (they are Yard's): no one approves them, so no link is offered.
	const fixPlace = (): FixPlace => ({ org: session.orgSlug ?? null, runner: workspace.runner ? { id: workspace.runner.id, kind: workspace.runner.kind } : null, admin: org.isAdmin, origin: page.url.origin });
	const vaultFix = (runnerId?: string | null): VaultFix | null => vaultFixFor(fixPlace(), runnerId);
	const vaultHref = $derived(org.isAdmin ? (vaultFix()?.href ?? null) : null);
	async function copyApproveLink(link: string) {
		if (await copyText(link)) session.toast("Link copied. Send it to an org admin: it opens the computer's vault approval.");
		else session.toast("Could not copy the link", "error");
	}
	// A runner too old to open sealed secrets is updated from its settings (admins of an org runner, the owner of a personal one).
	const updateHref = (runnerId?: string | null): string | null => updateHrefFor(fixPlace(), runnerId);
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
			if (doc || !current || navigating || (blocks.length === 0 && keepOnEmpty)) return;
			keepOnEmpty = false;
			current.setContext(blocks.map((block) => ({ id: block.id, label: session.titleOf(block).slice(0, 22) || "Untitled" })));
		});
	});

	// File names in the agent's messages open the file. Which names are files is read from the chat's
	// directory: the container's (with its worktrees), or the workspace home.
	const scopeContainer = $derived(scope ? (session.containerState?.byId(scope.containerId) ?? null) : null);
	/** A project's ports, read while the agent has work running in its box: what listens gets an Open button. */
	// The whole app as mods: Composer off reads the chat only (with the way to turn it on); Preview off drops its cards.
	const shell = useShell();
	const composerOff = $derived(!!shell?.featuresOff?.has("composer"));
	const previews = $derived(scope && !shell?.featuresOff?.has("preview") ? projectPreviews(scope.containerId) : null);
	const backgroundRunning = $derived(!!chat?.background.some((p) => p.state === "running"));
	/** Where the publish dialog sends someone: the runner's hosting settings, and the project's apps. */
	const publishHrefs = $derived({
		runners: `/${session.orgSlug}/runners${workspace.runner ? `?runner=${workspace.runner.id}&runner-tab=hosting` : ""}`,
		apps: scopeContainer ? projectViewHref(`/${session.orgSlug}/w/${workspace.slug}`, scopeContainer.slug, "apps") : undefined,
	});
	$effect(() => {
		if (previews && backgroundRunning) return previews.watch(true);
	});
	// A container chat without its container (deleted, or not loaded yet) has no directory to look in.
	// Nor has one the runner is still setting up: its directory and worktrees are asked for once its agent is at work.
	const scopeReady = $derived(!scopeContainer || scopeContainer.status !== "creating" || scopeContainer.agentState === "running" || scopeContainer.agentState === "awaiting_input");
	/** The project is still being set up (no agent at work yet): what is sent waits for its worktrees, and the composer says so. */
	const settingUp = $derived(!!scopeContainer && !scopeReady && !scopeContainer.error);
	/** Its setup failed: the chat says why under its header, with Retry. */
	const setupFailed = $derived(!!scopeContainer && scopeContainer.status === "creating" && scopeContainer.agentState === "error");
	const retryingSetup = $derived(!!scopeContainer && !!session.containerState?.isBusy(scopeContainer.id, "retry"));
	const retrySetup = () => (scopeContainer ? session.containerState?.retry(scopeContainer.id) : undefined);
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
	/** "Save to mod" on a view a reply drafted (docs/public/mods/views.md, "Views in a chat"). */
	const viewSaver = new ViewSaver(
		() => workspace.id,
		(id) => `${filesBase}/mods/${id}`,
		(href) => void goto(href),
	);
	const hrefOf = $derived(fileHrefFor(files, filesBase, scopeContainer?.slug ?? null));
	// A file link shows a short preview while the pointer rests on it.
	// Keyed on the slug, not the container: its other fields change while a card is open.
	const peekContainer = $derived(scopeContainer?.slug ?? null);
	const peek = $derived(files ? new FilePeek(workspace.id, peekContainer) : undefined);
	$effect(() => {
		const current = peek;
		return () => current?.dispose();
	});
	// Mentions in messages (docs, blocks, repositories, monitors, people) show a card on hover; a file's shows the file card.
	const mentions = $derived(new MentionPeeks(mentionHost({ session, workspaceId: workspace.id, base: filesBase, project: () => scopeContainer?.slug ?? null })));
	$effect(() => {
		const current = mentions;
		return () => current.hide();
	});
	/** Who `@Name` may name in this chat besides those who wrote in it: the people here now. */
	const mentionPeople = $derived(session.people.map((person) => ({ id: person.userId, name: person.name })));
	// Links to the workspace's repositories on GitHub show as chips with a card on hover.
	const github = $derived(githubLinksOf(workspace.id));
	$effect(() => {
		const current = github;
		return untrack(() => usePeekLayer(current));
	});
	const githubPlace = $derived({ base: filesBase, container: scopeContainer?.slug ?? null, worktrees: worktrees ? worktrees.split("\n") : [] });
	// Images and other media in a reply load from the chat's own directory, through the API, never from an address the reply names.
	const srcOf = $derived(scope && !scopeContainer ? undefined : fileSrcFor(files, scopeContainer?.slug ?? null, (path, container) => session.fileUrl(path, container)));
	const pictureOf = (path: string) => pictureIn(path, files, scopeContainer?.slug ?? null);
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
	const blocked = $derived(blockedReason({ composerOff, readOnlyDoc: !!doc?.library.readOnly, doc: doc ? { waiting: doc.chats.waiting } : null, chat, unplaced: room.id === null, role: workspace.role, ready: workspace.status === "ready", runnerOnline: session.runnerOnline }));

	// A project's conversation can be put on the workspace canvas as a chat-log block. Nothing does that by itself.
	// The text box grows to 40% of the window at most, and never so far that the feed gets less than 96px or Send is hidden.
	let frameHeight = $state(0); // ui-state: measured size
	let headHeight = $state(0); // ui-state: measured size
	let tabsHeight = $state(0); // ui-state: measured size
	/** What the composer area takes besides its text box: padding, the toolbar row and a line of context. */
	const COMPOSER_CHROME = 24 + 46 + 28;
	const composerMax = $derived(frameHeight > 0 ? Math.min(Math.round(frameHeight * 0.4), frameHeight - headHeight - tabsHeight - 96 - COMPOSER_CHROME) : undefined);

	/** The head's "…" menu: clearing the conversation, and starting one's own chat from someone else's. */
	let moreAnchor = $state.raw<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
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
		onclose?.();
		// A sheet (a phone, a pinned chat below its width) covers the panel: it is put away.
		if (viewport.narrow && !fixed) onminimise();
	}

	/** "A repository" in a doc's attach menu (`DocRepoMenu`). */
	let docRepoAnchor = $state.raw<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element

	// ── A project chat adds context: blocks from a board, a repository (`ChatProjectContext`) ──
	let repoMenuAnchor = $state.raw<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
	/** A project chat that can take more context: one this person may write in, of a project past its setting up. */
	const canChatLog = $derived(!!scopeContainer && canAct);
	const canAddContext = $derived(!!scopeContainer && canAct && scopeContainer.status !== "creating");
	const checkBase = $derived(checkBaseOf(session, scopeContainer, blocked !== null));
	let pickingBlocks = $state(false); // ui-state: the block picker is open

	function addContext(kind: "blocks" | "repository", anchor: HTMLElement) {
		if (kind === "blocks") pickingBlocks = true;
		else repoMenuAnchor = anchor;
	}

	/** The room as the composer says it; the workspace's reads what the account's defaults say (`place`), but not on a project's page, whose words are the project's. */
	const shownRoom = $derived(room.kind === "project" && !room.ownReads && place && place !== "this project" ? { ...room, reads: { what: "this project", after: `: ${place}.` } } : room);
	/** A project's page draws its context row over this chat (its chips, Add, drop): the composer does not say it again. */
	const contextRow = $derived(!!pin?.project && !!pin.inline && shownRoom.kind === "project");

	/** What the project of this room holds: its own blocks and repositories, which are not attached as links. */
	const roomHas = $derived(scopeContainer ? { blocks: new Set(scopeContainer.links), repos: new Set(scopeContainer.repos.map((repo) => repo.repoId)) } : {});

	/** The room's things the attach menu's search offers, the place's first. */
	const attach = $derived(
		attachables(shownRoom, {
			docs: (doc ? doc.library.docs : session.library?.library.docs) ?? [],
			blocks: !doc && session.canvasBlocks ? { entries: session.canvasBlocks, sheetId: session.chatLocation?.page === "canvas" ? (session.sheetId ?? null) : null, sheetName: session.chatLocation?.page === "canvas" && session.sheet?.name ? session.sheet.name : "Canvas" } : null,
			projects: session.containers.filter((c) => !c.closedAt).map((c) => ({ id: c.id, title: c.title, links: c.links, repoIds: c.repos.map((repo) => repo.repoId) })),
		}),
	);
	/** What `@` offers besides files: the room's own things first, then Resources as the sidebar lists them. */
	const sidebar = useSidebar();
	const atResources = $derived.by((): ResourceMention[] => {
		const first = attach.items.flatMap((item): ResourceMention[] => {
			const ref = item.inPlace ? attach.refOf(item.id) : null;
			return ref ? [{ id: item.id, label: item.label, group: item.badge, icon: item.icon, ref }] : [];
		});
		const side = sidebar();
		return [...resourceMentions(side ? { kinds: side.kinds, folders: side.folders } : null, { first, skip: shownRoom.id ? [`${shownRoom.kind}:${shownRoom.id}`] : [] }), ...studioMentions(session.studioAssets)];
	});

	function removeChip(id: string) {
		if (pin?.chips?.some((chip) => chip.id === id)) return pin.onremovechip?.(id);
		chat?.removeContext(id);
		session.deselect(id);
	}

	/** The cards of actions an agent called or changed in this chat. */
	const actionModel = new ActionChatCards(() => session.workspace!.id);
	$effect(() => untrack(() => actionModel.use()));

	// ── Composer extras: /commands, @files, dictation ───────────────────
	const dictation = new Dictation(() => session.workspace?.orgId ?? null);
	$effect(() => () => dictation.stop());
	/** The composer's queue, chips, files, drops, `@` files and dictation (`chatComposerModel`). */
	const composer = chatComposerModel({
		chat: () => chat,
		ensure: () => (doc ? doc.chats.ensureChat() : Promise.resolve(chat)),
		me: () => me,
		isOwner: () => session.isOwner,
		workspaceId: () => session.workspace!.id,
		room: () => shownRoom,
		roomHas: () => roomHas,
		root: () => (scopeContainer ? { scope: "container", container: scopeContainer.slug } : { scope: "workspace" }),
		blocked: () => blocked !== null,
		dictation: () => dictation,
		dictate: (append) => {
			setDraft(append(draft));
		},
		mentions: () => atResources,
		extraChips: () => (pin?.chips ?? []).map((chip) => ({ id: chip.id, label: chip.label })),
		agent: () => ({ provider: agent.provider, model: agent.model }),
		toast: (text) => session.toast(text),
	});
	/** The composer's own buttons, for the commands that stand for them. */
	let composerArea = $state<HTMLElement>(); // ui-state: the composer's element
	const composerButton = (name: string) => composerArea?.querySelector<HTMLElement>(`[data-composer-${name}]`) ?? null;
	const commands = $derived.by((): ComposerCommand[] => {
		const current = chat;
		return chatCommands({
			running: !!current?.running,
			stop: () => void current?.stop(),
			model: () => (pickerAnchor = composerButton("model")),
			attach: () => composerButton("picker")?.click(),
			screenshot: composer.props.onscreenshot,
			spec: session.canEdit && !doc ? () => specFromDraft() : undefined,
			newChat: doc ? () => doc.chats.newChat() : canAct ? () => void tabs.create() : undefined,
			newChatSummary: doc ? `Start another chat on ${docTitle}` : undefined,
			fork: current && canAct && !current.mine ? () => current.startOwn(agent.choice) : undefined,
			clear: clearable ? () => clearChat() : undefined,
			compact: clearable && canAct && !compacting ? () => void compactChat() : undefined,
			discard: () => clearComposer(),
		});
	});

	// ── Edits this chat's agent proposes to docs ──
	const docEdits = untrack(() => new DocEdits(session.workspace!.id, (text, tone) => session.toast(text, tone)));
	$effect(() => {
		const id = chat?.id;
		if (id) return untrack(() => docEdits.follow(id));
	});
	/** Each request's edits under the reply that made them; only what still waits (or the running turn's) at the end. */
	const editPlaces = $derived(placeBatches(docEdits.batches, chat?.messages ?? [], !!chat?.running));
	const editDoc = (batch: DocEditBatch) => (doc?.library.docId === batch.docId ? "this doc" : (session.sheets?.library.docs.find((one) => one.id === batch.docId)?.title ?? "a doc"));
	/** Add to context: the doc, and the words proposed, go in the context box, to start a project with. */
	function addEditToContext(edit: DocEditDto) {
		const title = session.sheets?.library.docs.find((one) => one.id === edit.docId)?.title ?? "Doc";
		session.work?.gather([{ kind: "doc", id: edit.docId, label: title }], [{ label: `Edit to ${title}`, text: `An edit proposed to ${title}:\n\n${edit.after}` }]);
	}

	// ── Agents working together ──
	onMount(() => void crew.load());
	const togetherProps = $derived({
		state: togetherState,
		crew,
		canAct: canAct && blocked === null,
		firstAgent: chat?.messages.findLast((message) => message.role === "agent")?.agent ? agentName(chat.messages.findLast((message) => message.role === "agent")!.agent!.provider) : "The agent",
		controller: (id: string) => session.chats.controller(id, scope?.containerId ?? null),
		onopen: (id: string) => (doc ? doc.chats.show({ kind: "chat", id }) : tabs.select(id)),
	});

	/** The rings and what they say, from what the API reports of this chat. */
	const usage = $derived(
		chat?.usage
			? usageView(chat.usage, {
					now,
					agentName: (provider) => agent.accounts.catalog.find((entry) => entry.provider === provider)?.name ?? provider,
					model: agent.modelName,
					account: usageAccount,
					oncompact: clearable && canAct && !compacting ? () => void compactChat() : undefined,
					onclear: clearable ? () => clearChat() : undefined,
				})
			: null,
	);

	/** `/spec …`: the work composer with a spec first, what follows the command as its text and the selection as context. */
	function specFromDraft() {
		if (!chat) return;
		session.work?.start({ mode: "work", specFirst: true, text: chat.draft.trim() || undefined, refs: selectionRefs(session) });
		chat.draft = "";
	}

	function clearComposer() {
		setDraft("");
		composer.clearFiles();
		if (!chat) return;
		for (const block of [...chat.monitors, ...chat.context, ...chat.dropped]) removeChip(block.id);
	}

	function answer() {
		const asking = chat?.openQuestions;
		if (chat && asking) void chat.answer(asking.questions, chat.answers, agent.choice, chat.note);
	}

	/** Where a doc's message is written: a chat with no doc yet is kept with it. */
	const where = $derived(doc?.library.docId ? { docId: doc.library.docId } : {});
	async function send(steer = false) {
		// A page with no chat of its own (Insights): what is asked starts a project.
		if (!doc && !chat && room.id === null) {
			const text = unplaced.trim();
			if (text && (pin?.ask ? await pin.ask(text, agent.choice) : await session.askNewProject(text))) unplaced = "";
			return;
		}
		const current = doc ? await doc.chats.ensureChat() : chat;
		if (!current) return;
		const choice = { ...agent.choice, ...where };
		if (steer) await current.steerDraft(choice);
		else await current.submit(choice);
	}

	// ── A doc's filed card: what the agent filed, by the library's rules ──
	let rulesOpen = $state(false); // ui-state: the filing rules are open
	let linked = $state.raw<ReadonlySet<string>>(new Set()); // ui-state: filed cards placed in the doc from here, their button shows it
	const ruleLines = $derived(
		(doc?.library.filingRules ?? "")
			.split("\n")
			.map((line) => line.replace(/^\s*[-*]\s*/, "").replace(/`/g, "").trim())
			.filter(Boolean),
	);
	const newDocChat = $derived(!!doc && (!docTab || doc.chats.active === NEW_CHAT));
	const docProject = $derived(doc && docTab?.kind === "project" ? doc.chats.projectOf(docTab.id) : null);
</script>

{#if headless}
	<!-- The chat button is drawn by PageChat; this keeps the chat loaded behind it. -->
{:else if collapsed && oncollapse && !doc}
	<!-- Collapsed: a rail of its chats, each with what its agent is doing. A chat opens the column on it. -->
	<ChatRail tabs={tabList} selected={selectedTab} shortcut={collapseShortcut} busy={tabs.working} onexpand={() => oncollapse(false)} onselect={(id) => (selectTab(id), oncollapse(false))} onnew={canAct ? () => (newChat(), oncollapse(false)) : undefined} />
{:else}
{#snippet chatActions()}
	<ChatHeadActions {chat} {canTerminal} onterminal={showTerminal} more={(canStartOwn || canClear || canChatLog) && !log} bind:moreAnchor oncollapse={oncollapse && !doc ? () => oncollapse(true) : undefined} {collapseShortcut} onminimise={!sheet && !fixed && !doc ? onminimise : undefined} {shortcut} {expanded} {ontogglefull} onclosesheet={sheet ? onminimise : undefined} />
{/snippet}

{#snippet editCard(batch: DocEditBatch)}
	<EditProposalCard
		doc={editDoc(batch)}
		edits={batch.edits}
		busy={docEdits.busy && (docEdits.busy === "all" || batch.edits.some((edit) => edit.id === docEdits.busy)) ? docEdits.busy : null}
		canEdit={session.canEdit}
		onaccept={(id) => void docEdits.accept(id)}
		onacceptall={() => void docEdits.acceptAll(batch.id)}
		onundo={(id) => void docEdits.undo(id)}
		onundoall={(ids) => void docEdits.undoMany(ids)}
		ondraft={session.work ? (id) => { const edit = batch.edits.find((one) => one.id === id); if (edit) addEditToContext(edit); } : undefined}
	/>
{/snippet}

{#snippet filed(message: import("#lib/chat/chat.svelte.ts").ChatMessageDto)}
	{@const library = doc!.library}
	<FiledCard
		rules={ruleLines}
		items={(message.filed?.items ?? []).map((item) => ({ id: item.blockId, title: item.title, folder: item.folder }))}
		doc={library.current?.title || null}
		linked={linked.has(message.id)}
		onrules={() => (rulesOpen = true)}
		onopen={(id) => library.openFile(id)}
		onlink={library.readOnly ? undefined : (ids) => {
			if (library.place(ids, "end")) linked = new Set([...linked, message.id]);
		}}
	/>
{/snippet}

{#if rulesOpen && doc}
	<FilingRulesDialog rules={doc.library.filingRules} defaults={DEFAULT_FILING_RULES} place={doc.library.host.homeName()} readOnly={doc.library.readOnly} onsave={(text) => (doc.library.setFilingRules(text), (rulesOpen = false))} onclose={() => (rulesOpen = false)} />
{/if}

<div class={["relative flex h-full min-h-0 w-full flex-col bg-(--panel)", doc && "border-l border-line"]} bind:clientHeight={frameHeight} data-sidebar={doc ? undefined : "right"} data-doc-chats={doc ? "" : undefined} aria-label={doc ? "Chats" : undefined} data-chat-status={chat?.status} data-chat-id={chat?.id} data-chat-mine={chat?.mine ? "" : undefined}>
	<!-- The band says whose room this is and holds the panel's buttons. It does not move the panel. -->
	<div class="flex-none" bind:clientHeight={headHeight}>
	{#if doc}
		<ChatHead kind={room.kind} tag={room.tag} name={room.name} path={room.path} placeId={room.id} subtitle={room.subtitle} live={!!chat?.running}>
			{#snippet actions()}
				{@render chatActions()}
				{#if onclose}<IconButton label="Close chats" onclick={onclose}><Icon name="x" size={20} /></IconButton>{/if}
			{/snippet}
		</ChatHead>
		<DocChatsHead chats={doc.chats} library={doc.library} {session} {oncollapse} {collapseShortcut} top={headHeight} />
	{:else if pin?.head}{@render pin.head()}{:else}
	<ChatHead kind={room.kind} tag={room.tag} name={room.name} path={room.path} placeId={room.id} subtitle={room.id === null ? (room.subtitle ?? pin?.title) : room.subtitle} live={!!chat?.running} {sheet} onback={room.back ? () => session.closeBlockLog() : undefined}>
		{#snippet extra()}
			{#if pin?.mark && pin.mark !== room.tag}<span class="flex-none rounded-(--r-2) border border-line px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-chat-mark>{pin.mark}</span>{/if}
			{#if pin?.status && !log}<span class="flex flex-none pr-1" data-chat-pin-status><Status variant="plain" label={pin.status.label} tone={pin.status.tone} /></span>{/if}
		{/snippet}
		{#snippet actions()}{@render chatActions()}{/snippet}
	</ChatHead>
	{/if}
	</div>

	{#if setupFailed && scopeContainer}
		<ChatSetupFailed error={scopeContainer.error} retrying={retryingSetup} onretry={canAct ? () => void retrySetup() : undefined} />
	{/if}

	{#if !doc && !log && !pin?.single && (tabList.length > 1 || (canAct && tabList.length > 0))}
		<div class={pin?.head ? "flex flex-none items-center border-b border-line [&>*:first-child]:min-w-0 [&>*:first-child]:flex-1" : "flex-none"} bind:clientHeight={tabsHeight}>
			<ChatTabStrip tabs={tabList} selected={selectedTab} busy={tabs.working} onselect={selectTab} onclose={canAct ? closeTab : undefined} onnew={canAct ? newChat : undefined} onlist={() => (listing = !listing)} {listing} refOf={(id) => ({ kind: "chat", id, label: tabList.find((tab) => tab.id === id)?.label ?? "Chat" })} />
			{#if pin?.head}<span class="flex flex-none items-center pr-2">{@render chatActions()}</span>{/if}
		</div>
	{/if}

	{#if newDocChat}
		<DocChatIntro {docTitle} onDoc={!!doc?.library.current} onask={(text) => doc?.onask(text)} />
	{:else if listing && tabList.length > 0}
		<ChatList tabs={tabList} selected={selectedTab} busy={tabs.working} onselect={selectTab} onclose={canAct ? closeTab : undefined} onnew={canAct ? newChat : undefined} />
	{:else if !chat}
		<div class="flex flex-1 items-center justify-center text-(--text-2)" data-chat-loading>
			{#if log?.error ?? tabs.error}<span class="px-[16px] text-center text-(length:--text-sm)/(--lh)">{log?.error ?? tabs.error}</span>{:else if !log && room.id === null}<span class="px-[16px] text-center text-(length:--text-sm)/(--lh)" data-chat-none>{room.intro || "What you ask here starts a project of its own, and its agent answers there."}</span>{:else if !log && tabs.loaded}<span class="px-[16px] text-center text-(length:--text-sm)/(--lh)" data-chat-none>Nothing to talk to here yet. Start a project and its agent answers there.</span>{:else}<Spinner size={12} />{/if}
		</div>
	{:else}
	<!-- A subagent's thread lies over the feed, which stays where it was scrolled to underneath. Some of it always shows. -->
	{#if docProject}
		<DocProjectBar project={docProject} onopen={() => void goto(`/${session.orgSlug}/w/${session.workspace!.slug}/c/${docProject.slug}`)} />
	{/if}
	<div class="relative flex min-h-24 flex-1 flex-col" data-chat-feed-area data-side-body={docTab?.kind}>
	<div class="flex min-h-0 flex-1 flex-col" inert={!!chat?.openSubagent || chat?.completedOpen}>
	{#key chat}
		{#if chat}
		<ChatFeed together={togetherProps} {chat} {me} intro={shownRoom.intro} docs={!!doc} filed={doc ? filed : undefined} onanswer={answer} fileHref={hrefOf} fileSrc={srcOf} onfileopen={fileOpened} {peek} {github} {mentions} people={mentionPeople} {githubPlace} {canStartNow} {limitHref} {memoryHref} canStopSubagents={blocked === null} runnerOnline={session.runnerOnline} testRuns={scopeContainer?.testRuns ?? []} {checkBase} {previews} {publishHrefs} images={imageActions} {vaultFix} oncopyvault={(link) => void copyApproveLink(link)} {updateHref} onsaveview={(source) => void viewSaver.open(source)} onsignin={(provider, accountId) => (provider ? actionsState.signIn(provider as AgentProvider, accountId ?? undefined) : void openAccount("agents"))} {signedIn}>
			{#snippet actionCards(message)}<ChatActionCards {message} {session} {actionModel} />{/snippet}
			{#snippet actions(message)}{#if doc}<NextStepCards {message} canAct={session.canEdit} investigation={actionsState.investigation} />{#if message.actions.some((action) => action.kind !== "next")}<MessageActions {message} state={actionsState} {canAct} skip={["next"]} />{/if}{:else}<MessageActions {message} state={actionsState} {canAct} />{/if}{/snippet}
			{#snippet after(message)}
				{#each editPlaces.under.get(message.id) ?? [] as batch (batch.id)}
					<div class="mt-2" data-doc-edit-batch={batch.id}>{@render editCard(batch)}</div>
				{/each}

			{/snippet}
			{#snippet notice()}
				{#each editPlaces.end as batch (batch.id)}
					<div data-doc-edit-batch={batch.id}>{@render editCard(batch)}</div>
				{/each}
				{#if chat?.problem?.code === "agent_not_connected"}
					<ConnectAgentCard state={actionsState} ready={agentReady} agentName={readyName} draft={chat.draft} sending={actionsState.sendingNow} error={actionsState.sendNowError} onsend={() => void actionsState.sendNow(chat, agent.choice)} ondismiss={() => actionsState.dismissNow(chat)} />
				{/if}
			{/snippet}
		</ChatFeed>
		{/if}
	{/key}
	</div>
	{#if chat?.completedOpen}
		<!-- The agents that have ended, each on a row of its own; a thread opened from here lies over the list and comes back to it. -->
		<div class="absolute inset-0 z-10 flex flex-col bg-(--panel)" inert={!!chat?.openSubagent} data-completed-view>
			<CompletedAgentsView {chat} />
		</div>
	{/if}
	{#if chat?.openSubagent}
		<div class="absolute inset-0 z-[11] flex flex-col bg-(--panel)" data-subagent-view>
			<SubagentView {chat} id={chat.openSubagent} canStop={blocked === null} fileHref={hrefOf} fileSrc={srcOf} githubPill={githubPlace ? (url, text) => github.pill(url, text, githubPlace) : undefined} referencePill={githubPlace ? (source) => github.referencePill(source, githubPlace) : undefined} />
		</div>
	{/if}
	</div>
	{/if}

	{#if (chat || doc || room.id === null) && !listing}
	<!-- Shrinks before the feed does: notes and context scroll in what is left, the box and its Send button always show. -->
	<div class="flex min-h-0 flex-col gap-[8px] border-t border-line p-[12px]" data-chat-composer-area data-chat-reply={doc ? "" : undefined} bind:this={composerArea}>
		<ChatComposerNotices {chat} {vaultHref} {blocked} {canAct} {detached} {docTitle} onshowdocchats={doc ? () => doc.chats.showDocChats() : undefined} onshowterminal={showTerminal} oneditcontext={!othersChat && !blocked && !contextRow ? pin?.oneditcontext : undefined} turnOnComposerHref={composerOff ? `${filesBase}/mods/composer` : undefined} />
		{#if othersChat}
		<!-- While "Start my chat" is asked (over this area), it is the one question: the note waits underneath. -->
		{#if chat && !chat.forkAsk}<ChatOwnerNote owner={chat.owner?.name ?? null} busy={chat.continuing} disabled={blocked !== null || chat.forking} oncontinue={() => void chat.continueInNew(agent.choice)} />{/if}
		{:else if !composerOff}
		<Composer
			room={shownRoom}
			roomShown={contextRow}
			{...composer.props}
			onremovechip={removeChip}
			{attach}
			onrepository={canAddContext && blocked === null ? (anchor) => addContext("repository", anchor) : doc && blocked === null ? (anchor) => (docRepoAnchor = anchor) : undefined}
			sources={canAddContext && blocked === null ? [{ id: "blocks", label: "Blocks into this project", icon: "square-dashed", run: () => addContext("blocks", composerButton("attach")!) }] : []}
			droppable={blocked === null}
			value={draft}
			sendLabel={pin?.sendLabel}
			rows={doc ? 1 : undefined}
			placeholder={blocked ? "Chat is read-only" : detached ? (detached.title ? `Reply in the chat on ${detached.title}…` : `Reply in this chat (not on ${docTitle})…`) : docProject ? `Message the ${docProject.title} project…` : chat && !chat.mine ? `Continue ${chat.owner?.name ?? "their"}'s chat…` : shownRoom.id === null && pin?.placeholder ? pin.placeholder : undefined}
			working={!!chat?.working && blocked === null}
			disabled={blocked !== null}
			busy={chat?.live?.queuedReason === "load" ? "Computer busy" : settingUp ? (scopeContainer?.setup ? `${scopeContainer.setup}…` : "Setting up the project…") : null}
			busyText={settingUp && chat?.live?.queuedReason !== "load" ? "Messages wait until its worktrees are ready, then go to the agent in order." : undefined}
			modelLabel={agent.modelName ?? agent.label}
			modelProvider={agent.provider}
			machine={pin?.machine ? { label: pin.machine.label, open: !!pin.machine.anchor, onpick: (anchor) => pin.machine!.toggle(anchor) } : null}
			oninput={setDraft}
			onsend={() => void send()}
			onstop={() => chat?.stop()}
			onpickmodel={(anchor) => (pickerAnchor = pickerAnchor ? null : anchor)}
			onsteer={blocked || !chat?.mine || chat.inTerminal || !chat.live?.canSteer ? undefined : () => void send(true)}
			{commands}
			maxHeight={doc ? 200 : composerMax}
			files={files?.paths ?? []}
			{usage}
		/>
		{#if composer.personal}<PersonalDataPopover {...composer.personal} />{/if}
		{/if}
	</div>
	{/if}
</div>
{/if}

<svelte:window onfocus={() => actionsState.refresh()} />

<ChatProjectContext {session} {chat} {scopeContainer} bind:repoMenuAnchor bind:pickingBlocks />

<AgentConnectDialogs state={actionsState} runnersHref={`/${session.orgSlug}/runners`} />

{#if viewSaver.source}
	<SaveViewDialog saver={viewSaver} />
{/if}

<DocRepoMenu workspaceId={workspace.id} doc={!!doc} bind:anchor={docRepoAnchor} onrefs={(refs) => composer.props.onrefs(refs)} />

{#if moreAnchor && chat}
	{@const current = chat}
	<ChatMoreMenu bind:anchor={moreAnchor} chat={current} blocked={blocked !== null} working={tabs.working} {clearable} onstartown={canStartOwn ? () => current.startOwn(agent.choice) : undefined} logged={canChatLog ? scopeContainer : null} onchatlog={(id) => void session.chatLogToCanvas(id)} onclear={canClear ? clearChat : undefined} />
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
{#if pin?.machine?.anchor}<MachineMenu choice={pin.machine} />{/if}
