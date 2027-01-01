<script lang="ts">
	// The W13 Outputs parts with demo data: the agent's report, screenshot sets and their compare dialog, a recording
	// with comments at times, and the Capture popover.
	import { Button, CapturePopover, OutputCompare, OutputReport, OutputScreenshots, RecordingCard, type CaptureForm, type OutputShotSet, type RecordingComment } from "@yard/shared/ui";

	interface Props {
		kind: "OutputReport" | "OutputScreenshots" | "OutputCompare" | "RecordingCard" | "CapturePopover";
		phase?: "loading" | "read" | "error";
		long?: boolean;
	}
	let { kind, phase = "read", long = false }: Props = $props();

	const shot = (path: string, label: string, side: "before" | "after", src: string) => ({ path, label, side, src });
	const sets: OutputShotSet[] = [
		{ key: "timetable", title: "Timetable", section: "pairs", shots: [shot(".yard/screenshots/timetable-before.png", "Before", "before", "/marketing/board-light.png"), shot(".yard/screenshots/timetable-after.png", "After", "after", "/marketing/board-dark.png")] },
		{ key: "home", title: "Home", section: "screens", shots: [shot(".yard/screenshots/home.png", "Desktop", "after", "/marketing/everything-light.png")] },
		{ key: "git", title: "Changes", section: "screens", shots: [shot(".yard/screenshots/git.png", "Desktop", "after", "/marketing/git-light.png")] },
	];
	const paragraph = "<p>The parser read every sailing in the ferry's own time zone, so the evening boats moved by an hour in winter. It now keeps the zone the timetable names and skips cancelled sailings.</p>";
	const html = $derived(
		`<h3>What changed</h3>${paragraph}<ul><li><code>src/timetable/parse.ts</code> keeps the zone</li><li>Two new tests in <code>parse.test.ts</code></li></ul>${long ? `<h3>How it was checked</h3>${paragraph.repeat(4)}` : ""}`,
	);
	const followUps = [{ text: "Show the zone beside each sailing" }, { text: "Warn when a timetable has no zone", href: "#" }];

	// ui-state: the demo's own fold, set, picked follow-up, comments and capture form, as the item page's view keeps them.
	let folded = $state(true);
	let all = $state(false);
	let comparing = $state<OutputShotSet | null>(null);
	let comments = $state<RecordingComment[]>([
		{ id: "c1", at: 3.4, author: "Sam", text: "the menu jumps here" },
		{ id: "c2", at: 7, author: "Ana", text: "toast covers the save button" },
	]);
	let form = $state<CaptureForm>({ url: "http://localhost:3000", viewport: "desktop", fullPage: false, seconds: 10, busy: null, error: null, warnings: [] });
	let anchor = $state<HTMLElement | null>(null);
	let open = $state(true);
	const viewports = [
		{ value: "desktop", label: "Desktop, 1440 × 900" },
		{ value: "phone", label: "Phone, 390 × 844" },
	];
</script>

<div class="wrap">
	{#if kind === "OutputReport"}
		<OutputReport title="Keep the ferry's own time zone" html={phase === "loading" ? null : html} at="2 h ago" state={phase} {folded} {long} ontoggle={() => (folded = !folded)} {followUps} onfollowup={() => {}} onretry={() => {}} />
	{:else if kind === "OutputScreenshots" || kind === "OutputCompare"}
		<OutputScreenshots {sets} max={2} {all} onall={() => (all = !all)} onopen={(set) => (comparing = set)} />
		{#if kind === "OutputCompare"}
			<OutputCompare title={(comparing ?? sets[0]!).title} shots={(comparing ?? sets[0]!).shots} hrefOf={() => "#"} onclose={() => (comparing = null)} />
		{/if}
	{:else if kind === "RecordingCard"}
		<RecordingCard src="" title="recording-20261230-1204.webm" at="4 min ago" {comments} canComment href="#" oncomment={(at, text) => (comments = [...comments, { id: `c${comments.length + 1}`, at, author: "You", text }])} />
	{:else}
		<div class="anchor"><span bind:this={anchor}><Button icon="image" haspopup="dialog" expanded={open} onclick={() => (open = !open)}>Capture</Button></span></div>
		{#if open}
			<CapturePopover
				{form}
				{viewports}
				{anchor}
				onurl={(url) => (form = { ...form, url })}
				onviewport={(viewport) => (form = { ...form, viewport })}
				onfullpage={(fullPage) => (form = { ...form, fullPage })}
				onseconds={(seconds) => (form = { ...form, seconds })}
				oncapture={(busy) => (form = { ...form, busy })}
				onclose={() => (open = false)}
			/>
		{/if}
	{/if}
</div>

<style>
	.wrap {
		max-width: 720px;
	}
	.anchor {
		display: flex;
		justify-content: flex-end;
		width: 520px;
		padding-bottom: 380px;
	}
</style>
