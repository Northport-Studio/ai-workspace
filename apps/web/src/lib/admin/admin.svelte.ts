import { canEditWorkspace } from "@yard/shared";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import { busyOf, type UpdateMode } from "#lib/state/runners.svelte.ts";

type S = components["schemas"];
export type AdminClaimState = S["AdminClaimState"];
export type AdminUser = S["AdminUser"];
export type AdminRunner = S["AdminRunner"];
export type AiUsageGroup = "org" | "user" | "provider" | "model" | "day";
export type InsightCompare = "previous" | "year";
export type AdminInsightsOverview = S["AdminInsightsOverview"];
export type AdminUsageInsights = S["AdminUsageInsights"];
export type AdminUsageCompare = S["AdminUsageCompare"];
export type AdminOrgsInsights = S["AdminOrgsInsights"];
export type AdminOrgActivity = S["AdminOrgActivity"];
export type AdminPeopleInsights = S["AdminPeopleInsights"];
export type AiUsageTotals = S["AiUsageTotals"];
export type FeedbackItem = S["Feedback"];

export const ADMIN_SECTIONS = [
	{ id: "", label: "Overview" },
	{ id: "orgs", label: "Organizations" },
	{ id: "plans", label: "Plans" },
	{ id: "users", label: "People" },
	{ id: "runners", label: "Runners" },
	{ id: "public-hosting", label: "Public hosting" },
	{ id: "storage", label: "Storage" },
	{ id: "usage", label: "AI usage" },
	{ id: "feedback", label: "Feedback" },
	{ id: "email", label: "Email" },
	{ id: "audit", label: "Audit log" },
	{ id: "system", label: "System" },
] as const;

/**
 * The instance admin panel, one instance per page: whether the caller may see
 * it (or claim it), and the lists each section shows. Counts and metadata
 * only; the API never sends workspace content here.
 */
export class AdminState {
	claim = $state.raw<AdminClaimState | null>(null);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** A claim code was asked for: the person reads it from the server's console. */
	codeRequested = $state(false);
	code = $state("");

	/** The period every stats page reads (days, ending today) and what it is read against; kept between sections. */
	days = $state(30);
	compare = $state<InsightCompare>("previous");
	overview = $state.raw<AdminInsightsOverview | null>(null);
	/** What the overview's chart shows per day. */
	overviewMetric = $state<"turns" | "people" | "costUsd">("turns");
	orgs = $state.raw<AdminOrgsInsights | null>(null);
	/** How the organizations are listed, the search over them, and whether past the first 25. */
	orgSort = $state<"active" | "growing" | "dropping" | "newest">("active");
	orgQuery = $state("");
	orgsAll = $state(false);
	people = $state.raw<AdminPeopleInsights | null>(null);
	users = $state.raw<AdminUser[] | null>(null);
	query = $state("");
	/** Which people are listed: everyone, or only those waiting for early access. */
	usersView = $state<"all" | "waiting">("all");
	runners = $state.raw<AdminRunner[] | null>(null);
	/** The newest runner build this instance serves, to tell which runners are behind. */
	latestRunner = $state<string | null>(null);
	usage = $state.raw<AdminUsageInsights | null>(null);
	usageGroup = $state<AiUsageGroup>("model");
	/** AI usage shows the totals, or two of a kind side by side. */
	usageView = $state<"overview" | "compare">("overview");
	/** The number the usage chart shows: picked with its tile. */
	usageMetric = $state<"costUsd" | "turns" | "tokens" | "cacheHitRate">("costUsd");
	/** The two keys of `usageGroup` compared; empty until the totals are read and the biggest two are picked. */
	compareA = $state("");
	compareB = $state("");
	usageCompare = $state.raw<AdminUsageCompare | null>(null);
	feedback = $state.raw<FeedbackItem[] | null>(null);
	/** Which feedback is listed: the inbox or what was archived. */
	feedbackView = $state<"inbox" | "archived">("inbox");
	/** The workspace in-app feedback also goes to, when one is connected. */
	feedbackWorkspace = $state.raw<S["FeedbackConnection"]["workspace"]>(null);
	/** The workspaces in-app feedback can be sent to: the ones this admin can edit. Null until they are read. */
	feedbackTargets = $state.raw<{ id: string; name: string; org: string }[] | null>(null);
	email = $state.raw<{ transport: string; delivers: boolean; emails: S["EmailEvent"][] } | null>(null);
	audit = $state.raw<S["AuditEvent"][] | null>(null);
	system = $state.raw<S["AdminSystem"] | null>(null);

	async loadClaim(): Promise<void> {
		await this.#try(async () => {
			this.claim = await unwrap(api.GET("/v1/admin/claim"));
		});
	}

	async requestCode(): Promise<void> {
		await this.#run("request", async () => {
			await unwrap(api.POST("/v1/admin/claim/request"));
			this.codeRequested = true;
		});
	}

	async submitClaim(): Promise<boolean> {
		return this.#run("claim", async () => {
			await unwrap(api.POST("/v1/admin/claim", { body: this.claim?.method === "code" ? { code: this.code.trim() } : {} }));
			await this.loadClaim();
		});
	}

	get #period() {
		return { days: this.days, compare: this.compare };
	}
	/** Only the answer for the period still shown is kept: a slower, older one is dropped. */
	#fresh = (asked: { days: number; compare: InsightCompare }) => asked.days === this.days && asked.compare === this.compare;

	loadOverview = () =>
		this.#try(async () => {
			const q = this.#period;
			const res = await unwrap(api.GET("/v1/admin/insights/overview", { params: { query: q } }));
			if (this.#fresh(q)) this.overview = res;
		});
	loadOrgs = () =>
		this.#try(async () => {
			const q = this.#period;
			const res = await unwrap(api.GET("/v1/admin/insights/orgs", { params: { query: q } }));
			if (this.#fresh(q)) this.orgs = res;
		});
	loadPeople = () =>
		this.#try(async () => {
			const q = this.#period;
			const res = await unwrap(api.GET("/v1/admin/insights/people", { params: { query: q } }));
			if (this.#fresh(q)) this.people = res;
		});

	/** Another period or comparison: the page reads its numbers again (`load`). */
	setPeriod(days: number, compare: InsightCompare, load: () => Promise<void>): void {
		if (days === this.days && compare === this.compare) return;
		this.days = days;
		this.compare = compare;
		void load();
	}
	loadUsers = () =>
		this.#try(async () => {
			const view = this.usersView;
			const q = this.query.trim();
			const { users } = await unwrap(api.GET("/v1/admin/users", { params: { query: { ...(q ? { q } : {}), ...(view === "waiting" ? { status: "waiting" as const } : {}) } } }));
			// Switched again while this was out: the newer answer wins.
			if (view === this.usersView) this.users = users;
		});

	showUsers(view: "all" | "waiting"): void {
		if (view === this.usersView) return;
		this.usersView = view;
		this.users = null;
		void this.loadUsers();
	}
	loadRunners = () => this.#try(async () => void (this.runners = (await unwrap(api.GET("/v1/admin/runners"))).runners));
	loadRunnerRelease = () => this.#try(async () => void (this.latestRunner = (await unwrap(api.GET("/v1/runner/releases"))).latest?.version ?? null));
	/** The totals per group; on Compare also the two picked (the biggest two when none are, or they left the list). */
	loadUsage = () =>
		this.#try(async () => {
			const q = { ...this.#period, groupBy: this.usageGroup };
			const res = await unwrap(api.GET("/v1/admin/insights/usage", { params: { query: q } }));
			if (!this.#fresh(q) || q.groupBy !== this.usageGroup) return;
			this.usage = res;
			const keys = res.rows.filter((r) => r.current.turns > 0).map((r) => r.key);
			if (!keys.includes(this.compareA)) this.compareA = keys[0] ?? "";
			if (!keys.includes(this.compareB) || this.compareB === this.compareA) this.compareB = keys.find((k) => k !== this.compareA) ?? "";
			if (this.usageView === "compare") await this.loadCompare();
		});
	loadCompare = () =>
		this.#try(async () => {
			const group = this.usageGroup;
			if (group === "day" || !this.compareA || !this.compareB || this.compareA === this.compareB) return void (this.usageCompare = null);
			const q = { ...this.#period, groupBy: group, a: this.compareA, b: this.compareB };
			const res = await unwrap(api.GET("/v1/admin/insights/usage/compare", { params: { query: q } }));
			if (this.#fresh(q) && group === this.usageGroup && q.a === this.compareA && q.b === this.compareB) this.usageCompare = res;
		});
	loadFeedback = () =>
		this.#try(async () => {
			const view = this.feedbackView;
			const { feedback } = await unwrap(api.GET("/v1/admin/feedback", { params: { query: { archived: view === "archived" ? "true" : "false" } } }));
			// Switched again while this was out: the newer answer wins.
			if (view === this.feedbackView) this.feedback = feedback as FeedbackItem[];
			this.feedbackWorkspace = (await unwrap(api.GET("/v1/admin/feedback/connection"))).workspace;
		});
	/** Asked organization by organization: the API only connects a workspace the admin can edit. */
	loadFeedbackTargets = () =>
		this.#try(async () => {
			const lists = await Promise.all(auth.orgs.map(async (org) => ({ org, workspaces: (await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org: org.id } } }))).workspaces })));
			this.feedbackTargets = lists.flatMap(({ org, workspaces }) => workspaces.filter((w) => canEditWorkspace(w.role)).map((w) => ({ id: w.id, name: w.name, org: org.name })));
		});
	loadEmail = () => this.#try(async () => void (this.email = await unwrap(api.GET("/v1/admin/email"))));
	loadAudit = () => this.#try(async () => void (this.audit = (await unwrap(api.GET("/v1/admin/audit"))).events));
	loadSystem = () => this.#try(async () => void (this.system = await unwrap(api.GET("/v1/admin/system"))));

	async updateUser(id: string, body: { isAdmin?: boolean; disabled?: boolean; approved?: true }): Promise<boolean> {
		return this.#run(`user:${id}`, async () => {
			const updated = await unwrap(api.PATCH("/v1/admin/users/{id}", { params: { path: { id } }, body }));
			// Let in to early access view: they leave it.
			this.users = (this.usersView === "waiting" && updated.approved ? this.users?.filter((u) => u.id !== id) : this.users?.map((u) => (u.id === id ? updated : u))) ?? null;
		});
	}

	async setSignupRequiresApproval(requiresApproval: boolean): Promise<boolean> {
		return this.#run("signup", async () => {
			await unwrap(api.PUT("/v1/admin/settings/signup", { body: { requiresApproval } }));
			if (this.system) this.system = { ...this.system, signupRequiresApproval: requiresApproval };
		});
	}

	/** Gives someone a license for free, or changes until when it holds (`expiresAt` null: until it is taken back). */
	async grantLicense(id: string, expiresAt: string | null): Promise<boolean> {
		return this.#run(`license:${id}`, async () => {
			const updated = await unwrap(api.PUT("/v1/admin/users/{id}/license", { params: { path: { id } }, body: { expiresAt } }));
			this.users = this.users?.map((u) => (u.id === id ? updated : u)) ?? null;
		});
	}

	/** Takes back the license an admin gave; one the person pays for stays. */
	async takeBackLicense(id: string): Promise<boolean> {
		return this.#run(`license:${id}`, async () => {
			const updated = await unwrap(api.DELETE("/v1/admin/users/{id}/license", { params: { path: { id } } }));
			this.users = this.users?.map((u) => (u.id === id ? updated : u)) ?? null;
		});
	}

	async signOut(id: string): Promise<boolean> {
		return this.#run(`signout:${id}`, async () => {
			await unwrap(api.DELETE("/v1/admin/users/{id}/sessions", { params: { path: { id } } }));
			this.users = this.users?.map((u) => (u.id === id ? { ...u, sessions: 0 } : u)) ?? null;
		});
	}

	async setFeedbackStatus(id: string, status: "new" | "seen" | "in_progress" | "done"): Promise<boolean> {
		return this.#run(`feedback:${id}`, async () => {
			await unwrap(api.PATCH("/v1/admin/feedback/{id}", { params: { path: { id } }, body: { status } }));
			this.feedback = this.feedback?.map((f) => (f.id === id ? { ...f, status } : f)) ?? null;
		});
	}

	/** Archiving moves it out of the list on screen (the inbox), unarchiving out of the archived one. */
	async setFeedbackArchived(id: string, archived: boolean): Promise<boolean> {
		return this.#run(`feedback:${id}`, async () => {
			await unwrap(api.PATCH("/v1/admin/feedback/{id}", { params: { path: { id } }, body: { archived } }));
			this.feedback = this.feedback?.filter((f) => f.id !== id) ?? null;
		});
	}

	/** Sends in-app feedback to a workspace as well (moving it from another), or to none. Answers how many were brought along, null when it failed. */
	async setFeedbackWorkspace(workspaceId: string | null): Promise<number | null> {
		let imported: number | null = null;
		await this.#run("feedback-connection", async () => {
			const next = await unwrap(api.PUT("/v1/admin/feedback/connection", { body: { workspaceId } }));
			this.feedbackWorkspace = next.workspace;
			imported = next.imported;
		});
		// Each item names its copy in the connected workspace: read them again for the new one (or none).
		if (imported !== null) void this.loadFeedback();
		return imported;
	}

	showFeedback(view: "inbox" | "archived"): void {
		if (view === this.feedbackView) return;
		this.feedbackView = view;
		this.feedback = null;
		void this.loadFeedback();
	}

	async sendTestEmail(): Promise<S["EmailEvent"] | null> {
		let result: S["EmailEvent"] | null = null;
		await this.#run("test-email", async () => {
			result = await unwrap(api.POST("/v1/admin/email/test"));
			await this.loadEmail();
		});
		return result;
	}

	async decideDevice(runner: AdminRunner, action: "approve" | "reject" | "reset"): Promise<boolean> {
		return this.#run(`device:${runner.id}`, async () => {
			const path = runner.org ? { org: runner.org.id, id: runner.id } : { id: runner.id };
			if (runner.org) {
				const p = path as { org: string; id: string };
				if (action === "approve") await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/device/approve", { params: { path: p } }));
				else if (action === "reject") await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/device/reject", { params: { path: p } }));
				else await unwrap(api.POST("/v1/orgs/{org}/runners/{id}/device/reset", { params: { path: p } }));
			} else {
				const p = path as { id: string };
				if (action === "approve") await unwrap(api.POST("/v1/admin/runners/{id}/device/approve", { params: { path: p } }));
				else if (action === "reject") await unwrap(api.POST("/v1/admin/runners/{id}/device/reject", { params: { path: p } }));
				else await unwrap(api.POST("/v1/admin/runners/{id}/device/reset", { params: { path: p } }));
			}
			await this.loadRunners();
		});
	}

	/** How many agent turns a runner runs at once (null: the runner's own setting). */
	async setAgentConcurrency(runner: AdminRunner, agentConcurrency: number | null): Promise<boolean> {
		return this.#run(`limit:${runner.id}`, async () => {
			await unwrap(api.PATCH("/v1/admin/runners/{id}", { params: { path: { id: runner.id } }, body: { agentConcurrency } }));
			await this.loadRunners();
		});
	}

	/** The load gate's settings of any runner (audited). They apply on the runner at once. */
	async setLoad(runner: AdminRunner, load: S["RunnerLoadSettings"]): Promise<boolean> {
		return this.#run(`load:${runner.id}`, async () => {
			await unwrap(api.PATCH("/v1/admin/runners/{id}", { params: { path: { id: runner.id } }, body: { load } }));
			await this.loadRunners();
		});
	}

	/** Asks an online runner to install the newest build. It drops off for a moment; the list is read again as it comes back. */
	/** A runner whose update waits for a yes: what runs on it, from the 409 `runner_busy`. */
	confirmUpdate = $state.raw<{ id: string; busy: S["RunnerBusy"] } | null>(null);

	/**
	 * Asks a runner to update: `now` (a busy one opens the confirmation, answering "confirm"), `idle` (it installs once
	 * its work ends, answering `{ pending: true }`) or `force` (what runs stops).
	 */
	async updateRunner(runner: AdminRunner, mode: UpdateMode = "now"): Promise<S["RunnerUpdateResult"] | "confirm" | null> {
		let result: S["RunnerUpdateResult"] | "confirm" | null = null;
		await this.#run(`update:${runner.id}`, async () => {
			try {
				result = await unwrap(api.POST("/v1/admin/runners/{id}/update", { params: { path: { id: runner.id } }, body: { force: mode === "force", whenIdle: mode === "idle" } }));
			} catch (err) {
				const busy = mode === "now" ? busyOf(err) : null;
				if (!busy) throw err;
				this.confirmUpdate = { id: runner.id, busy };
				result = "confirm";
			}
		});
		if (result && result !== "confirm") {
			this.confirmUpdate = null;
			if ("pending" in result) this.runners = this.runners?.map((r) => (r.id === runner.id ? { ...r, updatePending: true } : r)) ?? null;
			else for (const ms of [15_000, 60_000]) setTimeout(() => void this.loadRunners(), ms);
		}
		return result;
	}

	/** Drops an update that waits for the runner to be idle. */
	async cancelRunnerUpdate(runner: AdminRunner): Promise<boolean> {
		return this.#run(`update:${runner.id}`, async () => {
			const updated = await unwrap(api.POST("/v1/admin/runners/{id}/cancel-update", { params: { path: { id: runner.id } } }));
			this.runners = this.runners?.map((r) => (r.id === runner.id ? { ...r, ...updated } : r)) ?? null;
		});
	}

	async registerOfficial(name: string, tier: "standard" | "pro"): Promise<S["CreatedRunner"] | null> {
		let created: S["CreatedRunner"] | null = null;
		await this.#run("register", async () => {
			created = await unwrap(api.POST("/v1/admin/runners", { body: { name, tier } }));
			await this.loadRunners();
		});
		return created;
	}

	async #try(work: () => Promise<void>): Promise<void> {
		try {
			await work();
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async #run(action: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.error = null;
		try {
			await work();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}

/** One admin state for the whole /admin area, so moving between sections keeps what was loaded. */
export const admin = new AdminState();
