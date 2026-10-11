<script lang="ts" module>
	export interface FileFinderHit {
		id: string;
		/** The file's name. */
		name: string;
		/** The folders it is in, when it is in any. */
		dir?: string;
	}

	/** The hits of one place: the workspace's own files, or one repository. */
	export interface FileFinderGroup {
		id: string;
		title: string;
		hits: FileFinderHit[];
	}
</script>

<script lang="ts">
	/*
	 * "Find a file": a field that lists the files whose name matches what was
	 * typed, by where they are, and opens the one that is picked. Arrow keys
	 * move through the list, Enter opens, Escape closes it.
	 */
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		query: string;
		groups: FileFinderGroup[];
		/** The files are still being listed: said under the field instead of "No file matches". */
		loading?: boolean;
		placeholder?: string;
		class?: string;
		onquery: (value: string) => void;
		onpick: (id: string) => void;
		/** The field was entered: the caller lists what can be found. */
		onfocus?: () => void;
	}

	let { query, groups, loading = false, placeholder = "Find a file", class: klass = "", onquery, onpick, onfocus }: Props = $props();

	const uid = $props.id();
	const hits = $derived(groups.flatMap((group) => group.hits));
	let open = $state(false);
	let active = $state(0);
	let box = $state<HTMLElement>();
	let list = $state<HTMLElement>();
	const shown = $derived(open && query.trim() !== "");

	// A new list starts on its best match.
	$effect(() => {
		void hits;
		active = 0;
	});
	$effect(() => {
		void active;
		if (shown) list?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
	});

	function pick(id: string) {
		open = false;
		onpick(id);
	}

	function keydown(event: KeyboardEvent) {
		if (event.key === "Escape" && shown) {
			event.preventDefault();
			event.stopPropagation();
			open = false;
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			open = true;
			if (hits.length) active = (active + (event.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
		} else if (event.key === "Enter" && shown) {
			event.preventDefault();
			const hit = hits[active];
			if (hit) pick(hit.id);
		}
	}

	function focusout(event: FocusEvent) {
		if (!box?.contains(event.relatedTarget as Node | null)) open = false;
	}
</script>

<div bind:this={box} class={cx("relative min-w-0", klass)} onfocusout={focusout} data-file-finder>
	<label class="flex h-9 items-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 text-small text-fg-muted" data-field="box">
		<Icon name="search" size={16} class="flex-none" />
		<input
			role="combobox"
			aria-label={placeholder}
			aria-expanded={shown}
			aria-controls="{uid}-list"
			aria-autocomplete="list"
			aria-activedescendant={shown && hits[active] ? `${uid}-${active}` : undefined}
			{placeholder}
			value={query}
			spellcheck="false"
			autocomplete="off"
			class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted"
			oninput={(event) => {
				open = true;
				onquery(event.currentTarget.value);
			}}
			onfocus={() => {
				open = true;
				onfocus?.();
			}}
			onkeydown={keydown}
		/>
		{#if loading && shown}<Spinner size={12} />{/if}
	</label>
	{#if shown}
		<!-- A press in the list must not take the focus from the field before the click lands. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div bind:this={list} class="absolute right-0 top-[calc(100%+4px)] z-30 flex max-h-[min(420px,60vh)] w-[max(100%,min(440px,calc(100vw-32px)))] flex-col overflow-auto rounded-panel border border-line bg-surface py-1 shadow-overlay" onmousedown={(event) => event.preventDefault()}>
			<div id="{uid}-list" role="listbox" aria-label="Files">
				{#each groups as group (group.id)}
					{#if group.hits.length}
						<div role="group" aria-label={group.title}>
							<div class="px-3 pb-1 pt-2 text-small font-semibold text-fg-muted" aria-hidden="true">{group.title}</div>
							{#each group.hits as hit (hit.id)}
								{@const index = hits.indexOf(hit)}
								<button
									type="button"
									id="{uid}-{index}"
									role="option"
									tabindex="-1"
									aria-selected={index === active}
									class={cx("flex w-full items-baseline gap-2 border-none px-3 py-1.5 text-left text-fg hover:bg-surface-hover", index === active ? "bg-surface-active" : "bg-transparent")}
									onpointermove={() => (active = index)}
									onclick={() => pick(hit.id)}
								>
									<span class="flex-none font-mono text-small">{hit.name}</span>
									{#if hit.dir}<span class="min-w-0 truncate font-mono text-small text-fg-muted">{hit.dir}</span>{/if}
								</button>
							{/each}
						</div>
					{/if}
				{/each}
			</div>
			{#if hits.length === 0}
				<p class="m-0 px-3 py-2 text-small text-fg-muted">{loading ? "Listing files…" : "No file matches."}</p>
			{/if}
		</div>
	{/if}
</div>
