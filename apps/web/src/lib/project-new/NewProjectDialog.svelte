<script lang="ts">
	/*
	 * New project (plan O5, Pane workspace-new.html): name, key and template; what the project has; repos to attach;
	 * what of the org it may use; and, beside it, what Create project will make. On a phone it is a full sheet in
	 * steps: Basics → Parts → Repos → Access → Review. ⌘↵ creates, Esc cancels. Stateless: the page hands in the
	 * system (`NewProjectState`) and does the create.
	 */
	import { Alert, Button, Icon, IconButton, Modal, Segmented, Select, Skeleton } from "@yard/shared/ui";
	import GrantsLists from "./GrantsLists.svelte";
	import { countsLine, counts, laterRepos, STEP_LABEL, STEPS, type Step } from "./new-project.ts";
	import type { NewProjectState } from "./new-project.svelte.ts";
	import PartsChecklist from "./PartsChecklist.svelte";
	import RepoRows from "./RepoRows.svelte";
	import Summary from "./Summary.svelte";

	interface Props {
		flow: NewProjectState;
		org: string;
		orgName: string;
		/** A phone: the sheet in steps. */
		phone?: boolean;
		/** The project colour's hue, for the key's dot. */
		hue?: number | null;
		oncreate: () => void;
		onclose: () => void;
	}

	let { flow, org, orgName, phone = false, hue = null, oncreate, onclose }: Props = $props();

	const draft = $derived(flow.draft);
	const template = $derived(flow.template);
	const line = $derived(countsLine(counts(draft)));
	const templateOptions = $derived([{ value: "", label: "Blank project" }, ...flow.sources.templates.map((t) => ({ value: t.id, label: t.name, hint: t.builtIn ? "Yard" : undefined }))]);
	const runnerOptions = $derived(flow.online.map((r) => ({ value: r.id, label: r.name })));
	const last = $derived(flow.step === STEPS[STEPS.length - 1]);
	const show = (step: Step) => !phone || flow.step === step;

	function onkeydown(event: KeyboardEvent) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			if (!flow.blocker) oncreate();
		}
	}
</script>

<svelte:window {onkeydown} />

<Modal width={940} sheet label="New project" onclose={() => !flow.busy && onclose()} data-dialog="new-project">
	<div class="p-dialog-head">
		<span class="p-dialog-icon info"><Icon name="box" class="p-i" /></span>
		<div class="p-grow">
			<h2 class="p-dialog-title">New project in {orgName}</h2>
			<div class="p-c3 p-sm">A project groups items, docs, files, prototypes, automations and apps. Repos are optional; attach none, one or many.</div>
		</div>
		<IconButton label="Close" size={24} onclick={onclose}><Icon name="x" class="p-i" /></IconButton>
	</div>
	{#if phone}
		<div class="steps"><Segmented size="sm" label="Steps" items={STEPS.map((s) => ({ value: s, label: STEP_LABEL[s] }))} value={flow.step} onchange={(s) => flow.go(s as Step)} data-new-project-steps /></div>
	{/if}

	<div class={["p-dialog-split", phone && "phone"]}>
		<div class="p-dialog-body">
			{#if flow.loadError}<Alert tone="warning" title="Some of what a project can use did not load">{flow.loadError}</Alert>{/if}
			{#if !flow.loaded}
				<div class="p-vstack p-gap14" aria-busy="true"><Skeleton shape="title" width="40%" /><Skeleton /><Skeleton width="70%" /><Skeleton width="55%" /></div>
			{:else}
				{#if flow.online.length === 0}
					<Alert tone="warning" title="No machine is online" data-no-machine>
						A project's files and agents live on a machine. Start one or connect a new one, then come back.
						{#snippet action()}<Button size="sm" href={`/${org}/settings/machines`} icon="server">Connect a machine</Button>{/snippet}
					</Alert>
				{/if}
				{#if show("basics")}
					<div class="p-cols p-newproj-top">
						<div class="p-field">
							<span class="p-field-label">Name</span>
							<label class="p-input"><input value={draft.name} aria-label="Project name" placeholder="Gull" data-autofocus oninput={(e) => flow.setName(e.currentTarget.value)} /></label>
							<span class="p-field-hint">{template ? template.description || template.name : "Anything; you can rename it"}</span>
						</div>
						<div class="p-field">
							<span class="p-field-label">Key</span>
							<label class={["p-input", flow.keyError && "is-error"]}><span class={["p-pdot", hue === null ? "all" : `p-hue${hue}`]} aria-hidden="true"></span><input value={draft.key} class="p-mono" aria-label="Project key" aria-invalid={!!flow.keyError} oninput={(e) => flow.setKey(e.currentTarget.value)} /></label>
							{#if flow.keyError}
								<span class="p-field-hint p-t-danger" role="alert" data-key-error>{flow.keyError}{#if flow.keyTaken}&nbsp;<button type="button" class="p-link" onclick={() => flow.useSuggested()}>Use it</button>{/if}</span>
							{:else}
								<span class="p-field-hint">Items become <span class="p-mono">{draft.key || "KEY"}-1</span></span>
							{/if}
						</div>
						<div class="p-field">
							<span class="p-field-label">Template</span>
							<Select label="Template" hideLabel full value={draft.templateId ?? ""} options={templateOptions} onchange={(v) => flow.setTemplate(v || null)} />
						</div>
					</div>
					{#if runnerOptions.length > 1}
						<div class="p-field runs-on">
							<span class="p-field-label">Runs on</span>
							<Select label="Runs on" hideLabel full value={draft.runnerId ?? ""} options={runnerOptions} onchange={(v) => flow.setRunner(v)} />
						</div>
					{/if}
				{/if}
				{#if show("parts")}
					<PartsChecklist parts={draft.parts} source={template ? `from ${template.name}` : "a blank project"} onchange={(p, on) => flow.setPart(p, on)} />
				{/if}
				{#if show("repos")}
					<RepoRows repos={draft.repos} {orgName} later={laterRepos(template)} reposHref={`/${org}/settings/integrations`} onattach={(id, on) => flow.attach(id, on)} onbranch={(id, b) => flow.setBranch(id, b)} />
				{/if}
				{#if show("grants")}
					<GrantsLists runners={flow.sources.runners} accounts={flow.sources.accounts} secrets={flow.sources.secrets} grants={draft.grants} runnerId={draft.runnerId} ongrant={(k, id, on) => flow.grant(k, id, on)} />
				{/if}
				{#if phone && flow.step === "review"}
					<Summary {draft} {orgName} {template} runners={flow.sources.runners} accounts={flow.sources.accounts} secrets={flow.sources.secrets} {hue} />
				{/if}
				{#if flow.createError}<Alert tone="danger" title="The project was not created" data-create-error>{flow.createError}</Alert>{/if}
			{/if}
		</div>
		{#if !phone}
			<aside aria-label="What will be created">
				<Summary {draft} {orgName} {template} runners={flow.sources.runners} accounts={flow.sources.accounts} secrets={flow.sources.secrets} {hue} />
			</aside>
		{/if}
	</div>

	<div class="p-dialog-foot">
		<span class="p-c3 p-sm p-mr-auto" data-new-project-counts>{flow.blocker && flow.loaded && draft.name ? flow.blocker : line}</span>
		{#if phone && flow.step !== "basics"}
			<Button variant="ghost" icon="chevron-left" onclick={() => flow.back()}>Back</Button>
		{:else}
			<Button variant="ghost" disabled={flow.busy} onclick={onclose}>Cancel</Button>
		{/if}
		{#if phone && !last}
			<Button variant="primary" onclick={() => flow.next()}>Next</Button>
		{:else}
			<Button variant="primary" icon="box" loading={flow.busy} disabled={!!flow.blocker || !flow.loaded} title={flow.blocker ?? "⌘↵"} onclick={oncreate} data-create-project>Create project</Button>
		{/if}
	</div>
</Modal>

<style>
	.steps {
		padding: 0 var(--s4) var(--s2);
		overflow-x: auto;
	}
	.runs-on {
		max-width: 320px;
	}
	.p-dialog-split.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.p-dialog-split.phone :global(.p-newproj-top),
	.p-dialog-split.phone :global(.p-newproj-access) {
		grid-template-columns: minmax(0, 1fr);
	}
	.p-dialog-split.phone :global(.p-partgrid) {
		grid-template-columns: minmax(0, 1fr);
	}
	/* A narrow window: the template goes under the name and key, so the name keeps room to type. */
	.p-dialog-split > :global(.p-dialog-body) {
		container-type: inline-size;
	}
	@container (max-width: 560px) {
		:global(.p-newproj-top) {
			grid-template-columns: minmax(0, 1fr) 132px;
		}
		:global(.p-newproj-top) > :nth-child(3) {
			grid-column: 1 / -1;
		}
	}
</style>
