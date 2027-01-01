<script lang="ts">
	/*
	 * Data and cache: the keys the mod names in mod.json and whose each is, then what it keeps now (yours, the
	 * project's, the org's) with its size and when it runs out; Clear cache per owner on the right. The org's needs an
	 * admin, a project's someone who can edit it.
	 */
	import { Button } from "@yard/shared/ui";
	import { formatBytes, plural, timeAgo } from "@yard/shared";
	import Pane from "./Pane.svelte";
	import { SCOPE_WORD, when } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";
	import "./mod-page.css";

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

<div class="mod-cols">
	<div class="mod-col">
		<Pane title="What it keeps" note={kv ? `${plural(kv.entries.length, "key")} · ${formatBytes(kv.bytes)}` : "…"} data-mod-kv="">
			{#if kv && !kv.entries.length}<p class="mod-p dim">Nothing cached now.</p>{/if}
			{#if kv?.entries.length}
				<div class="kv-wrap">
					<table class="p-table lined">
						<thead><tr><th>Key</th><th>Whose</th><th class="r">Size</th><th>Updated</th><th>Runs out</th></tr></thead>
						<tbody>
							{#each kv.entries as e (e.scope + e.key)}
								<tr><td class="p-mono">{e.key}</td><td>{SCOPE_WORD[e.scope]}</td><td class="r">{formatBytes(e.bytes)}</td><td class="p-c2">{timeAgo(e.updatedAt)}</td><td class="p-c2">{e.expiresAt ? when(e.expiresAt) : "never"}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Pane>
		<Pane title="Keys it names" note="mod.json · kv">
			{#each model.declaredKv as k (k.key)}<div class="mod-line"><code>{k.key}</code><span class="end">{SCOPE_WORD[k.scope] ?? k.scope}</span></div>{/each}
			{#if !model.declaredKv.length}<p class="mod-p dim">It names no keys; it may still keep values for each member.</p>{/if}
		</Pane>
	</div>
	<div class="mod-col">
		<Pane title="Clear cache">
			{#each owners as o (o.scope)}
				<div class="mod-line" data-kv-owner={o.scope}>
					<span>{o.label}</span><span class="dim">{plural(o.count, "key")} · {formatBytes(o.bytes)}</span>
					<span class="end"><Button size="sm" variant="secondary" disabled={!o.can || !o.count} loading={model.busy === `kv:${o.scope}`} onclick={() => void model.clearKv(o.scope)}>Clear</Button></span>
				</div>
			{/each}
			<p class="mod-p dim">The mod fetches again on its next run. The org's cache is cleared by an admin.</p>
		</Pane>
		<Pane title="Where the data lives">
			<p class="mod-p">What a mod reads stays in the service it reads from. Yard keeps a copy in the mod's cache, by key, until it runs out or is cleared. Keys and passwords are never kept here.</p>
		</Pane>
	</div>
</div>

<style>
	.kv-wrap {
		overflow-x: auto;
		margin: 0 calc(-1 * var(--s3));
	}
</style>
