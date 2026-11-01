<script lang="ts">
	import { DraftBar, DraftCollect, DraftSetup, type DraftItemRow, type DraftStep } from "@yard/shared/ui";

	let { dropping = false, part = "collect" }: { dropping?: boolean; part?: "bar" | "collect" | "setup" } = $props();
	let step = $state<DraftStep>("collect");
	let open = $state(true);
	let title = $state("Resumable uploads");
	let about = $state("Big files should survive a dropped connection, in the API, the SDK and the web app.");
	let start = $state("direct");
	let unticked = $state(new Set(["Spike notes"]));
	const base: Omit<DraftItemRow, "ticked">[] = [
		{ key: "uploads.ts", ref: { kind: "file", id: "src/uploads.ts" }, label: "uploads.ts", why: "You dropped this", depth: 0 },
		{ key: "Upload limits", ref: { kind: "doc", id: "doc_1" }, label: "Upload limits", why: "You dropped this", depth: 0 },
		{ key: "failed.png", ref: { kind: "file", id: "uploads/failed.png" }, label: "failed-uploads-by-size.png", why: "It shows this picture", depth: 1 },
		{ key: "Chunked uploads spike", ref: { kind: "project", id: "c1" }, label: "Chunked uploads spike", why: "It links this project", depth: 1 },
		{ key: "Spike notes", ref: { kind: "doc", id: "doc_2" }, label: "Spike notes", why: "That project made this doc", depth: 2 },
	];
	const rows = $derived(base.map((row) => ({ ...row, ticked: !unticked.has(row.key) })));
	const chips = base.slice(0, 2).map((row) => ({ key: row.key, ref: row.ref, label: row.label }));
	const noop = () => {};
</script>

<div class="flex w-full max-w-4xl flex-col gap-2">
	<DraftBar {title} {chips} step={part === "setup" ? "setup" : step} listOpen={part === "collect" && open} {dropping} ontitle={(next) => (title = next)} onstep={(next) => (step = next)} onlist={(next) => (open = next)} oncontinue={() => (open = true)} onremove={noop} ondiscard={noop} />
	{#if part === "collect"}
		<DraftCollect {rows} leftOut={[{ key: "deep", label: "Old research", why: "Left out: too many links away" }]} ontick={(key, on) => { const next = new Set(unticked); if (on) next.delete(key); else next.add(key); unticked = next; }} onkeep={noop} oncontinue={noop} />
	{:else if part === "setup"}
		<DraftSetup {about} repos={[{ id: "a", name: "atlas-api", detail: "Worktree from main", ticked: true }, { id: "b", name: "atlas-sdk", detail: "", ticked: false }]} rules={[{ id: "r", name: "Writing code", agents: [{ id: "x", provider: "claude", label: "Opus" }, { id: "y", provider: "codex", label: "GPT" }] }]} branch="ctr/resumable-uploads" directory="resumable-uploads/" attached={4} starts={[{ value: "direct", label: "Project" }, { value: "spec", label: "Spec first" }, { value: "goal", label: "Goal" }]} {start} startLine="Off: the agent starts on the code right away." onabout={(next) => (about = next)} onrepo={noop} onstart={(next) => (start = next)} ontogglerule={noop} onback={noop} onempty={noop} ongo={noop} />
	{/if}
</div>
