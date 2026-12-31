/**
 * Start work on an item (F52, the Pane StartWork pattern): which agent and account (`AGENT_CATALOG` and the agent
 * accounts the person may use), Plan first, and where it runs (the run location: the project's default or a
 * machine), then `POST /v1/items/{id}/start`. The plain half (`startChoices`, `startBody`) is tested; `StartWorkState`
 * is what a page makes and gives the shared `StartWork` button. It replaces the old `StartBox`.
 */
import { AGENT_CATALOG, type AgentAccount, type StartWork, type WorkResult } from "@yard/shared/contract";

/** One row of the agent menu: an agent on an account. */
export interface StartChoice {
	/** The provider (`claude`, `codex`): the AgentMark's key. */
	agent: string;
	/** The account's name, the menu's group. */
	account: string;
	accountId: string;
	/** The agent's default model, for the button's title. */
	model: string | null;
	owner?: string;
	/** Not yet run against the real service. */
	experimental?: boolean;
	/** The account's key has expired: listed ("key expired"), never chosen. */
	expired?: boolean;
}

/** Where the menus' "Connect another account…" and "Project default…" go. */
export function agentSettingsHrefs(org: string, projectKey: string | null | undefined): { connect: string; projectDefault: string | null } {
	return { connect: `/${org}/settings/agents`, projectDefault: projectKey ? `/${org}/${projectKey}/settings/agents` : null };
}

/** The choices as the shared menus (`StartWork`, `ModelPicker`) take them. */
export const menuChoices = (choices: readonly StartChoice[]) => choices.map((c) => ({ agent: c.agent, account: c.account, owner: c.owner, ...(c.expired ? { expired: true } : {}) }));

/** A place work can run: null is the project's default. */
export interface RunPlace {
	id: string | null;
	label: string;
}

export const DEFAULT_PLACE: RunPlace = { id: null, label: "Project default" };

/**
 * The choices of the agent menu: the accounts that can run (active), each with its agent from the catalog, the one
 * in use first; then the expired ones, flagged, so the menu can say "key expired". Pending accounts are left out.
 */
export function startChoices(accounts: readonly AgentAccount[], catalog: typeof AGENT_CATALOG = AGENT_CATALOG): StartChoice[] {
	const out: StartChoice[] = [];
	for (const account of accounts) {
		if (account.status !== "active" && account.status !== "expired") continue;
		const agent = catalog.find((a) => a.provider === account.provider);
		if (!agent) continue;
		out.push({
			agent: account.provider,
			account: account.label,
			accountId: account.id,
			model: agent.defaultModel || agent.models[0]?.id || null,
			owner: account.workspaces.length ? account.workspaces.map((w) => w.name).join(", ") : "Yours",
			...(agent.experimental ? { experimental: true } : {}),
			...(account.status === "expired" ? { expired: true } : {}),
		});
	}
	// The account in use for each provider first, the expired ones last.
	const active = new Set(accounts.filter((a) => a.isActive).map((a) => a.id));
	const rank = (c: StartChoice) => (c.expired ? 2 : active.has(c.accountId) ? 0 : 1);
	return out.sort((a, b) => rank(a) - rank(b));
}

/** What the start sends: the account chosen (none: the project's default), Plan first, where it runs. */
export function startBody(choice: StartChoice | null, planFirst: boolean, place: RunPlace, queue?: StartWork["queue"]): StartWork {
	return {
		agentAccountId: choice?.accountId ?? null,
		planFirst,
		mode: "work",
		runOn: place.id,
		...(queue ? { queue } : {}),
	};
}

/** What the state reads and calls: the API in the app, fakes in tests. */
export interface StartWorkDeps {
	accounts(): Promise<AgentAccount[]>;
	start(itemId: string, body: StartWork): Promise<WorkResult>;
	/** The places work can run besides the project's default. */
	places?: () => Promise<RunPlace[]>;
}

export class StartWorkState {
	choices = $state.raw<StartChoice[]>([]);
	places = $state.raw<RunPlace[]>([DEFAULT_PLACE]);
	choice = $state.raw<StartChoice | null>(null);
	planFirst = $state(true);
	place = $state.raw<RunPlace>(DEFAULT_PLACE);
	loading = $state(false);
	starting = $state(false);
	error = $state<string | null>(null);
	result = $state.raw<WorkResult | null>(null);

	constructor(readonly deps: StartWorkDeps) {}

	async load(): Promise<void> {
		this.loading = true;
		try {
			const [accounts, places] = await Promise.all([this.deps.accounts(), this.deps.places?.() ?? Promise.resolve([])]);
			this.choices = startChoices(accounts);
			this.places = [DEFAULT_PLACE, ...places];
			this.choice ??= this.choices.find((c) => !c.expired) ?? null;
			this.error = null;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.loading = false;
		}
	}

	pick(choice: { agent: string; account: string }): void {
		this.choice = this.choices.find((c) => !c.expired && c.agent === choice.agent && c.account === choice.account) ?? this.choice;
	}

	pickPlace(id: string | null): void {
		this.place = this.places.find((p) => p.id === id) ?? DEFAULT_PLACE;
	}

	/** Starts (or queues) the work; the result says which. */
	async start(itemId: string, queue?: StartWork["queue"]): Promise<WorkResult | null> {
		if (this.starting) return null;
		this.starting = true;
		this.error = null;
		try {
			this.result = await this.deps.start(itemId, startBody(this.choice, this.planFirst, this.place, queue));
			return this.result;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			return null;
		} finally {
			this.starting = false;
		}
	}
}
