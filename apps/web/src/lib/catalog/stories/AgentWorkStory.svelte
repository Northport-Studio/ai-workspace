<script lang="ts">
	import type { AutomationChanges } from "@yard/shared/contract";
	import { SplitButton } from "@yard/shared/ui";
	import AgentChanges from "#lib/automations/AgentChanges.svelte";
	import BeingMade from "#lib/automations/BeingMade.svelte";
	import SecretsNeeded from "#lib/automations/SecretsNeeded.svelte";
	import type { MakingRow } from "#lib/automations/agent-work.svelte.ts";
	import DraftComposer from "#lib/automations/DraftComposer.svelte";
	import TestRunBanner from "#lib/automations/TestRunBanner.svelte";
	import type { TestRunView } from "#lib/automations/test-run.svelte.ts";
	import { DOC_START_ITEMS } from "#lib/library/make-prototype.svelte.ts";

	/* Agent work on objects (A32, A59, A60): a doc's Start work, a test run's banner, the draft composer and an agent's diff chips. */
	let { problems = false }: { problems?: boolean } = $props();

	// ui-state: the story's composer text, typed into by hand.
	let prompt = $state("Every weekday at 9, check the staging deploy and post a summary to #shed");

	const live: TestRunView = { live: true, step: 4, of: 6, elapsed: "16 min", passed: 3, warned: 0, failed: 0, status: "running", current: "Check the deploy" };
	const done: TestRunView = { live: false, step: 6, of: 6, elapsed: "21 min", passed: 5, warned: 1, failed: 0, status: "passed", current: null };

	const making = (id: string, over: Partial<MakingRow>) => ({ id, project: "p", kind: "automation", verb: "making", state: "working", key: id, chatId: null, title: "Draft automation", target: null, ...over }) as MakingRow;
	const MAKING = [making("SHED-61", { target: { title: "Berlin weather to Discord" } as MakingRow["target"] }), making("SHED-58", { verb: "changing", state: "your_turn", title: "Release script" })];

	const changes = $derived<AutomationChanges>({
		files: [
			{ path: "flow.yaml", added: 6, removed: 1 },
			{ path: "README.md", added: 3, removed: 0 },
		],
		flowYaml: "name: Staging check\n",
		flow: problems ? null : ({ name: "Staging check", steps: [] } as unknown as AutomationChanges["flow"]),
		problems: problems ? ["flow.yaml: step 3 has no `run`"] : [],
		version: 4,
	});
</script>

<div class="story">
	<section>
		<h3 class="p-c3">Being made</h3>
		<BeingMade rows={MAKING} href={() => "#"} />
	</section>
	<section>
		<h3 class="p-c3">Secrets needed</h3>
		<SecretsNeeded names={["DISCORD_WEBHOOK_URL"]} busy={false} onsave={async () => true} />
	</section>
	<section>
		<h3 class="p-c3">Doc · Start work</h3>
		<SplitButton label="Start work" icon="play" variant="primary" size="sm" items={DOC_START_ITEMS} menuLabel="More ways to start" onclick={() => {}} onselect={() => {}} />
	</section>
	<section>
		<h3 class="p-c3">Test run</h3>
		<TestRunBanner view={live} by="You" runner="gpu-box" busy={false} onstop={() => {}} ondismiss={() => {}} />
		<TestRunBanner view={done} by="Claude" runner="gpu-box" busy={false} onstop={() => {}} ondismiss={() => {}} />
	</section>
	<section>
		<h3 class="p-c3">Draft composer</h3>
		<DraftComposer value={prompt} folder="shed/.yard/automations/" last={{ title: "Friday feedback", onopen: () => {} }} oninput={(t) => (prompt = t)} ondraft={() => {}} />
	</section>
	<section>
		<h3 class="p-c3">Agent changes</h3>
		<AgentChanges {changes} rawHref="#" onkeep={() => {}} />
	</section>
</div>

<style>
	.story {
		display: grid;
		gap: var(--sp-6);
		padding: var(--sp-6);
		max-width: 760px;
	}
	section {
		display: grid;
		gap: var(--sp-3);
	}
	h3 {
		margin: 0;
	}
</style>
