export interface TerminalRecord {
	id: string;
	workspaceId: string;
	container: string | null;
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
}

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
	forWorkspace(workspaceId: string): TerminalRecord[] {
		return [...this.byId.values()].filter((t) => t.workspaceId === workspaceId);
	}
	/** Terminals someone opened: in one workspace, or anywhere. */
	openedBy(userId: string, workspaceId?: string): TerminalRecord[] {
		return [...this.byId.values()].filter((t) => t.userId === userId && (!workspaceId || t.workspaceId === workspaceId));
	}
}
