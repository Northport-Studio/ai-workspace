<script lang="ts">
	/*
	 * What is in one slot, opened from its label in Inspect mode: the part's name and the mod it is from, the slot's
	 * kind, each mod that fills that kind of slot with its switch, what the filling mod needs, a link to the mod, and
	 * ways to add one: + Add, or Describe a page… for the AI to make the mod. Drawn in Pane's popover (`.p-popover`,
	 * its rows `.p-mi`). Stateless: `inspect.svelte.ts`.
	 */
	import { Icon, Tag, Toggle } from "@yard/shared/ui";
	import type { NeedLine, SlotMod } from "./slots.ts";

	interface Props {
		/** The part's own name ("Working now") or the mod's. */
		title: string;
		/** The mod it is from ("Running", "Core"). */
		from: string;
		/** `home.card`. */
		kind: string;
		/** "home widget". */
		label: string;
		mods: SlotMod[];
		needs: NeedLine[];
		loading: boolean;
		error: string | null;
		busy: string | null;
		canEdit: boolean;
		/** The mod's page, or null for Yard's core. */
		modHref: string | null;
		addHref: string;
		/** The Describe a page… text while it is being typed; null when it is closed. */
		describing: string | null;
		ondescribe: (text: string | null) => void;
		onmake: (text: string) => void;
		onturn: (id: string, on: boolean) => void;
	}
	let { title, from, kind, label, mods, needs, loading, error, busy, canEdit, modHref, addHref, describing, ondescribe, onmake, onturn }: Props = $props();
</script>

<div class="slot" data-inspect-popover={kind}>
	<div class="head">
		<Icon name="puzzle" size={16} />
		<b class="title">{title}</b>
		<span class="from">from {from}</span>
	</div>
	<p class="kind">slot <code>{kind}</code> · {label}</p>

	{#if loading && !mods.length}
		<p class="row quiet">Loading the mods…</p>
	{:else if error}
		<p class="row bad" role="alert">{error}</p>
	{:else}
		{#each mods as mod (mod.id)}
			<div class="row" data-inspect-mod={mod.id}>
				<span class={["name", mod.filling && "filling"]}>{mod.name}</span>
				<Tag>{mod.source}</Tag>
				<span class="end"><Toggle checked={mod.on} label={`${mod.name} ${mod.on ? "on" : "off"}`} disabled={!canEdit || busy === mod.id} onchange={(on) => onturn(mod.id, on)} /></span>
			</div>
		{/each}
	{/if}

	{#if needs.length}
		<div class="needs" data-inspect-needs>
			<b>Needs</b>
			{#each needs as need, i (need.label)}
				<span class="need"><span class={need.ok ? "ok" : "warn"}>{need.ok ? "✓" : "!"}</span> {need.label}{need.why ? ` ${need.why}` : ""}</span>{i < needs.length - 1 ? " · " : ""}
			{/each}
		</div>
	{/if}

	{#if modHref}
		<a class="p-mi" href={modHref}><Icon name="file" size={14} class="p-i" />Open the {from} mod</a>
	{/if}
	{#if canEdit}
		<a class="p-mi strong" href={addHref} data-inspect-add><Icon name="plus" size={14} class="p-i" />Add</a>
		{#if describing === null}
			<button type="button" class="p-mi" onclick={() => ondescribe("")} data-inspect-describe>
				<Icon name="zap" size={14} class="p-i" />Describe a page…<span class="p-mi-meta">AI makes the mod</span>
			</button>
		{:else}
			<form
				class="describe"
				onsubmit={(event) => {
					event.preventDefault();
					if (describing?.trim()) onmake(describing.trim());
				}}
			>
				<!-- svelte-ignore a11y_autofocus -->
				<input class="p-input" placeholder={`A ${label} that…`} value={describing} autofocus oninput={(event) => ondescribe(event.currentTarget.value)} aria-label="Describe what the AI should make" />
				<span class="quiet">Enter opens Make a mod with it. The AI makes a draft you review.</span>
			</form>
		{/if}
	{/if}
</div>

<style>
	.slot {
		display: flex;
		flex-direction: column;
		font-size: var(--text-sm);
		line-height: var(--lh);
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.title {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-md);
	}
	.from {
		margin-left: auto;
		flex: none;
		color: var(--text-2);
	}
	.kind {
		margin: var(--s1) 0 var(--s2);
		color: var(--text-2);
	}
	.kind code {
		font-family: var(--font-mono);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 32px;
		margin: 0;
		padding: 6px 0;
		border-top: 1px solid var(--line);
	}
	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.filling,
	.strong {
		font-weight: 600;
	}
	.end {
		margin-left: auto;
		flex: none;
	}
	.quiet {
		color: var(--text-2);
	}
	.bad {
		color: var(--danger);
	}
	.needs {
		margin: 2px 0 6px;
		padding: 6px var(--s2);
		border-radius: var(--r-2);
		background: var(--panel);
	}
	.need {
		white-space: nowrap;
	}
	.ok {
		color: var(--success);
	}
	.warn {
		color: var(--warning);
	}
	.describe {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: 6px 0;
		border-top: 1px solid var(--line);
	}
</style>
