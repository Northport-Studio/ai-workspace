<script lang="ts" module>
	export interface SheetGroup {
		group: string;
		items: { id: string; label: string; keys: string }[];
	}

	/** The registry's listing and the older table's, one heading each (the registry's row wins on the same keys). */
	export function mergeListings(primary: SheetGroup[], older: SheetGroup[]): SheetGroup[] {
		const taken = new Set(primary.flatMap((g) => g.items.map((i) => i.keys)));
		const out = primary.map((g) => ({ ...g, items: [...g.items] }));
		for (const g of older) {
			const items = g.items.filter((i) => !taken.has(i.keys));
			if (!items.length) continue;
			const same = out.find((o) => o.group === g.group);
			if (same) same.items.push(...items);
			else out.push({ group: g.group, items });
		}
		return out;
	}
</script>

<script lang="ts">
	/* The `?` sheet (F40): every key that does something here, generated from the command registry, by heading. */
	import { DialogBody, DialogHeader, Modal } from "@yard/shared/ui";

	interface Props {
		groups: SheetGroup[];
		/** Drawn in place (the catalog). */
		inline?: boolean;
		onclose?: () => void;
	}

	let { groups, inline = false, onclose = () => {} }: Props = $props();

	/** `⌘⇧P` or `Ctrl Shift P` → keys one by one; a sequence (`G then I`, as `formatKeys` writes it) is its steps. */
	const parts = (keys: string) => keys.split(" then ").map((step) => (/^[⌘⌥⇧⌃]+./u.test(step) ? [...step] : step.split(/[ +]/).filter(Boolean)));
</script>

{#snippet body()}
	<div class="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
		{#each groups as g (g.group)}
			<section aria-label={g.group}>
				<h3 class="p-label m-0 mb-1.5">{g.group}</h3>
				<dl class="m-0 flex flex-col">
					{#each g.items as it (it.id)}
						<div class="flex min-h-7 items-center gap-3">
							<dt class="min-w-0 flex-1 truncate">{it.label}</dt>
							<dd class="m-0 flex flex-none items-center gap-1">
								{#each parts(it.keys) as step, i (i)}
									{#if i > 0}<span class="text-(length:--text-xs) text-(--text-3)">then</span>{/if}
									{#each step as k, j (j)}<kbd class="p-kbd">{k}</kbd>{/each}
								{/each}
							</dd>
						</div>
					{/each}
				</dl>
			</section>
		{/each}
	</div>
{/snippet}

{#if inline}
	<div class="p-card w-[720px] max-w-full p-5" role="dialog" aria-label="Keyboard shortcuts">
		<h2 class="p-h3 m-0 mb-4">Keyboard shortcuts</h2>
		{@render body()}
	</div>
{:else}
	<Modal width={720} label="Keyboard shortcuts" sheet align="top" {onclose}>
		<DialogHeader title="Keyboard shortcuts" description="What each key does on this page." />
		<DialogBody>{@render body()}</DialogBody>
	</Modal>
{/if}
