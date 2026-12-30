<script lang="ts">
	/**
	 * A view block in a doc: a mod's `doc.block` view, drawn by its slot, or a stored entity (a chart live or as a
	 * snapshot, anything else as a card that opens it). The node view (`view-blocks.svelte.ts`) loads the entity.
	 *
	 * A mod's block wears its name and mod as a tag; pressing it selects the block and opens its side panel
	 * (`doc-block-panel.svelte.ts`): which mod, what it reads and sends as context, Refresh, whose key its runs use,
	 * and what a reader without access sees, which is what such a reader gets here in place of the block.
	 */
	import { Icon, IconButton, ViewRenderer, portal } from "@yard/shared/ui";
	import type { ViewBlock } from "@yard/shared/doc";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import type { ViewRegistry } from "#lib/views/registry.svelte.ts";
	import type { EntityBlock } from "./view-block.ts";
	import { blockFacts, fallbackText, keyOwner, type ModKeys } from "./doc-block-panel.svelte.ts";

	interface Props {
		block: ViewBlock | null;
		/** The stored entity the block shows, once loaded. */
		entity: EntityBlock | null;
		/** The entity could not be loaded. */
		failed: boolean;
		/** The workspace the editor is in, and what opens a ref (`viewBlockHost`). */
		host: { workspaceId: string | null; open: (ref: unknown) => void };
		/** The views the app knows (`viewRegistry`). */
		registry: ViewRegistry;
		/** Whose keys each mod's runs use, for the side panel (`modKeys`). */
		modKeys: ModKeys;
	}

	let { block, entity, failed, host, registry, modKeys }: Props = $props();

	const ws = $derived(host.workspaceId);
	const registered = $derived(block?.view ? (registry.forSlot("doc.block").find((v) => v.key === block.view) ?? null) : null);
	const known = $derived(!!registered);
	const facts = $derived(block?.view ? blockFacts(block.view, block.label, registered?.view ?? null) : null);

	let selected = $state(false); // ui-state: the block is selected and its side panel open
	let refreshes = $state(0); // ui-state: Refresh draws the view again, reading its data anew
	const keys = $derived(selected && ws && facts ? modKeys.of(ws, facts.mod) : undefined);
	$effect(() => {
		if (selected && ws && facts) void modKeys.load(ws, facts.mod);
	});

	const openHref = $derived(block?.entity ? `/everything?q=${encodeURIComponent(block.label || block.entity)}` : null);
	const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
	const keydown = (event: KeyboardEvent) => selected && event.key === "Escape" && (selected = false);
</script>

<svelte:window onkeydown={keydown} />

<div class={["relative my-2 flex min-w-0 flex-col gap-2 rounded-lg border bg-(--panel) p-3", selected ? "border-accent outline outline-2 outline-accent" : "border-line"]} data-doc-view-block={block?.view || block?.entity || ""} data-mode={block?.mode ?? ""}>
	{#if !block}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">This block could not be read.</p>
	{:else if block.view && facts}
		<button
			type="button"
			class="absolute -top-2.5 right-3 flex max-w-[60%] items-center gap-1 rounded-(--r-2) border-none bg-accent px-2 py-0.5 text-xs font-semibold text-accent-contrast"
			aria-pressed={selected}
			aria-label={`${facts.title} from the ${facts.mod} mod: block settings`}
			onclick={() => (selected = !selected)}
			data-doc-view-block-tag
		>
			<span class="truncate">{facts.title}</span><span class="flex-none font-normal opacity-80">· {facts.mod}</span>
		</button>
		{#if !ws}
			<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">{facts.title}</p>
		{:else if known}
			{#key refreshes}<ViewSlot {registry} workspaceId={ws} slot="doc.block" only={block.view} showTitle={false} open={(ref) => host.open(ref)} />{/key}
		{:else}
			<!-- A reader without access to the mod: its name, never its data. -->
			<div class="flex items-start gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-view-block-fallback>
				<Icon name="lock" size={14} class="mt-0.5 flex-none" />
				<p class="m-0">{fallbackText(facts)}</p>
			</div>
		{/if}
	{:else}
		<div class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
			<Icon name={block.kind === "chart" || entity?.view ? "activity" : "tag"} size={14} />
			<span class="min-w-0 flex-1 truncate">{entity?.label || block.label || block.entity}</span>
			{#if block.mode === "snapshot" || entity?.snapshotAt}
				<span class="rounded-(--r-2) bg-(--hover) px-1.5 py-0.5 text-xs" data-view-block-snapshot>Snapshot {day(entity?.snapshotAt || block.at)}</span>
			{:else}
				<span class="rounded-(--r-2) bg-(--hover) px-1.5 py-0.5 text-xs">Live</span>
			{/if}
			{#if openHref}<button type="button" class="text-fg hover:underline" onclick={() => host.open({ href: openHref })}>Open</button>{/if}
		</div>
		{#if failed}
			<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">It could not be loaded: it may have been deleted, or you cannot see it.</p>
		{:else if !entity}
			<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" aria-busy="true">Loading…</p>
		{:else if entity.view}
			<ViewRenderer view={entity.view} scope={entity.scope} host={{ onaction: () => {}, onopen: (row) => host.open(row), markdown: renderMarkdown }} />
		{/if}
	{/if}
</div>

{#snippet line(label: string, value: string)}
	<div class="flex items-baseline justify-between gap-3 border-b border-line py-2.5 text-(length:--text-sm)/(--lh)">
		<span class="text-fg">{label}</span><span class="min-w-0 text-right text-(--text-2)">{value}</span>
	</div>
{/snippet}

{#if selected && facts}
	<!-- The selected block's side panel, at the right of the page as the prototype's doc-blocks screen has it. -->
	<aside use:portal class="fixed bottom-0 right-0 top-12 z-30 flex w-[320px] flex-col gap-4 overflow-y-auto border-l border-line bg-bg p-4 shadow-overlay max-sm:w-full" aria-label={`${facts.title} block`} data-doc-block-panel>
		<header class="flex items-start gap-2">
			<div class="min-w-0 flex-1">
				<h2 class="m-0 truncate text-(length:--text-md)/(--lh) font-semibold">{facts.title}</h2>
				<p class="m-0 mt-1 text-(length:--text-sm)/(--lh) text-(--text-2)">A block from the <b class="font-semibold text-fg">{facts.mod}</b> mod. Like every mod block, it is context: drag it into any chat and the agent gets its values.</p>
			</div>
			<IconButton label="Close" size={26} variant="bare" onclick={() => (selected = false)}><Icon name="x" size={13} /></IconButton>
		</header>

		<section aria-label="As context">
			<h3 class="m-0 mb-1 text-xs font-medium text-(--text-2)">As context</h3>
			{@render line("Sends", facts.sends.length ? facts.sends.join(", ") : "What it shows")}
		</section>

		<section aria-label="Block">
			<h3 class="m-0 mb-1 text-xs font-medium text-(--text-2)">Block</h3>
			<div class="flex items-center justify-between gap-3 border-b border-line py-2 text-(length:--text-sm)/(--lh)">
				<span class="text-fg">Refresh</span>
				<span class="flex items-center gap-2 text-(--text-2)">{facts.reads}<IconButton label="Refresh now" size={26} variant="bare" disabled={!known} onclick={() => refreshes++}><Icon name="refresh-cw" size={13} /></IconButton></span>
			</div>
			{#if !keys || keys.loading}
				{@render line("Key", facts.runsActions ? "Loading…" : "None: it reads no service")}
			{:else if !keys.secrets}
				{@render line("Key", "Could not be read")}
			{:else if !keys.secrets.length}
				{@render line("Key", "None: it needs no key")}
			{:else}
				{#each keys.secrets as secret (secret.name)}
					{@render line("Key", `${secret.name} · ${keyOwner(secret)}${secret.ready ? "" : " · not set"}`)}
				{/each}
			{/if}
		</section>

		<section aria-label="Without access">
			<h3 class="m-0 mb-1 text-xs font-medium text-(--text-2)">Readers without access</h3>
			<p class="m-0 rounded-(--r-2) bg-(--hover) p-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-block-panel-fallback>{fallbackText(facts)}</p>
		</section>

		<button type="button" class="flex items-center gap-2 border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) text-fg hover:underline" onclick={() => host.open({ href: `/mods/${encodeURIComponent(facts.mod)}` })}>
			<Icon name="file-text" size={14} class="text-(--text-2)" /><span class="flex-1">How this mod runs</span><span aria-hidden="true">→</span>
		</button>
	</aside>
{/if}
