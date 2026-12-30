<script lang="ts" module>
	/** One monitor a project made, as the list shows it. */
	export interface MonitorOutputItem {
		id: string;
		/** "Flow", "Cron", "Environment". */
		kind: string;
		name: string;
		/** The files it came from, in words: "routes/health.ts in atlas". */
		files?: string;
		/** How many values a person still has to give; none means it is ready. */
		missing: number;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import Select, { type SelectOption } from "../controls/Select.svelte";

	interface Props {
		items: MonitorOutputItem[];
		/** The ticked ones: what "Merge N" takes. */
		picked: ReadonlySet<string>;
		loading?: boolean;
		error?: string | null;
		/** The person may merge. */
		canEdit?: boolean;
		/** A merge is under way. */
		busy?: boolean;
		/** How "Merge N into the workspace" is drawn: `primary` where it is the view's one action, `secondary` on a page that has its own primary (the project page's Spec section). */
		variant?: "primary" | "secondary";
		/** The document the merge puts them in, as the button names it: "the docs", "the canvas Monitors". */
		target?: string;
		/** Other tabs to merge onto, and the one chosen. */
		tabs?: SelectOption[];
		tab?: string;
		onpick: (picked: Set<string>) => void;
		/** "Open": the draft with "Needs you" beside it. */
		onopen?: (id: string) => void;
		onmerge?: () => void;
		ontab?: (value: string) => void;
		onretry?: () => void;
	}

	let { items, picked, loading = false, error = null, canEdit = false, busy = false, variant = "primary", target, tabs = [], tab = "", onpick, onopen, onmerge, ontab, onretry }: Props = $props();

	/** Only a ready one can be merged: the others stay in the project until they have their values. */
	const mergeable = $derived(items.filter((item) => item.missing === 0 && picked.has(item.id)).length);
	const waiting = $derived(items.filter((item) => item.missing > 0).length);

	function toggle(id: string, on: boolean) {
		const next = new Set(picked);
		if (on) next.add(id);
		else next.delete(id);
		onpick(next);
	}
</script>

<!-- What a project made that is not in the workspace yet: its monitors, each with the files it came from and whether it is ready, and the one button that merges the ready ones onto a board tab. -->
<div class="flex min-w-0 flex-col" data-monitor-outputs={items.length} data-outputs-state={loading ? "loading" : error ? "error" : items.length ? "ready" : "empty"}>
	{#if loading}
		<p class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status">Loading what this project made.</p>
	{:else if error}
		<p class="m-0 flex flex-wrap items-center gap-3 px-3 py-3 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">What this project made could not be read: {error}{#if onretry}<Button variant="secondary" size="sm" onclick={() => onretry()}>Try again</Button>{/if}</p>
	{:else if items.length === 0}
		<p class="m-0 px-3 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)" data-outputs-empty>Nothing to merge. Monitors this project's agent makes are listed here until you merge them into the workspace.</p>
	{:else}
		<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
			{#each items as item (item.id)}
				<li class="flex min-h-12 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2" data-output={item.id} data-output-name={item.name} data-output-state={item.missing ? "needs" : "ready"}>
					{#if canEdit}<Checkbox checked={picked.has(item.id)} label="Merge {item.name}" disabled={item.missing > 0 || busy} onchange={(on) => toggle(item.id, on)} />{/if}
					<Tag>{item.kind}</Tag>
					<span class="flex min-w-[12ch] flex-1 flex-col">
						<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg" title={item.name}>{item.name}</span>
						{#if item.files}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={item.files} data-output-files>{item.files}</span>{/if}
					</span>
					{#if item.missing}
						<Status label={`Needs ${item.missing} ${item.missing === 1 ? "value" : "values"}`} tone="warn" />
						{#if onopen}<Button variant="secondary" size="sm" onclick={() => onopen(item.id)}>Open</Button>{/if}
					{:else}
						<Status label="Ready" tone="ok" icon="check" />
						{#if onopen}<Button variant="ghost" size="sm" onclick={() => onopen(item.id)}>Open</Button>{/if}
					{/if}
				</li>
			{/each}
		</ul>
		{#if canEdit}
			<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-3 py-3" data-outputs-merge>
				<Button {variant} loading={busy} disabled={busy || mergeable === 0} onclick={() => onmerge?.()}><Icon name="git-merge" size={16} />Merge {mergeable} into the workspace</Button>
				{#if tabs.length > 1 && ontab}
					<span class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">onto<span class="min-w-[180px]"><Select size="sm" label="Canvas to merge onto" hideLabel value={tab} options={tabs} disabled={busy} onchange={ontab} /></span></span>
				{:else if target}
					<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-outputs-target>onto {target}</span>
				{/if}
				{#if waiting}<span class="min-w-0 basis-full text-(length:--text-sm)/(--lh) text-(--text-2)">{waiting === 1 ? "The one that needs values stays" : `The ${waiting} that need values stay`} in the project until you open {waiting === 1 ? "it" : "them"}.</span>{/if}
			</div>
		{/if}
	{/if}
</div>
