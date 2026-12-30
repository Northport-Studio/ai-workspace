<!--
	The app page's Config tab (A71): the app's `app.yaml` (`yard/app@1`) as text, with Save and Revert. The runner
	checks it against the schema before it writes and refuses a save over a file that changed meanwhile; the errors
	show above the text. Beside it, what the file says now (kind, source, ports, volumes). A saved change runs at the
	next deploy. A password is never in this file. The repository-layer app config (`AppSpec` per repository) keeps
	its own editor, `ConfigDialog`. Stateless: the page passes `AppPageState`'s fields.
-->
<script lang="ts">
	import type { HostedAppConfig } from "@yard/shared/contract";
	import { Alert, Button, EmptyState, KeyValue, TextArea } from "@yard/shared/ui";

	interface Props {
		config: HostedAppConfig | null;
		draft: string;
		dirty?: boolean;
		saving?: boolean;
		loading?: boolean;
		errors?: readonly string[];
		/** A viewer reads it; only editors save. */
		readOnly?: boolean;
		oninput: (text: string) => void;
		onsave: () => void;
		onrevert: () => void;
	}

	let { config, draft, dirty = false, saving = false, loading = false, errors = [], readOnly = false, oninput, onsave, onrevert }: Props = $props();

	const rows = $derived(
		config && !config.error
			? [
					{ key: "Kind", value: config.kind ?? "service" },
					{ key: "Source", value: config.source ? `${config.source.repo}${config.source.ref ? ` @ ${config.source.ref}` : ""}` : "none" },
					{ key: "Ports", value: config.ports.map((p) => `${p.name} ${p.port}`).join(", ") || "none" },
					{ key: "Volumes", value: config.volumes.map((v) => v.name).join(", ") || "none" },
				]
			: [],
	);
	function keydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key === "s") {
			e.preventDefault();
			if (dirty && !saving && !readOnly) onsave();
		}
	}
</script>

{#if !config}
	<EmptyState title={loading ? "Reading app.yaml…" : "app.yaml could not be read"} icon="file-code">{loading ? "" : "Open the page again to retry."}</EmptyState>
{:else if !config.online}
	<EmptyState title="The project's runner is offline" icon="file-code">app.yaml is on the runner; it can be read and edited when it is back.</EmptyState>
{:else}
	<div class="config" data-app-config>
		<div class="p-vstack gap-2 edit">
			<div class="p-hstack gap-2">
				<span class="p-section-head">app.yaml</span>
				<span class="p-c3">{dirty ? "Edited" : "Saved"}</span>
				<span class="grow"></span>
				<Button variant="ghost" size="sm" icon="rotate-ccw" disabled={!dirty || saving} onclick={onrevert} data-app-config-revert>Revert</Button>
				<Button variant="primary" size="sm" icon="save" disabled={!dirty || saving || readOnly} onclick={onsave} data-app-config-save>{saving ? "Saving…" : "Save"}</Button>
			</div>
			{#if errors.length}
				<Alert tone="danger" title="Not saved">
					<ul class="errs">{#each errors as e (e)}<li>{e}</li>{/each}</ul>
				</Alert>
			{:else if config.error}
				<Alert tone="warning" title="app.yaml does not read as an app">{config.error}</Alert>
			{/if}
			<TextArea value={draft} rows={22} ariaLabel="app.yaml" disabled={readOnly} class="p-mono yaml" {oninput} onkeydown={keydown} />
			<p class="p-c3">A saved change runs at the next deploy. Passwords are set in Deploy again, never here.</p>
		</div>
		{#if rows.length}
			<aside class="p-card summary" aria-label="What app.yaml says">
				<div class="p-card-head">What it says</div>
				<div class="p-card-body"><KeyValue {rows} layout="stack" /></div>
			</aside>
		{/if}
	</div>
{/if}

<style>
	.config {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 240px;
		gap: 14px;
		align-items: start;
	}
	@container (max-width: 640px) {
		.config {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.grow {
		flex: 1;
	}
	.edit :global(.yaml) {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.errs {
		margin: 0;
		padding-left: 16px;
	}
	p {
		margin: 0;
	}
</style>
