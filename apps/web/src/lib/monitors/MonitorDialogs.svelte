<script lang="ts">
	/*
	 * The dialogs of the Monitors view, one open at a time (`view.dialog`). "Written by hand" is one dialog for a
	 * health check, a flow and a cron monitor; the import dialog reads an OpenAPI document, a Postman collection or a
	 * curl command, pasted or from a file read in this browser.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal, Segmented, Select, TextArea, TextField, Toggle } from "@yard/shared/ui";
	import { IMPACT, INCIDENT_STATUS } from "@yard/shared/status";
	import { plural } from "@yard/shared";
	import { HEALTH_METHODS, type HandKind, type MonitorsViewState } from "./view.svelte.ts";

	interface Props {
		view: MonitorsViewState;
		/** A flow, a cron monitor, a status page or an incident was made: the page opens it. A health check (`health`) needs no editor: it runs already. */
		oncreated: (kind: "health" | "flow" | "cron" | "page" | "incident", id: string) => void;
	}

	let { view, oncreated }: Props = $props();
	const kind = $derived(view.dialog?.kind ?? null);
	const done = (k: "health" | "flow" | "cron" | "page" | "incident") => (id: string | null) => id && oncreated(k, id);
	const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
	const slugError = $derived(view.slug.trim() && !SLUG.test(view.slug.trim()) ? "Lowercase letters, digits and dashes, not starting or ending with a dash." : null);
	const cronReady = $derived(!!view.name.trim() && !!view.schedule.trim());
	const healthReady = $derived(!!view.name.trim() && !!view.address.trim() && view.everyMinutesValue !== null);
	const HAND: Record<HandKind, { create: string; note: string }> = {
		health: { create: "Add health check", note: "One request to any address. It passes when the answer is 200, and runs on your computer from the moment you add it." },
		flow: { create: "Create flow", note: "Several requests in a row, each checked, with values passed from one to the next. Its steps are added in the editor." },
		cron: { create: "Create cron monitor", note: "Your job calls its ping URL when it runs. You hear about it when a ping is late or reports a failure." },
	};
	function createByHand() {
		if (view.handKind === "health") void view.createHealthCheck().then(done("health"));
		else if (view.handKind === "flow") void view.createFlow().then(done("flow"));
		else void view.createCron().then(done("cron"));
	}
	let fileInput = $state<HTMLInputElement>(); // ui-state: the hidden file input's element
	const sizeText = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
	const PLACEHOLDER = {
		curl: "curl -X POST https://api.example.com/orders -H 'Content-Type: application/json' -d '{\"sku\": \"A1\"}'",
		postman: "Paste a Postman collection (v2.1 JSON)",
		openapi: "Paste an OpenAPI 3 document (JSON or YAML)",
	};
</script>

{#if kind === "hand"}
	<Modal width={560} label="Write a check by hand" sheet onclose={() => view.close()} data-monitor-dialog="hand" data-hand-kind={view.handKind}>
		<DialogHeader title="Write a check by hand" description="A check runs on your computer, against any address it can reach." />
		<DialogBody>
			<div class="flex flex-col gap-2">
				<Segmented
					items={[
						{ value: "health", label: "Health check" },
						{ value: "flow", label: "API flow" },
						{ value: "cron", label: "Cron" },
					]}
					value={view.handKind}
					onchange={(v) => ((view.handKind = v as HandKind), (view.error = null))}
					label="Kind of check"
				/>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-hand-note>{HAND[view.handKind].note}</p>
			</div>
			{#if view.handKind === "health"}
				<TextField label="Name" value={view.name} placeholder="API is up" autofocus oninput={(v) => (view.name = v)} />
				<div class="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-3 max-sm:grid-cols-1">
					<Select label="Method" value={view.method} options={HEALTH_METHODS.map((value) => ({ value, label: value }))} full onchange={(v) => (view.method = v as typeof view.method)} />
					<TextField label="Address" value={view.address} mono placeholder={"https://example.com/health"} hint={"Any address, or one built from the environment: {{env.HOST}}/health."} oninput={(v) => (view.address = v)} onenter={() => healthReady && createByHand()} />
				</div>
				<TextField label="Every N minutes" value={view.everyMinutes} class="max-w-[12rem]" error={view.everyMinutes.trim() && view.everyMinutesValue === null ? "A whole number of minutes, 1 to 1440." : null} oninput={(v) => (view.everyMinutes = v)} onenter={() => healthReady && createByHand()} />
			{:else if view.handKind === "flow"}
				<TextField label="Name" value={view.name} placeholder="Sign in and create a workspace" autofocus oninput={(v) => (view.name = v)} onenter={() => view.name.trim() && createByHand()} />
			{:else}
				<TextField label="Name" value={view.name} placeholder="Nightly database backup" autofocus oninput={(v) => (view.name = v)} />
				<TextField label="Schedule" value={view.schedule} mono hint="How often the job runs: 5m, 1h, 1d, or a cron expression such as 0 3 * * *." oninput={(v) => (view.schedule = v)} />
				<div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
					<TextField label="Time zone" value={view.timezone} oninput={(v) => (view.timezone = v)} />
					<TextField label="Grace period in minutes" value={String(view.graceMinutes)} oninput={(v) => (view.graceMinutes = Number(v) || 0)} />
				</div>
			{/if}
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => view.close()}>Cancel</Button>
			<Button variant="primary" loading={view.busy} disabled={view.handKind === "health" ? !healthReady : view.handKind === "flow" ? !view.name.trim() : !cronReady} onclick={createByHand}>{HAND[view.handKind].create}</Button>
		</DialogFooter>
	</Modal>
{:else if kind === "flow"}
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
	<Modal width={600} label="Write a check from a file" sheet onclose={() => view.close()} data-monitor-dialog="import" data-import-format={view.importFormat}>
		<DialogHeader title="Write a check from a file" description="Steps are read from an OpenAPI document, a Postman collection or a curl command: choose a file or paste it. Nothing is saved until you create the flow." />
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
			<!-- The file is read here, in the browser: its text goes to the same route a pasted source does. -->
			<input
				bind:this={fileInput}
				type="file"
				class="hidden"
				accept=".json,.yaml,.yml,.txt,.sh,application/json,text/yaml,text/plain"
				aria-label="File to read steps from"
				data-import-file-input
				onchange={(e) => {
					const file = e.currentTarget.files?.[0];
					e.currentTarget.value = "";
					if (file) void view.readImportFile(file);
				}}
			/>
			{#if view.importFile}
				<div class="flex min-w-0 items-center gap-3 rounded-(--r-2) border border-line bg-(--panel) px-3 py-2" data-import-file={view.importFile.name}>
					<Icon name="file-text" size={16} class="flex-none text-(--text-2)" />
					<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg" title={view.importFile.name}>{view.importFile.name}</span>
					<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{sizeText(view.importFile.size)}</span>
					<Button variant="ghost" size="sm" onclick={() => view.clearImportFile()}>Remove</Button>
				</div>
			{:else}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<Button variant="secondary" size="sm" onclick={() => fileInput?.click()}><Icon name="upload" size={16} class="text-(--text-2)" />Choose a file</Button>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">JSON or YAML, up to 2 MB. It is read in this browser.</span>
				</div>
				<TextArea label="Or paste it" value={view.importSource} rows={7} placeholder={PLACEHOLDER[view.importFormat]} oninput={(v) => ((view.importSource = v), (view.imported = null))} />
			{/if}
			{#if view.imported}
				<div class="flex flex-col gap-2" data-import-result>
					<TextField label="Name" value={view.name} oninput={(v) => (view.name = v)} />
					<span class="text-(length:--text-sm)/(--lh) text-fg">{plural(view.imported.steps.length, "step")}: {view.imported.steps.slice(0, 4).map((s) => `${s.method} ${s.url}`).join(", ")}{view.imported.steps.length > 4 ? ", …" : ""}</span>
					{#each view.imported.warnings as warning, i (i)}<span class="text-(length:--text-sm)/(--lh) text-warn-text">{warning}</span>{/each}
				</div>
			{/if}
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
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
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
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
{:else if kind === "source"}
	<Modal width={520} label="Connect a database" sheet onclose={() => view.close()} data-monitor-dialog="source">
		<DialogHeader title="Connect a database" description="A PostgreSQL database for stats to ask. Use a read-only user: queries are checked as one SELECT and run in a read-only transaction as well." />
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
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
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
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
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
					<span class="flex flex-col gap-0.5 text-(length:--text-sm)/(--lh)"><span class="font-medium text-fg">Publish now</span><span class="text-(--text-2)">{view.published ? "It shows on the page and subscribers are emailed." : "It stays a draft that only your team sees."}</span></span>
				</div>
			{:else}
				<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">An incident belongs to a status page. Create a page first; it stays a draft until you publish it.</p>
			{/if}
			{#if view.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</span>{/if}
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
