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
		title: string;
		options: SetupOption[];
		/** Options are still being fetched. */
		loading?: boolean;
		/** A pick or a create is in flight: the options stay where they are, dimmed, with `busyText` under them. */
		busy?: boolean;
		busyText?: string;
		/** Why the last pick or create failed. Shown on the block until the next try. */
		error?: string | null;
		/** Nothing can be picked or created (the canvas is read-only). */
		disabled?: boolean;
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

	let { title, options, loading = false, busy = false, busyText = "Working…", error = null, disabled = false, emptyText, newValue, newPlaceholder, newLabel, onpick, onnewinput, oncreate, oncancel }: Props = $props();

	const locked = $derived(busy || disabled);
</script>

<!-- The repository placeholder older canvases still hold (the Repo menu of the toolbar replaced it). A block like any other: it moves by its label row and by anything that is not a field. -->
<div class="flex h-full flex-col gap-[8px] rounded-panel border-[1.5px] border-dashed border-accent bg-surface p-[12px]">
	<div class="flex flex-none items-center gap-[8px]">
		<Badge class="px-[5px]!">REPO</Badge>
		<span class="min-w-0 flex-1 text-small font-semibold">{title}</span>
		<button type="button" aria-label="Cancel" class="border-none bg-transparent px-[6px] py-[1px] font-sans text-small text-fg-muted hover:text-fg" onclick={() => oncancel()}>×</button>
	</div>
	{#if loading}
		<span class="flex min-h-0 flex-1 items-start gap-[8px] px-[2px] py-[6px] text-small text-fg-muted"><Spinner size={10} />Loading…</span>
	{:else}
		<!-- Not `disabled` while busy: a disabled button swallows the press, and the block must still move by it. -->
		<div class={["flex min-h-0 flex-1 flex-col gap-[8px] overflow-y-auto overscroll-contain transition-opacity duration-100", locked && "opacity-55"]} aria-busy={busy}>
			{#each options as option (option.id)}
				<button
					type="button"
					aria-disabled={locked}
					class={["flex flex-none flex-col gap-[2px] rounded-panel border border-line bg-surface px-[10px] py-[8px] text-left text-fg", locked ? "cursor-grab" : "hover:border-accent"]}
					onclick={() => {
						if (!locked) onpick(option.id);
					}}
				>
					<span class="break-words font-mono text-small">{option.label}</span>
					<span class="text-small text-fg-muted">{option.description}</span>
				</button>
			{:else}
				{#if emptyText}<span class="px-[2px] py-[6px] text-small text-fg-muted">{emptyText}</span>{/if}
			{/each}
		</div>
	{/if}
	{#if busy}
		<span class="flex flex-none items-center gap-[8px] px-[2px] text-small text-fg-muted" role="status"><Spinner size={10} />{busyText}</span>
	{:else if error}
		<!-- It stays: a pick that failed must not look like one that was never made. -->
		<span class="flex-none break-words rounded-control border border-danger bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-[9px] py-[7px] text-small text-danger-text" role="alert" data-setup-error>{error}</span>
	{/if}
	<div class="flex flex-none gap-[6px]">
		<input
			value={newValue}
			placeholder={newPlaceholder}
			aria-label={newPlaceholder}
			disabled={locked}
			class="min-w-0 flex-1 rounded-control border border-line-strong bg-bg px-[9px] py-[7px] text-small text-fg outline-none placeholder:text-fg-muted focus:border-accent"
			oninput={(e) => onnewinput(e.currentTarget.value)}
			onkeydown={(e) => {
				if (e.key === "Enter" && !locked) oncreate();
			}}
		/>
		<button
			type="button"
			aria-disabled={locked}
			class={["whitespace-nowrap rounded-control border-none bg-accent px-[10px] py-[7px] text-small font-semibold text-accent-contrast", locked ? "cursor-grab opacity-55" : "hover:brightness-110"]}
			onclick={() => {
				if (!locked) oncreate();
			}}
		>
			{newLabel}
		</button>
	</div>
</div>
