/**
 * What the Items board reads besides the items (round 3, issues-board): who is on each card and what its agent is
 * doing. The people of the org, its named agents, the agent accounts (a run names its account), the machines (a run
 * names its machine) and the project's recent agent runs. Each part that cannot be read is left empty, so the board
 * still draws its cards. The route page hands this to `BoardState`; components never import it.
 */
import type { Run } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

export interface BoardRoster {
	members: { id: string; name: string }[];
	/** The org's named agents (`item.assigneeAgentId`). */
	agents: { id: string; name: string; provider: string }[];
	/** Agent accounts by id (`run.agentAccountId`), with their provider. */
	accounts: { id: string; provider: string }[];
	machines: { id: string; name: string }[];
	/** The project's agent runs, newest first. */
	runs: Run[];
}

export interface BoardDeps {
	roster(org: string, project: string | null): Promise<BoardRoster>;
}

export const EMPTY_ROSTER: BoardRoster = { members: [], agents: [], accounts: [], machines: [], runs: [] };

const or = <T>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

export const httpBoard: BoardDeps = {
	async roster(org, project) {
		const path = { org };
		const [members, home, roster, machines, runs] = await Promise.all([
			or(unwrap(api.GET("/v1/orgs/{org}/members", { params: { path } })).then((r) => r.members.map((m) => ({ id: m.userId, name: m.name }))), []),
			or(unwrap(api.GET("/v1/orgs/{org}/home", { params: { path } })).then((r) => r.agents.map((a) => ({ id: a.id, name: a.name, provider: a.provider }))), []),
			or(unwrap(api.GET("/v1/orgs/{org}/agent-roster", { params: { path } })).then((r) => r.accounts.map((a) => ({ id: a.id, provider: a.provider }))), []),
			or(unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path } })).then((r) => r.machines.map((m) => ({ id: m.id, name: m.name }))), []),
			or(unwrap(api.GET("/v1/orgs/{org}/runs", { params: { path, query: { ...(project ? { project } : {}), kind: "agent", limit: 200 } } })).then((r) => r.runs as Run[]), []),
		]);
		return { members, agents: home, accounts: roster, machines, runs };
	},
};
