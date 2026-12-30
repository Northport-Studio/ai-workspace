<script lang="ts">
	import { agentsAtOnceNote, belowMinimum } from "@yard/shared";
	import { onMount } from "svelte";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, EmptyState, Inspector, KeyValue, Modal, RunnerDeviceChange, RunnerUpdateDialog, Segmented, Select, Skeleton, Status, Table, type TableColumn, TextField } from "@yard/shared/ui";
	import { admin, type AdminRunner } from "#lib/admin/admin.svelte.ts";
	import AdminDetail from "#lib/admin/AdminDetail.svelte";
	import { counts, filterRunners, RUNNER_FILTERS, RUNNER_KINDS, runnerStatus, showingText, type RunnerFilter, type RunnerKindFilter } from "#lib/admin/tables.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { page } from "$app/state";
	import { busyRows, DEFAULT_AGENT_CONCURRENCY, parseAgentConcurrency, runnerSpec, runnerUpdateNotice, type UpdateMode } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { LoadForm, retriedText, RunnerQueueState, type RunnerLoadSettings as LoadSettings } from "#lib/runners/load.svelte.ts";
	import RunnerLoadSettings from "#lib/runners/RunnerLoadSettings.svelte";
	import RunnerQueueList from "#lib/runners/RunnerQueueList.svelte";
	import RunnerHostingSettings from "#lib/runners/RunnerHostingSettings.svelte";
	import { RunnerHostingState } from "#lib/state/runner-hosting.svelte.ts";
	import PromotionConfirmDialog from "#lib/runners/PromotionConfirmDialog.svelte";
	import PromotionRequestList from "#lib/runners/PromotionRequestList.svelte";
	import { ConfirmForm, PromotionRequests, type RunnerPromotion } from "#lib/runners/promotion.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";

	onMount(() => {
		void admin.loadRunners();
		void admin.loadRunnerRelease();
		void requests.load();
	});

	/** Requests to make an org or personal runner official, and the one being reviewed. */
	const requests = new PromotionRequests();
	let reviewing = $state<ConfirmForm | null>(null);

	async function confirmPromotion(form: ConfirmForm) {
		const result = await requests.confirm(form);
		if (!result) return;
		reviewing = null;
		void admin.loadRunners();
		const what = result.hosting === "keep" ? "its apps keep running" : result.hosting === "off" ? `${result.stoppedApps} app${result.stoppedApps === 1 ? "" : "s"} stopped` : "it is the public edge";
		toasts.show(`${result.runner.name} is official now; ${what}`);
	}

	async function declinePromotion(p: RunnerPromotion) {
		if (await requests.decline(p)) toasts.show(`Declined: ${p.runner.name} stays as it was`);
		else toasts.show(requests.error ?? "Could not decline", "error");
	}

	let registering = $state(false);
	let name = $state("");
	let tier = $state<"standard" | "pro">("standard");
	let created = $state<{ name: string; command: string } | null>(null);

	async function register() {
		const result = await admin.registerOfficial(name.trim(), tier);
		if (result) created = { name: result.runner.name, command: result.installCommand };
	}

	async function decide(runner: AdminRunner, action: "approve" | "reject") {
		if (await admin.decideDevice(runner, action)) toasts.show(action === "approve" ? `${runner.name} is pinned to its new machine` : `Refused the other machine for ${runner.name}`);
		else toasts.show(admin.error ?? "Could not decide", "error");
	}

	/** The runner whose "agents at once" limit is being changed, and what is typed (empty: the runner's own setting). */
	let limitId = $state<string | null>(null);
	let limitText = $state("");
	const limitRunner = $derived(limitId ? (admin.runners?.find((r) => r.id === limitId) ?? null) : null);
	const limitValue = $derived(parseAgentConcurrency(limitText));
	/** More agents at once than the machine's memory fits (packages/shared/src/sizing.ts): said, never blocked. */
	const limitNote = $derived(limitRunner ? agentsAtOnceNote(limitValue ?? DEFAULT_AGENT_CONCURRENCY, limitRunner.capabilities?.memBytes) : null);

	let loadForm = $state<LoadForm | null>(null);
	let queue = $state<RunnerQueueState | null>(null);

	function openLimit(runner: AdminRunner) {
		limitId = runner.id;
		limitText = runner.agentConcurrency === null ? "" : String(runner.agentConcurrency);
		loadForm = new LoadForm(runner.load);
		queue = new RunnerQueueState({ kind: "admin", id: runner.id });
		void queue.load();
	}

	async function saveLoad(runner: AdminRunner, value: LoadSettings) {
		if (await admin.setLoad(runner, value)) {
			loadForm?.reset(value);
			toasts.show(`${runner.name}: new agent turns wait above ${value.cpuThreshold}% CPU or ${value.memoryThreshold}% memory`);
		} else toasts.show(admin.error ?? "Could not change the load settings", "error");
	}

	async function retryAll() {
		const result = await queue?.retryAll();
		if (result) toasts.show(retriedText(result));
		else if (queue?.error) toasts.show(queue.error, "error");
	}

	// `?settings=<runner>` (the chat's "Change limit" link) opens that runner's limit, once.
	let linked = false;
	$effect(() => {
		const wanted = page.url.searchParams.get("settings");
		if (linked || !wanted || !admin.runners) return;
		linked = true;
		const runner = admin.runners.find((r) => r.id === wanted);
		if (runner) openLimit(runner);
	});

	async function saveLimit(runner: AdminRunner) {
		if (limitValue === undefined) return;
		if (await admin.setAgentConcurrency(runner, limitValue)) {
			toasts.show(limitValue === null ? `${runner.name} uses its own limit again` : `${runner.name} now runs up to ${limitValue} agents at once`);
			limitId = null;
		} else toasts.show(admin.error ?? "Could not change the limit", "error");
	}

	/** The official runner whose Hosting (the public edge) is open, followed live. */
	let hostingId = $state<string | null>(null);
	const hostingRunner = $derived(hostingId ? (admin.runners?.find((r) => r.id === hostingId) ?? null) : null);
	let hosting = $state<RunnerHostingState | null>(null);
	$effect(() => hosting?.watch());

	function openHosting(runner: AdminRunner) {
		hostingId = runner.id;
		hosting = new RunnerHostingState(() => ({ kind: "admin", id: runner.id }));
	}

	async function hostingDone(action: Promise<boolean>, done: string) {
		if (await action) {
			toasts.show(done);
			void admin.loadRunners();
		} else toasts.show(hosting?.error ?? "Could not change hosting", "error");
	}

	async function copyRecord(text: string) {
		if (await copyText(text)) toasts.show("Copied");
		else toasts.show("Copy failed. Select it and copy it by hand.", "error");
	}

	const hostingBadge = (runner: AdminRunner): string | undefined =>
		runner.hosting.enabled ? (runner.hosting.domainStatus === "verified" && runner.hosting.domain ? runner.hosting.domain : runner.hosting.publicSubdomains ? "yrd.sh" : "") : undefined;

	const COLUMNS: TableColumn[] = [
		{ key: "name", label: "Computer" },
		{ key: "status", label: "Status", width: "130px" },
		{ key: "kind", label: "Kind", width: "110px" },
		{ key: "workspaces", label: "Workspaces", align: "end", width: "100px" },
		{ key: "limit", label: "At once", align: "end", width: "80px" },
		{ key: "seen", label: "Last seen", align: "end", width: "110px" },
	];
	const KIND = { official: "Official", "official-pro": "Official Pro", org: "Organization", personal: "Personal" } as const;
	const STATUS = { online: { label: "Online", tone: "ok" }, offline: { label: "Offline", tone: "neutral" }, attention: { label: "Needs a look", tone: "warn" } } as const;
	let query = $state(""); // ui-state: the table's search
	let status = $state<RunnerFilter>("all"); // ui-state: the status chip
	let kind = $state<RunnerKindFilter>("any"); // ui-state: the kind filter
	const tally = $derived(admin.runners ? counts(admin.runners, RUNNER_FILTERS.map((f) => f.value), runnerStatus) : null);
	const chips = $derived(RUNNER_FILTERS.map((f) => ({ value: f.value, label: tally ? `${f.label} ${tally[f.value]}` : f.label })));
	const rows = $derived(admin.runners ? filterRunners(admin.runners, { query, status, kind }) : []);
	let selectedId = $state<string | null>(null); // ui-state: the row the detail shows
	const selected = $derived(rows.find((r) => r.id === selectedId) ?? null);

	/** Which update choice of the dialog is in flight. */
	let updateMode = $state<"idle" | "force" | null>(null);

	async function update(runner: AdminRunner, mode: UpdateMode = "now") {
		updateMode = mode === "now" ? null : mode;
		const started = await admin.updateRunner(runner, mode);
		updateMode = null;
		// Something runs on it: the confirmation lists it and asks whether to wait or stop it.
		if (started === "confirm") return;
		if (!started) toasts.show(admin.error ?? "Could not update the computer", "error");
		else if ("pending" in started) toasts.show(`${runner.name} updates once nothing runs on it.`);
		else toasts.show(mode === "force" ? `${runner.name} is updating to ${started.to}. The stopped agent turns carry on once it is back.` : `${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
	}

	async function cancelUpdate(runner: AdminRunner) {
		if (await admin.cancelRunnerUpdate(runner)) toasts.show(`${runner.name} no longer waits to update.`);
		else toasts.show(admin.error ?? "Could not cancel the update", "error");
	}
</script>

<div class="lede-row">
	<p class="p-c2 admin-lede">Every computer: the official ones this instance offers to all organizations, and each organization's own.</p>
	<Button variant="secondary" size="sm" icon="plus" onclick={() => ((registering = true), (created = null), (name = ""))}>Register official computer</Button>
</div>
{#if requests.list?.length}
	<div class="mb-[14px]">
		<PromotionRequestList promotions={requests.list} busy={requests.busy} since={relativeTime} onreview={(p) => (reviewing = new ConfirmForm(p))} ondecline={(p) => void declinePromotion(p)} />
	</div>
{/if}
{#if reviewing}
	<PromotionConfirmDialog
		form={reviewing}
		self={reviewing.promotion.requestedBy.id === auth.user?.id}
		busy={requests.busy === `confirm:${reviewing.promotion.id}`}
		error={requests.error}
		onconfirm={() => reviewing && void confirmPromotion(reviewing)}
		oncancel={() => ((reviewing = null), (requests.error = null))}
	/>
{/if}
{#if !admin.runners}
	<Skeleton width={240} />
{:else if admin.runners.length === 0}
	<EmptyState size="page" icon="server" title="No computers yet">Register an official computer, or let organizations register their own.</EmptyState>
{:else}
	<!-- Another machine wants a computer's token: decided here, before anything else. -->
	{#each admin.runners as runner (runner.id)}
		{#if runner.device?.change}
			{@const change = runner.device.change}
			<RunnerDeviceChange
				runner={runner.name}
				pinned={runner.device.hostname ? { hostname: runner.device.hostname, os: runner.device.os ?? "" } : null}
				incoming={{ hostname: change.hostname, os: change.os, ip: change.ip, since: relativeTime(change.firstSeenAt) }}
				waiting={change.waiting}
				busy={admin.busy === `device:${runner.id}` ? "approve" : null}
				onapprove={() => decide(runner, "approve")}
				onreject={() => decide(runner, "reject")}
			/>
		{/if}
	{/each}
	<div class="admin-filters">
		<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by name, organization or host" value={query} oninput={(v) => (query = v)} /></div>
		<Select size="sm" label="Kind" value={kind} options={RUNNER_KINDS} onchange={(v) => (kind = v as RunnerKindFilter)} />
		<Segmented size="sm" items={chips} value={status} onchange={(v) => (status = v as RunnerFilter)} label="Status" />
	</div>
	{#if rows.length === 0}
		<EmptyState size="page" icon="search" title="Nothing matches">Try another name, kind or status.</EmptyState>
	{:else}
		<div class={["admin-split", { open: !!selected }]}>
			<div class="p-card admin-table" data-admin-runners>
				<Table columns={COLUMNS} {rows} label="Computers" selected={selected ? [selected.id] : []} onselect={(id) => (selectedId = selectedId === id ? null : id)}>
					{#snippet cell(runner, c)}
						{#if c.key === "name"}
							<span class="admin-cell" data-admin-runner={runner.name}>
								<span>{runner.name}</span>
								<span>{runner.org ? `${runner.org.name} · ` : ""}{runnerSpec(runner)}</span>
							</span>
						{:else if c.key === "status"}
							{@const s = STATUS[runnerStatus(runner)]}
							<Status label={runnerUpdateNotice(runner, admin.latestRunner) && s.label === "Online" ? "Update" : s.label} tone={runnerUpdateNotice(runner, admin.latestRunner) && s.label === "Online" ? "info" : s.tone} />
						{:else if c.key === "kind"}
							{KIND[runner.kind]}
						{:else if c.key === "workspaces"}
							{runner.workspaceCount}
						{:else if c.key === "limit"}
							{runner.agentConcurrency ?? DEFAULT_AGENT_CONCURRENCY}
						{:else}
							<span class="p-c2">{runner.online ? "Now" : relativeTime(runner.lastSeenAt) || "Never"}</span>
						{/if}
					{/snippet}
				</Table>
				<div class="admin-table-foot"><span>{showingText(rows.length, admin.runners.length, ["computer", "computers"])}</span></div>
			</div>
			{#if selected}
				{@const runner = selected}
				{@const notice = runnerUpdateNotice(runner, admin.latestRunner)}
				{@const warning = runner.online && runner.capabilities ? belowMinimum(runner.capabilities) : null}
				<AdminDetail title={runner.name} onclose={() => (selectedId = null)} data-admin-runner-detail={runner.name}>
					{#snippet meta()}
						<Status label={STATUS[runnerStatus(runner)].label} tone={STATUS[runnerStatus(runner)].tone} />
						{#if runner.hosting.edge}<Status label="Public edge" tone="info" />{:else if hostingBadge(runner)}<Status label="Hosts {hostingBadge(runner)}" tone="info" />{/if}
					{/snippet}
					{#if notice || warning || runner.capabilities?.dataDirProblem}
						<div class="notes">
							{#if runner.capabilities?.dataDirProblem}<Banner tone="red">{runner.capabilities.dataDirProblem}</Banner>{/if}
							{#if warning}<Banner tone="amber">{warning}</Banner>{/if}
							{#if notice}<Banner tone="info">{notice}</Banner>{/if}
						</div>
					{/if}
					<Inspector sections={[{ id: "machine", title: "Machine" }, { id: "work", title: "Work" }]}>
						{#snippet section(id)}
							{#if id === "machine"}
								<KeyValue
									rows={[
										{ key: "Kind", value: KIND[runner.kind] },
										...(runner.org ? [{ key: "Organization", value: runner.org.name }] : []),
										{ key: "Spec", value: runnerSpec(runner) },
										...(runner.capabilities ? [{ key: "Host", value: runner.capabilities.hostname, mono: true }] : []),
										...(runner.version ? [{ key: "Version", value: runner.version, mono: true }] : []),
										...(runner.device ? [{ key: "Machine", value: runner.device.state }] : []),
										{ key: "Last seen", value: runner.online ? "Now" : relativeTime(runner.lastSeenAt) || "Never" },
									]}
								/>
							{:else}
								<KeyValue
									rows={[
										{ key: "Workspaces", value: String(runner.workspaceCount) },
										{ key: "Agents at once", value: String(runner.agentConcurrency ?? DEFAULT_AGENT_CONCURRENCY) },
										{ key: "Waits above", value: `${runner.load.cpuThreshold}% CPU, ${runner.load.memoryThreshold}% memory` },
										{ key: "Takes workspaces", value: runner.hosting.acceptsWorkspaces ? "Yes" : "No, hosting only" },
									]}
								/>
							{/if}
						{/snippet}
					</Inspector>
					{#snippet actions()}
						<Button variant="secondary" size="sm" onclick={() => openLimit(runner)}>Agents and load</Button>
						{#if runner.kind === "official" || runner.kind === "official-pro"}
							<Button variant="secondary" size="sm" onclick={() => openHosting(runner)}>{runner.hosting.edge ? "Public edge" : "Hosting"}</Button>
						{/if}
						{#if runner.updatePending}
							<Button variant="ghost" size="sm" onclick={() => cancelUpdate(runner)}>Cancel update</Button>
						{:else if runner.online && notice}
							<Button variant="primary" size="sm" loading={admin.busy === `update:${runner.id}` && !updateMode} onclick={() => update(runner)}>Update</Button>
						{/if}
					{/snippet}
				</AdminDetail>
			{/if}
		</div>
	{/if}
{/if}

<style>
	.lede-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
	}
	.notes {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s3) var(--s3) 0;
	}
</style>

{#if admin.confirmUpdate}
	{@const pending = admin.confirmUpdate}
	{@const target = admin.runners?.find((r) => r.id === pending.id)}
	<RunnerUpdateDialog
		runner={target?.name ?? "the computer"}
		version={pending.busy.version ?? target?.version}
		rows={busyRows(pending.busy)}
		hidden={pending.busy.hidden}
		listed={pending.busy.listed}
		whenIdle={pending.busy.whenIdle}
		turns={pending.busy.work.some((item) => item.kind === "turn")}
		busy={admin.busy === `update:${pending.id}` ? updateMode : null}
		onidle={() => target && void update(target, "idle")}
		onforce={() => target && void update(target, "force")}
		oncancel={() => (admin.confirmUpdate = null)}
	/>
{/if}

{#if limitRunner}
	<Modal label="Agents and load" width={600} onclose={() => (limitId = null)}>
		<DialogHeader title="Agents and load on {limitRunner.name}" description="How many agent turns this computer runs at the same time, and when new ones wait for its load. Waiting turns show their place in the chat." />
		<DialogBody>
			<div class="flex flex-col gap-[14px]">
				<div class="flex flex-col gap-[8px]" data-runner-limit>
					<TextField label="Agents at once" placeholder={String(DEFAULT_AGENT_CONCURRENCY)} value={limitText} oninput={(v) => (limitText = v)} error={limitValue === undefined ? "A number from 1 to 64" : undefined} hint="Empty: the computer's own setting, {DEFAULT_AGENT_CONCURRENCY} unless the machine sets RUNNER_AGENT_CONCURRENCY. More agents need more memory and CPU." />
					{#if limitNote}<span class="text-(length:--text-sm)/(--lh) text-warn-text" data-runner-limit-note>{limitNote}</span>{/if}
				</div>
				{#if loadForm}
					<RunnerLoadSettings form={loadForm} busy={admin.busy === `load:${limitRunner.id}`} onsave={(value) => limitRunner && saveLoad(limitRunner, value)} />
				{/if}
				{#if queue}
					<RunnerQueueList queue={queue.queue} loading={queue.loading} error={queue.error} retrying={queue.retrying} onrefresh={() => void queue?.load()} onretryall={() => void retryAll()} />
				{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => (limitId = null)}>Cancel</Button>
			<Button variant="primary" size="sm" loading={admin.busy === `limit:${limitRunner.id}`} disabled={limitValue === undefined || limitValue === limitRunner.agentConcurrency} onclick={() => limitRunner && saveLimit(limitRunner)}>Save limit</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if hostingRunner && hosting}
	<Modal label="Hosting" width={600} onclose={() => ((hostingId = null), (hosting = null))}>
		<DialogHeader title="Hosting on {hostingRunner.name}" description="An official computer either hosts apps for every organization its tier allows (official hosting), or is the public edge: it forwards free subdomains to customers' own computers and runs no apps." />
		<DialogBody>
			{#if hosting.hosting && hosting.form}
				<RunnerHostingSettings
					hosting={hosting.hosting}
					form={hosting.form}
					busy={hosting.busy}
					error={hosting.error}
					official
					oncopy={(text) => void copyRecord(text)}
					onsave={() => hostingRunner && void hostingDone(hosting!.save(), `Saved hosting on ${hostingRunner.name}`)}
					onverify={() => hostingRunner && void hostingDone(hosting!.verify(), "Checked the domain")}
					onedge={(edge) => hostingRunner && void hostingDone(hosting!.setEdge(edge), edge ? `${hostingRunner.name} is the public edge` : `${hostingRunner.name} is no longer the public edge`)}
					onvouch={() => hostingRunner && void hostingDone(hosting!.vouch(), "Marked verified (in the audit log)")}
					onadddomain={(domain) => hosting!.addDomain(domain)}
					onremovedomain={(domain) => hostingRunner && void hostingDone(hosting!.removeDomain(domain), `Removed ${domain}`)}
				/>
			{:else if hosting.error}
				<Banner tone="red">{hosting.error}</Banner>
			{:else}
				<Skeleton width={240} />
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="primary" size="sm" onclick={() => ((hostingId = null), (hosting = null))}>Done</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if registering}
	<Modal label="Register official computer" width={560} onclose={() => (registering = false)}>
		{#if !created}
			<DialogHeader title="Register official computer" description="Offered to every organization on this instance." />
			<DialogBody>
				<div class="flex flex-col gap-[12px]">
					<TextField label="Name" mono placeholder="yard-standard-01" value={name} oninput={(v) => (name = v)} />
					<Segmented items={[{ value: "standard", label: "Standard" }, { value: "pro", label: "Pro" }]} value={tier} onchange={(v) => (tier = v as "standard" | "pro")} label="Tier" />
					{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registering = false)}>Cancel</Button>
				<Button variant="primary" size="sm" loading={admin.busy === "register"} disabled={name.trim().length < 3} onclick={register}>Register</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {created.name}" description="Run this on the machine. Its setup token connects the machine once; the machine then gets a token of its own." />
			<DialogBody>
				<code class="block select-all whitespace-pre-wrap break-all rounded-(--r-3) border border-line bg-bg p-[12px] font-mono text-(length:--text-sm)/(--lh) text-fg">{created.command}</code>
			</DialogBody>
			<DialogFooter>
				<Button variant="secondary" size="sm" onclick={async () => created && (await copyText(created.command)) && toasts.show("Command copied")}>Copy command</Button>
				<Button variant="primary" size="sm" onclick={() => (registering = false)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}
