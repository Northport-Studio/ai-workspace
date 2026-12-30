/**
 * The hosting routes (A68, A69): a project's or the org's hosted apps with the runner tiles, Deploy demo, deploy
 * again, Stop, and whether a subdomain is free. One function per route; the systems take a `HostingClient`.
 */
import type { DeployRequest, DeployResult, HostedApp, HostedAppList, SubdomainAvailability } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

export interface HostingClient {
	projectApps(project: string): Promise<HostedAppList>;
	orgApps(org: string): Promise<HostedAppList>;
	create(project: string, body: DeployRequest): Promise<DeployResult>;
	redeploy(app: string, body: DeployRequest): Promise<DeployResult>;
	stop(app: string): Promise<HostedApp>;
	available(org: string, subdomain: string, app?: string): Promise<SubdomainAvailability>;
}

export const hostingApi: HostingClient = {
	projectApps: (project) => unwrap(api.GET("/v1/projects/{project}/apps", { params: { path: { project } } })),
	orgApps: (org) => unwrap(api.GET("/v1/orgs/{org}/apps", { params: { path: { org } } })),
	create: (project, body) => unwrap(api.POST("/v1/projects/{project}/apps", { params: { path: { project } }, body })),
	redeploy: (id, body) => unwrap(api.POST("/v1/apps/{id}/deploy", { params: { path: { id } }, body })),
	stop: (id) => unwrap(api.POST("/v1/apps/{id}/stop", { params: { path: { id } } })),
	available: (org, sub, app) => unwrap(api.GET("/v1/hosting/subdomains/{sub}/available", { params: { path: { sub }, query: { org, ...(app ? { app } : {}) } } })),
};
