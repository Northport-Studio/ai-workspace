<script lang="ts">
	/**
	 * What the app did while starting, as a terminal would show it: the backend's steps (`/api/trace`) and the window's own
	 * lines (its requests, how long they wait). On the "Starting" screen, so a start that hangs shows where.
	 */
	import { Button } from "@yard/shared/ui";

	interface Props {
		lines: { at: string; text: string; from: "backend" | "window" }[];
	}
	let { lines }: Props = $props();
	let box = $state<HTMLPreElement | null>(null);
	let copied = $state(false);
	const time = (iso: string) => iso.slice(11, 19);
	const text = $derived(lines.map((l) => `${time(l.at)} ${l.from === "window" ? "[window] " : ""}${l.text}`).join("\n"));

	// Follows the newest line, as a terminal does.
	$effect(() => {
		void lines.length;
		if (box) box.scrollTop = box.scrollHeight;
	});

	async function copy() {
		await navigator.clipboard.writeText(text).catch(() => {});
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<section class="flex w-full flex-col gap-2" data-trace>
	<div class="flex items-center gap-2">
		<h2 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">What Yard is doing</h2>
		<Button size="sm" variant="ghost" onclick={copy}>{copied ? "Copied" : "Copy"}</Button>
	</div>
	<pre bind:this={box} class="m-0 h-72 overflow-auto rounded-lg border border-line bg-bg-subtle p-3 font-mono text-(length:--text-sm)/(--lh) leading-relaxed whitespace-pre-wrap">{#each lines as l, i (i)}<span class="text-(--text-2)">{time(l.at)}</span> {#if l.from === "window"}<span class="text-(--text-2)">[window]</span> {/if}{l.text}
{/each}</pre>
</section>
