export interface TerminalRecord {
	id: string;
	workspaceId: string;
	container: string | null;
	/** A shell in this hosted app's container (its instance id) rather than in a box. */
	appInstanceId?: string;
	runnerId: string;
	title: string;
	/** Who opened it: the `yard` command in this shell acts for them (everyone attached shares the shell). */
	userId: string;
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
}
