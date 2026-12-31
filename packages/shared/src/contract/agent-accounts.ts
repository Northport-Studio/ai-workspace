/** Agent accounts, sign-ins and the roster of models: who runs a chat or a project's turns. */
import { z } from "zod";
import { AgentProvider, BuiltinProvider, isModProvider } from "./agent-events.ts";
import { SealedSecretCopy } from "./vault.ts";

/**
 * The agent CLIs Yard can run, and what each lets you choose. `defaultModel` is what a turn runs with when nobody picked
 * one; empty (Codex): none is passed, and the CLI runs the default of the account's plan. Codex's models here are the
 * ones its CLI lists by default (`codex debug models`); the API replaces them with what the CLI offers the person's
 * account once it said (`agent_account.models`).
 */
export interface AgentCapabilities {
	/** It takes an effort setting. */
	effort: boolean;
	/** It reads a further message while a turn runs. */
	steering: boolean;
	/** One subagent can be stopped without stopping the turn. */
	subagents: boolean;
	/** Its own CLI runs in a terminal session. */
	terminal: boolean;
	/** It says how full its context is. */
	contextUsage: boolean;
	/** It reports the account's plan-limit windows. */
	subscriptionUsage: boolean;
	/** Its CLI says which models it offers an account: a model outside that list is not asked for. */
	modelDiscovery: boolean;
	/** It runs with no account to sign in to (the scripted agent of the tests). */
	noAccount?: boolean;
}

export const AGENT_CATALOG: { provider: AgentProvider; name: string; /** `none`: API keys only, there is no sign-in to run. `experimental`: not yet run against the real service; say so wherever it is offered. */
	login: "code" | "device" | "none"; models: { id: string; name: string }[]; defaultModel: string; efforts: string[]; capabilities: AgentCapabilities; experimental?: boolean }[] = [
	{ provider: "claude", name: "Claude Code", login: "code", models: [{ id: "fable", name: "Fable" }, { id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }, { id: "haiku", name: "Haiku" }], defaultModel: "opus", efforts: ["low", "medium", "high"], capabilities: { effort: true, steering: true, subagents: true, terminal: true, contextUsage: true, subscriptionUsage: true, modelDiscovery: false } },
	{
		provider: "codex",
		name: "Codex",
		login: "device",
		models: [
			{ id: "gpt-6.1-sol", name: "GPT-6.1-Sol" },
			{ id: "gpt-6-astra", name: "GPT-6-Astra" },
			{ id: "gpt-6-sol", name: "GPT-6-Sol" },
			{ id: "gpt-6-luna", name: "GPT-6-Luna" },
			{ id: "gpt-5.6-sol", name: "GPT-5.6-Sol" },
			{ id: "gpt-5.6-terra", name: "GPT-5.6-Terra" },
			{ id: "gpt-5.6-luna", name: "GPT-5.6-Luna" },
			{ id: "gpt-5.5", name: "GPT-5.5" },
		],
		defaultModel: "",
		efforts: ["low", "medium", "high", "xhigh"],
		capabilities: { effort: true, steering: false, subagents: false, terminal: true, contextUsage: true, subscriptionUsage: false, modelDiscovery: true },
	},
	{ provider: "cursor", name: "Cursor", login: "code", models: [{ id: "auto", name: "Auto" }], defaultModel: "auto", efforts: [], capabilities: { effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false } },
	// Through the ACP bridge (`adapters/acp.ts`). Models come from the session, so none are listed and none is the default.
	{ provider: "grok", name: "Grok", login: "none", models: [], defaultModel: "", efforts: [], experimental: true, capabilities: { effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false } },
	{ provider: "fake", name: "Scripted agent (tests)", login: "code", models: [{ id: "scripted", name: "Scripted" }], defaultModel: "scripted", efforts: [], capabilities: { noAccount: true, effort: false, steering: true, subagents: true, terminal: true, contextUsage: false, subscriptionUsage: false, modelDiscovery: false } },
];

/** What a provider can do. Nothing for one the catalog does not know: a control with no capability is hidden. */
export function capabilitiesOf(provider: string | null | undefined): AgentCapabilities {
	if (provider && isModProvider(provider)) return { noAccount: true, effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false };
	return AGENT_CATALOG.find((agent) => agent.provider === provider)?.capabilities ?? { effort: false, steering: false, subagents: false, terminal: false, contextUsage: false, subscriptionUsage: false, modelDiscovery: false };
}

/** The model a turn runs with: the one asked for, else the agent's default. An empty or unknown provider gives `null`. */
export function modelFor(provider: string | null | undefined, model: string | null | undefined): string | null {
	return model || AGENT_CATALOG.find((agent) => agent.provider === provider)?.defaultModel || null;
}

export const AgentAccount = z
	.object({
		id: z.string(),
		provider: BuiltinProvider,
		label: z.string(),
		status: z.enum(["pending", "active", "expired"]),
		/** `login`: signed in through the CLI. `api_key`: a key from the provider's console; there is nothing to sign in. */
		auth: z.enum(["login", "api_key"]),
		/** The account used for this provider's turns. One per provider. */
		isActive: z.boolean(),
		/** Workspaces this account is pinned to. Non-empty: it runs only there, and is never the provider's default. */
		workspaces: z.array(z.object({ id: z.string(), name: z.string(), orgName: z.string() })),
		/** The provider account it is signed in as (its email), as the CLI said at sign-in; null until then and for a key. */
		email: z.string().nullable(),
		lastUsedAt: z.string().nullable(),
		createdAt: z.string(),
		/** Its monthly spend cap in cents; null: none. */
		monthlyCapCents: z.number().int().nullable(),
		/** At the cap: its turns wait (`pause`) or the next account takes over (`fallback`). */
		capAction: z.enum(["pause", "fallback"]),
		/** What it cost this calendar month (UTC), in cents. */
		monthSpentCents: z.number().int(),
		/** At or past its cap this month: its runs are refused ("Over cap"). */
		overCap: z.boolean(),
	})
	.meta({ id: "AgentAccount" });
export type AgentAccount = z.infer<typeof AgentAccount>;

/** One account on an org's Agents page: whose it is, what it spent, and the org's projects it is the default in. */
export const AgentRosterEntry = z
	.object({
		id: z.string(),
		provider: BuiltinProvider,
		label: z.string(),
		status: z.enum(["pending", "active", "expired"]),
		owner: z.object({ userId: z.string(), name: z.string() }),
		/** The owner's account for its agent wherever it is not pinned. */
		isDefault: z.boolean(),
		monthlyCapCents: z.number().int().nullable(),
		monthSpentCents: z.number().int(),
		overCap: z.boolean(),
		/** Projects of this org it is pinned to. */
		projects: z.array(z.object({ id: z.string(), name: z.string() })),
	})
	.meta({ id: "AgentRosterEntry" });
export type AgentRosterEntry = z.infer<typeof AgentRosterEntry>;

/** The org's agents: its people's accounts, and the presets each project uses. */
export const AgentRoster = z
	.object({
		accounts: z.array(AgentRosterEntry),
		/** Crew presets (`workspace_agent`) by provider and model, with the projects using each. */
		presets: z.array(z.object({ name: z.string(), provider: z.string(), model: z.string().nullable(), projects: z.array(z.object({ id: z.string(), name: z.string() })) })),
	})
	.meta({ id: "AgentRoster" });
export type AgentRoster = z.infer<typeof AgentRoster>;

export const AgentAccountWorkspaceParam = z.object({ id: z.string(), ws: z.string() });

/** A new name for an agent account: what settings, the model picker and the usage popover call it. */
export const RenameAgentAccountBody = z.object({ label: z.string().trim().min(1).max(60) }).meta({ id: "RenameAgentAccountBody" });

export const CreateAgentAccountBody = z
	.object({
		/** Accounts are for Yard's own agents: a mod's agent takes its key from the mod's secrets. */
		provider: BuiltinProvider,
		label: z.string().trim().max(60).optional(),
		/** An API key instead of a sign-in, from a client older than the vault. Never returned. */
		apiKey: z.string().trim().min(16).max(400).regex(/^\S+$/, "A key has no spaces").optional(),
		/** The API key sealed in the browser for each vault of the caller's orgs (`GET /v1/me/vaults`, decision 22). */
		sealedApiKey: z.array(SealedSecretCopy).min(1).max(50).optional(),
	})
	.meta({ id: "CreateAgentAccountBody" });

/** Where a sign-in stands. `none` when no attempt is in progress. */
export const AgentLoginState = z
	.object({
		accountId: z.string(),
		phase: z.enum(["none", "starting", "awaiting_code", "awaiting_device", "verifying", "authorized", "error", "expired"]),
		/** Open this to authorise. */
		url: z.string().nullable(),
		/** Device flow: type this on the page at `url`. */
		userCode: z.string().nullable(),
		error: z.string().nullable(),
		/** The runner the sign-in runs on. */
		runner: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
		/** The online runners it could run on instead (a `runnerId` for a new start). */
		runners: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
	})
	.meta({ id: "AgentLoginState" });
export type AgentLoginState = z.infer<typeof AgentLoginState>;

export const StartAgentLoginBody = z
	.object({
		/** Run it on this runner, or fail when it is offline. */
		runnerId: z.string().optional(),
		/** The workspace the sign-in was started from: its runner is preferred when online. Ignored without access. */
		workspaceId: z.string().optional(),
	})
	.meta({ id: "StartAgentLoginBody" });
export const AgentLoginCodeBody = z.object({ code: z.string().trim().min(1).max(500) }).meta({ id: "AgentLoginCodeBody" });
/** `POST /v1/agent-accounts/{id}/login/terminal`: the running sign-in's CLI, to open at `/ws/terminals/{terminalId}`. */
export const AgentLoginTerminal = z.object({ terminalId: z.string() }).meta({ id: "AgentLoginTerminal" });
export type AgentLoginTerminal = z.infer<typeof AgentLoginTerminal>;

/**
 * What a sender asks for, all of it optional: `lib/crew.ts` resolves the rest. `agentId` picks a workspace's agent,
 * `ruleId` one of its rules, `accountId` one of the sender's own accounts (anyone else's is a 404).
 */
export const AgentChoice = z.object({ provider: AgentProvider.optional(), model: z.string().max(80).optional(), effort: z.string().max(20).optional(), accountId: z.string().max(60).optional(), agentId: z.string().max(60).optional(), ruleId: z.string().max(60).optional() });
export type AgentChoice = z.infer<typeof AgentChoice>;
