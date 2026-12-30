<script lang="ts">
	/*
	 * The project head's split "Run locally" with `#m-run` (plan O, O53): Run locally (this computer, ⌘R), Run on the
	 * org's box (⌥⌘R), Build for playtest, Deploy demo. A row that cannot run now stays, disabled, with the reason as
	 * its hint. While the app runs on this computer the main button stops it. Stateless.
	 */
	import { SplitButton } from "@yard/shared/ui";
	import type { RunChoice, RunMenuItem } from "./project-home.ts";

	interface Props {
		items: RunMenuItem[];
		/** The app runs on this computer now: the button is Stop. */
		running: boolean;
		busy: RunChoice | "stop" | null;
		/** The project's name, for the menu's label ("Run shed"). */
		name: string;
		onrun: (choice: RunChoice) => void;
		onstop: () => void;
	}

	let { items, running, busy, name, onrun, onstop }: Props = $props();

	const local = $derived(items.find((i) => i.id === "local"));
	const rows = $derived(items.map((i) => ({ id: i.id, label: i.label, icon: i.icon, disabled: i.disabled, hint: i.disabled && i.reason ? i.reason : (i.shortcut ?? i.hint) })));
</script>

<span data-run-menu title={!running && local?.disabled ? (local.reason ?? undefined) : undefined}>
	<SplitButton
		label={running ? "Stop" : "Run locally"}
		icon={running ? "circle-stop" : "play"}
		variant="primary"
		size="sm"
		items={rows}
		menuLabel={`Run ${name}`}
		disabled={!running && !!local?.disabled && items.every((i) => i.disabled)}
		loading={busy === "local" || busy === "stop"}
		onclick={() => (running ? onstop() : onrun("local"))}
		onselect={(id) => onrun(id as RunChoice)}
	/>
</span>
