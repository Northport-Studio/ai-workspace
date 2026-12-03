<script lang="ts">
	/* The Needs card of remote runs in its states: runners to pick from, one picked with runs, met here, none, loading, read only. */
	import type { ComponentProps } from "svelte";
	import { NeedsCard, type NeedsRun, type NeedsRunner } from "@yard/shared/ui";

	interface Props {
		view?: string;
	}

	let { view = "pick" }: Props = $props();

	const runners: NeedsRunner[] = [
		{ id: "r1", name: "studio-win11", kind: "org", online: true, state: "confirmed", missing: [], platform: "Windows · direct", spec: "16 CPU · 32 GB · real screen", outdated: false, allowed: "workspace" },
		{ id: "r2", name: "henrik-macbook", kind: "personal", online: false, state: "reported", missing: [], platform: "macOS · direct", spec: "10 CPU · 32 GB · real screen", outdated: false, allowed: "project" },
		{ id: "r3", name: "Yard Windows", kind: "official", online: true, state: "not-allowed", missing: [], platform: "Windows · direct", spec: "8 CPU · 16 GB · real screen", outdated: false, allowed: null },
		{ id: "r4", name: "yard-server-01", kind: "org", online: true, state: "missing", missing: ["runs Linux, not Windows"], platform: "Linux · docker · GPU", spec: "36 CPU · 251 GB · GPU", outdated: false, allowed: "workspace" },
	];
	const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
	// A plain grey picture stands in for a screenshot: the catalog has no project files.
	const shot = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#3a6ea5"/><rect x="40" y="30" width="240" height="120" fill="#f3f3f3"/><rect x="40" y="30" width="240" height="18" fill="#d8d8d8"/><text x="52" y="43" font-size="11" font-family="sans-serif">Northport Inventory</text></svg>')}`; // tokens-allow: a stand-in screenshot, not UI chrome
	const runs: NeedsRun[] = [
		{ id: "rrn_3", runnerId: "r1", runnerName: "studio-win11", command: "dotnet test && dotnet run --project App -- --screenshot $YARD_OUT/main.png", state: "running", exitCode: null, error: null, probe: false, screenshots: [], createdAt: at(1), finishedAt: null },
		{ id: "rrn_2", runnerId: "r1", runnerName: "studio-win11", command: "dotnet test", state: "failed", exitCode: 1, error: null, probe: false, screenshots: ["main.png", "settings.png"], createdAt: at(12), finishedAt: at(10) },
		{ id: "rrn_1", runnerId: "r1", runnerName: "studio-win11", command: "(probe)", state: "passed", exitCode: 0, error: null, probe: true, screenshots: ["probe.png"], createdAt: at(30), finishedAt: at(29) },
	];
	const log = ["Restoring packages…", "  Passed!  - Failed: 0, Passed: 42, Skipped: 0, Total: 42", "[yard] output: 184 KB packed"];
	const noop = () => {};
	const propsFor = (view: string): ComponentProps<typeof NeedsCard> => ({
		label: view === "here" ? "Linux desktop" : "Windows desktop",
		why: view === "here" ? "Open the Electron window and take a screenshot" : "The WinForms settings window has to open on a real Windows desktop",
		metHere: view === "here",
		runners: view === "none" ? [] : runners,
		chosenId: view === "picked" || view === "viewer" ? "r1" : null,
		runs: view === "picked" || view === "viewer" ? runs : [],
		canAct: view !== "viewer",
		loaded: view !== "loading",
		busy: null,
		error: null,
		openRun: view === "picked" ? "rrn_2" : null,
		log,
		fileUrl: () => shot,
		onchoose: noop,
		scope: "workspace",
		onscope: noop,
		onconnectmachine: view === "viewer" ? undefined : noop,
		onprobe: noop,
		oncancel: noop,
		ontogglelog: noop,
	});
	const card = $derived(propsFor(view));
</script>

<div class="max-w-[440px]"><NeedsCard {...card} /></div>
