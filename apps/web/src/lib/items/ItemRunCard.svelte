<script lang="ts">
	// An agent turn's run card in an item's conversation (W11): `TurnRunCard` over what `runCard()` read from the
	// turn's activity, with Approve diff / Request changes when the turn edited files. Stateless.
	import { goto } from "$app/navigation";
	import { Button, TurnRunCard, agentMarkFor, type RunMenuActions, type TurnRunTool } from "@yard/shared/ui";
	import type { RunCardView } from "#lib/runs/run-card.ts";
	import { stepPath, type StepFolder } from "./step-path.ts";

	interface Props {
		card: RunCardView;
		title: string;
		href?: string;
		onapprovediff?: () => void;
		/** Without `onapprovediff`: Approve diff links here (the item's Changes tab). */
		diffHref?: string;
		onrequestchanges?: () => void;
		/** A failed turn: Follow up puts what the agent should do next in the composer. */
		onfollowup?: () => void;
		/** A running turn: the step it is on now ("Editing src/app.ts"), shown before the counts. */
		step?: string | null;
		/** The item's folder: the files of its calls are named from there. */
		folder?: StepFolder | null;
	}

	let { card, title, href, onapprovediff, diffHref = "?tab=changes", onrequestchanges, onfollowup, step = null, folder = null }: Props = $props();

	const sub = $derived(card.status === "running" && step ? [step, card.sub].filter(Boolean).join(" · ") : card.sub);

	const agent = $derived(agentMarkFor(card.provider ?? "claude"));
	const tools = $derived<TurnRunTool[]>(
		card.tools.map((t) => ({ id: t.id, kind: t.kind, arg: t.kind === "read" || t.kind === "edit" ? stepPath(t.detail || t.label, folder) : t.detail || t.label, status: t.status, added: t.added, removed: t.removed })),
	);
	const tests = $derived(card.tests ? { passed: card.tests.passed, failed: card.tests.failed, skipped: card.tests.skipped, command: card.tests.command } : null);
	const acting = $derived(card.diff && card.status !== "running");
	const following = $derived(!!onfollowup && card.status === "failed");
	// The shared run menu: Show changes (the item's Changes tab) and Open logs (the run's page).
	const menu = $derived<RunMenuActions>({
		...(card.diff ? { onchanges: () => void goto(diffHref) } : {}),
		...(href ? { onlogs: () => void goto(href) } : {}),
	});
</script>

{#snippet diffActions()}
	<!-- Not primary: the page's one primary is its next step bar (or Start work); a thread holds many cards. -->
	{#if onapprovediff}<Button size="sm" variant="secondary" icon="check" onclick={onapprovediff}>Approve diff</Button>
	{:else}<Button size="sm" variant="secondary" icon="check" href={diffHref}>Approve diff</Button>{/if}
	{#if onrequestchanges}<Button size="sm" variant="ghost" icon="message-square" onclick={onrequestchanges}>Request changes</Button>{/if}
{/snippet}

{#snippet cardActions()}
	{#if acting}{@render diffActions()}{/if}
	{#if following}<Button size="sm" variant={acting ? "ghost" : "secondary"} icon="corner-down-right" onclick={() => onfollowup?.()} data-follow-up>Follow up</Button>{/if}
{/snippet}

<TurnRunCard {agent} {title} status={card.status} {sub} {tools} {tests} subagents={card.subagents} error={card.error} {href} {menu} actions={acting || following ? cardActions : undefined} />
