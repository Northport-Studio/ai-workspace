<!--
	Run now with inputs (A61): one field per input of the automation (text, number, a switch, a choice, project
	paths), with its description under it, and whether this is a test run (Notify steps post only to you).
	Stateless: the page passes `AutomationsState`'s `running`, `values`, `test` and `formError`.
-->
<script lang="ts">
	import type { ActionInput, AutomationSummary } from "@yard/shared/contract";
	import { Alert, Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, Select, TextArea, TextField, Toggle } from "@yard/shared/ui";

	interface Props {
		automation: AutomationSummary;
		values: Record<string, unknown>;
		test: boolean;
		error?: string | null;
		busy?: boolean;
		onvalue: (name: string, value: unknown) => void;
		ontest: (on: boolean) => void;
		onsubmit: () => void;
		onclose: () => void;
	}

	let { automation, values, test, error = null, busy = false, onvalue, ontest, onsubmit, onclose }: Props = $props();

	const labelOf = (i: ActionInput) => `${i.label ?? i.name}${i.required ? "" : " (optional)"}`;
	const text = (v: unknown) => (Array.isArray(v) ? v.join("\n") : v === undefined || v === null ? "" : String(v));

	function submit(event: SubmitEvent) {
		event.preventDefault();
		onsubmit();
	}
</script>

<Modal width={520} label="Run {automation.title}" {onclose}>
	<form class="contents" onsubmit={submit} data-run-inputs={automation.id}>
		<DialogHeader title="Run {automation.title}" description={automation.description || undefined} />
		<DialogBody>
			{#each automation.inputs as input (input.name)}
				<div class="p-field">
					{#if input.type === "bool"}
						<span class="p-hstack gap-1"><Checkbox checked={values[input.name] === true} label={labelOf(input)} onchange={(on) => onvalue(input.name, on)} /><span aria-hidden="true">{labelOf(input)}</span></span>
					{:else if input.type === "choice"}
						<Select label={labelOf(input)} value={text(values[input.name])} options={(input.options ?? []).map((o) => ({ value: o, label: o }))} onchange={(v) => onvalue(input.name, v)} full />
					{:else if input.type === "files"}
						<span class="p-field-label">{labelOf(input)}</span>
						<TextArea value={text(values[input.name])} rows={3} placeholder="One project path a line" ariaLabel={labelOf(input)} oninput={(v) => onvalue(input.name, v)} />
					{:else}
						<TextField label={labelOf(input)} value={text(values[input.name])} mono={input.type === "number"} placeholder={input.type === "number" ? "0" : undefined} oninput={(v) => onvalue(input.name, v)} />
					{/if}
					{#if input.description}<span class="p-field-hint">{input.description}</span>{/if}
				</div>
			{:else}
				<p class="p-c3">It asks for nothing.</p>
			{/each}
			<div class="p-hstack gap-2 p-c2">
				<Toggle checked={test} label="Test run" onchange={ontest} />
				<span>Test run <span class="p-c3">— Notify steps post only to you</span></span>
			</div>
			{#if error}<Alert tone="danger" title={error} />{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={onclose}>Cancel</Button>
			<Button variant="primary" type="submit" icon="play" loading={busy} data-run-submit>{test ? "Start test run" : "Run"}</Button>
		</DialogFooter>
	</form>
</Modal>
