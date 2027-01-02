/*
 * The systems behind an item's views (W9–W19), made once for the item's page and the list's split detail so both show
 * the same item: Start work, the conversation (the people's thread and the agent's chat, its composer), the Plan tab,
 * the next step bar and PR flow, Outputs and the last tests, follow-ups, Raw (⌥R), Screens' Implement; and
 * the ⋯ menu's Copy link, Open worktree in editor, Move to project and Stop the agent.
 * The route makes it during its setup (its effects follow the item `ItemPageState` loads) and disposes it with the page;
 * `ItemDetail.svelte` draws it.
 */
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import type { AutomationSummary, Item, ItemPatch, Project } from "@yard/shared/contract";
import { agentName } from "@yard/shared/ui";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { api, unwrap } from "#lib/api.ts";
import type { AppsView } from "#lib/apps/apps.svelte.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import type { ComposerModelProps } from "#lib/composer/sources.svelte.ts";
import { AttachedThings } from "#lib/chat/attached.svelte.ts";
import type { AgentChoice } from "#lib/chat/chat-model.ts";
import { startStage } from "#lib/chat/stage.ts";
import type { TriggerChar } from "#lib/composer/triggers.ts";
import type { ComposerSuggestion } from "#lib/composer/types.ts";
import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
import { scopeOf } from "#lib/files/scope.ts";
import { ExampleEmbeds } from "#lib/research/examples/example-embeds.svelte.ts";
import type { WorktreeGit } from "#lib/code/git.svelte.ts";
import { menuChoices, type StartChoice, StartWorkState } from "#lib/patterns/start-work.svelte.ts";
import { gitItemRequest } from "#lib/project/start-requests.ts";
import { StartWorkDialog } from "#lib/project/start-work-dialog.svelte.ts";
import { httpStartWorkDialog } from "#lib/project/start-work-dialog-api.ts";
import { httpStartWork } from "#lib/patterns/start-work-api.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { TerminalList } from "#lib/terminal/list.svelte.ts";
import { ItemConversation, shownStatus, turnProvider } from "./conversation.svelte.ts";
import type { StepFolder } from "./step-path.ts";
import { httpItemConversation, ItemAgentSide } from "./conversation-api.svelte.ts";
import { ItemFollowUps } from "./follow-up.svelte.ts";
import { itemHref } from "./format.ts";
import type { ItemPageState } from "./item.svelte.ts";
import { ItemLabels } from "./item-labels.svelte.ts";
import { ItemRepos } from "./item-repos.svelte.ts";
import { httpItemLabels, httpItemRepos } from "./items-api.ts";
import { ItemOutputsView, latestTests } from "./outputs.svelte.ts";
import { httpOutputs } from "./outputs-api.ts";
import { ItemPlan } from "./plan.svelte.ts";
import { automationActions, automationBar, isWorking, itemStep, MADE_KINDS } from "./item-step.ts";
import { ItemPr, type NextStepView } from "./pr.svelte.ts";
import { ItemRaw } from "./raw.svelte.ts";
import { ItemDescriptionState } from "./description.svelte.ts";
import { rawFileUrl } from "#lib/code/roots.ts";
import { insideProject } from "#lib/container/report-reader.svelte.ts";
import { httpItemPlan, httpItemPr } from "./work-api.ts";

export type ItemPage = ItemPageState<AppsView, ProjectPreviews, TerminalList>;

export interface ItemDetailInput {
	/** The org's slug and the page's scope (`all` or a project's key). */
	org: () => string;
	scope: () => string;
	/** The org's projects: the item's own (its code) and the others it can move to. */
	projects: () => readonly Project[];
	/** The org's people: who `@` offers in a message to the team, and who the item can be assigned to. */
	people: () => readonly { id: string; name: string }[];
	/** A tab chosen from inside (a follow-up drafted, a PR step): the page keeps it in its address, or not. */
	ontab: (value: string | null) => void;
	/** The item moved to another project. Default: go to it there. */
	onmoved?: (moved: Item, project: Project) => void;
}

const toast = (text: string, tone: "default" | "error" = "default") => void toasts.show(text, tone);

export class ItemDetailState {
	readonly start = new StartWorkState(httpStartWork);
	readonly repos: ItemRepos;
	readonly labels: ItemLabels;
	readonly agentSide = new ItemAgentSide(
		() => (auth.user ? { id: auth.user.id, name: auth.user.name } : null),
		() => this.#replyChoice(),
	);
	readonly conv: ItemConversation;
	readonly composer: ComposerState;
	readonly outputs: ItemOutputsView;
	readonly followUps: ItemFollowUps;
	readonly plan: ItemPlan;
	readonly pr: ItemPr;
	/** What the item asks for now: the bar over the composer and the head's one action. */
	readonly next: NextStepView;
	readonly raw: ItemRaw;
	/** The description, at the top of the conversation (wave 21). */
	readonly description: ItemDescriptionState;
	/** Research examples the conversation links to, opened in place (wave 21). */
	readonly examples = new ExampleEmbeds();
	/** Make item from the Changes tab's branch or its pull request: the one create path (`StartWorkDialog`, `ItemCreate.from`). */
	readonly makeItem: StartWorkDialog;
	/** The prototype whose Implement is starting. */
	implementing = $state<string | null>(null);

	/** Make item from a repository's branch on the Changes tab, or its pull request once there is one. */
	makeItemFrom(git: WorktreeGit): void {
		this.makeItem.compose(gitItemRequest(git.source));
	}

	/*
	 * Which item and box these are, as derived values: the item and its container are read again, as new objects, at
	 * every event of the item (each step of a running turn). What follows an id must run when the id changes, never
	 * when only the object around it did, or the conversation starts over while it is being read.
	 */
	readonly workspace: string | null = $derived.by(() => this.item.container?.workspaceId ?? null);
	readonly itemId: string | null = $derived.by(() => this.item.item?.id ?? null);
	readonly containerId: string | null = $derived.by(() => this.item.item?.containerId ?? null);
	readonly boxId: string | null = $derived.by(() => this.item.container?.id ?? null);
	private readonly boxSlug: string | null = $derived.by(() => this.item.container?.slug ?? null);
	private readonly itemProject: string | null = $derived.by(() => this.item.item?.projectId ?? null);
	get me(): string | null {
		return auth.user?.id ?? null;
	}
	/** The item's own project. */
	get own(): Project | null {
		return this.input.projects().find((p) => p.id === this.item.item?.projectId) ?? null;
	}
	/** The projects for Move to project. */
	get projects(): { id: string; name: string }[] {
		return this.input.projects().map((p) => ({ id: p.id, name: p.name }));
	}
	/** Another agent, or account, picked in the composer for this item's next message. */
	#picked = $state.raw<StartChoice | null>(null);
	/** The agent working on the item: who wrote its last turn. */
	get #working(): string | null {
		const turns = this.agentSide.chat()?.messages ?? [];
		for (let i = turns.length - 1; i >= 0; i--) {
			const provider = turnProvider(turns[i]!);
			if (provider) return provider;
		}
		return this.item.container?.agent.provider ?? null;
	}
	/** Who a message to the agent goes to: the one picked, else the one working on it, else the one that would start. */
	readonly replyTo: StartChoice | null = $derived.by(() => {
		if (this.conv.starts) return this.start.choice;
		const working = this.#working;
		return this.#picked ?? this.start.choices.find((c) => !c.expired && c.agent === working) ?? this.start.choice;
	});
	#replyChoice(): AgentChoice {
		const to = this.replyTo;
		if (!to) return {};
		return { provider: to.agent as AgentChoice["provider"], ...(this.#picked ? { accountId: to.accountId } : {}) };
	}
	/** An agent has said something here. */
	readonly spoke: boolean = $derived.by(() => this.conv.stream.some((e) => e.kind === "turn" && e.role === "agent"));
	/** The first message waits for the box, or its turn has not said anything yet. */
	get waking(): boolean {
		const it = this.item.item;
		return !!it && !this.spoke && (this.start.starting || isWorking(it) || it.status === "queued" || this.item.container?.status === "creating" || !!this.agentSide.controller?.queue.length);
	}
	/** What the agent is at, at every moment from Start to its answer: the box first, then its turn. */
	get live(): ItemConversation["live"] {
		const turn = this.conv.live;
		const it = this.item.item;
		if (!it || !this.waking || turn?.text || turn?.card) return turn;
		const box = this.item.container;
		return { text: "", step: startStage({ starting: this.start.starting, status: it.status, hasBox: !!this.containerId, box: box && { status: box.status, repos: box.repos }, turn: turn?.step ?? null }) };
	}
	/** `@` in the composer: the people a message to the team can name, or the agents one to the agent can bring in. */
	#suggest(char: TriggerChar, query: string): ComposerSuggestion[] {
		if (char !== "@") return [];
		const q = query.toLowerCase();
		if (this.conv.audience === "agent") {
			const agents = new Map(this.start.choices.filter((c) => !c.expired).map((c) => [c.agent, agentName(c.agent)]));
			return [...agents].filter(([, name]) => name.toLowerCase().includes(q)).map(([id, name]) => ({ id: `a:${id}`, label: name, token: `@${name.toLowerCase()} `, icon: "bot" }));
		}
		return this.input
			.people()
			.filter((p) => p.name.toLowerCase().includes(q))
			.map((p) => ({ id: `p:${p.id}`, label: p.name, token: `@${p.name.replace(/\s+/g, "")} `, icon: "user" }));
	}
	get people(): readonly { id: string; name: string }[] {
		return this.input.people();
	}
	/** The cards of what its chats made or are attached to. */
	readonly things = new AttachedThings({
		notify: (text, tone) => toast(text, tone),
		place: () => {
			const own = this.own;
			return own ? { project: own.id, org: this.input.org(), scope: scopeOf(own) } : null;
		},
	});
	/** A field of the item changed on its Details tab. */
	async set(body: ItemPatch): Promise<void> {
		const it = this.item.item;
		if (!it) return;
		try {
			this.item.take(await this.item.deps.patch(it.id, body));
		} catch (err) {
			toast(err instanceof Error ? err.message : "It could not be saved", "error");
		}
	}
	/** The composer's model picker, for this item alone: a pick elsewhere does not change who works here. */
	get model(): ComposerModelProps | null {
		const to = this.replyTo;
		if (!to) return null;
		const accounts = menuChoices(this.start.choices);
		return {
			value: { agent: to.agent, account: to.account, owner: to.owner },
			accounts,
			showAccount: new Set(accounts.map((a) => a.account)).size > 1,
			onchange: (v) => {
				if (this.conv.starts) this.start.pick(v);
				else this.#picked = this.start.choices.find((c) => !c.expired && c.agent === v.agent && c.account === v.account) ?? null;
			},
		};
	}
	/** The agent a message goes to, by name ("Claude"): each turn names its own. */
	get agentLabel(): string {
		const provider = this.replyTo?.agent ?? this.#working;
		return provider ? agentName(provider) : "the agent";
	}
	/** Loading until it is known whether there is an agent to write to: nothing switches once it shows. */
	get convStatus(): ItemConversation["status"] {
		const chat = this.agentSide.controller;
		return shownStatus(this.conv.status, { box: !!this.containerId, looked: this.agentSide.looked, chat: chat && { loaded: chat.loaded, failed: !!chat.error } });
	}
	/** Where its agents work, for the paths their run cards show. */
	readonly folder: StepFolder | null = $derived.by(() => {
		const box = this.item.container;
		return box ? { slug: box.slug, repos: box.repos.map((r) => r.repoSlug) } : null;
	});
	/** The automation this item's agent wrote, once there is one. */
	automation = $state.raw<Pick<AutomationSummary, "id" | "title" | "enabled"> | null>(null);
	async #findAutomation(project: string, item: string): Promise<void> {
		const list = await unwrap(api.GET("/v1/projects/{project}/automations", { params: { path: { project } } })).catch(() => null);
		if (list && this.itemId === item) this.automation = (list.automations as AutomationSummary[]).find((a) => a.madeBy?.id === item) ?? null;
	}
	get tests(): ReturnType<typeof latestTests> {
		return latestTests(this.conv.stream.map((e) => (e.kind === "turn" ? e.card : null)));
	}
	get prs() {
		return (this.item.container?.repos ?? []).flatMap((r) => (r.pr ? [{ url: r.pr.url, number: r.pr.number, repo: r.slug, state: r.pr.state }] : []));
	}
	get protos(): { id: string; title: string; href: string }[] {
		return (this.item.container?.linkedItems ?? [])
			.filter((l) => l.kind === "prototype")
			.map((l) => ({ id: l.id, title: l.label ?? "Prototype", href: `/${this.input.org()}/${this.input.scope()}/prototypes/${encodeURIComponent(l.id)}` }));
	}
	get filesHref(): string | null {
		const path = this.item.item?.bundlePath;
		return path ? `/${this.input.org()}/${this.input.scope()}/files/${path}` : null;
	}
	/** Its first worktree in Code, in the item's own project. */
	get editorHref(): string | null {
		const box = this.item.container;
		const repo = box?.repos.find((r) => r.mode === "worktree");
		const own = this.own;
		const scope = own ? scopeOf(own) : this.input.scope();
		return box && repo ? `/${this.input.org()}/${scope}/code?root=${encodeURIComponent(`worktree:${box.slug}:${repo.repoSlug}`)}` : null;
	}

	constructor(
		readonly item: ItemPage,
		private readonly input: ItemDetailInput,
	) {
		const ontab = input.ontab;
		this.repos = new ItemRepos(httpItemRepos(toast), () => item.item, (next) => item.take(next));
		this.labels = new ItemLabels(httpItemLabels(toast), () => item.item, (next) => item.take(next));
		this.conv = new ItemConversation(httpItemConversation(), () => this.agentSide.chat(), () => this.agentLabel, () => (this.canBegin ? (text) => this.#begin(text) : null), () => this.convStatus === "loading" && !!this.containerId);
		this.composer = new ComposerState(
			appComposer({
				workspace: () => this.workspace,
				conversation: () => (this.conv.audience === "team" ? (this.conv.conversation?.id ?? null) : null),
				container: () => item.container?.slug ?? null,
				suggest: (char, query) => this.#suggest(char, query),
			}),
		);
		// W13: the Outputs tab's report, screenshots and recordings of the item's project, read when the tab opens.
		this.outputs = new ItemOutputsView(httpOutputs(), () =>
			this.workspace && item.container && item.item
				? { workspaceId: this.workspace, container: item.container.slug, containerId: item.container.id, objectId: item.item.id, reportAt: item.detail?.outputs?.reportAt ?? null }
				: null,
		);
		// Follow-ups go back into the conversation: a report's follow-up becomes a child item the team's thread links; a
		// failed run card puts what the agent should do next in the composer, to the agent, on the Conversation tab.
		this.followUps = new ItemFollowUps(
			{
				create: (project, body) => unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project } }, body })) as never,
				note: (text) => this.conv.note(text),
				draft: (text) => this.#draftForAgent(text),
				toast,
				href: (k) => itemHref(input.org(), input.scope(), k),
			},
			() => item.item,
		);
		// W12: the Plan tab (approve the agent's plan, skip a criterion). W16: the next step bar and the PR flow.
		this.plan = new ItemPlan(httpItemPlan(), () => item.item, () => item.container, () => void item.refresh(), (id) => this.pr.act(id));
		this.pr = new ItemPr(
			httpItemPr(() => input.org()),
			() => item.item,
			() => item.container,
			() => void item.refresh(),
			{
				ongit: () => ontab("changes"),
				oncriteria: () => ontab("plan"),
				ontakefiles: () => (this.filesHref ? void goto(this.filesHref) : ontab("files")),
				oncontinue: () => this.#draftForAgent("Continue with what is left."),
				onprs: (urls) => urls[0] && window.open(urls[0], "_blank", "noopener"),
				onclosed: () => toast(`${item.key} is done`),
			},
			(k) => itemHref(input.org(), input.scope(), k),
		);
		this.next = this.#nextStep();
		const projectId = () => item.item?.projectId ?? null;
		this.makeItem = new StartWorkDialog(
			httpStartWorkDialog(projectId, {
				toast: (text, tone, action) => void toasts.show(text, tone, action),
				open: (made) => void goto(itemHref(input.org(), input.scope(), made.key)),
			}),
			projectId,
		);
		// W19: Raw (⌥R) reads the item's bundle.
		this.raw = new ItemRaw(
			{
				read: async (ws, path) => {
					const f = await unwrap(api.GET("/v1/projects/{ws}/fs/file", { params: { path: { ws }, query: { scope: "workspace", path } } }));
					return f.binary ? null : f.content;
				},
			},
			() => (this.workspace && item.item?.bundlePath ? { workspaceId: this.workspace, bundlePath: item.item.bundlePath } : null),
		);
		this.description = new ItemDescriptionState(
			{
				save: (id, body, base) => item.deps.patch(id, { body, bodyVersion: base }),
				refresh: () => item.refresh(),
				toast,
			},
			() => ({ itemId: item.item?.id ?? null, description: item.detail?.description ?? null, canEdit: !!item.item && !item.deleted }),
		);

		// The outputs are read again when there are others, or a newer report: not at every change of the item.
		const outputsKey = $derived(JSON.stringify(item.detail?.outputs ?? null));
		$effect(() => {
			// Once per item: the agent accounts for Start work.
			if (this.itemId && !item.deleted) untrack(() => void this.start.load());
		});
		$effect(() => {
			if (!this.itemId) return;
			const [id, cid] = [this.itemId, this.containerId];
			untrack(() => {
				this.#picked = null;
				this.automation = null;
				this.composer.setKey(`item:${id}`);
				void this.conv.load({ itemId: id, containerId: cid });
			});
		});
		$effect(() => {
			const [ws, id] = [this.itemProject, this.itemId];
			const org = item.item?.orgId;
			if (ws && id && org) untrack(() => this.agentSide.follow(ws, org, id));
		});
		$effect(() => {
			// The item names its box: its chats are read at once, not after the box itself, which is measured first.
			const [ws, cid] = [this.itemProject, this.containerId];
			if (!ws || !cid) return untrack(() => this.agentSide.leave());
			// Until my own chat of the box is there, each change of the item may be the one that made it.
			if (!this.agentSide.settled) void item.item;
			untrack(() => void this.agentSide.open(ws, cid));
		});
		// A turn that ended with nothing to push may have written an automation: then that is what to open.
		const wrote = $derived(!!this.itemId && !!item.item && !isWorking(item.item) && !!this.pr.bar && MADE_KINDS.has(this.pr.bar.kind));
		$effect(() => {
			const [project, id] = [this.workspace, this.itemId];
			if (wrote && project && id) untrack(() => void this.#findAutomation(project, id));
		});
		// The files its agents' words can name: those of its box, or of the project's home without one.
		$effect(() => this.#files?.use());
		$effect(() => this.#files?.setWorktrees((item.container?.repos ?? []).flatMap((r) => (r.mode === "worktree" ? [r.repoSlug] : []))));
		$effect(() => {
			if (item.tab !== "outputs" || !this.workspace || !this.boxId) return;
			void outputsKey;
			untrack(() => void this.outputs.load());
		});
		$effect(() => {
			// Read again with the item: a blocker done meanwhile lets the merge go.
			if (item.detail) untrack(() => void this.pr.loadBlockers());
		});
	}

	/** The pull request flow's step, or the item's own where that one has nothing to say (`item-step.ts`). */
	#nextStep(): NextStepView {
		const { item, pr, start } = this;
		// A box without a word from its agent is still being made ready: nothing was done in it yet.
		const waits = $derived(!!item.container && !item.container.closedAt && !!pr.bar && MADE_KINDS.has(pr.bar.kind) && !this.spoke);
		const own = $derived(waits && item.item?.status !== "done" ? "none" : item.item ? itemStep({ item: item.item, box: item.container ?? (this.containerId ? { unstarted: false } : null), startLabel: this.startLabel, canStart: !start.choices.length || !!start.choice, starting: start.starting }) : "none");
		const box = $derived(own === "box");
		const step = $derived(typeof own === "string" ? null : own);
		const made = $derived(box && pr.bar && MADE_KINDS.has(pr.bar.kind) ? this.automation : null);
		const bar = $derived(made && pr.bar ? automationBar(pr.bar, made) : pr.bar);
		const actions = $derived(made ? automationActions(pr.actions) : pr.actions);
		return {
			get bar() {
				return box ? bar : step;
			},
			get actions() {
				return box ? actions : (step?.actions ?? []);
			},
			get blocked() {
				return box ? pr.blocked : null;
			},
			get blockers() {
				return box ? pr.blockers : [];
			},
			get busy() {
				return pr.busy ?? (start.starting ? "start" : null);
			},
			get error() {
				return box ? pr.error : null;
			},
			get dialog() {
				return pr.dialog;
			},
			get closed() {
				return box && pr.closed;
			},
			act: (id) => {
				if (id === "start") return this.startWork();
				if (id === "mark-done") return item.close();
				if (id === "plan") return this.input.ontab("plan");
				if (id === "open-automation") return this.automation && goto(`/${this.input.org()}/${this.input.scope()}/automations/${encodeURIComponent(this.automation.id)}`);
				return pr.act(id);
			},
			queue: (options) => pr.queue(options),
			confirmClose: () => pr.confirmClose(),
			cancel: () => pr.cancel(),
		};
	}

	/** The box's files as Chat lists them: a closed box has none to link. */
	readonly #files = $derived.by(() => {
		const project = this.itemProject;
		const slug = this.boxSlug;
		return project && !this.item.container?.closedAt ? chatFilesOf(project, slug) : null;
	});
	/**
	 * Where a piece of text in the conversation leads when it names a file that exists (`scripts/check.py`, `README.md`);
	 * null for anything else in code marks (`WEBHOOK_URL`, `python3`). An item's box is a folder of its project's files.
	 */
	textHref = (text: string): string | null => {
		const hit = this.#files?.resolve(text);
		if (!hit) return null;
		const at = [this.boxSlug, hit.root, hit.path].filter(Boolean).join("/");
		return `/${this.input.org()}/${this.input.scope()}/files/${at.split("/").map(encodeURIComponent).join("/")}?view`;
	};
	fileHref = (path: string): string | null => (path ? `/${this.input.org()}/${this.input.scope()}/files/${path}` : null);
	/**
	 * Where a path in the conversation or the description loads from (pictures, a model, a video): `~/workspace/…` and
	 * paths of an item without a box from the project's home, the rest from the item's box.
	 */
	fileSrc = (path: string): string | null => {
		const projectId = this.item.item?.projectId;
		if (!projectId || !path) return null;
		const box = this.item.container;
		if (path.startsWith("~/workspace/")) return rawFileUrl(projectId, { scope: "workspace" }, path.slice("~/workspace/".length));
		const plain = path.replace(/^(\.\/)+/, "");
		if (!insideProject(plain)) return null;
		return box ? rawFileUrl(projectId, box.closedAt ? { scope: "workspace" } : { scope: "container", container: box.slug }, box.closedAt ? `.archived/${box.slug}/${plain}` : plain) : rawFileUrl(projectId, { scope: "workspace" }, plain);
	};
	childHref = (key: string): string => itemHref(this.input.org(), this.input.scope(), key);

	/** ⌥R outside a field opens or closes Raw. */
	rawKey = (event: KeyboardEvent): void => {
		if (!event.altKey || event.metaKey || event.ctrlKey || event.code !== "KeyR") return;
		const t = event.target as HTMLElement | null;
		if (t?.closest("input, textarea, [contenteditable='true']")) return;
		event.preventDefault();
		this.raw.toggle();
	};

	/** An agent can be started from the conversation: the item has none yet, and there is an account to use. */
	get canBegin(): boolean {
		return !this.containerId && !this.item.closed && !this.item.deleted && !!this.start.choice;
	}

	/** "Plan with Claude": what starting does, as it is set. */
	get startLabel(): string {
		return `${this.start.planFirst ? "Plan" : "Start"} with ${agentName(this.start.choice?.agent ?? "claude")}`;
	}

	/**
	 * The first words to the agent of an item nobody works on: they go in the item's description, which is what the
	 * agent is given, and the work starts.
	 */
	async #begin(text: string): Promise<boolean> {
		const it = this.item.item;
		if (!it) return false;
		const description = this.item.detail?.description ?? null;
		const before = description?.body.trim() ?? "";
		if (text && !before.endsWith(text)) {
			await this.item.deps.patch(it.id, { body: [before, text].filter(Boolean).join("\n\n"), bodyVersion: description?.version ?? 0 });
		}
		if (await this.startWork()) return true;
		void this.item.refresh();
		throw new Error(this.start.error ?? "The work could not be started.");
	}

	/** Puts words for the agent in the composer, on the Conversation tab, for the person to send. */
	#draftForAgent(text: string): void {
		if (this.conv.hasAgent) this.conv.setAudience("agent");
		this.composer.input(this.composer.value.trim() ? `${this.composer.value.trim()}\n\n${text}` : text);
		this.input.ontab(null);
	}

	/** ⋯ Description: opens its editor at the top of the conversation. */
	editDescription(): void {
		this.input.ontab(null);
		this.description.edit();
	}

	async startWork(): Promise<boolean> {
		const it = this.item.item;
		if (!it) return false;
		const result = await this.start.start(it.id);
		if (!result) {
			toast(this.start.error ?? "The work could not be started", "error");
			return false;
		}
		toast(result.outcome === "queued" ? `${this.item.key} is queued` : `Started work on ${this.item.key}`);
		void this.item.refresh();
		return true;
	}

	async implement(id: string): Promise<void> {
		this.implementing = id;
		await this.startWork();
		this.implementing = null;
	}

	async stopAgent(): Promise<void> {
		const id = this.boxId;
		if (!id) return;
		try {
			await unwrap(api.POST("/v1/containers/{id}/stop", { params: { path: { id } } }));
			toast(`Stopped the agent on ${this.item.key}`);
			void this.item.refresh();
		} catch (err) {
			toast(err instanceof Error ? err.message : "The agent could not be stopped", "error");
		}
	}

	async moveTo(projectId: string): Promise<void> {
		const id = this.itemId;
		const to = this.input.projects().find((p) => p.id === projectId);
		if (!id || !to) return;
		try {
			const moved = (await unwrap(api.POST("/v1/items/{id}/move-project", { params: { path: { id } }, body: { projectId } }))) as Item;
			toast(`Moved ${this.item.key} to ${to.name} as ${moved.key}`);
			if (this.input.onmoved) this.input.onmoved(moved, to);
			else void goto(itemHref(this.input.org(), scopeOf(to), moved.key));
		} catch (err) {
			toast(err instanceof Error ? err.message : "The item could not be moved", "error");
		}
	}

	copyKey(): void {
		const key = this.item.key;
		void copyText(key).then((ok) => (ok ? toast(`Copied ${key}`) : toast("Could not copy the key", "error")));
	}

	/** The item's address, or that of one message of its conversation. */
	copyLink(message?: string): void {
		const href = new URL(`${itemHref(this.input.org(), this.input.scope(), this.item.key)}${message ? `#m-${message}` : ""}`, location.origin).href;
		void copyText(href).then((ok) => (ok ? toast("Copied the link") : toast("Could not copy the link", "error")));
	}

	copyText(text: string): void {
		void copyText(text).then((ok) => (ok ? toast("Copied the message") : toast("Could not copy the message", "error")));
	}

	error(text: string): void {
		toast(text, "error");
	}

	dispose(): void {
		this.conv.dispose();
		this.agentSide.dispose();
		this.examples.dispose();
		this.things.dispose();
	}
}
