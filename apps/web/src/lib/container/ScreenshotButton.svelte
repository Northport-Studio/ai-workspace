<script lang="ts">
	import { Banner, Button, Checkbox, Popover, Select, TextField } from "@horus/shared/ui";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { ScreenshotState, VIEWPORTS, type ViewportId } from "./screenshot.svelte.ts";

	interface Props {
		workspaceId: string;
		/** Container slug; null captures in the workspace's own box. */
		container: string | null;
	}

	let { workspaceId, container }: Props = $props();

	// svelte-ignore state_referenced_locally
	const shots = new ScreenshotState(workspaceId, container);
	let anchor = $state<HTMLElement | null>(null);
	let open = $state(false);

	async function capture(mode: "url" | "screen") {
		if (!(await shots.capture(mode))) return;
		toasts.show(shots.warnings.length ? "Screenshot added to the canvas, with warnings" : "Screenshot added to the canvas");
		if (!shots.warnings.length) open = false;
	}
</script>

<span bind:this={anchor} class="inline-flex" data-screenshot>
	<!-- The same outline button as Terminal beside it in the container toolbar. -->
	<button type="button" class="flex-none rounded-[7px] border border-line-2 bg-transparent px-[10px] py-[6px] text-[12px] text-fg-2 transition-colors duration-100 hover:bg-white/4 hover:text-fg" aria-haspopup="dialog" aria-expanded={open} onclick={() => (open = !open)}>Screenshot</button>
</span>

{#if open}
	<Popover {anchor} placement="bottom-end" width={340} padding={12} label="Take a screenshot" onclose={() => (open = false)}>
		<form
			class="flex flex-col gap-[10px]"
			onsubmit={(event) => {
				event.preventDefault();
				void capture("url");
			}}
		>
			<TextField label="Page to capture" name="screenshot-url" mono autocomplete="off" hint="As seen from inside the container: localhost is the container itself." value={shots.url} oninput={(v) => (shots.url = v)} />
			<Select label="Size" full value={shots.viewport} options={VIEWPORTS.map((v) => ({ value: v.value, label: v.label }))} onchange={(v) => (shots.viewport = v as ViewportId)} />
			<div class="flex items-center gap-[8px] text-[12.5px] text-fg-3">
				<Checkbox label="Capture the whole page" checked={shots.fullPage} onchange={(checked) => (shots.fullPage = checked)} />
				<span>Whole page, not only what fits</span>
			</div>
			{#if shots.error}<Banner tone="red">{shots.error}</Banner>{/if}
			{#if shots.warnings.length}
				<Banner tone="amber">
					<ul class="m-0 flex list-none flex-col gap-[3px] p-0">
						{#each shots.warnings as warning (warning)}<li>{warning}</li>{/each}
					</ul>
				</Banner>
			{/if}
			<div class="flex flex-wrap items-center justify-between gap-[8px]">
				<Button variant="ghost" size="sm" loading={shots.busy === "screen"} disabled={shots.busy !== null} title="Captures the container's virtual display: anything that opened a window" onclick={() => capture("screen")}>Capture display</Button>
				<Button type="submit" size="sm" loading={shots.busy === "url"} disabled={shots.busy !== null || !shots.url.trim()}>Capture page</Button>
			</div>
		</form>
	</Popover>
{/if}
