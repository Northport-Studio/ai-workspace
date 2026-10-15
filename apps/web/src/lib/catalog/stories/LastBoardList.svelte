<script lang="ts">
	import { BoardList, Icon, IconButton, type ListGroup } from "@yard/shared/ui";

	let { label = "Pinned blocks", sections: count = 4, pinAction = true }: { label?: string; sections?: number; pinAction?: boolean } = $props();

	const all: ListGroup[] = [
		{
			id: "repos",
			label: "Repositories",
			count: 2,
			items: [
				{ id: "r1", title: "northport/atlas", icon: "repo", mono: true, detail: "2 highlights", meta: "On Dev, Alex, 3 days ago", pinned: true },
				{ id: "r2", title: "northport/design-tokens", icon: "repo", mono: true, meta: "On Dev, Hannah, last week", pinned: true },
			],
		},
		{
			id: "groups",
			label: "Groups",
			count: "1 group, 3 blocks",
			items: [
				{
					id: "g1",
					title: "UI rules",
					icon: "layers",
					meta: "On Dev, Hannah, 2 days ago",
					pinned: true,
					children: [
						{ id: "n1", title: "Tokens only", kind: "Note", detail: "Never raw hex." },
						{ id: "n2", title: "Undo", kind: "Note", detail: "Every destructive action offers Undo." },
						{ id: "c1", title: "apps/web/src/Button.svelte:1-14", kind: "Code", mono: true, detail: "From northport/atlas" },
					],
				},
			],
		},
		{
			id: "notes",
			label: "Notes and files",
			count: 3,
			items: [
				{ id: "n3", title: "How we ship", kind: "Note", meta: "On Dev, Alex, last week", pinned: true },
				{ id: "f1", title: "brand-guidelines.pdf", kind: "File", meta: "On Dev, Sam, Sep 19, 2026", pinned: true },
				{ id: "s1", title: "Add bulk select to the asset library", kind: "Spec", state: { label: "Draft", tone: "neutral" }, meta: "On Dev, Alex, just now" },
			],
		},
		{ id: "links", label: "Links", count: 1, items: [{ id: "l1", title: "API style guide", kind: "Link", detail: "docs.northport.dev", meta: "On Support threads", pinned: true }] },
	];
	const sections = $derived(all.slice(0, Math.max(1, Math.min(4, Number(count)))));

	let selected = $state.raw<ReadonlySet<string>>(new Set(["n3"]));
	let folded = $state.raw<ReadonlySet<string>>(new Set(["links"]));
	function fold(id: string, on: boolean) {
		const next = new Set(folded);
		if (on) next.add(id);
		else next.delete(id);
		folded = next;
	}
</script>

<div class="w-full max-w-[760px]">
	<BoardList {label} {sections} {selected} {folded} onselect={(ids) => (selected = new Set(ids))} onfold={fold} onopen={() => {}}>
		{#snippet trailing(item)}
			{#if pinAction && item.pinned}<IconButton label="Unpin {item.title}" size={36} onclick={() => {}}><Icon name="pin" size={16} class="text-accent-text" /></IconButton>{/if}
		{/snippet}
		{#snippet sectionAction(section)}
			{#if pinAction && section.id === "repos"}<button type="button" class="min-h-9 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover">Add a repository</button>{/if}
		{/snippet}
	</BoardList>
</div>
