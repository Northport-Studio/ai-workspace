<script lang="ts">
	import { RuleCard, type RuleCardMode } from "@yard/shared/ui";

	let { changed = false, mode: start = "in_order" }: { changed?: boolean; mode?: RuleCardMode } = $props();
	const all = [
		{ id: "opus", provider: "claude", label: "Opus 5.5" },
		{ id: "gpt", provider: "codex", label: "GPT-6.1" },
		{ id: "grok", provider: "grok", label: "Grok 5" },
	];
	let order = $state(["opus", "gpt"]);
	// svelte-ignore state_referenced_locally
	let mode = $state(start);
	const menu = [
		{ id: "rename", label: "Rename", onselect: () => {} },
		{ id: "edit", label: "Edit rule", onselect: () => {} },
		{ id: "duplicate", label: "Duplicate", onselect: () => {} },
		{ id: "delete", label: "Delete rule…", tone: "danger" as const, onselect: () => {} },
	];
</script>

<div class="w-[560px] max-w-full rounded-(--r-3) border border-line bg-(--panel)">
	<RuleCard name="Writing and changing code" instructions="Run the tests before saying it is done." agents={order.flatMap((id) => all.filter((one) => one.id === id))} available={all} {mode} tag={changed ? "Changed for this project" : "Workspace"} {changed} onorder={(ids) => (order = ids)} onmode={(next) => (mode = next)} {menu} />
</div>
