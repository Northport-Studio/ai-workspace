<script lang="ts">
	/*
	 * The owner's standing approval rules on this project: whose suggested changes go through without asking, and
	 * where. Remove makes that person's changes ask again.
	 */
	import type { ApprovalRuleDto } from "@yard/shared/contract";
	import { Button } from "@yard/shared/ui";
	import type { ApprovalRules } from "./project-conversation.svelte.ts";

	let { approvals }: { approvals: ApprovalRules } = $props();

	const SCOPE: Record<ApprovalRuleDto["scope"], string> = { thread: "in one thread", project: "all changes to this project", once_per_thread: "asks once per thread" };
</script>

<section class="flex flex-col gap-2" data-approval-rules>
	<h3 class="text-body font-medium">Approval rules</h3>
	{#if !approvals.rules.length}
		<p class="text-small text-fg-muted">None. Other people's agents suggest changes to your project; you approve each, or choose a rule when you do.</p>
	{/if}
	{#each approvals.rules as rule (rule.id)}
		<div class="flex items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2 text-body" data-approval-rule={rule.id}>
			<span class="min-w-0 flex-1"><span class="font-medium">{rule.forUser.name}</span>'s changes · {SCOPE[rule.scope]}</span>
			<Button size="xs" variant="ghost" onclick={() => void approvals.remove(rule)}>Remove</Button>
		</div>
	{/each}
	{#if approvals.error}<p class="text-small text-danger-text">{approvals.error}</p>{/if}
</section>
