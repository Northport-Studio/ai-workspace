/**
 * `yard runner config set control <ask|approved|org>`: the control level, changed on this machine. A running runner
 * takes it through its control socket at once; a stopped one reads it from config.json at its next start. There is
 * no other way to change it: the API cannot.
 */
import { ControlLevel } from "@yard/shared/protocol";
import { updatePersistedConfig, loadPersistedConfig } from "../persist.ts";
import { controlRequest } from "./socket.ts";

export const CONTROL_LEVEL_TEXT: Record<ControlLevel, string> = {
	ask: "ask me first: new workspaces, other people's terminals and turns, and agent sign-ins wait for you",
	approved: "workspaces I approved: new workspaces, other people's terminals and agent sign-ins wait for you",
	org: "anything my organization sends: everything the API asks runs, as before local control",
};

export async function setControlLevel(dataDir: string, input: string, request: typeof controlRequest = controlRequest): Promise<{ ok: true; level: ControlLevel; live: boolean } | { ok: false; error: string }> {
	const level = ControlLevel.safeParse(input);
	if (!level.success) return { ok: false, error: `unknown control level "${input}". Levels: ${ControlLevel.options.join(", ")}` };
	const answer = await request(dataDir, { op: "level", level: level.data });
	if (answer?.ok) return { ok: true, level: level.data, live: true };
	if (answer && !answer.ok) return { ok: false, error: answer.error ?? "the computer refused it" };
	// No runner listens here: saved for its next start.
	const saved = loadPersistedConfig(dataDir)?.control;
	updatePersistedConfig(dataDir, { control: { paused: false, approvedWorkspaces: [], blockedWorkspaces: [], ...saved, level: level.data } });
	return { ok: true, level: level.data, live: false };
}
