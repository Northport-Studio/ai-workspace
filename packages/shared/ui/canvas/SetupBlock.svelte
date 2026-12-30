<script lang="ts" module>
	export interface SetupOption {
		id: string;
		label: string;
		description: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Tag from "../Tag.svelte";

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
<div class="flex h-full flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-3">
	<div class="flex flex-none items-center gap-2">
		<Tag>Repository</Tag>
		<span class="min-w-0 flex-1 text-(length:--text-md)/(--lh) font-semibold">{title}</span>
		<button type="button" aria-label="Cancel" class="grid size-8 place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg" onclick={() => oncancel()}><Icon name="x" size={16} /></button>
	</div>
	{#if loading}
		<span class="flex min-h-0 flex-1 items-start gap-2 px-0.5 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={14} />Loading…</span>
	{:else}
		<!-- Not `disabled` while busy: a disabled button swallows the press, and the block must still move by it. -->
		<div class={["flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain transition-opacity duration-150", locked && "opacity-60"]} aria-busy={busy}>
			{#each options as option (option.id)}
				<button
					type="button"
					aria-disabled={locked}
					class={["flex flex-none flex-col gap-0.5 rounded-(--r-2) border border-line bg-(--panel) px-2.5 py-2 text-left text-fg transition-colors duration-150", locked ? "cursor-grab" : "hover:bg-(--hover)"]}
					onclick={() => {
						if (!locked) onpick(option.id);
					}}
				>
					<span class="break-words font-mono text-(length:--text-sm)/(--lh) font-medium">{option.label}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{option.description}</span>
				</button>
			{:else}
				{#if emptyText}<span class="px-0.5 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{emptyText}</span>{/if}
			{/each}
		</div>
	{/if}
	{#if busy}
		<span class="flex flex-none items-center gap-2 px-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status"><Spinner size={14} />{busyText}</span>
	{:else if error}
		<!-- It stays: a pick that failed must not look like one that was never made. -->
		<span class="flex-none break-words rounded-(--r-2) bg-danger-bg px-2.5 py-2 text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-setup-error>{error}</span>
	{/if}
	<div class="flex flex-none gap-1.5">
		<input
			value={newValue}
			placeholder={newPlaceholder}
			aria-label={newPlaceholder}
			disabled={locked}
			class="h-9 min-w-0 flex-1 rounded-(--r-2) border border-line-strong bg-bg px-2.5 text-(length:--text-md)/(--lh) text-fg placeholder:text-(--text-2)"
			oninput={(e) => onnewinput(e.currentTarget.value)}
			onkeydown={(e) => {
				if (e.key === "Enter" && !locked) oncreate();
			}}
		/>
		<button
			type="button"
			aria-disabled={locked}
			class={["h-9 whitespace-nowrap rounded-(--r-2) border border-accent bg-accent px-3.5 text-(length:--text-md)/(--lh) font-medium text-accent-contrast transition-colors duration-150", locked ? "cursor-grab opacity-60" : "hover:border-accent-hover hover:bg-accent-hover"]}
			onclick={() => {
				if (!locked) oncreate();
			}}
		>
			{newLabel}
		</button>
	</div>
</div>
