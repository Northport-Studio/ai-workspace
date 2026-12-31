<script lang="ts">
	/*
	 * Link channel to an object… and Link thread (round-3 chat): the palette over the org's objects, grouped as the `#`
	 * menu groups them (this project, other projects, other objects). Picking one hands back its reference.
	 */
	import { Palette, type PaletteItem } from "@yard/shared/ui";
	import { kindIcon } from "#lib/shell/chip/objects.ts";
	import type { ChatSystem } from "./chat.svelte.ts";
	import { objectRef, objectTitle } from "./object-links.ts";

	interface Props {
		chat: ChatSystem;
		label: string;
		onpick: (ref: string, title: string) => void;
		onclose: () => void;
	}

	let { chat, label, onpick, onclose }: Props = $props();

	let query = $state(""); // ui-state: what is typed
	let rows = $state.raw<(PaletteItem & { title: string })[]>([]); // ui-state: the hits for it
	let loading = $state(false); // ui-state: a search is out
	let asked = 0;

	async function find(q: string) {
		query = q;
		const ask = ++asked;
		loading = true;
		try {
			const hits = await chat.searchObjects(q, 12);
			if (ask === asked) rows = hits.map(({ hit, group }) => ({ id: objectRef(hit), label: objectTitle(hit), title: hit.title ?? objectTitle(hit), icon: kindIcon(hit.kind), type: hit.kind, group }));
		} catch {
			if (ask === asked) rows = [];
		} finally {
			if (ask === asked) loading = false;
		}
	}

	$effect(() => {
		void find("");
	});
</script>

<Palette
	open
	{query}
	items={rows}
	{loading}
	{label}
	placeholder="Link an item, doc, run…"
	onQuery={(q) => void find(q)}
	onSelect={(row) => {
		const hit = rows.find((r) => r.id === row.id);
		onpick(row.id, hit?.title ?? row.label);
		onclose();
	}}
	onClose={onclose}
/>
