/*
 * The systems behind an item's views (W9–W19), made once for the item's page and the list's split detail so both show
 * the same item: Start work, the conversation (the people's thread and the agent's chat, its composer), the Plan tab,
 * the next step bar and PR flow, Outputs and the last tests, follow-ups, Raw (⌥R), Screens' Implement, the Canvas
 * tab; and the ⋯ menu's Copy link, Open worktree in editor, Move to project and Stop the agent.
 * The route makes it during its setup (its effects follow the item `ItemPageState` loads) and disposes it with the page;
 * `ItemDetail.svelte` draws it.
 */

import { untrack } from "svelte";
import { goto } from "$app/navigation";
import type { Item, Project } from "@yard/shared/contract";
import { agentName } from "@yard/shared/ui";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { api, unwrap } from "#lib/api.ts";
import type { AppsView } from "#lib/apps/apps.svelte.ts";
import { canvasPage } from "#lib/canvas/canvas-page.svelte.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
import { scopeOf } from "#lib/files/scope.ts";
import { ExampleEmbeds } from "#lib/research/examples/example-embeds.svelte.ts";
import type { WorktreeGit } from "#lib/code/git.svelte.ts";
import { StartWorkState } from "#lib/patterns/start-work.svelte.ts";
import { gitItemRequest } from "#lib/project/start-requests.ts";
import { StartWorkDialog } from "#lib/project/start-work-dialog.svelte.ts";
import { httpStartWorkDialog } from "#lib/project/start-work-dialog-api.ts";
import { httpStartWork } from "#lib/patterns/start-work-api.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { TerminalList } from "#lib/terminal/list.svelte.ts";
import { ItemConversation } from "./conversation.svelte.ts";
import { httpItemConversation, ItemAgentSide } from "./conversation-api.svelte.ts";
import { ItemFollowUps } from "./follow-up.svelte.ts";
import { followItem, ItemIds, type ItemTarget } from "./item-follow.svelte.ts";
import { itemHref } from "./format.ts";
import type { ItemPageState } from "./item.svelte.ts";
import { ItemLabels } from "./item-labels.svelte.ts";
import { ItemRepos } from "./item-repos.svelte.ts";
import { httpItemLabels, httpItemRepos } from "./items-api.ts";
import { ItemOutputsView, latestTests } from "./outputs.svelte.ts";
import { httpOutputs } from "./outputs-api.ts";
import { ItemPlan } from "./plan.svelte.ts";
import { ItemPr } from "./pr.svelte.ts";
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
	/** The org's projects: the item's own (its canvas, its code) and the others it can move to. */
	projects: () => readonly Project[];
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
	readonly agentSide = new ItemAgentSide(() => (auth.user ? { id: auth.user.id, name: auth.user.name } : null));
	readonly conv: ItemConversation;
	readonly composer: ComposerState;
	readonly outputs: ItemOutputsView;
	readonly followUps: ItemFollowUps;
	readonly plan: ItemPlan;
	readonly pr: ItemPr;
	readonly raw: ItemRaw;
	/** The Description block at the top (wave 21). */
	readonly description: ItemDescriptionState;
	/** Research examples the conversation links to, opened in place (wave 21). */
	readonly examples = new ExampleEmbeds();
	readonly canvas: ReturnType<typeof canvasPage>;
	/** Make item from the Changes tab's branch or its pull request: the one create path (`StartWorkDialog`, `ItemCreate.from`). */
	readonly makeItem: StartWorkDialog;
	/** The prototype whose Implement is starting. */
	implementing = $state<string | null>(null);

	/** Make item from a repository's branch on the Changes tab, or its pull request once there is one. */
	makeItemFrom(git: WorktreeGit): void {
		this.makeItem.compose(gitItemRequest(git.source));
	}

	readonly #ids: ItemIds;
	get workspace(): string | null {
		return this.#ids.workspace;
	}
	get itemId(): string | null {
		return this.#ids.itemId;
	}
	get containerId(): string | null {
		return this.#ids.containerId;
	}
	get boxId(): string | null {
		return this.#ids.boxId;
	}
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
	/** The agent on it, by name ("Claude"): the conversation says who answers. */
	get agentLabel(): string {
		const provider = this.item.container?.agent.provider;
		return provider ? agentName(provider) : this.start.choice ? agentName(this.start.choice.agent) : "the agent";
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
		this.#ids = new ItemIds(item);
		this.repos = new ItemRepos(httpItemRepos(toast), () => item.item, (next) => item.take(next));
		this.labels = new ItemLabels(httpItemLabels(toast), () => item.item, (next) => item.take(next));
		this.conv = new ItemConversation(httpItemConversation(), () => this.agentSide.chat(), () => this.agentLabel);
		this.composer = new ComposerState(
			appComposer({
				workspace: () => this.workspace,
				conversation: () => (this.conv.audience === "team" ? (this.conv.conversation?.id ?? null) : null),
				container: () => item.container?.slug ?? null,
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
				draft: (text) => {
					if (this.conv.hasAgent) this.conv.setAudience("agent");
					this.composer.input(this.composer.value.trim() ? `${this.composer.value.trim()}\n\n${text}` : text);
					ontab(null);
				},
				toast,
				href: (k) => itemHref(input.org(), input.scope(), k),
			},
			() => item.item,
		);
		// W12: the Plan tab (approve the agent's plan, skip a criterion). W16: the next step bar and the PR flow.
		this.plan = new ItemPlan(httpItemPlan(), () => item.item, () => item.container, () => void item.refresh());
		this.pr = new ItemPr(
			httpItemPr(() => input.org()),
			() => item.item,
			() => item.container,
			() => void item.refresh(),
			{
				ongit: () => ontab("changes"),
				oncriteria: () => ontab("plan"),
				ontakefiles: () => ontab("more:files"),
				onprs: (urls) => urls[0] && window.open(urls[0], "_blank", "noopener"),
				onclosed: () => toast(`Closed the work of ${item.key}`),
			},
			(k) => itemHref(input.org(), input.scope(), k),
		);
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
		// The Canvas tab (A51): the item's container's canvas, in its project. The session opens only while the tab shows
		// and the item has a container.
		this.canvas = canvasPage(() => ({
			org: input.org() || null,
			project: item.tab === "canvas" && this.containerId ? (this.own?.slug ?? null) : null,
			user: auth.user ? { id: auth.user.id, name: auth.user.name, email: auth.user.email } : null,
			target: { container: this.containerId ?? "" },
		}));

		followItem(item, this.#ids, {
			accounts: () => void this.start.load(),
			open: (target) => this.#open(target),
			outputs: () => void this.outputs.load(),
			reread: () => {
				void this.pr.loadBlockers();
				void this.conv.catchUp();
				if (this.agentSide.status === "failed") void this.#openAgent();
			},
		});
		// I started another chat in the box: the conversation goes on in that one.
		$effect(() => {
			if (this.agentSide.chosen) untrack(() => void this.agentSide.show());
		});
	}

	#target: ItemTarget | null = null;

	#open(target: ItemTarget | null): void {
		this.#target = target;
		if (!target) {
			this.conv.clear();
			this.agentSide.close();
			return;
		}
		this.composer.setKey(`item:${target.itemId}`);
		// Drawn once both are in, so the turns do not push the messages down after.
		void this.conv.load({ itemId: target.itemId, containerId: target.containerId }, this.#openAgent());
	}

	/** The agent's chat, when the item has a box. */
	#openAgent(): Promise<void> {
		const target = this.#target;
		if (target?.containerId) return this.agentSide.open(target.projectId, target.containerId);
		this.agentSide.close();
		return Promise.resolve();
	}

	/** "Try again" in the conversation. */
	retryConversation(): void {
		if (this.conv.status === "error") this.#open(this.#target);
		else void this.#openAgent();
	}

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

	async startWork(): Promise<void> {
		const it = this.item.item;
		if (!it) return;
		const result = await this.start.start(it.id);
		if (result) {
			toast(`Started work on ${this.item.key}`);
			void this.item.refresh();
		}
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

	copyLink(): void {
		const href = new URL(itemHref(this.input.org(), this.input.scope(), this.item.key), location.origin).href;
		void copyText(href).then((ok) => (ok ? toast("Copied the link") : toast("Could not copy the link", "error")));
	}

	error(text: string): void {
		toast(text, "error");
	}

	dispose(): void {
		this.conv.dispose();
		this.agentSide.dispose();
		this.examples.dispose();
	}
}
