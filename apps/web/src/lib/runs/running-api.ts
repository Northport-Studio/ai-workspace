/** Runs › Running's reads and writes (W44) over the typed client; `RunningView` takes these, so its tests hand in a fake. */
import type { components } from "@yard/shared/client";
import type { MachineRow, WorkspaceApps } from "@yard/shared/contract";
import type { AppLogLine } from "@yard/shared/protocol";
import { api, unwrap } from "#lib/api.ts";
import { appsApi } from "#lib/apps/client.ts";
import type { RunningItem } from "./running.ts";

type Container = components["schemas"]["Container"];

export interface RunningApi {
	containers(project: string): Promise<Container[]>;
	apps(project: string): Promise<WorkspaceApps>;
	machines(org: string): Promise<MachineRow[]>;
	logs(project: string, item: Extract<RunningItem, { kind: "app" }>, since: number): Promise<AppLogLine[]>;
	stop(project: string, item: RunningItem): Promise<void>;
	restart(project: string, item: Extract<RunningItem, { kind: "app" }>): Promise<void>;
	/** A dev server's port behind Yard's sign-in: the signed address. */
	signedUrl(containerId: string, port: number): Promise<string>;
}

export function httpRunning(): RunningApi {
	return {
		containers: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws } } }))).containers,
		// The generated client types `AppInstance` as nullable everywhere; the contract says what the route answers.
		apps: async (ws) => (await appsApi.workspaceView(ws)) as WorkspaceApps,
		machines: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org } } }))).machines,
		logs: async (ws, item, since) => (item.containerId ? await appsApi.logs(item.containerId, item.repo, item.name, since) : await appsApi.workspaceLogs(ws, item.repo, item.name, since)).lines,
		stop: async (ws, item) => {
			if (item.kind === "server") await unwrap(api.POST("/v1/chats/{id}/background/{processId}/stop", { params: { path: { id: item.chatId, processId: item.processId } } }));
			else if (item.containerId) await appsApi.action(item.containerId, item.repo, item.name, "stop");
			else await appsApi.workspaceAction(ws, item.repo, item.name, "stop");
		},
		restart: async (ws, item) => {
			if (item.containerId) await appsApi.action(item.containerId, item.repo, item.name, "restart");
			else await appsApi.workspaceAction(ws, item.repo, item.name, "restart");
		},
		signedUrl: async (id, port) => (await unwrap(api.POST("/v1/containers/{id}/previews/{port}/open", { params: { path: { id, port } }, body: { path: "/" } }))).redirect,
	};
}

