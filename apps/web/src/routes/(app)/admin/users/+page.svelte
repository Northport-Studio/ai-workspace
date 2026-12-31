<script lang="ts">
	import { onMount } from "svelte";
	import { Button, ChartLegend, ColumnChart, EmptyState, Inspector, KeyValue, Segmented, Skeleton, Status, Table, type TableColumn, Tag, TextField } from "@yard/shared/ui";
	import { admin, type AdminUser } from "#lib/admin/admin.svelte.ts";
	import AdminDetail from "#lib/admin/AdminDetail.svelte";
	import InsightCard from "#lib/admin/InsightCard.svelte";
	import Stat from "#lib/admin/Stat.svelte";
	import { counts, filterUsers, showingText, USER_FILTERS, userStatus, type UserFilter } from "#lib/admin/tables.ts";
	import PeriodBar from "#lib/admin/PeriodBar.svelte";
	import { beforeName, n, pct, periodName, rangeText, ratio, weekLabel } from "#lib/admin/insights.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => {
		void admin.loadPeople();
		void admin.loadUsers();
	});
	const g = $derived(admin.people);
	const FUNNEL = [
		{ key: "signedUp", label: "Signed up" },
		{ key: "inWorkspace", label: "In a workspace" },
		{ key: "ranAgent", label: "Ran a first agent" },
		{ key: "cameBack", label: "Came back in week 2" },
	] as const;
	/** A cohort cell: the share of the week's joiners who ran an agent that week, shaded by it. */
	const shade = (share: number) => `background: color-mix(in srgb, var(--accent) ${Math.round(20 + share * 70)}%, var(--surface))`;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const search = (value: string) => {
		admin.query = value;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => void admin.loadUsers(), 250);
	};

	const isOwner = $derived(admin.claim?.isOwner ?? false);
	/** Other admins are the owner's to manage. */
	const canManage = (u: AdminUser) => isOwner || !u.isAdmin || u.id === auth.user?.id;


	const COLUMNS: TableColumn[] = [
		{ key: "name", label: "Person" },
		{ key: "status", label: "Status", width: "120px" },
		{ key: "orgs", label: "Organizations", align: "end", width: "120px" },
		{ key: "sessions", label: "Devices", align: "end", width: "90px" },
		{ key: "joined", label: "Joined", align: "end", width: "120px" },
	];
	const STATUS = { active: { label: "Active", tone: "ok" }, admin: { label: "Admin", tone: "info" }, waiting: { label: "Waiting", tone: "warn" }, disabled: { label: "Disabled", tone: "danger" } } as const;
	/** The status chip; "Waiting" asks the server for the waiting list (it may be longer than what "All" lists). */
	let filter = $state<UserFilter>("all"); // ui-state: the status chip
	function pick(value: string) {
		filter = value as UserFilter;
		admin.showUsers(filter === "waiting" ? "waiting" : "all");
	}
	const tally = $derived(admin.users && admin.usersView === "all" ? counts(admin.users, USER_FILTERS.map((f) => f.value), userStatus) : null);
	const chips = $derived(USER_FILTERS.map((f) => ({ value: f.value, label: tally ? `${f.label} ${tally[f.value]}` : f.label })));
	const rows = $derived(admin.users ? filterUsers(admin.users, filter) : []);
	let selectedId = $state<string | null>(null); // ui-state: the row the detail shows
	const selected = $derived(rows.find((u) => u.id === selectedId) ?? null);

	async function toggle(u: AdminUser, body: { isAdmin?: boolean; disabled?: boolean; approved?: true }, done: string) {
		if (await admin.updateUser(u.id, body)) toasts.show(done);
		else toasts.show(admin.error ?? "Could not change that", "error");
	}
</script>

<p class="p-c2 admin-lede">Who joins, who sticks, and everyone with an account.</p>
<PeriodBar days={admin.days} compare={admin.compare} range={g ? rangeText(g.range) : undefined} onchange={(d, c) => admin.setPeriod(d, c, admin.loadPeople)} />
{#if !g}
	<Skeleton width={240} />
{:else}
	{@const w1 = g.ranAgentWeek1}
	<div class="p-stats" data-admin-growth>
		<Stat label="New accounts" icon="users" value={n(g.newAccounts.current)} current={g.newAccounts.current} previous={g.newAccounts.previous} note="was {n(g.newAccounts.previous)}" />
		<Stat label="Weekly active" value={n(g.weeklyActive.current)} current={g.weeklyActive.current} previous={g.weeklyActive.previous} note="{pct(ratio(g.weeklyActive.current, g.people))} of everyone" />
		{#if w1.current !== null && w1.previous !== null}
			<Stat label="Ran an agent in week 1" value={pct(w1.current)} kind="points" current={w1.current} previous={w1.previous} note="was {pct(w1.previous)}" />
		{:else}
			<Stat label="Ran an agent in week 1" value={w1.current === null ? "None" : pct(w1.current)} note={w1.current === null ? "Nobody joined in this period" : "nobody joined before"} />
		{/if}
		<Stat label="Waiting for access" value={n(g.waiting)}>
			{#if g.waiting}<button type="button" class="p-btn sm ghost" onclick={() => pick("waiting")}>Review</button>{:else}Nobody waiting{/if}
		</Stat>
	</div>
	<div class="grid grid-cols-2 gap-3 max-md:grid-cols-1">
		<InsightCard title="New accounts per week">
			{#snippet aside()}<ChartLegend items={[{ label: "Last 12 weeks", tone: "darkest" }, { label: "12 weeks before", tone: "light" }]} />{/snippet}
			<ColumnChart
				mode="grouped"
				label="New accounts per week, the last 12 weeks against the 12 before"
				labels={g.signupsPerWeek.weeks.map((w) => `Week of ${weekLabel(w)}`)}
				axis={g.signupsPerWeek.weeks.map(weekLabel)}
				height={180}
				series={[
					{ name: "12 weeks before", values: g.signupsPerWeek.previous, tone: "light" },
					{ name: "Last 12 weeks", values: g.signupsPerWeek.current, tone: "darkest" },
				]}
			/>
		</InsightCard>
		<InsightCard title="Sign-up to second week">
			{#snippet aside()}<ChartLegend items={[{ label: periodName(admin.days), tone: "darkest" }, { label: beforeName(admin.days, admin.compare), tone: "light" }]} />{/snippet}
			<ul class="m-0 flex list-none flex-col gap-3 p-0" data-admin-funnel>
				{#each FUNNEL as step (step.key)}
					{@const now = ratio(g.funnel.current[step.key], g.funnel.current.signedUp)}
					{@const was = ratio(g.funnel.previous[step.key], g.funnel.previous.signedUp)}
					<li class="flex flex-col gap-1">
						<span class="flex items-center gap-3 text-(length:--text-sm)/(--lh)">
							<span class="min-w-0 flex-1 text-fg">{step.label}</span>
							<span class="font-medium tabular-nums text-fg">{n(g.funnel.current[step.key])}</span>
							<span class="w-12 text-right tabular-nums text-(--text-2)">{pct(now)}</span>
							<span class="w-20 text-right tabular-nums text-(--text-2)">was {pct(was)}</span>
						</span>
						<span class="flex h-2 w-full overflow-hidden rounded-(--r-2) bg-(--hover)" aria-hidden="true"><span class="h-full bg-(--text)" style="width:{now * 100}%"></span></span>
						<span class="flex h-1.5 w-full overflow-hidden rounded-(--r-2)" aria-hidden="true"><span class="h-full bg-(--line-strong)" style="width:{was * 100}%"></span></span>
					</li>
				{/each}
			</ul>
			<p class="m-0 pb-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Of the people who joined in each period. Someone who joined less than two weeks ago can still come back.</p>
		</InsightCard>
	</div>
	<InsightCard title="Who is still active, by the week they joined">
		{#snippet aside()}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Ran an agent in that week</span>{/snippet}
		<div class="overflow-x-auto">
			<table class="w-full border-collapse text-(length:--text-sm)/(--lh)" data-admin-cohorts>
				<thead class="text-left text-(--text-2)">
					<tr>
						<th class="h-10 px-3 py-2 font-medium">Joined</th>
						<th class="h-10 px-3 py-2 text-right font-medium">People</th>
						{#each Array.from({ length: 7 }, (_, i) => i) as i (i)}<th class="h-10 px-1 py-2 text-center font-medium">{i === 0 ? "Week 1" : i + 1}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each g.cohorts as row, ri (row.week)}
						<tr class="border-t border-line text-fg">
							<td class="h-11 whitespace-nowrap px-3 py-1">{ri === 0 ? "Week of " : ""}{weekLabel(row.week)}</td>
							<td class="h-11 px-3 py-1 text-right tabular-nums">{n(row.people)}</td>
							{#each Array.from({ length: 7 }, (_, i) => i) as i (i)}
								{@const active = row.active[i]}
								<td class="h-11 px-0.5 py-1">
									{#if active !== undefined && row.people > 0}
										<span class="flex h-9 items-center justify-center rounded-(--r-2) tabular-nums {ratio(active, row.people) < 0.6 ? 'text-fg' : 'text-accent-contrast'}" style={shade(ratio(active, row.people))} title="{active} of {row.people}">{pct(ratio(active, row.people))}</span>
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</InsightCard>
{/if}

<h2 class="p-h3 everyone">Everyone</h2>
<p class="p-c2 admin-lede">Only the owner makes and removes admins. Disabling someone signs them out and stops them signing in. Waiting: new accounts that asked for early access, until you let them in.</p>
<div class="admin-filters">
	<div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by name or email" value={admin.query} oninput={search} /></div>
	<Segmented size="sm" items={chips} value={filter} onchange={pick} label="Status" />
</div>
{#if !admin.users}
	<Skeleton width={240} />
{:else if rows.length === 0}
	{#if filter === "waiting" && !admin.query.trim()}
		<EmptyState size="page" icon="users" title="Nobody is waiting">New accounts show up here while early access is on (System).</EmptyState>
	{:else}
		<EmptyState size="page" icon="search" title="Nobody matches">Try part of an email address, or another status.</EmptyState>
	{/if}
{:else}
	<div class={["admin-split", { open: !!selected }]}>
		<div class="p-card admin-table" data-admin-users>
			<Table columns={COLUMNS} {rows} label="People" selected={selected ? [selected.id] : []} onselect={(id) => (selectedId = selectedId === id ? null : id)}>
				{#snippet cell(u, c)}
					{#if c.key === "name"}
						<span class="admin-cell" data-admin-user={u.email}><span>{u.name}</span><span>{u.email}</span></span>
					{:else if c.key === "status"}
						{@const s = STATUS[userStatus(u)]}
						<Status label={u.isOwner && s.label === "Admin" ? "Owner" : s.label} tone={s.tone} />
					{:else if c.key === "orgs"}
						{u.orgs}
					{:else if c.key === "sessions"}
						{u.sessions}
					{:else}
						<span class="p-c2">{relativeTime(u.createdAt)}</span>
					{/if}
				{/snippet}
			</Table>
			<div class="admin-table-foot"><span>{showingText(rows.length, rows.length, ["person", "people"])}</span></div>
		</div>
		{#if selected}
			{@const u = selected}
			<AdminDetail title={u.name} onclose={() => (selectedId = null)} data-admin-user-detail={u.email}>
				{#snippet meta()}
					{#if u.isOwner}<Tag>Owner</Tag>{:else if u.isAdmin}<Tag>Admin</Tag>{/if}
					{#if u.disabled}<Status label="Disabled" tone="danger" />{/if}
					{#if !u.approved}<Status label="Waiting" tone="warn" />{/if}
				{/snippet}
				<Inspector sections={[{ id: "account", title: "Account" }]}>
					{#snippet section()}
						<KeyValue
							rows={[
								{ key: "Email", value: u.email },
								{ key: "Organizations", value: String(u.orgs) },
								{ key: "Signed in on", value: `${u.sessions} ${u.sessions === 1 ? "device" : "devices"}` },
								{ key: "Joined", value: relativeTime(u.createdAt) },
								{ key: "Id", value: u.id, mono: true },
							]}
						/>
					{/snippet}
				</Inspector>
				{#snippet actions()}
					{#if !u.approved && !u.disabled}
						<Button variant="primary" size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { approved: true }, `${u.name} is in: we emailed them`)}>Approve</Button>
					{/if}
					{#if isOwner && !u.isOwner}
						<Button variant="secondary" size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { isAdmin: !u.isAdmin }, u.isAdmin ? `${u.name} is no longer an admin` : `${u.name} is an admin`)}>{u.isAdmin ? "Remove admin" : "Make admin"}</Button>
					{/if}
					{#if u.sessions > 0 && canManage(u)}
						<Button variant="secondary" size="sm" disabled={admin.busy !== null} onclick={async () => (await admin.signOut(u.id)) && toasts.show(`${u.name} was signed out everywhere`)}>Sign out</Button>
					{/if}
					{#if !u.isOwner && u.id !== auth.user?.id && canManage(u)}
						<Button variant={u.disabled ? "secondary" : "danger"} size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { disabled: !u.disabled }, u.disabled ? `${u.name} can sign in again` : `${u.name} is disabled`)}>{u.disabled ? "Enable" : "Disable"}</Button>
					{/if}
				{/snippet}
			</AdminDetail>
		{/if}
	</div>
{/if}

<style>
	.everyone {
		margin: var(--s4) 0 0;
	}
</style>
