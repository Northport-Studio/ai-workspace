<script lang="ts" module>
	import type { RunnerKind } from "./RunnerRow.svelte";

	/** One runner to choose, as every picker shows it (new workspace, recover, move, allow). */
	export interface RunnerChoice {
		id: string;
		name: string;
		kind: RunnerKind;
		/** "Linux · 36 CPU · 251 GB · GPU". */
		spec: string;
		online: boolean;
		/** Why it cannot be chosen ("Offline", "Takes no workspaces"); the row is shown dimmed. */
		disabled?: string;
		/** After the spec: "home", "Seen 2 days ago". */
		note?: string;
	}
</script>

<script lang="ts">
	/*
	 * The one runner picker: official runners first, then "Your machines" (the organization's and your own), each a
	 * runner row with a radio. A default (the first official runner) carries a "Default" tag.
	 */
	import RunnerRow from "./RunnerRow.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		runners: RunnerChoice[];
		value: string | null;
		onchange: (id: string) => void;
		/** The accessible name of the group: "Where it runs". */
		label: string;
		/** The id that carries a "Default" tag. */
		defaultId?: string | null;
		/** Group heading over the non-official runners. */
		ownLabel?: string;
	}

	let { runners, value, onchange, label, defaultId = null, ownLabel = "Your machines" }: Props = $props();

	const official = $derived(runners.filter((r) => r.kind === "official" || r.kind === "official-pro"));
	const own = $derived(runners.filter((r) => r.kind !== "official" && r.kind !== "official-pro"));
	const uid = $props.id();
	const name = `runner-${uid}`;
</script>

{#snippet group(list: RunnerChoice[])}
	{#each list as r (r.id)}
		<label
			class={[
				"flex cursor-pointer items-center gap-1 rounded-(--r-3) border bg-(--panel) pl-3 transition-colors duration-150",
				value === r.id ? "border-accent-text ring-1 ring-accent-text" : "border-line hover:bg-(--hover)",
				r.disabled && "cursor-not-allowed opacity-60",
			]}
			data-runner-choice={r.name}
			data-tip={r.disabled}
		>
			<input type="radio" {name} class="size-4 flex-none accent-accent-text" checked={value === r.id} disabled={!!r.disabled} onchange={() => onchange(r.id)} />
			<span class="min-w-0 flex-1">
				<RunnerRow variant="item" name={r.name} kind={r.kind} spec={r.spec} online={r.online} workspaces={0} note={r.disabled ?? r.note} hideState={r.kind === "official" || r.kind === "official-pro"}>
					{#snippet trailing()}{#if r.id === defaultId}<Tag>Default</Tag>{/if}{/snippet}
				</RunnerRow>
			</span>
		</label>
	{/each}
{/snippet}

<div class="flex flex-col gap-2" role="radiogroup" aria-label={label} data-runner-picker>
	{@render group(official)}
	{#if own.length}
		{#if official.length}<p class="m-0 mt-1 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{ownLabel}</p>{/if}
		{@render group(own)}
	{/if}
</div>
