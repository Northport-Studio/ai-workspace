<script lang="ts">
	/**
	 * A slot of the app (`sidebar.section`, `project.tab`, `doc.block`, …): draws every view registered for it, each
	 * with its own data and action runner. Pages place it; mods fill it.
	 */
	import { ConfirmDialog, ViewRenderer, type ViewHost } from "@yard/shared/ui";
	import type { ViewSlot as Slot } from "@yard/shared/view";
	import { onDestroy } from "svelte";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { ViewActions } from "./actions.svelte.ts";
	import { ViewData, type ViewContext } from "./data.svelte.ts";
	import { readModKv, readModPrefs, writeModPrefs } from "./mods.svelte.ts";
	import type { RegisteredView, ViewRegistry } from "./registry.svelte.ts";

	interface Props {
		/** The views the app knows (`viewRegistry`), from the route. */
		registry: ViewRegistry;
		workspaceId: string;
		slot: Slot;
		context?: ViewContext;
		/** Only this view (a tab picked by key); all that fit the slot when unset. */
		only?: string;
		showTitle?: boolean;
		theme?: "light" | "dark";
		open: (ref: unknown) => void;
		askAgent?: (name: string, args: Record<string, unknown>) => void;
		/** A custom element's script URL from the mod's files (plan 3); without it, frames say the file is missing. */
		frameScript?: (mod: string, src: string) => { url: string; origin: string | null } | null;
	}

	let { registry, workspaceId, slot, context = {}, only, showTitle = false, theme = "light", open, askAgent, frameScript }: Props = $props();

	const views = $derived(registry.forSlot(slot).filter((v) => !only || v.key === only));

	interface Live {
		data: ViewData;
		actions: ViewActions;
	}
	const live = new Map<string, Live>();

	function liveOf(entry: RegisteredView): Live {
		let found = live.get(entry.key);
		if (found && found.data.view === entry.view) return found;
		found?.data.destroy();
		const actions = new ViewActions({ workspaceId, mod: entry.mod, needs: entry.view.needs, entity: () => context.entity, project: () => context.project, open, askAgent });
		// A mod's view keeps the person's picks in the mod's cache, so they follow them; Yard's own keep them here.
		const store =
			entry.mod === "core"
				? undefined
				: {
						read: () => readModPrefs(workspaceId, entry.mod, entry.key, context.project),
						write: (prefs: Record<string, unknown>) => writeModPrefs(workspaceId, entry.mod, entry.key, prefs, context.project),
						kv: (key: string, scope: "member" | "project" | "org") => readModKv(workspaceId, entry.mod, key, scope, context.project),
						mod: entry.mod,
					};
		const data = new ViewData(workspaceId, entry.view, () => context, (name, args) => actions.read(name, args), store);
		found = { data, actions };
		live.set(entry.key, found);
		return found;
	}

	function hostOf(entry: RegisteredView, it: Live): ViewHost {
		return {
			onaction: (action, args) => void it.actions.run(action, args),
			onopen: (row) => open(row),
			get selection() {
				return it.data.selection;
			},
			onselect: (source, ids) => it.data.select(source, ids),
			onbind: (name, value) => it.data.bind(name, value),
			markdown: (text) => renderMarkdown(text),
			frameScript: (src) => frameScript?.(entry.mod, src) ?? null,
			frameNetwork: registry.network(entry.mod),
			component: (name) => registry.component(name, entry.mod),
			theme,
			get busy() {
				return it.actions.busy;
			},
		};
	}

	onDestroy(() => {
		for (const it of live.values()) it.data.destroy();
		live.clear();
	});
</script>

{#each views as entry (entry.key)}
	{@const it = liveOf(entry)}
	<div class="min-w-0" data-slot={slot} data-mod={entry.mod}>
		<ViewRenderer view={entry.view} scope={it.data.scope} host={hostOf(entry, it)} {showTitle} loading={it.data.loading} error={it.data.error} />
	</div>
	{#if it.actions.confirming}
		{@const ask = it.actions.confirming}
		<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="accent" onconfirm={() => it.actions.answer(true)} oncancel={() => it.actions.answer(false)} data-dialog="view-confirm" />
	{/if}
{/each}
