<script lang="ts">
	/*
	 * Data and cache: the keys the mod names in mod.json and whose each is, then what it keeps now (yours, the
	 * project's, the org's) with its size and when it runs out; Clear cache per owner on the right. The org's needs an
	 * admin, a project's someone who can edit it.
	 */
	import { Button, EmptyState } from "@yard/shared/ui";
	import { formatBytes, plural } from "@yard/shared";
	import Pane from "./Pane.svelte";
	import { SCOPE_WORD, ago, when } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";

	interface Props {
		model: ModPageState;
	}
	let { model }: Props = $props();
	const kv = $derived(model.kv);
	const mod = $derived(model.mod!);
	const owners = $derived(
		[
			{ scope: "member" as const, label: "Yours", can: true },
			...(model.projectId ? [{ scope: "project" as const, label: "This project's", can: mod.canEdit }] : []),
			{ scope: "org" as const, label: "The org's", can: mod.canAdmin },
		].map((o) => {
			const entries = kv?.entries.filter((e) => e.scope === o.scope) ?? [];
			return { ...o, count: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0) };
		}),
	);
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		<Pane title="What it keeps" note={kv ? `${plural(kv.entries.length, "key")} · ${formatBytes(kv.bytes)}` : "…"} data-mod-kv="">
			{#if kv && !kv.entries.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing cached now.</p>{/if}
			{#if kv?.entries.length}
				<div class="overflow-x-auto">
					<table class="w-full border-collapse text-(length:--text-sm)/(--lh)">
						<thead><tr class="text-left text-(--text-2)"><th class="py-1 pr-3 font-normal">Key</th><th class="py-1 pr-3 font-normal">Whose</th><th class="py-1 pr-3 font-normal">Size</th><th class="py-1 pr-3 font-normal">Updated</th><th class="py-1 font-normal">Runs out</th></tr></thead>
						<tbody>
							{#each kv.entries as e (e.scope + e.key)}
								<tr class="border-t border-line"><td class="py-1.5 pr-3"><code>{e.key}</code></td><td class="py-1.5 pr-3">{SCOPE_WORD[e.scope]}</td><td class="py-1.5 pr-3">{formatBytes(e.bytes)}</td><td class="py-1.5 pr-3 text-(--text-2)">{ago(e.updatedAt)}</td><td class="py-1.5 text-(--text-2)">{e.expiresAt ? when(e.expiresAt) : "never"}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Pane>
		<Pane title="Keys it names" note="mod.json · kv">
			{#each model.declaredKv as k (k.key)}<div class="flex gap-2 text-(length:--text-sm)/(--lh)"><code>{k.key}</code><span class="ml-auto text-(--text-2)">{SCOPE_WORD[k.scope] ?? k.scope}</span></div>{/each}
			{#if !model.declaredKv.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">It names no keys; it may still keep values for each member.</p>{/if}
		</Pane>
	</div>
	<div class="flex min-w-0 flex-col gap-4">
		<Pane title="Clear cache">
			{#each owners as o (o.scope)}
				<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)" data-kv-owner={o.scope}>
					<span>{o.label}</span><span class="text-(--text-2)">{plural(o.count, "key")} · {formatBytes(o.bytes)}</span>
					<Button size="sm" variant="secondary" class="ml-auto" disabled={!o.can || !o.count} loading={model.busy === `kv:${o.scope}`} onclick={() => void model.clearKv(o.scope)}>Clear</Button>
				</div>
			{/each}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The mod fetches again on its next run. The org's cache is cleared by an admin.</p>
		</Pane>
		<Pane title="Where the data lives">
			<p class="m-0 text-(length:--text-sm)/(--lh)">What a mod reads stays in the service it reads from. Yard keeps a copy in the mod's cache, by key, until it runs out or is cleared. Keys and passwords are never kept here.</p>
		</Pane>
	</div>
</div>
