<script lang="ts">
	/*
	 * An item's page (W9, W14, W17, W18): `/[org]/[scope]/items/KEY-n?tab=changes`. `ItemDetail` (the head with its ⋯,
	 * the tabs and the systems behind them) with no crumbs of its own: the shell's top bar shows them. `?tab=` follows
	 * the tab shown (`more:files`, `mod:<view>` for a mod's tab). An old key is replaced in the address with the item's
	 * key now. The head is a drag-link zone, and Mod+L links from this item. The panel shows its properties.
	 * An old project page's `?tab=` (W26) is replaced with the tab it became (`itemTabParam`).
	 */
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { dropStateOf } from "@yard/shared/ui";
	import { askContext } from "#lib/ask/ask-context.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import ItemDetail from "#lib/items/ItemDetail.svelte";
	import { ItemDetailState } from "#lib/items/item-detail.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { itemEntity, itemHref } from "#lib/items/format.ts";
	import { ItemPageState } from "#lib/items/item.svelte.ts";
	import { httpItemPage, itemTools } from "#lib/items/items-api.ts";
	import { itemTabParam } from "#lib/items/legacy-tabs.ts";
	import { dragLink } from "#lib/links/drag-link-app.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { undo } from "#lib/undo/undo.svelte.ts";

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

	const detail = new ItemDetailState(item, {
		org: () => slug,
		scope: () => scope,
		projects: () => scopes.projects,
		people: () => org.members.map((m) => ({ id: m.userId, name: m.name })),
		ontab: (value) => setTab(value),
		onmoved: (moved, to) => void goto(itemHref(slug, scope === "all" ? "all" : scopeOf(to), moved.key), { replace: true, reset: false }),
	});
	onDestroy(() => detail.dispose());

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

	function setTab(value: string | null) {
		item.setTab(value);
		const url = new URL(page.url.href);
		if (value) url.searchParams.set("tab", value);
		else url.searchParams.delete("tab");
		if (url.search !== page.url.search) void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}
</script>

<svelte:head><title>{item.item ? `${item.key} ${item.title}` : key} · Items</title></svelte:head>

<div class="item-page" data-item-page={item.key}>
	<ItemDetail
		{detail}
		org={slug}
		{scope}
		registry={viewRegistry}
		ontab={setTab}
		{renameRequest}
		{link}
		phone={viewport.phone}
		onbacktolist={() => void goto(`/${slug}/${scope}/items`)}
	/>
</div>

<style>
	.item-page {
		display: flex;
		flex: 1;
		flex-direction: column;
		/* The page is as high as its pane, which scrolls: the conversation scrolls inside, its composer always in sight. */
		height: 100%;
		min-height: 0;
	}
</style>
