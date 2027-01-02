/**
 * The Runs app's reads and writes (W41, W45) over the typed client: the runs index and its KPIs (W40), the org's
 * machines and saved views, and per repository the test config and baseline. The systems take these as a
 * dependency, so their tests hand in fakes.
 */
import type { MachineRow, RunDetail, RunFixBody, RunFixResult, RunKind, RunKpis, RunList, RunMinutes, RunQuery, SavedView, SavedViewCreate, TestBaselineView, TestConfig, WorkspaceRepo } from "@yard/shared/contract";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";

export type KpiQuery = Omit<RunQuery, "before" | "limit">;

export interface RunsApi {
	runs(org: string, query: RunQuery): Promise<RunList>;
	kpis(org: string, query: KpiQuery): Promise<RunKpis>;
	machines(org: string): Promise<MachineRow[]>;
	views(org: string, project: string | null): Promise<SavedView[]>;
	saveView(org: string, body: SavedViewCreate): Promise<SavedView>;

	/** The CSV export of a query, as an address a link downloads. */
	exportUrl(org: string, query: KpiQuery): string;
	/** A machine's CPU and memory as its runner last said (`GET …/runners/{id}/queue`); null while it does not say. */
	load?(org: string, machine: MachineRow): Promise<MachineLoad | null>;
	/** The web runners' minutes this month (`GET …/usage/run-minutes`, admins only). */
	minutes?(org: string): Promise<RunMinutes | null>;
}

export interface MachineLoad {
	cpu: number | null;
	mem: number | null;
}

export interface TestsApi {
	runs(org: string, query: RunQuery): Promise<RunList>;
	repos(ws: string): Promise<WorkspaceRepo[]>;
	/** Null: the repository has no test config. */
	config(ws: string, repo: string): Promise<TestConfig | null>;
	baseline(ws: string, repo: string): Promise<TestBaselineView>;
	retake(ws: string, repo: string): Promise<TestBaselineView>;
}

const clean = (query: object): Record<string, string | number> =>
	Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Record<string, string | number>;

export function httpRuns(): RunsApi {
	return {
		runs: (org, query) => unwrap(api.GET("/v1/orgs/{org}/runs", { params: { path: { org }, query: clean(query) as RunQuery } })),
		kpis: (org, query) => unwrap(api.GET("/v1/orgs/{org}/runs/kpis", { params: { path: { org }, query: clean(query) as KpiQuery } })),
		machines: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org } } }))).machines,
		views: async (org, project) => (await unwrap(api.GET("/v1/orgs/{org}/views", { params: { path: { org }, query: clean({ app: "runs", project }) } }))).views,
		saveView: (org, body) => unwrap(api.POST("/v1/orgs/{org}/views", { params: { path: { org } }, body })),

		exportUrl: (org, query) => `${API_URL}/v1/orgs/${encodeURIComponent(org)}/runs/export?${new URLSearchParams(clean(query) as Record<string, string>)}`,
		load: async (org, machine) => {
			// Somebody's own machine is not one of the org's: only its owner reads it, at their own address.
			if (machine.scope === "personal" && !machine.canManage) return null;
			const path = { id: machine.id };
			const { host } = machine.scope === "personal" ? await unwrap(api.GET("/v1/me/runners/{id}/queue", { params: { path } })) : await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/queue", { params: { path: { org, ...path } } }));
			return host ? { cpu: host.cpuPercent, mem: host.memPercent } : null;
		},
		minutes: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/usage/run-minutes", { params: { path: { org } } }))).periods[0] ?? null,
	};
}

export function httpTests(): TestsApi {
	return {
		runs: (org, query) => unwrap(api.GET("/v1/orgs/{org}/runs", { params: { path: { org }, query: clean({ ...query, kind: "test" satisfies RunKind }) as RunQuery } })),
		repos: async (ws) => (await unwrap(api.GET("/v1/projects/{ws}/repos", { params: { path: { ws } } }))).repos,
		config: async (ws, id) => {
			try {
				return await unwrap(api.GET("/v1/projects/{ws}/repos/{id}/tests/config", { params: { path: { ws, id } } }));
			} catch (err) {
				if (err instanceof ApiRequestError && err.status === 404) return null;
				throw err;
			}
		},
		baseline: (ws, id) => unwrap(api.GET("/v1/projects/{ws}/repos/{id}/tests/baseline", { params: { path: { ws, id } } })),
		retake: (ws, id) => unwrap(api.POST("/v1/projects/{ws}/repos/{id}/tests/baseline", { params: { path: { ws, id } } })),
	};
}

/** One run (W42, W43): its page's detail, and the fixes a diagnosis offers. */
export interface RunApi {
	detail(id: string): Promise<RunDetail>;
	fix(id: string, body: RunFixBody): Promise<RunFixResult>;
	/** The address of one of the run's artifacts (`GET /v1/runs/{id}/artifact`); `download` saves it instead of showing it. */
	artifactUrl?(id: string, path: string, download?: boolean): string;
}

/** `GET /v1/runs/{id}/artifact?path=…`, with `download=1` when the file is to be saved. */
export function runArtifactUrl(id: string, path: string, download = false): string {
	const q = new URLSearchParams({ path });
	if (download) q.set("download", "1");
	return `${API_URL}/v1/runs/${encodeURIComponent(id)}/artifact?${q}`;
}

export function httpRun(): RunApi {
	return {
		detail: (id) => unwrap(api.GET("/v1/runs/{id}/detail", { params: { path: { id } } })),
		fix: (id, body) => unwrap(api.POST("/v1/runs/{id}/fix", { params: { path: { id } }, body })),
		artifactUrl: runArtifactUrl,
	};
}
