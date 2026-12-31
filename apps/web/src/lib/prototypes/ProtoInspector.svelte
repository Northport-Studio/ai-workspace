<!--
	A prototype's Details (round-3 `files-open`), Pane's `.p-inspector`: Inside / Size / Edited of the bundle, the
	machines that keep a copy (`.p-syncrow`), what links to it ("Linked in N", object chips) and, under them, the
	round's comments (the `comments` snippet). Stateless: `ProtoDetails` and `BacklinkList` read what it shows.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import type { FileCopy, ObjectBacklinks } from "@yard/shared/contract";
	import { Badge, Icon, type IconName } from "@yard/shared/ui";
	import Chip from "#lib/shell/chip/Chip.svelte";
	import type { ObjectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { formatSize } from "#lib/objects/raw.svelte.ts";
	import type { BundleSize } from "./proto-details.ts";

	interface Props {
		/** "round-1/ 5 pages · title-card.png": what the round holds. */
		inside: string;
		size: BundleSize | null;
		copies: readonly FileCopy[] | null;
		links: ObjectBacklinks | null;
		org: string;
		inProject?: string | null;
		cache?: ObjectCache;
		comments?: Snippet;
	}

	let { inside, size, copies, links, org, inProject = null, cache, comments }: Props = $props();

	const MACHINE_ICON: Record<FileCopy["role"], IconName> = { primary: "monitor", on_demand: "laptop", runner_only: "server" };
	const copyWords = (c: FileCopy) => (c.state === "on_demand" ? "On demand · streaming" : c.label);
</script>

<aside class="p-inspector inspector" aria-label="Details" data-proto-details>
	<div class="sec">
		<dl class="p-kv">
			<dt>Inside</dt><dd>{inside}</dd>
			{#if size}
				<dt>Size</dt><dd data-proto-size>{formatSize(size.bytes)}{size.breakdown ? ` · ${size.breakdown}` : ""}</dd>
				{#if size.editedMs !== null}<dt>Edited</dt><dd>{relativeTime(new Date(size.editedMs).toISOString())}</dd>{/if}
			{/if}
		</dl>
	</div>
	{#if copies?.length}
		<div class="sec" data-proto-copies>
			<div class="p-h4">Copies</div>
			{#each copies as copy (copy.machineId)}
				<div class="p-syncrow" class:is-off={!copy.online}>
					<Icon name={MACHINE_ICON[copy.role]} />
					<span class="p-syncrow-name">{copy.name}</span>
					{#if copy.home}<Badge tone="accent">Home</Badge>{:else if copy.role === "primary"}<Badge tone="accent">Primary</Badge>{/if}
					<span class="p-syncrow-meta">{#if copy.state === "full"}<Icon name="circle-check" size="sm" class="p-t-success" />{/if}{copyWords(copy)}</span>
				</div>
			{/each}
		</div>
	{/if}
	{#if links?.backlinks.length}
		<div class="sec" data-proto-links>
			<div class="p-h4">Linked in <span class="p-c3 n">{links.backlinks.length}{links.truncated ? "+" : ""}</span></div>
			<div class="p-chips">
				{#each links.backlinks as b (b.id)}<Chip {org} object={b.object.id} {inProject} {cache} />{/each}
			</div>
		</div>
	{/if}
	{#if comments}<div class="sec thread">{@render comments()}</div>{/if}
</aside>

<style>
	.inspector {
		min-width: 0;
		overflow: auto;
	}
	.sec {
		padding: 12px 14px;
		border-bottom: 1px solid var(--line);
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	.sec:last-child {
		border-bottom: 0;
	}
	.thread {
		padding: 0;
		flex: 1;
		min-height: 0;
	}
	.n {
		font-weight: 400;
	}
</style>
