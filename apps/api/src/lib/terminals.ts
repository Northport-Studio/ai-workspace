export interface TerminalRecord {
	id: string;
	workspaceId: string;
	container: string | null;
	/** The folder the shell starts in, under the box's working folder (`TerminalCwd`). Left out: the box's own. */
	cwd?: string;
	/** A shell in this hosted app's container (its instance id) rather than in a box. */
	appInstanceId?: string;
	runnerId: string;
	title: string;
	/** Who opened it: the only person who may type in it, and the one its `yard` command and GitHub token act for. */
	userId: string;
	/** Whether other editors of the workspace may watch it (view-only). App shells are their opener's alone. */
	shared: boolean;
	/** What the prompt shows: who opened it and the workspace it is in. */
	user?: string;
	host?: string;
	/**
	 * A sign-in's CLI rather than a shell (`Agents.openLoginTerminal`): its person's alone, for as long as the attempt
	 * runs. `workspaceId` is then the sign-in sandbox's, which no workspace row has.
	 */
	login?: { accountId: string; loginId: string };
	/**
	 * A chat's agent running as its own CLI (`ChatEngine.openTerminal`) rather than a shell: `ptyId` is its id on the
	 * runner (`agent-<chatId>`), which `pty.open` only ever attaches to. The chat ends it, not the terminal panel.
	 */
	agent?: { chatId: string; ptyId: string };
	/** The API key it was opened with (`yard workspace shell`): it ends when that key is revoked or expires. */
	apiKeyId?: string;
	/** Its opener was told, on the first attach, that the shell's GitHub token can only read (`ws/terminal.ts`). */
	told?: boolean;
}

/** The id the runner gives a sign-in's CLI among its terminals. `pty.open` only ever attaches to it. */
export const loginPtyId = (loginId: string) => `login-${loginId}`;

/** Open terminals, by id. The PTY itself lives on the runner; this is who may attach to it. */
export class Terminals {
	private readonly byId = new Map<string, TerminalRecord>();

	add(record: TerminalRecord): void {
		this.byId.set(record.id, record);
	}
	get(id: string): TerminalRecord | undefined {
		return this.byId.get(id);
	}
	remove(id: string): void {
		this.byId.delete(id);
	}
	all(): TerminalRecord[] {
		return [...this.byId.values()];
	}
	forWorkspace(workspaceId: string): TerminalRecord[] {
		return [...this.byId.values()].filter((t) => t.workspaceId === workspaceId);
	}
	/** Terminals someone opened: in one workspace, or anywhere. */
	openedBy(userId: string, workspaceId?: string): TerminalRecord[] {
		return [...this.byId.values()].filter((t) => t.userId === userId && (!workspaceId || t.workspaceId === workspaceId));
	}
}
