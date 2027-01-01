/**
 * Local control on this machine (docs/runner.md → Trust model): the owner's control level, the workspaces they
 * allowed, Pause, the approvals waiting for them, and the activity log. One per runner process (the data directory),
 * shared by every org session in it. It is changed only from this machine: the control socket (`socket.ts`, the
 * desktop app) and `yard runner config set control`. No RPC method reaches it.
 */
import { randomBytes } from "node:crypto";
import type { RemoteRunChoice, RemoteRunPreview } from "@yard/shared";
import type { ActivityOutcome, AskKind, ControlDetails, PendingApproval } from "@yard/shared/desktop";
import { APPROVAL_TIMEOUT_MS, CONTROL_ERRORS, type ControlLevel, type RequestedBy, type RunnerControlState } from "@yard/shared/protocol";
import { log } from "../log.ts";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { RpcError } from "../rpc.ts";
import { ActivityLog } from "./activity.ts";
import { callRequester, callWorkspace, type ControlState, decide } from "./policy.ts";

interface Waiting {
	approval: PendingApproval;
	key: string;
	promise: Promise<void>;
	resolve: () => void;
	reject: (err: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

export interface LocalControlOptions {
	/** How long a call waits for the owner (5 minutes; shorter in tests). */
	approvalTimeoutMs?: number;
	/** Told when the level, Pause or the workspaces waiting for approval change, so every org session reports it (`runner.control`). */
	onChange?: (state: RunnerControlState) => void;
	/** Told when an approval starts waiting: the desktop app shows a notification. */
	onApproval?: (approval: PendingApproval) => void;
	/** The workspaces already on this machine, approved when the level first leaves `org`. */
	knownWorkspaces?: () => string[];
	activity?: ActivityLog;
}

/** What a runner set up by the CLI starts with: today's behaviour. The desktop app sets `approved`. */
export const DEFAULT_LEVEL: ControlLevel = "org";

export class LocalControl {
	private level: ControlLevel;
	private paused: boolean;
	private approved: Set<string>;
	private blocked: Set<string>;
	private owner: RequestedBy | null;
	/** Approvals the owner gave for as long as this process runs (a terminal, an `ask`-level turn). */
	private readonly remembered = new Set<string>();
	private readonly waiting = new Map<string, Waiting>();
	/** Remote runs waiting for a permission answer (`remote.ask`): shown like approvals, answered with a choice. */
	private readonly remoteAsks = new Map<string, { approval: PendingApproval; answer: (choice: RemoteRunChoice) => void; timer: ReturnType<typeof setTimeout> }>();
	readonly activity: ActivityLog;
	onChange: LocalControlOptions["onChange"];
	onApproval: LocalControlOptions["onApproval"];
	knownWorkspaces: LocalControlOptions["knownWorkspaces"];

	constructor(
		private readonly dataDir: string,
		private readonly o: LocalControlOptions = {},
	) {
		const saved = loadPersistedConfig(dataDir)?.control;
		this.level = saved?.level ?? DEFAULT_LEVEL;
		this.paused = saved?.paused ?? false;
		this.approved = new Set(saved?.approvedWorkspaces ?? []);
		this.blocked = new Set(saved?.blockedWorkspaces ?? []);
		this.owner = saved?.owner ?? null;
		this.activity = o.activity ?? new ActivityLog(dataDir);
		this.onChange = o.onChange;
		this.onApproval = o.onApproval;
		this.knownWorkspaces = o.knownWorkspaces;
	}

	state(): RunnerControlState {
		return { level: this.level, paused: this.paused, waiting: this.waitingWorkspaces() };
	}

	/** The workspaces whose setup waits for the owner to approve them here. */
	private waitingWorkspaces(): string[] {
		const ids = new Set<string>();
		for (const w of this.waiting.values()) if (w.approval.kind === "workspace" && w.approval.workspaceId) ids.add(w.approval.workspaceId);
		return [...ids];
	}

	/** Everything the desktop app shows under Privacy & control. */
	details(): ControlDetails {
		return { level: this.level, paused: this.paused, owner: this.owner, approvedWorkspaces: [...this.approved], blockedWorkspaces: [...this.blocked], pending: this.pending() };
	}

	pending(): PendingApproval[] {
		return [...[...this.waiting.values()].map((w) => w.approval), ...[...this.remoteAsks.values()].map((w) => w.approval)];
	}

	/**
	 * A remote run asks to run here (`remote.ask`): the desktop app shows its preview until the owner answers, someone
	 * answers elsewhere (`settleRemote`) or it expires. Nothing waits on it: the answer goes to the API (`answer`), and
	 * `remote.run` follows from there only if it was a yes. The same run asked again keeps its one prompt.
	 */
	askRemote(preview: RemoteRunPreview, answer: (choice: RemoteRunChoice) => void): PendingApproval {
		const same = [...this.remoteAsks.values()].find((w) => w.approval.remoteRun?.runId === preview.runId);
		if (same) return same.approval;
		const approval: PendingApproval = {
			id: `apr_${randomBytes(8).toString("hex")}`,
			kind: "remote-run",
			// A live agent session (`yard agent call --computer`) asks the same way; its method says which it is.
			method: preview.session ? "agent.session" : "remote.run",
			workspaceId: preview.workspace.id,
			requestedBy: preview.requestedBy?.id ? { userId: preview.requestedBy.id, name: preview.requestedBy.name } : null,
			at: new Date().toISOString(),
			expiresAt: preview.expiresAt,
			remoteRun: preview,
		};
		const ms = Math.max(1000, Date.parse(preview.expiresAt) - Date.now());
		const timer = setTimeout(() => this.remoteAsks.delete(approval.id), ms);
		this.remoteAsks.set(approval.id, { approval, answer, timer });
		log.info("control_remote_run_asked", { id: approval.id, runId: preview.runId, workspaceId: preview.workspace.id });
		this.onApproval?.(approval);
		return approval;
	}

	/** The run was answered elsewhere or cancelled: its prompt goes away. */
	settleRemote(runId: string): boolean {
		for (const [id, w] of this.remoteAsks) {
			if (w.approval.remoteRun?.runId !== runId) continue;
			clearTimeout(w.timer);
			this.remoteAsks.delete(id);
			return true;
		}
		return false;
	}

	/** The owner's answer to a remote run's prompt, from this machine. */
	answerRemote(id: string, choice: RemoteRunChoice): boolean {
		const w = this.remoteAsks.get(id);
		if (!w) return false;
		clearTimeout(w.timer);
		this.remoteAsks.delete(id);
		log.info("control_remote_run_answered", { id, runId: w.approval.remoteRun?.runId, choice });
		this.activity.append({ at: new Date().toISOString(), method: w.approval.method, workspaceId: w.approval.workspaceId, requestedBy: w.approval.requestedBy, outcome: choice === "deny" ? "denied" : "approved" });
		w.answer(choice);
		return true;
	}

	private snapshot(): ControlState {
		return { level: this.level, paused: this.paused, approved: this.approved, blocked: this.blocked, owner: this.owner, remembered: this.remembered };
	}

	private save(): void {
		updatePersistedConfig(this.dataDir, {
			control: { level: this.level, paused: this.paused, approvedWorkspaces: [...this.approved], blockedWorkspaces: [...this.blocked], ...(this.owner ? { owner: this.owner } : {}) },
		});
	}

	private changed(): void {
		this.save();
		this.onChange?.(this.state());
	}

	setLevel(level: ControlLevel): void {
		if (level === this.level) return;
		// Leaving `org` must not lock the owner out of what already runs here.
		if (this.level === "org") for (const id of this.knownWorkspaces?.() ?? []) if (id !== "ws_agentlogin" && !this.blocked.has(id)) this.approved.add(id);
		this.level = level;
		log.info("control_level", { control: level });
		this.changed();
	}

	setPaused(paused: boolean): void {
		if (paused === this.paused) return;
		this.paused = paused;
		log.info(paused ? "control_paused" : "control_resumed", {});
		this.changed();
	}

	setOwner(owner: RequestedBy | null): void {
		this.owner = owner;
		this.save();
	}

	allow(workspaceId: string): void {
		this.blocked.delete(workspaceId);
		this.approved.add(workspaceId);
		this.save();
	}

	/** Takes a workspace off this machine's allowlist: every call for it is refused from now on (not at `org`). */
	block(workspaceId: string): void {
		this.approved.delete(workspaceId);
		this.blocked.add(workspaceId);
		this.save();
	}

	/**
	 * The RPC guard: returns when the call may run (`approved` when the owner had to say yes), throws an RpcError with a
	 * code from CONTROL_ERRORS when it may not.
	 */
	async check(name: string, params: unknown): Promise<"approved" | undefined> {
		const decision = decide(name, params, this.snapshot());
		if ("ask" in decision) {
			await this.ask(name, params, decision.ask, decision.key);
			return "approved";
		}
		if (!decision.allow) throw new RpcError(decision.code, decision.message);
		return undefined;
	}

	private ask(method: string, params: unknown, kind: AskKind, key: string): Promise<void> {
		// The same question twice (a retried provision, a reconnecting terminal) waits on the one answer.
		const same = [...this.waiting.values()].find((w) => w.key === key);
		if (same) return same.promise;
		const now = Date.now();
		const timeoutMs = this.o.approvalTimeoutMs ?? APPROVAL_TIMEOUT_MS;
		const approval: PendingApproval = {
			id: `apr_${randomBytes(8).toString("hex")}`,
			kind,
			method,
			workspaceId: callWorkspace(params),
			requestedBy: callRequester(params),
			at: new Date(now).toISOString(),
			expiresAt: new Date(now + timeoutMs).toISOString(),
		};
		let resolve!: () => void;
		let reject!: (err: Error) => void;
		const promise = new Promise<void>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		// Not unref'd: Bun on Windows never fires an unref'd timer when nothing else keeps the loop alive (the CI test
		// that awaits a timed-out approval hung there). close() settles every waiting approval, so shutdown is not held.
		const timer = setTimeout(() => this.finish(approval.id, false, "timeout"), timeoutMs);
		this.waiting.set(approval.id, { approval, key, promise, resolve, reject, timer });
		log.info("control_approval_waiting", { id: approval.id, kind, method, workspaceId: approval.workspaceId });
		this.onApproval?.(approval);
		if (kind === "workspace") this.onChange?.(this.state());
		return promise;
	}

	/**
	 * The owner's answer from this machine. A yes to a workspace puts it on the allowlist; a yes to a terminal or a turn
	 * holds for that person in that workspace until the runner restarts (`remember`, on by default); a sign-in is asked each time.
	 */
	answer(id: string, approve: boolean, remember = true): boolean {
		return this.finish(id, approve, approve ? "approved" : "denied", remember);
	}

	private finish(id: string, approve: boolean, why: "approved" | "denied" | "timeout", remember = true): boolean {
		const w = this.waiting.get(id);
		if (!w) return false;
		clearTimeout(w.timer);
		this.waiting.delete(id);
		log.info("control_approval_answered", { id, outcome: why });
		if (w.approval.kind === "workspace") this.onChange?.(this.state());
		if (approve) {
			if (w.approval.kind === "workspace" && w.approval.workspaceId) this.allow(w.approval.workspaceId);
			else if (remember && w.approval.kind !== "agent-login") this.remembered.add(w.key);
			w.resolve();
		} else {
			const text = why === "timeout" ? "The owner of this computer did not answer in time." : "The owner of this computer said no.";
			w.reject(new RpcError(CONTROL_ERRORS.needsApproval, text));
		}
		return true;
	}

	/** Every handled call, as the activity log keeps it: never its params. */
	record(name: string, params: unknown, outcome: ActivityOutcome): void {
		this.activity.append({ at: new Date().toISOString(), method: name, workspaceId: callWorkspace(params), requestedBy: callRequester(params), outcome });
	}

	/** The outcome to log for an error a call ended with. */
	static outcomeOf(err: unknown): ActivityOutcome {
		const code = err instanceof RpcError ? err.code : null;
		if (code === CONTROL_ERRORS.needsApproval) return "denied";
		if (code === CONTROL_ERRORS.paused || code === CONTROL_ERRORS.blocked) return "refused";
		return "error";
	}

	close(): void {
		for (const id of [...this.waiting.keys()]) this.finish(id, false, "denied");
		for (const w of this.remoteAsks.values()) clearTimeout(w.timer);
		this.remoteAsks.clear();
		this.activity.close();
	}
}
