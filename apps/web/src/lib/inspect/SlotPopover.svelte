<script lang="ts">
	/*
	 * What is in one slot, opened from its label in Inspect mode: the part's name and the mod it is from, the slot's
	 * kind, each mod that fills that kind of slot with its switch, what the filling mod needs, a link to the mod, and
	 * ways to add one: + Add, or Describe a page… for the AI to make the mod. Stateless: `inspect.svelte.ts`.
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
	const row = "flex min-h-8 items-center gap-2 border-t border-line py-1.5 text-(length:--text-sm)/(--lh)";
</script>

<div class="flex flex-col text-(length:--text-sm)/(--lh)" data-inspect-popover={kind}>
	<div class="flex items-center gap-2">
		<Icon name="puzzle" size={16} />
		<b class="min-w-0 truncate text-(length:--text-md)/(--lh)">{title}</b>
		<span class="ml-auto flex-none text-(--text-2)">from {from}</span>
	</div>
	<p class="m-0 mb-2 mt-1 text-(--text-2)">slot <code class="font-mono">{kind}</code> · {label}</p>

	{#if loading && !mods.length}
		<p class={[row, "text-(--text-2)"]}>Loading the mods…</p>
	{:else if error}
		<p class={[row, "text-danger"]} role="alert">{error}</p>
	{:else}
		{#each mods as mod (mod.id)}
			<div class={row} data-inspect-mod={mod.id}>
				<span class={["min-w-0 truncate", mod.filling && "font-semibold"]}>{mod.name}</span>
				<Tag>{mod.source}</Tag>
				<span class="ml-auto flex-none"><Toggle checked={mod.on} label={`${mod.name} ${mod.on ? "on" : "off"}`} disabled={!canEdit || busy === mod.id} onchange={(on) => onturn(mod.id, on)} /></span>
			</div>
		{/each}
	{/if}

	{#if needs.length}
		<div class="mb-1.5 mt-0.5 rounded-(--r-2) bg-(--panel) px-2 py-1.5 leading-normal" data-inspect-needs>
			<b>Needs</b>
			{#each needs as need, i (need.label)}
				<span class="whitespace-nowrap"><span class={need.ok ? "text-ok" : "text-warn"}>{need.ok ? "✓" : "!"}</span> {need.label}{need.why ? ` ${need.why}` : ""}</span>{i < needs.length - 1 ? " · " : ""}
			{/each}
		</div>
	{/if}

	{#if modHref}
		<a class={[row, "text-fg no-underline hover:bg-(--hover)"]} href={modHref}><Icon name="file" size={14} />Open the {from} mod</a>
	{/if}
	{#if canEdit}
		<a class={[row, "font-semibold text-fg no-underline hover:bg-(--hover)"]} href={addHref} data-inspect-add>+ Add</a>
		{#if describing === null}
			<button type="button" class={[row, "w-full cursor-pointer border-x-0 border-b-0 bg-transparent text-left text-fg hover:bg-(--hover)"]} onclick={() => ondescribe("")} data-inspect-describe>
				<Icon name="zap" size={14} />Describe a page…<span class="ml-auto text-(--text-2)">AI makes the mod</span>
			</button>
		{:else}
			<form
				class={[row, "flex-col items-stretch"]}
				onsubmit={(event) => {
					event.preventDefault();
					if (describing?.trim()) onmake(describing.trim());
				}}
			>
				<!-- svelte-ignore a11y_autofocus -->
				<input class="h-8 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg" placeholder={`A ${label} that…`} value={describing} autofocus oninput={(event) => ondescribe(event.currentTarget.value)} aria-label="Describe what the AI should make" />
				<span class="text-(--text-2)">Enter opens Make a mod with it. The AI makes a draft you review.</span>
			</form>
		{/if}
	{/if}
</div>
