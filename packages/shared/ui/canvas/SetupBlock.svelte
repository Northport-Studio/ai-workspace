<script lang="ts" module>
	export interface SetupOption {
		id: string;
		label: string;
		description: string;
	}
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		kind: "repo" | "context";
		title: string;
		options: SetupOption[];
		/** Options are still being fetched. */
		loading?: boolean;
		/** Shown when there are no options. */
		emptyText?: string;
		/** Value of the "create new" field. */
		newValue: string;
		newPlaceholder: string;
		/** Label of the create button. */
		newLabel: string;
		onpick: (id: string) => void;
		onnewinput: (value: string) => void;
		oncreate: () => void;
		oncancel: () => void;
	}

	let { kind, title, options, loading = false, emptyText, newValue, newPlaceholder, newLabel, onpick, onnewinput, oncreate, oncancel }: Props = $props();
</script>

<!-- A block like any other: it moves by its label row and by anything that is not a field. -->
<div class="flex h-full flex-col gap-[8px] rounded-[12px] border-[1.5px] border-dashed border-accent/55 bg-surface-3 p-[12px] leading-[normal]">
	<div class="flex flex-none items-center gap-[8px]">
		<Badge class="px-[5px]!">{kind === "repo" ? "REPO" : "CONTEXT"}</Badge>
		<span class="min-w-0 flex-1 text-[13px] font-semibold">{title}</span>
		<button type="button" aria-label="Cancel" class="border-none bg-transparent px-[6px] py-[1px] font-sans text-[13.33px] text-fg-4 hover:text-fg" onclick={() => oncancel()}>×</button>
	</div>
	{#if loading}
		<span class="flex min-h-0 flex-1 items-start gap-[8px] px-[2px] py-[6px] text-[11px] text-fg-4"><Spinner size={10} />Loading…</span>
	{:else}
		<div class="flex min-h-0 flex-1 flex-col gap-[8px] overflow-y-auto overscroll-contain">
			{#each options as option (option.id)}
				<button
					type="button"
					class="flex flex-none flex-col gap-[2px] rounded-[8px] border border-line bg-surface px-[10px] py-[8px] text-left text-fg hover:border-accent/50"
					onclick={() => onpick(option.id)}
				>
					<span class="break-words font-mono text-[12.5px]">{option.label}</span>
					<span class="text-[11px] text-fg-4">{option.description}</span>
				</button>
			{:else}
				{#if emptyText}<span class="px-[2px] py-[6px] text-[11px] text-fg-4">{emptyText}</span>{/if}
			{/each}
		</div>
	{/if}
	<div class="flex flex-none gap-[6px]">
		<input
			value={newValue}
			placeholder={newPlaceholder}
			aria-label={newPlaceholder}
			class="min-w-0 flex-1 rounded-[7px] border border-line-2 bg-input px-[9px] py-[7px] text-[12px] text-fg outline-none placeholder:text-fg-4 focus:border-accent/70"
			oninput={(e) => onnewinput(e.currentTarget.value)}
			onkeydown={(e) => {
				if (e.key === "Enter") oncreate();
			}}
		/>
		<button type="button" class="whitespace-nowrap rounded-[7px] border-none bg-accent px-[10px] py-[7px] text-[11.5px] font-semibold text-white hover:brightness-110" onclick={() => oncreate()}>
			{newLabel}
		</button>
	</div>
</div>
