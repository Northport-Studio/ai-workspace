<script lang="ts" module>
	/** The states a run of the runs index is in (`RunStatus` in the contract). */
	export type RunState = "queued" | "running" | "succeeded" | "failed" | "warning" | "cancelled" | "moved";
</script>

<script lang="ts">
	// A run's state as Pane draws it (W41): the tone's icon and a word, so it never rests on colour alone.
	import Status, { type StatusTone } from "../Status.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		status: RunState;
		/** `chip` a badge (tables), `plain` the icon and word, `icon` the icon alone named by the word. */
		variant?: "chip" | "plain" | "icon";
		/** The longer explanation, in the tooltip (a diagnosis). */
		title?: string;
		class?: string;
	}

	let { status, variant = "plain", title, class: klass = "" }: Props = $props();

	const LOOK: Record<RunState, { label: string; tone: StatusTone; icon?: IconName }> = {
		queued: { label: "Queued", tone: "neutral", icon: "clock" },
		running: { label: "Running", tone: "info" },
		succeeded: { label: "Succeeded", tone: "ok" },
		failed: { label: "Failed", tone: "danger" },
		warning: { label: "Warning", tone: "warn" },
		cancelled: { label: "Cancelled", tone: "neutral", icon: "circle-slash" },
		moved: { label: "Moved", tone: "neutral", icon: "arrow-right-left" },
	};
	const look = $derived(LOOK[status]);
</script>

<Status label={look.label} tone={look.tone} icon={look.icon} {variant} spin={status === "running"} {title} class={klass} />
