<script lang="ts">
	/*
	 * An item's page (W9, W14, W17, W18): `/[org]/[scope]/items/KEY-n?tab=changes`. The object page's crumbs and ⋯
	 * over `ItemView`: the head (rename with F2, Start work, Close/Reopen, Delete), and the tabs; `?tab=` follows the
	 * tab shown (`more:files`, `mod:<view>` for a mod's tab). An old key is replaced in the address with the item's key
	 * now. The head is a drag-link zone, and Mod+L links from this item. The panel shows its properties.
	 * An old project page's `?tab=` (W26) is replaced with the tab it became (`itemTabParam`). The Canvas tab (A51) is
	 * the canvas of the item's container (`ItemCanvas`); its session is made only while that tab shows.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { dropStateOf, EmptyState } from "@yard/shared/ui";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import ItemCanvas from "#lib/canvas/ItemCanvas.svelte";
	import { canvasPage } from "#lib/canvas/canvas-page.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import ItemView from "#lib/items/ItemView.svelte";
	import { itemEntity, itemHref } from "#lib/items/format.ts";
	import { ItemPageState } from "#lib/items/item.svelte.ts";
	import { httpItemPage, httpItemRepos, itemTools } from "#lib/items/items-api.ts";
	import { ItemRepos } from "#lib/items/item-repos.svelte.ts";
	import { itemTabParam } from "#lib/items/legacy-tabs.ts";
	import { dragLink } from "#lib/links/drag-link-app.svelte.ts";
	import ObjectPage from "#lib/objects/ObjectPage.svelte";
	import { objectCrumbs, type ObjectMenuId } from "#lib/objects/object-page.svelte.ts";
	import { StartWorkState } from "#lib/patterns/start-work.svelte.ts";
	import { httpStartWork } from "#lib/patterns/start-work-api.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { undo } from "#lib/undo/undo.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { onDestroy } from "svelte";
	import { api, unwrap } from "#lib/api.ts";
	import { appComposer } from "#lib/composer/composer-app.ts";
	import { ComposerState, composerProps } from "#lib/composer/composer.svelte.ts";
	import ItemConversationView from "#lib/items/ItemConversation.svelte";
	import ItemNextStep from "#lib/items/ItemNextStep.svelte";
	import ItemRawView from "#lib/items/ItemRaw.svelte";
	import ItemScreens from "#lib/items/ItemScreens.svelte";
	import { ItemConversation } from "#lib/items/conversation.svelte.ts";
	import { httpItemConversation, ItemAgentSide } from "#lib/items/conversation-api.svelte.ts";
	import { ItemFollowUps } from "#lib/items/follow-up.svelte.ts";
	import { ItemOutputsView, latestTests } from "#lib/items/outputs.svelte.ts";
	import { httpOutputs } from "#lib/items/outputs-api.ts";
	import { ItemPlan } from "#lib/items/plan.svelte.ts";
	import { ItemPr } from "#lib/items/pr.svelte.ts";
	import { ItemRaw } from "#lib/items/raw.svelte.ts";
	import { httpItemPlan, httpItemPr } from "#lib/items/work-api.ts";

	const org = getOrgState();
	const panel = getPanelState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const key = $derived(page.params.key ?? "");
	const toast = (text: string, tone: "default" | "error" = "default") => void toasts.show(text, tone);

	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const ready = $derived(!!org.org?.id && scopes.loaded && project !== undefined);

	const item = new ItemPageState(httpItemPage({ undo, toast }), itemTools(toast), (next) => {
		const url = new URL(page.url.href);
		url.pathname = url.pathname.replace(/\/items\/[^/]+$/, `/items/${next}`);
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	});
	const start = new StartWorkState(httpStartWork);
	const repos = new ItemRepos(httpItemRepos(toast), () => item.item, (next) => item.take(next));

	let renameRequest = $state(0); // ui-state: F2 / ⌘K Rename / ⋯ Rename open the title's edit

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!ready || !org.org?.id || !key) return;
		const [orgId, ref, projectId] = [org.org.id, key, project?.id ?? null];
		untrack(() => void item.load(orgId, ref, projectId));
	});
	// `?tab=`: today's tabs as they are; an old page's tab is replaced in the address with the one it became.
	$effect(() => {
		const raw = page.url.searchParams.get("tab");
		const tab = itemTabParam(raw);
		if (tab === raw) item.setTab(raw);
		else untrack(() => setTab(tab));
	});
	$effect(() => {
		if (item.status === "ready" && item.item?.id) return untrack(() => item.follow());
	});
	$effect(() => {
		// Once per item: the agent accounts for Start work.
		if (item.item?.id && !item.deleted) untrack(() => void start.load());
	});

	// The right panel's Inspector: the item's properties; its Chat is about this item.
	$effect(() => {
		if (!panel || !item.item) return;
		return panel.setObject({ id: item.item.id, kind: "item", title: `${item.key} ${item.title}`, ref: `item:${item.key}`, href: page.url.pathname, props: item.props, comments: true });
	});

	// Ask looks at this item (W39), as docs/architecture.md "Ask context" shows.
	$effect(() => {
		const chips = item.item ? [{ ref: `item:${item.key}`, label: item.title, id: item.key, icon: "circle-dot" as const }] : [];
		return untrack(() => askContext.set("items.detail", chips));
	});

	// Drag-link: the head is a zone for things dropped on it, and Mod+L links from this item.
	const entity = $derived(item.item ? itemEntity(item.item) : null);
	const entityKey = $derived(entity ? `${entity.kind}:${entity.id}` : null);
	const workspace = $derived(item.container?.workspaceId ?? null);
	$effect(() => {
		if (!workspace || !entityKey) return;
		return dragLink.setSubject({ workspace, key: entityKey, title: `${item.key} ${item.title}`, candidates: () => [] });
	});
	const link = $derived(entityKey ? { target: entityKey, state: dropStateOf({ kind: "link", targetId: entityKey }, dragLink.session) } : null);

	$effect(() => commands.provide("rename", () => void (renameRequest += 1)));

	// W10: the item's conversation, the people's thread and the agent's chat in one stream, and its composer.
	const user = () => (auth.user ? { id: auth.user.id, name: auth.user.name } : null);
	const agentSide = new ItemAgentSide(user);
	const conv = new ItemConversation(httpItemConversation(), () => agentSide.chat(), () => "the agent");
	const composer = new ComposerState(appComposer({ workspace: () => workspace, conversation: () => conv.audience === "team" ? (conv.conversation?.id ?? null) : null, container: () => item.container?.slug ?? null }));
	const itemId = $derived(item.item?.id ?? null);
	$effect(() => {
		if (!itemId) return;
		const [id, cid] = [itemId, item.item?.containerId ?? null];
		untrack(() => {
			composer.setKey(`item:${id}`);
			void conv.load({ itemId: id, containerId: cid });
		});
	});
	$effect(() => {
		if (workspace && containerIdOf) {
			const [ws, cid] = [workspace, containerIdOf];
			untrack(() => void agentSide.open(ws, cid));
		}
	});
	const containerIdOf = $derived(item.container?.id ?? null);

	// W13: the Outputs tab's report, screenshots and recordings of the item's project, read when the tab opens.
	const outputs = new ItemOutputsView(httpOutputs(), () =>
		workspace && item.container && item.item
			? { workspaceId: workspace, container: item.container.slug, containerId: item.container.id, objectId: item.item.id, reportAt: item.detail?.outputs?.reportAt ?? null }
			: null,
	);
	const tests = $derived(latestTests(conv.stream.map((e) => (e.kind === "turn" ? e.card : null))));

	// Follow-ups go back into the conversation: a report's follow-up becomes a child item the team's thread links; a
	// failed run card puts what the agent should do next in the composer, to the agent, on the Conversation tab.
	const followUps = new ItemFollowUps(
		{
			create: (project, body) => unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project } }, body })) as never,
			note: (text) => conv.note(text),
			draft: (text) => {
				if (conv.hasAgent) conv.setAudience("agent");
				composer.input(composer.value.trim() ? `${composer.value.trim()}\n\n${text}` : text);
				setTab(null);
			},
			toast,
			href: (k) => itemHref(slug, scope, k),
		},
		() => item.item,
	);
	$effect(() => {
		if (item.tab === "outputs" && workspace && containerIdOf) untrack(() => void outputs.load());
	});

	// W12: the Plan tab (approve the agent's plan, skip a criterion). W16: the next step bar and the PR flow.
	const plan = new ItemPlan(httpItemPlan(), () => item.item, () => item.container, () => void item.refresh());
	const pr = new ItemPr(httpItemPr(() => slug), () => item.item, () => item.container, () => void item.refresh(), {
		ongit: () => setTab("changes"),
		oncriteria: () => setTab("plan"),
		ontakefiles: () => setTab("more:files"),
		onprs: (urls) => urls[0] && window.open(urls[0], "_blank", "noopener"),
		onclosed: () => toast(`Closed the work of ${item.key}`),
	}, (k) => itemHref(slug, scope, k));
	$effect(() => {
		if (itemId) untrack(() => void pr.loadBlockers());
	});
	const prs = $derived((item.container?.repos ?? []).flatMap((r) => (r.pr ? [{ url: r.pr.url, number: r.pr.number, repo: r.slug, state: r.pr.state }] : [])));

	// W19: Raw (⌥R) reads the item's bundle; Screens lists the prototypes its work links.
	const rawState = new ItemRaw(
		{ read: async (ws, path) => { const f = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws }, query: { scope: "workspace", path } } })); return f.binary ? null : f.content; } },
		() => (workspace && item.item?.bundlePath ? { workspaceId: workspace, bundlePath: item.item.bundlePath } : null),
	);
	function rawKey(event: KeyboardEvent) {
		if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === "KeyR") {
			const t = event.target as HTMLElement | null;
			if (t?.closest("input, textarea, [contenteditable='true']")) return;
			event.preventDefault();
			rawState.toggle();
		}
	}
	const protos = $derived((item.container?.linkedItems ?? []).filter((l) => l.kind === "prototype").map((l) => ({ id: l.id, title: l.label ?? "Prototype", href: `/${slug}/${scope}/prototypes/${encodeURIComponent(l.id)}` })));
	let implementing = $state<string | null>(null); // ui-state: the prototype whose Implement is starting
	async function implement(id: string) {
		implementing = id;
		await startWork();
		implementing = null;
	}

	onDestroy(() => {
		conv.dispose();
		agentSide.dispose();
	});

	// The Canvas tab (A51): the item's container's canvas, in its project (the item's own on the `all` scope). The
	// session opens only while the tab shows and the item has a container.
	const projectSlug = $derived(project?.slug ?? scopes.projects.find((p) => p.id === item.item?.projectId)?.slug ?? null);
	const containerId = $derived(item.item?.containerId ?? null);
	const canvasState = canvasPage(() => ({
		org: slug || null,
		project: item.tab === "canvas" && containerId ? projectSlug : null,
		user: auth.user ? { id: auth.user.id, name: auth.user.name, email: auth.user.email } : null,
		target: { container: containerId ?? "" },
	}));

	function setTab(value: string | null) {
		item.setTab(value);
		const url = new URL(page.url.href);
		if (value) url.searchParams.set("tab", value);
		else url.searchParams.delete("tab");
		if (url.search !== page.url.search) void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}

	async function startWork() {
		const it = item.item;
		if (!it) return;
		const result = await start.start(it.id);
		if (result) {
			toast(`Started work on ${item.key}`);
			void item.refresh();
		}
	}

	const filesHref = $derived(item.item?.bundlePath ? `/${slug}/${scope}/files/${item.item.bundlePath}` : null);
	const fileHref = (path: string) => (path ? `/${slug}/${scope}/files/${path}` : null);

	const menu = $derived<ObjectMenuId[]>(["rename", "share", "files", "history", ...(item.legacy ? [] : (["trash"] as const))]);
	function onmenu(id: ObjectMenuId) {
		if (id === "rename") renameRequest += 1;
		else if (id === "files" && filesHref) void goto(filesHref);
		else if (id === "trash") item.askDelete();
		else if (id === "share") void navigator.clipboard?.writeText(page.url.href).then(() => toast("Copied the link"));
		else if (id === "history") setTab("more:files");
	}

	const crumbs = $derived(
		objectCrumbs({
			project: project ? { name: project.name, href: `/${slug}/${scope}` } : null,
			app: { label: "Items", href: `/${slug}/${scope}/items` },
			title: item.item ? `${item.key} ${item.title}` : key,
		}),
	);
</script>

<svelte:head><title>{item.item ? `${item.key} ${item.title}` : key} · Items</title></svelte:head>
<svelte:window onkeydown={rawKey} />

<ObjectPage {crumbs} {menu} menuLabel="Item settings" {onmenu}>
	<div class="item-page" data-item-page={item.key}>
		<ItemView
			page={item}
			{repos}
			{start}
			{renameRequest}
			{link}
			childHref={(child) => itemHref(slug, scope, child)}
			{fileHref}
			{filesHref}
			ontab={setTab}
			onstart={() => void startWork()}
			oncopy={() => void navigator.clipboard?.writeText(item.key).then(() => toast(`Copied ${item.key}`))}
			onerror={(text) => toast(text, "error")}
			onbacktolist={() => void goto(`/${slug}/${scope}/items`)}
			{plan}
			rawOpen={rawState.open}
			onanswer={() => setTab(null)}
			phone={viewport.phone}
			{outputs}
			{tests}
			onfollowup={(title, detail) => void followUps.fromReport(title, detail)}
		>
			{#snippet conversation()}
				<ItemConversationView
					entries={conv.stream}
					status={conv.status}
					error={conv.error}
					live={conv.live}
					audience={conv.audience}
					hasAgent={conv.hasAgent}
					me={auth.user?.id ?? null}
					{fileHref}
					workspaceId={workspace}
					onaudience={(to) => conv.setAudience(to)}
					onretry={() => itemId && void conv.load({ itemId, containerId: item.item?.containerId ?? null })}
					composer={composerProps(composer)}
					onsend={() => void composer.submit((m) => conv.send(m))}
					phone={viewport.phone}
					onapprovediff={() => setTab("changes")}
					onfollowup={(card) => followUps.fromRun(card)}
				/>
			{/snippet}
			{#snippet nextStep()}
				{#if item.container}
					<ItemNextStep next={pr} title={item.title} {prs} closedAt={item.container.closedAt} onreopen={() => void item.reopenBox()} reopening={item.busy === "move"} />
				{/if}
			{/snippet}
			{#snippet screens()}
				<ItemScreens {protos} canImplement={!item.closed && !start.starting} {implementing} onrefine={(id) => void goto(`/${slug}/${scope}/prototypes/${encodeURIComponent(id)}?refine=1`)} onimplement={(id) => void implement(id)} />
			{/snippet}
			{#snippet raw()}
				<ItemRawView status={rawState.status} files={rawState.files} error={rawState.error} {fileHref} onretry={() => void rawState.load(true)} onclose={() => rawState.toggle(false)} />
			{/snippet}
			{#snippet canvas()}
				{#if containerId}
					<ItemCanvas page={canvasState} phone={viewport.phone} narrow={viewport.narrow} />
				{:else}
					<EmptyState title="No canvas yet" icon="layout-dashboard">This item has no box of its own yet, so it has no canvas. Start work to give it one.</EmptyState>
				{/if}
			{/snippet}
			{#snippet mods()}
				{#if workspace}
					<ViewSlot registry={viewRegistry} workspaceId={workspace} slot="project.tab" context={{ project: item.container }} fill open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
				{/if}
			{/snippet}
		</ItemView>
	</div>
</ObjectPage>

<style>
	.item-page {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
</style>
