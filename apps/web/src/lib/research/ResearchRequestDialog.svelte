<script lang="ts">
	/*
	 * Research a topic (wave 17): the topic, what it is for, the depth (with how long it takes), who can use it, the
	 * sources allowed, where it is filed (the agent picks from the topic; Change to set it), and keep it fresh. Start
	 * research posts the request: an item with the brief, and work started on it. The page hands in the flow.
	 */
	import { Alert, Button, Checkbox, Icon, IconButton, Modal, Toggle } from "@yard/shared/ui";
	import DepthBadge from "./DepthBadge.svelte";
	import type { RequestFlow, RequestWho } from "./research.svelte.ts";
	import { REQUEST_DEPTHS, REQUEST_SOURCES } from "./research.ts";

	interface Props {
		flow: RequestFlow;
		projectName: string;
		orgName: string;
		/** What "Our repos" reads ("lantern-engine"). */
		repoNote?: string | null;
		/** "Runs with Claude · Team Max". */
		runsWith?: string | null;
		onsend: () => void;
	}

	let { flow, projectName, orgName, repoNote = null, runsWith = null, onsend }: Props = $props();

	let changing = $state(false); // ui-state: the filing is being typed instead of picked by the agent

	const WHO: { value: RequestWho; label: string; hint?: string }[] = $derived([
		{ value: "project", label: `Only ${projectName}` },
		{ value: "org", label: `All of ${orgName}`, hint: `Made in ${orgName}, tagged ${projectName}` },
		{ value: "chosen", label: "Chosen projects…", hint: "Pick them in Share once it is filed" },
	]);
	const crumbs = $derived(flow.filing.split("/").map((p) => p.trim()).filter(Boolean));
</script>

<Modal width={584} sheet label="Research a topic" onclose={() => !flow.sending && flow.close()} data-dialog="research-request">
	<div class="p-dialog-head">
		<span class="p-dialog-icon info"><Icon name="telescope" class="p-i" /></span>
		<div class="p-grow"><h2 class="p-dialog-title">Research a topic</h2></div>
		<IconButton label="Close" size={24} onclick={() => flow.close()}><Icon name="x" class="p-i" /></IconButton>
	</div>
	<div class="p-dialog-body body">
		<label class="p-field">
			<span class="p-field-label">Topic</span>
			<span class="p-input"><input bind:value={flow.topic} placeholder="Volumetric fog for lantern light shafts" data-request-topic /></span>
		</label>
		<label class="p-field">
			<span class="p-field-label">What it is for <span class="p-c3 opt">optional</span></span>
			<span class="p-input area"><textarea rows="3" bind:value={flow.purpose} placeholder="The decision it feeds, the targets, items it links to" data-request-purpose></textarea></span>
		</label>
		<div class="p-field">
			<span class="p-field-label">Depth</span>
			<div class="p-radiocards depths" role="radiogroup" aria-label="Depth">
				{#each REQUEST_DEPTHS as d (d.value)}
					<label class="p-optcard">
						<input type="radio" name="research-depth" value={d.value} checked={flow.depth === d.value} onchange={() => (flow.depth = d.value)} />
						<span class="p-optcard-text">
							<span><DepthBadge layer={d.layer} label={d.label} /></span>
							<span>{d.text} {d.time}</span>
						</span>
					</label>
				{/each}
			</div>
		</div>
		<div class="two">
			<div class="p-field">
				<span class="p-field-label">Who can use it</span>
				<div class="opts" role="radiogroup" aria-label="Who can use it">
					{#each WHO as w (w.value)}
						<label class="p-radio">
							<input type="radio" name="research-who" value={w.value} checked={flow.who === w.value} onchange={() => (flow.who = w.value)} />
							<span class="p-dot"></span>
							<span class="opt-text">{w.label}{#if w.hint && flow.who === w.value}<span class="p-sm p-c3">{w.hint}</span>{/if}</span>
						</label>
					{/each}
				</div>
			</div>
			<div class="p-field">
				<span class="p-field-label">Sources allowed</span>
				<div class="opts">
					{#each REQUEST_SOURCES as s (s)}
						<span class="src">
							<Checkbox checked={flow.sources.includes(s)} label={s} onchange={(on) => flow.toggleSource(s, on)} />
							<span>{s}</span>
							{#if s === "Our repos" && repoNote}<span class="p-sm p-c3 p-mono">{repoNote}</span>{/if}
						</span>
					{/each}
				</div>
			</div>
		</div>
		<div class="p-field">
			<span class="p-field-label">Files it to</span>
			<div class="filing">
				<Icon name="folder" class="p-i" />
				{#if changing}
					<span class="p-input sm grow"><input bind:value={flow.filing} placeholder="Category, like Lighting & GI / Fog" data-request-filing /></span>
					<Button size="sm" variant="ghost" onclick={() => (changing = false)}>Done</Button>
				{:else}
					<span class="path p-sm">
						<span class="p-c2">Research</span>
						{#each crumbs as c (c)}<Icon name="chevron-right" size={12} /><span>{c}</span>{/each}
					</span>
					<span class="p-sm p-c3 grow">{crumbs.length ? "Set by you" : "The agent picks it from the topic"}</span>
					<Button size="sm" variant="ghost" onclick={() => (changing = true)} data-request-change>Change</Button>
				{/if}
			</div>
		</div>
		<span class="fresh">
			<Toggle checked={flow.keepFresh} label="Keep it fresh" onchange={(on) => (flow.keepFresh = on)} />
			<span>Keep it fresh: re-check sources every 90 days</span>
		</span>
		<span class="fresh">
			<Toggle checked={flow.examples} label="Build examples" onchange={(on) => (flow.examples = on)} />
			<span>Build examples in a sandbox (scenes, shaders, measurements)</span>
		</span>
		{#if flow.error}<Alert tone="danger" title="The research could not be started">{flow.error}</Alert>{/if}
	</div>
	<div class="p-dialog-foot">
		<span class="p-c3 p-sm p-mr-auto runs">{#if runsWith}<Icon name="bot" size={14} /> {runsWith}{/if}</span>
		<Button variant="ghost" disabled={flow.sending} onclick={() => flow.close()}>Cancel</Button>
		<Button variant="primary" icon="telescope" loading={flow.sending} disabled={!flow.ready} onclick={onsend} data-request-start>Start research</Button>
	</div>
</Modal>

<style>
	.runs {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.opt {
		font-weight: 400;
	}
	.area {
		height: auto;
		padding: 6px var(--s2);
	}
	.area textarea {
		resize: vertical;
		min-height: 52px;
		font: inherit;
		color: inherit;
	}
	.depths {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.depths .p-optcard-text > :last-child {
		white-space: normal;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s4);
	}
	.opts {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.opt-text {
		display: flex;
		flex-direction: column;
	}
	.src {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.filing {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 36px;
		padding: 0 var(--s2);
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.path {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.fresh {
		display: inline-flex;
		align-items: center;
		gap: var(--s2);
	}
	@media (max-width: 639px) {
		.depths,
		.two {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
