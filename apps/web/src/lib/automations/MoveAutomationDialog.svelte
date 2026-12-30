<!--
	Move an automation (A57): pin it to one of the org's runners, or back to the project's own computer. Its next
	runs go there; a run that has started finishes where it is. Stateless: the page passes `AutomationsState`'s
	`moving`, `moveTo` and `runners`.
-->
<script lang="ts">
	import type { AutomationSummary } from "@yard/shared/contract";
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Select } from "@yard/shared/ui";
	import type { RunnerChoice } from "./automations.svelte.ts";

	interface Props {
		automation: AutomationSummary;
		runners: readonly RunnerChoice[];
		value: string;
		busy?: boolean;
		onpick: (id: string) => void;
		onmove: () => void;
		onclose: () => void;
	}

	let { automation, runners, value, busy = false, onpick, onmove, onclose }: Props = $props();

	const options = $derived([{ value: "", label: "The project's computer", hint: "where its files are" }, ...runners.map((r) => ({ value: r.id, label: r.name, hint: r.online ? "online" : "offline" }))]);
	const same = $derived((automation.runsOn ?? "") === value);
</script>

<Modal width={460} label="Move {automation.title}" {onclose}>
	<DialogHeader title="Move {automation.title}" description="Its next runs go to the runner you pick; a run that has started finishes where it is." />
	<DialogBody>
		<Select label="Runs on" {value} {options} onchange={onpick} full />
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="arrow-right-left" disabled={same || busy} onclick={onmove} data-automation-move-submit>Move</Button>
	</DialogFooter>
</Modal>
