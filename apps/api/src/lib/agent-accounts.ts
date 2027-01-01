/** Agent accounts as the API hands them out, what a turn runs with, and the sign-in and turn bookkeeping of `Agents` (agents.ts). */
import { createHash } from "node:crypto";
import type { AgentAccount, AgentLoginState, AgentProvider, BuiltinProvider } from "@yard/shared/contract";
import type { agentAccount } from "../db/schema/index.ts";
import type { CrewPick } from "./crew.ts";
import type { RunnerStreamHandle } from "./link-registry.ts";
import { overCap } from "./agent-usage.ts";

export type AgentAccountRow = typeof agentAccount.$inferSelect;

/** Which runner a sign-in prefers: the person's own, then their organization's, then an official one. */
export const RUNNER_RANK: Record<"official" | "org" | "personal", number> = { personal: 0, org: 1, official: 2 };
export const LOGIN_TTL_MS = 10 * 60_000;
/** The runner's box sign-ins run in (it belongs to no workspace). */
export const LOGIN_SANDBOX = "ws_agentlogin";
/**
 * How long a sign-in waits for its runner to come back after the link dropped. The runner keeps the CLI waiting
 * for its code longer than this (`LoginManager`), so an attach within it finds the attempt.
 */
export const LOGIN_RECONNECT_MS = 4 * 60_000;
/**
 * A CLI refreshes its tokens as it starts. Another turn of the same account waits this long at most before it
 * starts too, so the two do not both spend the same single-use refresh token.
 */
export const REFRESH_WINDOW_MS = 8_000;
export const secretName = (accountId: string) => `agent:${accountId}`;
/** A stored credential that is an API key rather than a CLI's credential directory. */
export const KEY_PREFIX = "key:";

/** What a returned bundle says it follows (`agent.credentials`'s `from`). */
export const bundleDigest = (bundle: string) => createHash("sha256").update(bundle).digest("hex");

/** A workspace an account is pinned to, as Account → Agents names it. */
export interface AccountLink {
	id: string;
	name: string;
	orgName: string;
}

export const toAgentAccount = (row: AgentAccountRow, links: AccountLink[] = [], monthSpentCents = 0): AgentAccount => ({
	id: row.id,
	provider: row.provider,
	label: row.label,
	status: row.status,
	auth: row.auth,
	isActive: row.isActive,
	workspaces: links,
	email: row.identityEmail ?? null,
	lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
	createdAt: row.createdAt.toISOString(),
	monthlyCapCents: row.monthlyCapCents ?? null,
	capAction: row.capAction ?? "pause",
	monthSpentCents,
	overCap: overCap(row, monthSpentCents),
});

/** What a turn runs with: which CLI, which model, and whose credentials. */
export interface ResolvedAgent {
	provider: AgentProvider;
	model: string | null;
	effort: string | null;
	accountId: string | null;
	credentials: string | undefined;
	/** Set instead of `credentials` when the account is an API key. */
	apiKey?: string;
	/**
	 * Set instead of both when the account's sign-in or key is sealed to its owner's org vaults (decision 22): the API
	 * holds only envelopes (`turnSecrets` picks the one for the turn's org) and, for a sign-in, the digest of what they hold.
	 */
	sealed?: { kind: "credentials" | "apiKey"; digest: string | null };
	/** The runner reads the models the CLI offers the account after the turn: none are known, or they are old. */
	discoverModels?: boolean;
	/** The model asked for, which the account does not offer: the turn runs on the CLI's default instead, and the chat says so. */
	droppedModel?: string;
	/** The workspace's agent and the rule that picked it; none in a workspace with no crew, or for an agent asked for by its CLI alone. */
	agentId?: string | null;
	agentName?: string | null;
	ruleId?: string | null;
	ruleName?: string | null;
	/** A mod's agent (`mod:<mod>.<name>`): the workspace whose mod it is, where its files and key come from. */
	modWorkspaceId?: string;
	/** Who the walk went past to get here. */
	skipped?: CrewPick["skipped"];
	/** Everyone is out of usage: this account is the first of them, and the turn waits as the workspace says. */
	noOneLeft?: CrewPick["noOneLeft"];
}

/** The digest of the sign-in a turn holds: of its bundle, or (sealed) the one stored with the envelopes. */
export const digestOf = (agent: ResolvedAgent): string | null => (agent.credentials ? bundleDigest(agent.credentials) : agent.sealed?.kind === "credentials" ? agent.sealed.digest : null);

/** How long the models a CLI said it offers an account are trusted before a turn asks again. */
export const MODELS_STALE_MS = 24 * 3600_000;

export interface LoginSession {
	accountId: string;
	userId: string;
	provider: BuiltinProvider;
	/** The attempt's id on the runner: a new stream after a dropped link attaches to it. */
	loginId: string;
	runnerId: string;
	state: AgentLoginState;
	stream: RunnerStreamHandle | null;
	timer: ReturnType<typeof setTimeout>;
	/** The link dropped: waiting (until this timer) for the runner to come back. */
	reconnect: ReturnType<typeof setTimeout> | null;
	/**
	 * The code pasted last. Sent again on a new stream after a dropped link: it may have gone out on a socket that was
	 * already dead. The runner ignores a code it already has.
	 */
	code: string | null;
	/** The CLI opened as a terminal (`openLoginTerminal`): its id in `deps.terminals`, closed with the sign-in. */
	terminalId: string | null;
}

/** A running turn's hold on its account's credentials. */
export interface TurnUse {
	accountId: string;
	/** Digest of the latest bundle this turn holds: the one it was handed, then each refresh of it that was stored. */
	digest: string;
	/** Resolves once the turn is past the moment its CLI refreshes tokens (see `REFRESH_WINDOW_MS`). */
	settled: Promise<void>;
	settle(): void;
}
