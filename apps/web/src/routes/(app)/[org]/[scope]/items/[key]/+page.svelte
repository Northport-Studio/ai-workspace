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
	import ItemCanvas from "#lib/canvas/ItemCanvas.svelte";
	import { canvasPage } from "#lib/canvas/canvas-page.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import ItemView from "#lib/items/ItemView.svelte";
	import { itemEntity, itemHref } from "#lib/items/format.ts";
	import { ItemPageState } from "#lib/items/item.svelte.ts";
	import { httpItemPage, itemTools } from "#lib/items/items-api.ts";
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
		return panel.setObject({ id: item.item.id, kind: "item", title: `${item.key} ${item.title}`, ref: item.key, href: page.url.pathname, props: item.props, comments: true });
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

<ObjectPage {crumbs} {menu} menuLabel="Item settings" {onmenu}>
	<div class="item-page" data-item-page={item.key}>
		<ItemView
			page={item}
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
		>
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
