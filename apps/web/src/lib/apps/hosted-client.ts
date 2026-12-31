/**
 * The hosting routes (A68, A69): a project's or the org's hosted apps with the runner tiles, Deploy demo, deploy
 * again, Stop, and whether a subdomain is free. One function per route; the systems take a `HostingClient`.
 */
import type { AppDeployList, AppGate, AppUnlockResult, DeployRequest, DeployResult, HostedApp, HostedAppList, HostedAppLogs, SubdomainAvailability, WorkspaceRepo } from "@yard/shared/contract";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";

export type RepoBranches = components["schemas"]["RepoBranches"];

export interface HostingClient {
	projectApps(project: string): Promise<HostedAppList>;
	orgApps(org: string): Promise<HostedAppList>;
	create(project: string, body: DeployRequest): Promise<DeployResult>;
	redeploy(app: string, body: DeployRequest): Promise<DeployResult>;
	stop(app: string): Promise<HostedApp>;
	available(org: string, subdomain: string, app?: string): Promise<SubdomainAvailability>;
	/** A72: start it again from a fresh source, start a stopped one, move it with its saves. */
	restart(app: string): Promise<HostedApp>;
	wake(app: string): Promise<HostedApp>;
	move(app: string, runnerId: string): Promise<HostedApp>;
	/** Its bundle into another project of the org; same address, runner and saves. */
	moveToProject(app: string, projectId: string): Promise<HostedApp>;
	logs(app: string, stream: "app" | "proxy", since?: number): Promise<HostedAppLogs>;
	deploys(app: string): Promise<AppDeployList>;
	/** Delete: the app is an object, so it goes to the trash like one (stop it first). */
	trash(app: string): Promise<void>;
	/** The project's repos and a repo's branches, for Deploy's "Project and build" picker. */
	repos(project: string): Promise<WorkspaceRepo[]>;
	branches(project: string, repoId: string): Promise<RepoBranches>;
}

/** `/open-app` (A70): what an address needs, and a password app's ticket. Public routes. */
export interface AppGateClient {
	gate(url: string): Promise<AppGate>;
	unlock(url: string, password: string): Promise<AppUnlockResult>;
}

export const gateApi: AppGateClient = {
	gate: (url) => unwrap(api.GET("/v1/hosted/apps/gate", { params: { query: { url } } })),
	unlock: (url, password) => unwrap(api.POST("/v1/hosted/apps/unlock", { body: { url, password } })),
};

export const hostingApi: HostingClient = {
	projectApps: (project) => unwrap(api.GET("/v1/projects/{project}/apps", { params: { path: { project } } })),
	orgApps: (org) => unwrap(api.GET("/v1/orgs/{org}/apps", { params: { path: { org } } })),
	create: (project, body) => unwrap(api.POST("/v1/projects/{project}/apps", { params: { path: { project } }, body })),
	redeploy: (id, body) => unwrap(api.POST("/v1/apps/{id}/deploy", { params: { path: { id } }, body })),
	stop: (id) => unwrap(api.POST("/v1/apps/{id}/stop", { params: { path: { id } } })),
	restart: (id) => unwrap(api.POST("/v1/apps/{id}/restart", { params: { path: { id } } })),
	wake: (id) => unwrap(api.POST("/v1/apps/{id}/wake", { params: { path: { id } } })),
	move: (id, runnerId) => unwrap(api.POST("/v1/apps/{id}/move", { params: { path: { id } }, body: { runnerId } })),
	moveToProject: (id, projectId) => unwrap(api.POST("/v1/apps/{id}/move-project", { params: { path: { id } }, body: { projectId } })),
	logs: (id, stream, since = 0) => unwrap(api.GET("/v1/apps/{id}/logs", { params: { path: { id }, query: { stream, since, tail: 500 } } })),
	deploys: (id) => unwrap(api.GET("/v1/apps/{id}/deploys", { params: { path: { id } } })),
	trash: async (id) => {
		await unwrap(api.POST("/v1/objects/{id}/trash", { params: { path: { id } } }));
	},
	repos: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))).repos,
	branches: (ws, id) => unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws, id } } })),
	available: (org, sub, app) => unwrap(api.GET("/v1/hosting/subdomains/{sub}/available", { params: { path: { sub }, query: { org, ...(app ? { app } : {}) } } })),
};
