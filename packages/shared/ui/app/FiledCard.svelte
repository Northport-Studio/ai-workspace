<script lang="ts">
	/* Under a reply that filed things on a board: the rules it followed, and what to do with what it made. */
	import Icon from "../Icon.svelte";

	interface Props {
		/** The board's filing rules, one a line. */
		rules: string[];
		/** What was filed: "editors-compared.md in Research › editors-compared". */
		items: { id: string; title: string; folder: string }[];
		/** The doc to link it in, when there is one open. */
		doc?: string | null;
		onrules?: () => void;
		onopen: (id: string) => void;
		onlink?: (ids: string[]) => void;
		/** Linked already: the button says so. */
		linked?: boolean;
	}

	let { rules, items, doc = null, onrules, onopen, onlink, linked = false }: Props = $props();
	const main = $derived(items.find((item) => /\.(md|markdown)$/i.test(item.title)) ?? items[0]);
</script>

<div class="flex flex-col gap-2" data-filed-card>
	<div class="flex flex-col gap-1.5 p-card px-3 py-2.5">
		<span class="flex items-center gap-2 text-(length:--text-sm)/(--lh) font-semibold text-fg">
			<Icon name="folder" size={14} class="text-(--text-2)" />Filed by this board's rules
			<span class="flex-1"></span>
			{#if onrules}<button type="button" class="inline-flex items-center gap-1 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) font-medium text-fg hover:underline" data-filed-rules onclick={onrules}><Icon name="pencil" size={12} />Edit rules</button>{/if}
		</span>
		<ul class="m-0 flex list-none flex-col gap-1 p-0">
			{#each rules as rule (rule)}
				<li class="flex items-start gap-2 text-(length:--text-sm)/(--lh) text-fg"><Icon name="check" size={12} class="mt-1 flex-none text-ok-text" /><span>{rule}</span></li>
			{/each}
		</ul>
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{items.length === 1 ? "1 file" : `${items.length} files`} into {[...new Set(items.map((item) => item.folder.split("/").join(" › ")))].join(", ")}</p>
	</div>
	{#if main}
		<div class="flex flex-wrap items-center gap-2">
			<button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-(--r-2) border border-line-strong bg-bg px-3 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" data-filed-open onclick={() => onopen(main.id)}><Icon name="file-text" size={14} />Open {main.title}</button>
			{#if doc && onlink}
				<button type="button" class="inline-flex h-9 items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover) disabled:text-(--text-2)" disabled={linked} data-filed-link onclick={() => onlink([main.id])}><Icon name="link" size={14} />{linked ? `Linked in ${doc}` : `Link it in ${doc}`}</button>
			{/if}
		</div>
	{/if}
</div>
