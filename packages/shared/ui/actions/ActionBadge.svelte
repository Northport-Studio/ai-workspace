<script lang="ts" module>
	/** What a step or an action is, as the badge says it: `script` is "Script only", `agent` "Agent". */
	export type ActionBadgeKind = "script" | "agent" | "approval" | "action" | "wait" | "if" | "notify";
</script>

<script lang="ts">
	/*
	 * The badge of a step or an action: Script only (runs the saved script, no agent), Agent (a step that asks one, in the
	 * info colour so it is told apart wherever it is used), Approval, Action, Wait, If, Notify. Always a word, never a
	 * colour alone. `label` replaces the word ("Agent checks text", "1 approval").
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		kind: ActionBadgeKind;
		label?: string;
		class?: string;
	}

	let { kind, label, class: klass = "" }: Props = $props();

	const WORD: Record<ActionBadgeKind, string> = { script: "Script only", agent: "Agent", approval: "Approval", action: "Action", wait: "Wait", if: "If", notify: "Notify" };
	const ICON: Record<ActionBadgeKind, IconName> = { script: "terminal", agent: "chat", approval: "user", action: "zap", wait: "clock", if: "branch", notify: "bell" };
</script>

<span
	class={cx(
		"inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-full border px-2 text-(length:--text-sm)/(--lh)",
		kind === "agent" ? "border-transparent bg-info-bg text-info-text" : "border-line bg-(--panel) text-(--text-2)",
		klass,
	)}
	data-action-badge={kind}
>
	<Icon name={ICON[kind]} size={12} class="flex-none" />{label ?? WORD[kind]}
</span>
