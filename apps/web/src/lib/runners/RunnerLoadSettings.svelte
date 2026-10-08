<script lang="ts">
	import { Button, TextField, Toggle } from "@yard/shared/ui";
	import type { LoadForm, RunnerLoadSettings } from "./load.svelte.ts";

	interface Props {
		form: LoadForm;
		busy?: boolean;
		onsave: (value: RunnerLoadSettings) => void;
	}

	let { form, busy = false, onsave }: Props = $props();
</script>

<!-- When new agent turns wait for the runner's machine: either threshold, held until both are below threshold − hysteresis. -->
<div class="flex flex-col gap-[10px]" data-runner-load>
	<div class="grid grid-cols-2 gap-[8px] max-[480px]:grid-cols-1">
		<TextField size="sm" mono label="CPU threshold %" value={form.cpu} oninput={(v) => (form.cpu = v)} error={form.errors.cpu} />
		<TextField size="sm" mono label="Memory threshold %" value={form.memory} oninput={(v) => (form.memory = v)} error={form.errors.memory} />
		<TextField size="sm" mono label="Hysteresis (points)" value={form.hysteresis} oninput={(v) => (form.hysteresis = v)} error={form.errors.hysteresis} hint="Turns start again below threshold − this." />
		<TextField size="sm" mono label="Longest wait (minutes)" placeholder="no limit" value={form.maxWait} oninput={(v) => (form.maxWait = v)} error={form.errors.maxWait} hint="Empty: a turn waits as long as it takes." />
		<TextField size="sm" mono label="Stop finished boxes after (minutes)" value={form.busyIdle} oninput={(v) => (form.busyIdle = v)} error={form.errors.busyIdle} hint="While more turns wait than may run." />
	</div>
	<label class="flex items-center justify-between gap-[12px] text-small text-fg-muted">
		<span>Pause idle workspaces when the load is critical; they restart by themselves once it is back to normal. Ones a person stopped stay stopped.</span>
		<Toggle checked={form.autoPause} label="Pause idle workspaces under critical load" onchange={(v) => (form.autoPause = v)} />
	</label>
	<div class="flex justify-end">
		<Button variant="secondary" size="sm" loading={busy} disabled={!form.dirty} onclick={() => form.value && onsave(form.value)}>Save load settings</Button>
	</div>
</div>
