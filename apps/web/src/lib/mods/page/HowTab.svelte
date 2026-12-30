<script lang="ts">
	/*
	 * How it runs, as the prototype's `mod-runs`: one pane per pipeline (each action and system) with its steps on the
	 * left; on the right the rules the agent is given, what it keeps in its cache, and what it needs.
	 */
	import { Button, EmptyState, Status } from "@yard/shared/ui";
	import { formatBytes, plural } from "@yard/shared";
	import Pane from "./Pane.svelte";
	import PipelineCard from "./PipelineCard.svelte";
	import { SCOPE_WORD, tokensOf, type ModTab } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";
	import "./mod-page.css";

	interface Props {
		model: ModPageState;
		ontab: (tab: ModTab) => void;
	}
	let { model, ontab }: Props = $props();
	const pipelines = $derived(model.pipelines);
	const rules = $derived(model.rules);
	const setup = $derived(model.setup.setup);
	const kv = $derived(model.kv);
</script>

<div class="mod-cols">
	<div class="mod-col">
		{#each pipelines as p (p.key)}<PipelineCard pipeline={p} />{/each}
		{#if !pipelines.length}<EmptyState title="Nothing runs" size="sm">This mod has no actions or systems. It adds kinds, views or rules only.</EmptyState>{/if}
	</div>
	<div class="mod-col">
		<Pane title="Rules for the agent" note={rules ? `~${tokensOf(rules.text)} tokens` : undefined}>
			{#if rules}
				<p class="mod-p rules-peek">{rules.text}</p>
				<Button size="sm" variant="ghost" class="mod-fit" onclick={() => ontab("rules")}>All rules</Button>
			{:else}
				<p class="mod-p dim">None: the agent is told nothing more while it is on.</p>
			{/if}
		</Pane>
		<Pane title="Data and cache" note="kv, per mod">
			{#each model.declaredKv as k (k.key)}
				<div class="mod-line"><code>{k.key}</code><span class="end">{SCOPE_WORD[k.scope] ?? k.scope}</span></div>
			{/each}
			{#if !model.declaredKv.length}<p class="mod-p dim">It names no keys in mod.json.</p>{/if}
			<div class="mod-line">
				<span>{kv ? `${plural(kv.entries.length, "key")} · ${formatBytes(kv.bytes)}` : "…"}</span>
				<span class="end"><Button size="sm" variant="secondary" onclick={() => ontab("data")}>Clear cache…</Button></span>
			</div>
		</Pane>
		<Pane title="Needs" note="turned on with it">
			{#each setup?.secrets ?? [] as s (s.name)}
				<div class="mod-line"><Status variant="icon" tone={s.ready ? "ok" : "warn"} label={s.ready ? "Set" : "Not set"} />{s.name}<span class="end">{SCOPE_WORD[s.scope]}</span></div>
			{/each}
			{#each setup?.oauth ?? [] as o (o.provider)}
				<div class="mod-line"><Status variant="icon" tone={o.connected ? "ok" : "warn"} label={o.connected ? "Connected" : "Not connected"} />{o.label}<span class="end">{o.scope === "org" ? "Org" : "Each member"}</span></div>
			{/each}
			{#if setup?.networks.length}<p class="mod-p dim">Calls out only to {setup.networks.join(", ")}.</p>{/if}
			{#if setup && !setup.secrets.length && !setup.oauth.length && !setup.networks.length}<p class="mod-p dim">Nothing: no keys, no accounts, no calls out.</p>{/if}
		</Pane>
	</div>
</div>

<style>
	.rules-peek {
		display: -webkit-box;
		-webkit-line-clamp: 6;
		line-clamp: 6;
		-webkit-box-orient: vertical;
		overflow: hidden;
		white-space: pre-line;
	}
</style>
