<script lang="ts">
	/* Demo of workspace settings → Agents' Who reviews and Ask before rows, and the reviewer's line in a project's Changes. */
	import { GoalAlwaysAsk, ReviewerStatus, Select, SettingsSection, type GoalAlwaysAskItem } from "@yard/shared/ui";
	import { ASK_BEFORE_OFFER, reviewerChoices } from "#lib/crew/reviewer.ts";

	let { kind = "AskBefore", sample = "Default", review = "reviewing", disabled = false }: { kind?: string; sample?: string; review?: string; disabled?: boolean } = $props();

	const SAMPLES: Record<string, GoalAlwaysAskItem[]> = {
		Default: [
			{ kind: "delete-data", label: "Deleting data" },
			{ kind: "secrets", label: "New secrets" },
			{ kind: "merge", label: "Merging to main" },
		],
		Custom: [
			{ kind: "delete-data", label: "Deleting data" },
			{ kind: "merge", label: "Merging to main" },
			{ kind: "custom", label: "Emails to real users" },
		],
		Empty: [{ kind: "secrets", label: "New secrets" }],
	};
	const agents = [
		{ id: "wag_claude", provider: "claude", name: "Claude Code", model: null, enabled: true },
		{ id: "wag_codex", provider: "codex", name: "Codex", model: null, enabled: true },
	];

	let items = $state<GoalAlwaysAskItem[]>([]);
	let reviewer = $state("wag_codex");
	$effect.pre(() => {
		items = SAMPLES[sample] ?? [];
	});
</script>

{#if kind === "ReviewerStatus"}
	<div class="flex w-full max-w-[560px] items-center rounded-panel border border-line bg-surface px-4 py-2">
		<ReviewerStatus state={review === "none" ? "done" : (review as "reviewing" | "done" | "failed")} agent="Codex" comments={review === "done" ? 3 : 0} summary="Two missing null checks and an unhandled error." error={review === "failed" ? "No Codex account of yours can run here." : null} />
	</div>
{:else}
	<div class="w-full max-w-[720px] rounded-panel border border-line-strong bg-surface px-6">
		<SettingsSection layout="field" title="Who reviews" description="Reads every diff before you do and comments on it.">
			<div class="max-w-[320px]"><Select label="Who reviews" hideLabel full size="sm" value={reviewer} options={reviewerChoices(agents)} {disabled} onchange={(value) => (reviewer = value)} /></div>
		</SettingsSection>
		<SettingsSection layout="field" title="Ask before" description="Agents stop and ask before these, on every project.">
			<GoalAlwaysAsk plain title={null} label="Ask before" placeholder="Ask before…" offer={ASK_BEFORE_OFFER} {items} {disabled} onchange={(next) => (items = next)} />
		</SettingsSection>
	</div>
{/if}
