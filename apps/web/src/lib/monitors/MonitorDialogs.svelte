<script lang="ts">
	/* The "New …" dialogs of the Monitors view, one open at a time (`view.dialog`). */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Select, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import { IMPACT, INCIDENT_STATUS } from "@yard/shared/status";
	import type { MonitorsViewState } from "./view.svelte.ts";

	interface Props {
		view: MonitorsViewState;
		/** A flow, a cron monitor, a board, a status page or an incident was made: the page opens it. */
		oncreated: (kind: "flow" | "cron" | "board" | "page" | "incident", id: string) => void;
	}

	let { view, oncreated }: Props = $props();
	const kind = $derived(view.dialog?.kind ?? null);
	const done = (k: "flow" | "cron" | "board" | "page" | "incident") => (id: string | null) => id && oncreated(k, id);
	const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
	const slugError = $derived(view.slug.trim() && !SLUG.test(view.slug.trim()) ? "Lowercase letters, digits and dashes, not starting or ending with a dash." : null);
	const PLACEHOLDER = {
		curl: "curl -X POST https://api.example.com/orders -H 'Content-Type: application/json' -d '{\"sku\": \"A1\"}'",
		postman: "Paste a Postman collection (v2.1 JSON)",
		openapi: "Paste an OpenAPI 3 document (JSON or YAML)",
	};
</script>

{#if kind === "flow"}
	<Modal width={460} label="New flow" sheet onclose={() => view.close()} data-monitor-dialog="flow">
		<DialogHeader title="New flow" description="Name it now; its steps are added in the editor." />
		<DialogBody>
			<TextField label="Name" value={view.name} placeholder="Checkout journey" autofocus oninput={(v) => (view.name = v)} onenter={() => void view.createFlow().then(done("flow"))} error={view.error} />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={!view.name.trim()} onclick={() => void view.createFlow().then(done("flow"))}>Create flow</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "import"}
	<Modal width={600} label="Import a flow" sheet onclose={() => view.close()} data-monitor-dialog="import">
		<DialogHeader title="Import a flow" description="Steps are read from a curl command, a Postman collection or an OpenAPI document. Nothing is saved until you create the flow." />
		<DialogBody>
			<Segmented
				items={[
					{ value: "curl", label: "curl" },
					{ value: "postman", label: "Postman" },
					{ value: "openapi", label: "OpenAPI" },
				]}
				value={view.importFormat}
				onchange={(v) => ((view.importFormat = v as typeof view.importFormat), (view.imported = null))}
				label="Format"
			/>
			<TextArea label="Source" value={view.importSource} rows={8} placeholder={PLACEHOLDER[view.importFormat]} oninput={(v) => ((view.importSource = v), (view.imported = null))} />
			{#if view.imported}
				<div class="flex flex-col gap-2" data-import-result>
					<TextField label="Name" value={view.name} oninput={(v) => (view.name = v)} />
					<span class="text-small text-fg">{view.imported.steps.length} {view.imported.steps.length === 1 ? "step" : "steps"}: {view.imported.steps.slice(0, 4).map((s) => `${s.method} ${s.url}`).join(", ")}{view.imported.steps.length > 4 ? ", …" : ""}</span>
					{#each view.imported.warnings as warning, i (i)}<span class="text-small text-warn-text">{warning}</span>{/each}
				</div>
			{/if}
			{#if view.error}<span class="text-small text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			{#if view.imported}
				<Button variant="primary" loading={view.busy} disabled={!view.imported.steps.length} onclick={() => void view.createFlow(view.imported?.steps ?? []).then(done("flow"))}>Create flow</Button>
			{:else}
				<Button variant="primary" loading={view.busy} disabled={!view.importSource.trim()} onclick={() => void view.readImport()}>Read steps</Button>
			{/if}
		</DialogFooter>
	</Modal>
{:else if kind === "cron"}
	<Modal width={520} label="New cron monitor" sheet onclose={() => view.close()} data-monitor-dialog="cron">
		<DialogHeader title="New cron monitor" description="Your job calls its ping URL when it runs; you hear about it when a ping is late or reports a failure." />
		<DialogBody>
			<TextField label="Name" value={view.name} placeholder="Nightly database backup" autofocus oninput={(v) => (view.name = v)} />
			<TextField label="Schedule" value={view.schedule} mono hint="How often the job runs: 5m, 1h, 1d, or a cron expression such as 0 3 * * *." oninput={(v) => (view.schedule = v)} />
			<TextField label="Time zone" value={view.timezone} oninput={(v) => (view.timezone = v)} />
			<TextField label="Grace period in minutes" value={String(view.graceMinutes)} hint="How late a ping may be before the monitor is late." oninput={(v) => (view.graceMinutes = Number(v) || 0)} />
			{#if view.error}<span class="text-small text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={!view.name.trim() || !view.schedule.trim()} onclick={() => void view.createCron().then(done("cron"))}>Create cron monitor</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "environment"}
	<Modal width={460} label="New environment" sheet onclose={() => view.close()} data-monitor-dialog="environment">
		<DialogHeader title="New environment" description="Variables are added once it exists. The first environment is the default for new flows." />
		<DialogBody>
			<TextField label="Name" value={view.name} placeholder="production" mono autofocus oninput={(v) => (view.name = v)} onenter={() => void view.createEnvironment()} error={view.error} />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={!view.name.trim()} onclick={() => void view.createEnvironment()}>Create environment</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "board"}
	<Modal width={480} label="New insight board" sheet onclose={() => view.close()} data-monitor-dialog="board">
		<DialogHeader title="New insight board" description="A board asks one database questions and keeps the answers as cards." />
		<DialogBody>
			{#if view.sources.length}
				<TextField label="Name" value={view.name} placeholder="Shop health" autofocus oninput={(v) => (view.name = v)} />
				<Select label="Database" value={view.sourceId} options={view.sources.map((s) => ({ value: s.id, label: s.name, hint: s.display }))} full onchange={(v) => (view.sourceId = v)} />
			{:else}
				<p class="m-0 text-body text-fg-muted">Connect a database first. Its address and password are sealed, and queries run read-only on this workspace's runner.</p>
			{/if}
			{#if view.error}<span class="text-small text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			{#if view.sources.length}
				<Button variant="primary" loading={view.busy} disabled={!view.name.trim() || !view.sourceId} onclick={() => void view.createBoard().then(done("board"))}>Create board</Button>
			{:else}
				<Button variant="primary" onclick={() => view.open("source")}>Connect a database</Button>
			{/if}
		</DialogFooter>
	</Modal>
{:else if kind === "source"}
	<Modal width={520} label="Connect a database" sheet onclose={() => view.close()} data-monitor-dialog="source">
		<DialogHeader title="Connect a database" description="A Postgres database to ask questions of. Use a read-only user: queries are checked as one SELECT and run in a read-only transaction as well." />
		<DialogBody>
			<TextField label="Name" value={view.name} placeholder="shop-replica" autofocus oninput={(v) => (view.name = v)} />
			<TextField label="Connection URL" type="password" value={view.url} mono placeholder="postgres://reader:…@db.example.com:5432/shop" oninput={(v) => (view.url = v)} />
			<Select
				label="TLS"
				value={view.sslMode}
				options={[
					{ value: "require", label: "Require TLS" },
					{ value: "verify-full", label: "Require TLS and check the certificate" },
					{ value: "disable", label: "No TLS (a database on a private network)" },
				]}
				full
				onchange={(v) => (view.sslMode = v as typeof view.sslMode)}
			/>
			{#if view.error}<span class="text-small text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={!view.name.trim() || !/^postgres(ql)?:\/\//i.test(view.url.trim())} onclick={() => void view.createSource()}>Connect</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "channel"}
	<Modal width={520} label="Add alert channel" sheet onclose={() => view.close()} data-monitor-dialog="channel">
		<DialogHeader title="Add alert channel" description="A webhook, a Slack or Discord incoming webhook (told apart by its address), or one more email address." />
		<DialogBody>
			<TextField label="Name" value={view.name} placeholder="#ops on Slack" autofocus oninput={(v) => (view.name = v)} />
			<TextField label="Webhook URL" type="url" value={view.url} mono placeholder="https://hooks.slack.com/services/…" disabled={!!view.address.trim()} oninput={(v) => (view.url = v)} />
			<TextField label="Or an email address" type="email" value={view.address} placeholder="oncall@example.com" disabled={!!view.url.trim()} oninput={(v) => (view.address = v)} />
			{#if view.error}<span class="text-small text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={!view.url.trim() && !view.address.trim()} onclick={() => void view.createChannel()}>Add channel</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "page"}
	<Modal width={480} label="New status page" sheet onclose={() => view.close()} data-monitor-dialog="page">
		<DialogHeader title="New status page" description="A public page that shows the state of your flows and cron monitors. It stays a draft until you publish it." />
		<DialogBody>
			<TextField label="Title" value={view.name} placeholder="Northport status" autofocus oninput={(v) => (view.name = v)} />
			<TextField label="Address" value={view.slug} mono prefix="/status/" placeholder="northport" hint="Made from the title when left empty. Lowercase letters, digits and dashes." error={slugError ?? view.error} oninput={(v) => (view.slug = v.toLowerCase())} onenter={() => view.name.trim() && !slugError && void view.createPage().then(done("page"))} />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={!view.name.trim() || !!slugError} onclick={() => void view.createPage().then(done("page"))}>Create status page</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "incident"}
	<Modal width={560} label="Report incident" sheet onclose={() => view.close()} data-monitor-dialog="incident">
		<DialogHeader title="Report incident" description="The first update goes on the status page. A published incident emails the page's subscribers at once." />
		<DialogBody>
			{#if view.store.pages.length}
				<Select label="Status page" value={view.pageId} options={view.store.pages.map((p) => ({ value: p.id, label: p.title, hint: p.published ? undefined : "Draft" }))} full onchange={(v) => (view.pageId = v)} />
				<TextField label="Title" value={view.name} placeholder="Checkout fails for some customers" autofocus oninput={(v) => (view.name = v)} />
				<div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
					<Select label="Status" value={view.incidentStatus} options={Object.entries(INCIDENT_STATUS).map(([value, v]) => ({ value, label: v.label }))} full onchange={(v) => (view.incidentStatus = v as typeof view.incidentStatus)} />
					<Select label="Impact" value={view.impact} options={Object.entries(IMPACT).map(([value, v]) => ({ value, label: v.label }))} full onchange={(v) => (view.impact = v as typeof view.impact)} />
				</div>
				<TextArea label="First update" value={view.body} rows={4} placeholder="We are looking into failed checkouts." oninput={(v) => (view.body = v)} />
				<div class="flex items-start gap-3">
					<Toggle checked={view.published} label="Publish now" onchange={(v) => (view.published = v)} />
					<span class="flex flex-col gap-0.5 text-small"><span class="font-medium text-fg">Publish now</span><span class="text-fg-muted">{view.published ? "It shows on the page and subscribers are emailed." : "It stays a draft that only your team sees."}</span></span>
				</div>
			{:else}
				<p class="m-0 text-body text-fg-muted">An incident belongs to a status page. Create a page first; it stays a draft until you publish it.</p>
			{/if}
			{#if view.error}<span class="text-small text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			{#if view.store.pages.length}
				<Button variant="primary" loading={view.busy} disabled={!view.pageId || !view.name.trim() || !view.body.trim()} onclick={() => void view.createIncident().then(done("incident"))}>{view.published ? "Report incident" : "Save draft"}</Button>
			{:else}
				<Button variant="primary" onclick={() => view.open("page")}>New status page</Button>
			{/if}
		</DialogFooter>
	</Modal>
{/if}
