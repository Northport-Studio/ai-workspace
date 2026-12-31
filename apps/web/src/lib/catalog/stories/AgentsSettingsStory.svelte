<script lang="ts">
	/* Demo of workspace settings → Agents' Who reviews and Ask before rows. */
	import { AskBeforeField, Select, SettingsSection, type AskBeforeItem } from "@yard/shared/ui";
	import { ASK_BEFORE_OFFER, reviewerChoices } from "#lib/crew/reviewer.ts";

	let { sample = "Default", disabled = false }: { kind?: string; sample?: string; disabled?: boolean } = $props();

	const SAMPLES: Record<string, AskBeforeItem[]> = {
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

	let items = $state<AskBeforeItem[]>([]);
	let reviewer = $state("wag_codex");
	$effect.pre(() => {
		items = SAMPLES[sample] ?? [];
	});
</script>

<div class="w-full max-w-[720px] rounded-(--r-3) border border-line-strong bg-(--panel) px-6">
	<SettingsSection layout="field" title="Who reviews" description="Reads every diff before you do and comments on it.">
		<div class="max-w-[320px]"><Select label="Who reviews" hideLabel full size="sm" value={reviewer} options={reviewerChoices(agents)} {disabled} onchange={(value) => (reviewer = value)} /></div>
	</SettingsSection>
	<SettingsSection layout="field" title="Ask before" description="Agents stop and ask before these, on every project.">
		<AskBeforeField plain title={null} label="Ask before" placeholder="Ask before…" offer={ASK_BEFORE_OFFER} {items} {disabled} onchange={(next) => (items = next)} />
	</SettingsSection>
</div>
