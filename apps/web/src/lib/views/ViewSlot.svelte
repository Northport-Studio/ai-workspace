<script lang="ts">
	/**
	 * A slot of the app (`sidebar.section`, `project.tab`, `doc.block`, …): draws every view registered for it, each
	 * with its own data and action runner. Pages place it; mods fill it.
	 */
	import { ConfirmDialog, ViewRenderer, type FrameApi, type ViewHost } from "@yard/shared/ui";
	import type { ViewSlot as Slot } from "@yard/shared/view";
	import { onDestroy } from "svelte";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";

	import { frameApi } from "./frame-api.ts";
	import { FrameComposer } from "./frame-compose.svelte.ts";
	import FrameComposeSheet from "./FrameComposeSheet.svelte";
	import { FrameTicket } from "./frame-ticket.svelte.ts";
	import FrameTicketLayer from "./FrameTicketLayer.svelte";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { inWorkspace, moduleRef, type ModContext } from "#lib/mods/modules.ts";
	import { MODULES } from "#lib/mods/shipped.ts";
	import { ViewActions } from "./actions.svelte.ts";
	import { dragRow } from "./row-drag.ts";
	import { ViewData, type ViewContext } from "./data.svelte.ts";
	import { readModKv, readModPrefs, writeModKv, writeModPrefs } from "./mods.svelte.ts";
	import type { RegisteredView, ViewRegistry } from "./registry.svelte.ts";

	interface Props {
		/** The views the app knows (`viewRegistry`), from the route. */
		registry: ViewRegistry;
		workspaceId: string;
		slot: Slot;
		context?: ViewContext;
		/** Only this view (a tab picked by key); all that fit the slot when unset. */
		only?: string;
		/** Each view fills the slot's height (a page); otherwise views stack at their own height. */
		fill?: boolean;
		/** These views in place of the registry's (a page drawn before the mods are read). */
		entries?: RegisteredView[];
		showTitle?: boolean;
		theme?: "light" | "dark";
		open: (ref: unknown) => void;
		askAgent?: (name: string, args: Record<string, unknown>) => void;
		/** A custom element's script URL from the mod's files (plan 3); without it, frames say the file is missing. */
		frameScript?: (mod: string, src: string) => { url: string; origin: string | null } | null;
		/** The workspace, for what frames open in the app (the picker, the start box, a ticket's doc); none in a slot alone. */
		session?: ProjectContext | null;
		/** List rows drag out as their entities (a sidebar peek's, onto a ticket). */
		dragRows?: boolean;
	}

	let { registry, workspaceId, slot, context = {}, only, fill = false, entries, showTitle = false, theme = "light", open, askAgent, frameScript, session = null, dragRows = false }: Props = $props();

	const views = $derived(entries ?? registry.forSlot(slot).filter((v) => !only || v.key === only));


	/** The same view read again (the mods loaded again, a page's shipped view replaced by the one that is on): keep what is drawn. */
	const sameView = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

	interface Live {
		data: ViewData;
		actions: ViewActions;
		/** The mod as its modules and frames see it: its key–value cache and its actions, as the person. */
		mod: ModContext;
		/** What its frames reach (`yard.query`, `yard.call`, …). */
		frame: FrameApi;
		/** The sidebar its frames write in (`yard.compose`). */
		composer: FrameComposer;
		/** The picker and task docs its frames open (`yard.pick`, `yard.doc`, …). */
		ticket: FrameTicket;
	}
	const live = new Map<string, Live>();

	function liveOf(entry: RegisteredView): Live {
		let found = live.get(entry.key);
		if (found && sameView(found.data.view, entry.view)) return found;
		found?.data.destroy();
		found?.ticket.destroy();
		// What the mod lists in its manifest and what the view adds: a frame calls and reads under both. Read at each
		// call, not kept: the view is kept across reloads of the mods, and its mod's needs are set again on each.
		const needs = () => [...new Set([...registry.needs(entry.mod), ...(entry.view.needs ?? [])])];
		const actions = new ViewActions({
			workspaceId,
			mod: entry.mod,
			get needs() {
				return needs();
			},
			entity: () => context.entity,
			project: () => context.project,
			open,
			askAgent,
		});
		// A mod's view keeps the person's picks in the mod's cache, so they follow them; Yard's own keep them here.
		const store =
			entry.mod === "core" || entry.core
				? undefined
				: {
						read: () => readModPrefs(workspaceId, entry.mod, entry.key, context.project),
						write: (prefs: Record<string, unknown>) => writeModPrefs(workspaceId, entry.mod, entry.key, prefs, context.project),
						kv: (key: string, scope: "member" | "project" | "org") => readModKv(workspaceId, entry.mod, key, scope, context.project),
						mod: entry.mod,
					};
		const data = new ViewData(workspaceId, entry.view, () => context, (name, args) => actions.read(name, args), store);
		const mod: ModContext = {
			id: entry.mod,
			workspaceId,
			kv: {
				get: (key, scope = "member") => readModKv(workspaceId, entry.mod, key, scope, context.project),
				set: (key, value, scope = "member") => writeModKv(workspaceId, entry.mod, key, value, scope, context.project),
			},
			run: (action, args = {}) => actions.run({ action }, args),
		};
		const composer = new FrameComposer(workspaceId);
		const ticket = new FrameTicket(workspaceId, () => session);
		const frame = frameApi({
			workspaceId,
			mod: entry.mod,
			needs,
			actions,
			// The signed-in person, as the host's context gives them (every page and slot passes `me`).
			me: () => {
				const me = context.me as ({ id: string; name: string; isAdmin?: boolean } | null | undefined);
				return me ? { id: me.id, name: me.name, admin: me.isAdmin === true } : null;
			},
			// A mod names addresses under the workspace (`/c/x`); the app's routes are under `/<org>/w/<workspace>`.
			open: (href) => {
				const to = inWorkspace(href, page.url.pathname);
				if (to) void goto(to);
			},
			compose: (spec, submit, signal) => composer.compose(spec, submit, signal),
			ticket,
		});
		found = { data, actions, mod, frame, composer, ticket };
		live.set(entry.key, found);
		return found;
	}

	function hostOf(entry: RegisteredView, it: Live): ViewHost {
		return {
			onaction: (action, args) => void it.actions.run(action, args),
			onopen: (row) => open(row),
			ondragrow: dragRows ? dragRow : undefined,
			get selection() {
				return it.data.selection;
			},
			onselect: (source, ids) => it.data.select(source, ids),
			onbind: (name, value) => it.data.bind(name, value),
			markdown: (text) => renderMarkdown(text),
			frameScript: (src) => frameScript?.(entry.mod, src) ?? null,
			frameHtml: (src) => registry.frame(entry.mod, src),
			frameApi: it.frame,
			frameNetwork: registry.network(entry.mod),
			component: (name) => registry.component(name, entry.mod),
			// Yard's own pages, by dynamic import; the part for the address the person is at.
			module: (src, args) => moduleRef(MODULES, src, page.url.pathname, it.mod, args),
			// Yard's own views keep nothing in a mod's cache: they have none.
			kv: entry.mod === "core" || entry.core ? undefined : { get: (key, scope) => it.mod.kv.get(key, scope), set: (key, value, scope) => it.mod.kv.set(key, value, scope) },
			theme,
			get busy() {
				return it.actions.busy;
			},
		};
	}

	onDestroy(() => {
		for (const it of live.values()) it.data.destroy(), it.ticket.destroy();
		live.clear();
	});
</script>

{#each views as entry (entry.key)}
	{@const it = liveOf(entry)}
	<div class={["min-w-0", fill && "flex min-h-0 flex-1 flex-col"]} data-slot={slot} data-mod={entry.mod}>
		<ViewRenderer view={entry.view} scope={it.data.scope} host={hostOf(entry, it)} {showTitle} {fill} loading={it.data.loading} error={it.data.error} />
	</div>
	{#if it.actions.confirming}
		{@const ask = it.actions.confirming}
		<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="accent" onconfirm={() => it.actions.answer(true)} oncancel={() => it.actions.answer(false)} data-dialog="view-confirm" />
	{/if}
	{#if it.composer.current}
		<FrameComposeSheet draft={it.composer.current} files={it.composer.files} references={it.composer.references} />
	{/if}
	<FrameTicketLayer ticket={it.ticket} {session} />
{/each}
