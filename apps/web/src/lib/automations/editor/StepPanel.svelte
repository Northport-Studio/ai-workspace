<!--
	The selected step's fields (A58): its name and id, what its type needs (a script's command, an agent's prompt with
	the agent that answers it, a request, a message…), the login from the vault it signs in with, then when and where
	it runs (`if`, Runs on, always runs, tries again, timeout) and the secrets it gets. The problems `FlowBundle`
	found on it are listed at the top. Stateless: each change goes out as a patch of the step.
-->
<script lang="ts" module>
	import type { IconName } from "@yard/shared/ui";
	export interface SelectOption {
		value: string;
		label: string;
	}
	/** What the editor's page loads for the panel: none of them hides its field. */
	export interface StepPanelExtras {
		/** The project's agents, for an agent step. */
		agents?: readonly SelectOption[] | null;
		/** The org's login vault (label · domain); null when it is hidden from you. */
		logins?: readonly SelectOption[] | null;
		/** Where the automation runs: the whole automation's, so every step shows it. */
		runsOn?: { value: string; options: readonly { value: string; label: string; icon?: IconName }[]; busy?: boolean; onchange: (value: string) => void } | null;
	}
</script>

<script lang="ts">
	import { ComparisonOperator, type FlowBundleStep } from "@yard/shared/contract";
	import { Checkbox, Icon, Segmented, Select, TextArea, TextField } from "@yard/shared/ui";
	import { stepTypeInfo, type FlowProblem } from "./flow-editor.svelte.ts";

	interface Props extends StepPanelExtras {
		step: FlowBundleStep;
		problems?: readonly FlowProblem[];
		onchange: (patch: Partial<FlowBundleStep>) => void;
	}

	let { step, problems = [], agents = null, logins = null, runsOn = null, onchange }: Props = $props();
	const info = $derived(stepTypeInfo(step.type));
	/** The project's agents, "Project default" first; the step's own kept even when it is not among them. */
	const agentOptions = $derived.by(() => {
		if (step.type !== "agent") return [];
		const own = step.agent && !agents?.some((a) => a.value === step.agent) ? [{ value: step.agent, label: step.agent }] : [];
		return [{ value: "", label: "Project default" }, ...own, ...(agents ?? [])];
	});
	const loginOptions = $derived.by(() => {
		const own = step.logins.filter((id) => !logins?.some((l) => l.value === id)).map((id) => ({ value: id, label: id }));
		return [{ value: "", label: "None" }, ...own, ...(logins ?? [])];
	});

	const list = (text: string) =>
		text
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
	const joined = (items: readonly string[]) => items.join(", ");
	const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => ({ value: m, label: m }));
	const OPERATORS = ComparisonOperator.options.map((o) => ({ value: o, label: o.replaceAll("_", " ") }));
	const errorOf = (field: string) => problems.find((p) => p.path.endsWith(`.${field}`) || p.path.includes(`.${field}.`))?.message ?? null;
	const change = (patch: Record<string, unknown>) => onchange(patch as Partial<FlowBundleStep>);
</script>

<section class="p-vstack gap-3 panel" aria-label="{step.name} step" data-step-panel={step.id}>
	<div class="p-thread-head">
		<span class="p-kind sm {info.kind}"><Icon name={info.icon} size="sm" /></span>{info.label} step
		<span class="p-c3 sub">{info.hint}</span>
	</div>

	{#if problems.length}
		<div class="p-alert danger" role="alert">
			<div class="p-alert-title">{problems.length === 1 ? "One problem" : `${problems.length} problems`}</div>
			<ul class="problems">
				{#each problems as p (p.path + p.message)}<li><span class="p-mono">{p.path}</span> {p.message}</li>{/each}
			</ul>
		</div>
	{/if}

	<div class="p-c2 grid">
		<TextField label="Name" value={step.name} oninput={(v) => change({ name: v })} error={errorOf("name")} />
		<TextField label="Id" mono value={step.id} hint="Later steps read its output as steps.{step.id}" oninput={(v) => change({ id: v })} error={errorOf("id")} />
	</div>

	{#if step.type === "script"}
		<TextArea label="Run" rows={4} value={step.run} placeholder="scripts/build.sh, or a command line" oninput={(v) => change({ run: v })} />
		<TextField label="Repository" value={step.repo ?? ""} placeholder="The project's own files" oninput={(v) => change({ repo: v || undefined })} />
		<TextField label="Tools" value={joined(step.tools)} placeholder="node, git" oninput={(v) => change({ tools: list(v) })} />
	{:else if step.type === "agent"}
		<TextArea label="Prompt" rows={6} value={step.prompt} oninput={(v) => change({ prompt: v })} />
		{#if agents}
			<div data-step-agent><Select label="Agent" full value={step.agent ?? ""} options={agentOptions} onchange={(v) => change({ agent: v || undefined })} /></div>
		{:else}
			<TextField label="Agent" value={step.agent ?? ""} placeholder="The project's default agent" oninput={(v) => change({ agent: v || undefined })} />
		{/if}
		{@render check("Optional: the run goes on if the agent cannot answer", step.optional, (on) => change({ optional: on }))}
	{:else if step.type === "approval"}
		<TextField label="Approvers" value={joined(step.approvers)} placeholder="Anyone in the project" hint="Member handles, separated by commas" oninput={(v) => change({ approvers: list(v) })} />
	{:else if step.type === "wait"}
		<TextField label="Waiting for" value={step.wait.label} hint="Shown as “Waiting for …”" oninput={(v) => change({ wait: { ...step.wait, label: v } })} error={errorOf("label")} />
		<TextField label="Starts on a log line matching" mono value={step.wait.match ?? ""} placeholder="Steam Guard code" oninput={(v) => change({ wait: { ...step.wait, match: v || undefined } })} />
	{:else if step.type === "notify"}
		<TextArea label="Message" rows={4} value={step.message} oninput={(v) => change({ message: v })} />
		<TextField label="To" value={joined(step.to)} placeholder="The automation's owner" hint="Channels or handles, separated by commas" oninput={(v) => change({ to: list(v) })} />
	{:else if step.type === "automation"}
		<TextField label="Automation" mono value={step.run} hint="Its folder name, as in .yard/automations/<name>.flow" oninput={(v) => change({ run: v })} error={errorOf("run")} />
	{:else if step.type === "branch"}
		<TextField label="Goes on only if" mono value={step.if} placeholder={"{{inputs.deploy}} equals true"} oninput={(v) => change({ if: v })} error={errorOf("if")} />
	{:else if step.type === "http"}
		<div class="p-hstack gap-2 request">
			<Select label="Method" value={step.request.method} options={METHODS} onchange={(v) => change({ request: { ...step.request, method: v } })} />
			<div class="url"><TextField label="URL" mono value={step.request.url} oninput={(v) => change({ request: { ...step.request, url: v } })} error={errorOf("url")} /></div>
		</div>
		<p class="p-c3">{step.request.assertions.length} {step.request.assertions.length === 1 ? "check" : "checks"} · {step.request.captures.length} captured · times out after {Math.round(step.request.timeoutMs / 1000)} s</p>
	{:else if step.type === "browser"}
		<TextField label="Page" mono value={step.url} oninput={(v) => change({ url: v })} error={errorOf("url")} />
		<TextArea label="Script" rows={4} value={step.script ?? ""} placeholder="Leave empty to only load the page" oninput={(v) => change({ script: v || undefined })} />
	{:else if step.type === "assert"}
		<TextField label="Value" mono value={step.left} oninput={(v) => change({ left: v })} />
		<Select label="Is" value={step.operator} options={OPERATORS} onchange={(v) => change({ operator: v })} />
		<TextField label="Than / to" mono value={step.right ?? ""} oninput={(v) => change({ right: v || undefined })} />
	{:else if step.type === "health"}
		<TextField label="From steps" mono value={joined(step.from)} placeholder="Every step before it" hint="Step ids, separated by commas" oninput={(v) => change({ from: list(v) })} error={errorOf("from")} />
		<div class="p-c2 grid">
			<TextField label="Degraded over (ms)" value={step.degradedMs?.toString() ?? ""} oninput={(v) => change({ degradedMs: v ? Number(v) : undefined })} />
			<TextField label="Status page component" value={step.component ?? ""} oninput={(v) => change({ component: v || undefined })} />
		</div>
	{/if}

	{#if logins && (step.type === "browser" || step.type === "agent" || step.type === "script" || step.logins.length)}
		<div class="p-vstack gap-1" data-step-login>
			<Select label="Login" full value={step.logins[0] ?? ""} options={loginOptions} onchange={(v) => change({ logins: v ? [v] : [] })} />
			<span class="p-c3 p-sm"><Icon name="key-round" size="xs" /> From the login vault: the step signs in with it, and never sees the password.</span>
		</div>
	{/if}

	<h3 class="p-field-label">When it runs</h3>
	{#if runsOn}
		<div class="p-vstack gap-1" data-step-runs-on>
			<span class="p-field-label">Runs on</span>
			<Segmented size="sm" label="Runs on" items={runsOn.options.map((o) => ({ ...o, disabled: runsOn.busy }))} value={runsOn.value} onchange={runsOn.onchange} />
			<span class="p-c3 p-sm">For the whole automation: every step runs there.</span>
		</div>
	{/if}
	{#if step.type !== "branch"}
		<TextField label="Only if" mono value={step.if ?? ""} placeholder="Always" oninput={(v) => change({ if: v || undefined })} />
	{/if}
	<div class="p-c2 grid">
		<TextField label="Timeout (seconds)" value={step.timeoutMs ? String(step.timeoutMs / 1000) : ""} placeholder="The automation's" oninput={(v) => change({ timeoutMs: v ? Math.round(Number(v) * 1000) : undefined })} error={errorOf("timeoutMs")} />
		<TextField label="Secrets" mono value={joined(step.secrets)} placeholder="NPM_TOKEN" hint="Given as environment variables" oninput={(v) => change({ secrets: list(v) })} error={errorOf("secrets")} />
	</div>
	{@render check("Always runs, even after a step before it failed", step.alwaysRun, (on) => change({ alwaysRun: on }))}
	{@render check("If it fails, try once more", !!step.retries, (on) => change({ retries: on ? 1 : undefined }))}
</section>

{#snippet check(label: string, checked: boolean, onchange: (on: boolean) => void)}
	<div class="p-hstack gap-2"><Checkbox {label} {checked} {onchange} /><span class="p-c2">{label}</span></div>
{/snippet}

<style>
	.panel {
		min-width: 0;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.request {
		align-items: flex-start;
	}
	.url {
		flex: 1;
		min-width: 0;
	}
	.problems {
		margin: 4px 0 0;
		padding-left: 16px;
	}
	.sub {
		margin-left: auto;
		font-weight: 400;
	}
</style>
