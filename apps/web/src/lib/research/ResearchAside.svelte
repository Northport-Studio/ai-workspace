<script lang="ts" module>
	import type { ResearchLayer } from "@yard/shared/contract";

	export interface ResearchAsideView {
		confidence: { level: number; label: string } | null;
		fresh: import("./research.ts").Freshness;
		refresh: string;
		reviewer: string | null;
		examples: { id: string; title: string; kind: string; href: string; status: string }[];
		examplesHref: string | null;
		home: string;
		sharedWith: string[];
		/** "Every project in Northport" for org research. */
		sharedNote?: string;
		theyGet: string;
		uses: { id: string; text: string; when: string; href?: string }[];
		informed: { id: string; label: string; key?: string; href?: string }[];
		related: { id: string; title: string; layer: ResearchLayer; stale: boolean; href: string }[];
	}
</script>

<script lang="ts">
	/*
	 * The doc aside's Research tab (wave 17): trust (confidence, last checked, refresh cadence, reviewer), the
	 * examples built in a sandbox with Open examples, sharing (home, shared with, what they get, Share…), the runs
	 * that read it, the items and files it informed, and related research. Stateless.
	 */
	import { Button, Icon } from "@yard/shared/ui";
	import DepthBadge from "./DepthBadge.svelte";
	import FreshDot from "./FreshDot.svelte";
	import LevelMeter from "./LevelMeter.svelte";

	let { view, onshare }: { view: ResearchAsideView; onshare?: () => void } = $props();

	const KIND_ICON: Record<string, "box" | "palette" | "film" | "code" | "globe" | "gauge" | "file"> = { scene: "box", model: "box", animation: "film", material: "palette", shader: "code", web: "globe", test: "gauge" };
</script>

<div class="raside" data-research-aside>
	<section>
		<h3 class="p-sm">Trust</h3>
		<dl class="p-kv">
			<dt>Confidence</dt>
			<dd>{#if view.confidence}<LevelMeter level={view.confidence.level} label={view.confidence.label} tone="success" />{:else}<span class="p-c3">Not rated</span>{/if}</dd>
			<dt>Checked</dt>
			<dd><FreshDot fresh={view.fresh} /></dd>
			<dt>Refresh</dt>
			<dd>{view.refresh}</dd>
			<dt>Reviewed</dt>
			<dd>{view.reviewer ?? "Not yet"}</dd>
		</dl>
	</section>
	{#if view.examples.length}
		<section data-research-examples>
			<h3 class="p-sm">Examples <span class="p-c3">{view.examples.length}, built in a sandbox</span></h3>
			<div class="ex">
				{#each view.examples.slice(0, 4) as e (e.id)}
					<a class="tile" href={e.href} data-example={e.id}>
						<span class="kind p-sm">{e.kind.charAt(0).toUpperCase() + e.kind.slice(1)}</span>
						<Icon name={KIND_ICON[e.kind] ?? "file"} size={28} />
						<span class="p-sm etitle">{e.status === "building" ? "Building…" : e.title}</span>
					</a>
				{/each}
			</div>
			{#if view.examplesHref}<Button size="sm" icon="layout-grid" href={view.examplesHref} data-research-open-examples>Open examples</Button>{/if}
		</section>
	{/if}
	<section>
		<h3 class="p-sm">Sharing</h3>
		<dl class="p-kv">
			<dt>Home</dt>
			<dd><span class="p-chip tag"><Icon name="lock" class="p-i" />{view.home}</span><span class="p-sm">made it, stays tagged</span></dd>
			<dt>Shared with</dt>
			<dd>
				{#each view.sharedWith as name (name)}<span class="p-chip tag"><Icon name="share-2" class="p-i" />{name}</span>{:else}<span class="p-c3">{view.sharedNote ?? "No other project"}</span>{/each}
			</dd>
			<dt>They get</dt>
			<dd>{view.theyGet}</dd>
		</dl>
		{#if onshare}<Button size="sm" icon="share-2" onclick={onshare} data-research-share>Share…</Button>{/if}
	</section>
	<section>
		<h3 class="p-sm">Used by agents</h3>
		{#each view.uses as u (u.id)}
			<div class="use">
				<Icon name="bot" size={14} />
				<span><span>{u.text}</span><span class="p-sm p-c3">{u.when}</span></span>
			</div>
		{:else}
			<p class="p-sm p-c3 none">No run has read it yet.</p>
		{/each}
	</section>
	{#if view.informed.length}
		<section>
			<h3 class="p-sm">Informed</h3>
			<div class="chips">
				{#each view.informed as o (o.id)}
					<svelte:element this={o.href ? "a" : "span"} href={o.href} class="p-chip">{#if o.key}<span class="p-chip-id">{o.key}</span>{/if}<span class="p-chip-title">{o.label}</span></svelte:element>
				{/each}
			</div>
		</section>
	{/if}
	{#if view.related.length}
		<section>
			<h3 class="p-sm">Related research</h3>
			{#each view.related as r (r.id)}
				<a class="rel" href={r.href}><Icon name="book-open" size={14} /><span class="rtitle">{r.title}</span><DepthBadge layer={r.layer} />{#if r.stale}<span class="p-badge danger">Stale</span>{/if}</a>
			{/each}
		</section>
	{/if}
</div>

<style>
	.raside {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
		padding: var(--s3);
		overflow: auto;
		min-height: 0;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		align-items: flex-start;
	}
	section > :global(.p-kv) {
		align-self: stretch;
	}
	h3 {
		margin: 0;
		font-weight: 600;
		color: var(--text-2);
	}
	h3 .p-c3 {
		font-weight: 400;
	}
	.ex {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
		align-self: stretch;
	}
	.tile {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		aspect-ratio: 3 / 2;
		border-radius: var(--r-2);
		background: var(--sunken);
		color: var(--text-2);
		text-decoration: none;
		overflow: hidden;
	}
	.tile:hover {
		box-shadow: inset 0 0 0 1px var(--line-strong);
	}
	.kind {
		position: absolute;
		top: 6px;
		left: 6px;
		padding: 0 5px;
		border-radius: var(--r-1);
		background: var(--raised);
		color: var(--text);
	}
	.etitle {
		max-width: 90%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tag {
		height: 20px;
	}
	.use {
		display: flex;
		gap: 8px;
		align-self: stretch;
		padding: 8px 10px;
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.use > span {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.use > :global(.p-i) {
		flex: none;
		margin-top: 2px;
		color: var(--accent);
	}
	.none {
		margin: 0;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.rel {
		display: flex;
		align-items: center;
		gap: 6px;
		align-self: stretch;
		color: var(--text);
		text-decoration: none;
		min-width: 0;
	}
	.rtitle {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
