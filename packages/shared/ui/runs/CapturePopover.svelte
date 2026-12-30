<script lang="ts" module>
	export type CaptureBusy = "url" | "screen" | "record" | null;
	export interface CaptureForm {
		url: string;
		viewport: string;
		fullPage: boolean;
		/** How long "Record" records, seconds. */
		seconds: number;
		busy: CaptureBusy;
		error: string | null;
		/** What the last capture noticed: a blank page, overflow, console errors. */
		warnings: string[];
	}
</script>

<script lang="ts">
	// Take a screenshot or a recording (W13, ported from the project's screenshot popover): a page as seen from inside
	// the box, or its virtual display; "Record" makes a video of the page for `seconds` (yard-shot --record). Stateless:
	// the host's form state holds the fields and does the capture.
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import TextField from "../TextField.svelte";
	import Banner from "../controls/Banner.svelte";
	import Popover from "../controls/Popover.svelte";
	import Select from "../controls/Select.svelte";

	interface Props {
		form: CaptureForm;
		viewports: { value: string; label: string }[];
		/** What it hangs from; null while closed. */
		anchor: HTMLElement | null;
		onurl: (url: string) => void;
		onviewport: (id: string) => void;
		onfullpage: (on: boolean) => void;
		onseconds: (seconds: number) => void;
		oncapture: (kind: "url" | "screen" | "record") => void;
		onclose: () => void;
	}

	let { form, viewports, anchor, onurl, onviewport, onfullpage, onseconds, oncapture, onclose }: Props = $props();
	const SECONDS = [5, 10, 30, 60].map((s) => ({ value: String(s), label: `${s} s` }));
</script>

{#if anchor}
	<Popover {anchor} placement="bottom-end" width={340} padding={12} label="Take a screenshot" {onclose}>
		<form
			class="form"
			onsubmit={(event) => {
				event.preventDefault();
				oncapture("url");
			}}
		>
			<TextField label="Page to capture" name="screenshot-url" mono autocomplete="off" hint="As seen from inside the box: localhost is the box itself." value={form.url} oninput={onurl} />
			<Select label="Size" full value={form.viewport} options={viewports} onchange={onviewport} />
			<!-- Checkbox's label names it for assistive tech only; the visible words sit beside it, and a click on them reaches it. -->
			<label class="check"><Checkbox label="Capture the whole page" checked={form.fullPage} onchange={onfullpage} /><span>Capture the whole page</span></label>
			{#if form.error}<Banner tone="red">{form.error}</Banner>{/if}
			{#if form.warnings.length}
				<Banner tone="amber"><ul class="warn">{#each form.warnings as warning, i (i)}<li>{warning}</li>{/each}</ul></Banner>
			{/if}
			<div class="row">
				<Button variant="ghost" size="sm" loading={form.busy === "screen"} disabled={form.busy !== null} title="Captures the box's virtual display: anything that opened a window" onclick={() => oncapture("screen")}>Capture display</Button>
				<Button variant="primary" type="submit" size="sm" loading={form.busy === "url"} disabled={form.busy !== null || !form.url.trim()}>Capture page</Button>
			</div>
			<div class="row">
				<Select size="sm" label="Length" hideLabel value={String(form.seconds)} options={SECONDS} onchange={(v) => onseconds(Number(v))} />
				<Button variant="secondary" size="sm" icon="video" loading={form.busy === "record"} disabled={form.busy !== null || !form.url.trim()} title="Records the page as it loads and runs" onclick={() => oncapture("record")}>Record page</Button>
			</div>
		</form>
	</Popover>
{/if}

<style>
	.form {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
		align-items: center;
		justify-content: space-between;
	}
	.check {
		display: flex;
		align-items: center;
		gap: var(--s1);
		font-size: var(--text-sm);
	}
	.warn {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
