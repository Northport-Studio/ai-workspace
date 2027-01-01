<script lang="ts">
	/*
	 * What links to an object (F48), on Pane's Backlinks: the linking objects by kind, each as a live chip with how it
	 * links and the quoted text when the link is in a body. The list (`backlinks.svelte.ts`) does the loading.
	 */
	import { untrack } from "svelte";
	import { Backlinks, type BacklinkGroup } from "@yard/shared/ui";
	import Chip from "./Chip.svelte";
	import type { BacklinkList } from "./backlinks.svelte.ts";
	import { kindIcon } from "./objects.ts";

	interface Props {
		org: string;
		object: string;
		inProject?: string | null;
		list: BacklinkList;
		/** The head folds the list. */
		collapsed?: boolean;
		oncollapse?: (collapsed: boolean) => void;
	}

	let { org, object, inProject = null, list, collapsed = false, oncollapse }: Props = $props();

	$effect(() => {
		const [o, id] = [org, object];
		return untrack(() => list.show(o, id));
	});
	const result = $derived(list.result);
	const cache = $derived(list.cache);

	/** Each kind's group name, in the order kinds first link here. */
	const GROUP: Record<string, string> = { item: "Items", doc: "Docs", file: "Files", prototype: "Prototypes", run: "Runs", canvas: "Canvases", message: "Messages", automation: "Automations", app: "Apps", photo: "Photos" };
	const groups = $derived.by(() => {
		const by = new Map<string, BacklinkGroup>();
		for (const b of result?.backlinks ?? []) {
			const kind = b.object.kind;
			const group = by.get(kind) ?? { type: kind, label: GROUP[kind] ?? "Other", icon: kindIcon(kind), items: [] };
			group.items.push({ id: b.id, title: b.object.title ?? "Untitled", snippet: b.quote, meta: b.relation });
			by.set(kind, group);
		}
		return [...by.values()];
	});
	/** Each row's linking object, for its chip. */
	const objectOf = $derived(new Map((result?.backlinks ?? []).map((b) => [b.id, b.object.id])));
</script>

<Backlinks {groups} state={list.failed ? "failed" : result ? "ok" : "loading"} truncated={result?.truncated} {collapsed} {oncollapse}>
	{#snippet lead(row)}<Chip {org} object={objectOf.get(row.id) ?? row.id} {inProject} {cache} />{/snippet}
</Backlinks>
