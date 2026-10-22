<script lang="ts">
	/* The screenshot form of a project, opened from its menu: a page or the virtual display, captured in its box and put on its canvas. */
	import { Banner, Button, Checkbox, Popover, Select, TextField } from "@yard/shared/ui";
	import { ScreenshotState, VIEWPORTS, type ViewportId } from "./screenshot.svelte.ts";

	interface Props {
		workspaceId: string;
		/** Container slug; null captures in the workspace's own box. */
		container: string | null;
		/** What the popover hangs from; null while it is closed. */
		anchor: HTMLElement | null;
		onclose: () => void;
		/** Says that the screenshot was added. */
		ontoast: (text: string) => void;
	}

	let { workspaceId, container, anchor, onclose, ontoast }: Props = $props();

	// svelte-ignore state_referenced_locally
	const shots = new ScreenshotState(workspaceId, container);

	async function capture(mode: "url" | "screen") {
		if (!(await shots.capture(mode))) return;
		ontoast(shots.warnings.length ? "Screenshot added to the project's context, with warnings" : "Screenshot added to the project's context");
		if (!shots.warnings.length) onclose();
	}
</script>

{#if anchor}
	<Popover {anchor} placement="bottom-end" width={340} padding={12} label="Take a screenshot" {onclose}>
		<form
			class="flex flex-col gap-[10px]"
			onsubmit={(event) => {
				event.preventDefault();
				void capture("url");
			}}
		>
			<TextField label="Page to capture" name="screenshot-url" mono autocomplete="off" hint="As seen from inside the container: localhost is the container itself." value={shots.url} oninput={(v) => (shots.url = v)} />
			<Select label="Size" full value={shots.viewport} options={VIEWPORTS.map((v) => ({ value: v.value, label: v.label }))} onchange={(v) => (shots.viewport = v as ViewportId)} />
			<div class="flex items-center gap-[8px] text-small text-fg-muted">
				<Checkbox label="Capture the whole page" checked={shots.fullPage} onchange={(checked) => (shots.fullPage = checked)} />
				<span>Whole page, not only what fits</span>
			</div>
			{#if shots.error}<Banner tone="red">{shots.error}</Banner>{/if}
			{#if shots.warnings.length}
				<Banner tone="amber">
					<ul class="m-0 flex list-none flex-col gap-[3px] p-0">
						{#each shots.warnings as warning, i (i)}<li>{warning}</li>{/each}
					</ul>
				</Banner>
			{/if}
			<div class="flex flex-wrap items-center justify-between gap-[8px]">
				<Button variant="ghost" size="sm" loading={shots.busy === "screen"} disabled={shots.busy !== null} title="Captures the project's virtual display: anything that opened a window" onclick={() => capture("screen")}>Capture display</Button>
				<Button variant="primary" type="submit" size="sm" loading={shots.busy === "url"} disabled={shots.busy !== null || !shots.url.trim()}>Capture page</Button>
			</div>
		</form>
	</Popover>
{/if}
