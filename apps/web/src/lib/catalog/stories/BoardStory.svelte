<script lang="ts">
	import { BoardCard, type BoardCardItem } from "@yard/shared/ui";

	let { sample = "Plan", readOnly = false }: { kind?: string; sample?: string; readOnly?: boolean } = $props();

	const CARDS: Record<string, BoardCardItem> = {
		Decision: { id: "d", label: "Decision", icon: "circle-alert", title: "Grow to 100k users without a rewrite?", body: "Asked in the chat at 9:12", actions: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }, { id: "talk", label: "Talk it through" }] },
		Urgent: { id: "u", label: "Decision", icon: "circle-alert", tone: "urgent", title: "Grow to 100k users without a rewrite?", body: "Asked in the chat at 9:12", actions: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }, { id: "talk", label: "Talk it through" }] },
		Plan: { id: "p", label: "Plan", icon: "sticky-note", title: "Foundation", body: "Rooms, messages and sign-in. Read the plan before it starts.", movable: true, openable: true, actions: [{ id: "approve", label: "Approve plan" }, { id: "edit", label: "Edit" }, { id: "not", label: "Later" }] },
		Ready: { id: "r", label: "Review", icon: "eye", title: "Text chat", body: "7 files, tests pass", mono: "Into goal/discord", movable: true, openable: true, report: true, actions: [{ id: "merge", label: "Approve" }, { id: "report", label: "See report" }, { id: "back", label: "Send back" }] },
		Working: { id: "w", label: "Project", icon: "layers", title: "Presence", agent: "claude", body: "Claude working, 2 of 4 met", movable: true, openable: true, actions: [] },
		Done: { id: "m", label: "Merged", icon: "circle-check", title: "Accounts", body: "Oct 30", openable: true, actions: [] },
		"No account": { id: "n", label: "No account", icon: "circle-alert", tone: "warn", title: "Retry budget across the SDK", body: "Nobody has an agent account available for this project.", movable: true, actions: [{ id: "connect", label: "Connect an account" }, { id: "try", label: "Try again" }, { id: "not", label: "Not now", quiet: true }] },
	};
</script>

<div class="w-full max-w-[340px]"><BoardCard card={CARDS[sample] ?? CARDS.Plan!} {readOnly} onopen={() => {}} /></div>
