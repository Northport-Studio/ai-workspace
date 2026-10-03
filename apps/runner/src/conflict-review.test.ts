/**
 * Conflicts through the API, with a real runner: two projects take the same
 * workspace note back ("Take into workspace"), a person saves a file the
 * agent rewrote. The API keeps a row for each conflict, tells the workspace
 * and the people involved, shows the versions, and settles it on the runner.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, noteFragmentName } from "@yard/shared/canvas";
import type { AgentAccount, AgentLoginState, Container, FileConflict, FileConflictDetail, Notification } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { HubSocket, type HubEvent } from "@yard/shared/realtime";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let viewer: Person;
let mallory: Person;
let wsId: string;
let runnerId: string;
let home: string;
let noteId: string;
const events: HubEvent[] = [];
let socket: HubSocket;

const rooms = () => stack.api.deps.rooms;
const PLAN = "# Launch plan\n\nGoal: ship the grid.\n\nOwner: Alex\n\nDate: May\n";
const setNote = (docId: string, text: string) => rooms().edit(docId, runnerId, (doc) => applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(noteId)), text, "test"));
const workspaceNote = () => rooms().read(docIds.workspace(wsId), runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(noteId)))) as Promise<string>;

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	viewer = await stack.signUp("val@northport.dev", "Val");
	await viewer.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	mallory = await stack.signUp("mallory@elsewhere.dev");
	await mallory.json("/v1/orgs", { json: { name: "Elsewhere" } });
	const runner = await stack.startRunner(alex, orgId);
	runnerId = runner.runnerId;
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Launch", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	home = (await runner.test.call("workspace.provision", { workspaceId: wsId, orgId })).home;
	await alex.json(`/v1/workspaces/${wsId}/share/members/${viewer.id}`, { method: "PUT", json: { role: "viewer" } });

	// The scripted agent, signed in, drafts the projects.
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");

	noteId = await rooms().edit(docIds.workspace(wsId), runnerId, (doc) => addBlock(doc, { type: "note", x: 40, y: 60, title: "Launch plan", by: "Alex" }).id);
	await setNote(docIds.workspace(wsId), PLAN);

	socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: alex.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	let ready = false;
	socket.subscribe(`ws:${wsId}`, (e) => events.push(e), { onReady: () => (ready = true) });
	await until(() => ready, 5000, "subscribed");
}, 90_000);
afterAll(async () => {
	socket?.stop();
	await stack?.stop();
});

describe("two projects take the same note back into the workspace", () => {
	let copy: Container;
	let dates: Container;
	let conflict: FileConflict;

	test("the first merges with the workspace's own edit; the second, on the same line, is a conflict", async () => {
		const make = (title: string) => alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title, instructions: `${title}.`, blockIds: [noteId] } });
		[copy, dates] = [await make("Grid copy"), await make("Grid dates")];
		for (const project of [copy, dates]) await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 40_000, `${project.title} to be drafted`);

		await setNote(docIds.container(wsId, copy.slug), PLAN.replace("Date: May", "Date: June 3"));
		await setNote(docIds.container(wsId, dates.slug), PLAN.replace("Date: May", "Date: July 1"));
		await setNote(docIds.workspace(wsId), PLAN.replace("Owner: Alex", "Owner: Alex and Sam"));

		const first = await alex.json<{ copied: number; merged: number; conflicts: FileConflict[] }>(`/v1/containers/${copy.id}/sync-back`, { json: { blockIds: [noteId] } });
		expect(first).toEqual({ copied: 1, merged: 1, conflicts: [] });
		await until(async () => (await workspaceNote()) === PLAN.replace("Owner: Alex", "Owner: Alex and Sam").replace("Date: May", "Date: June 3"), 5000, "the merged note");

		const second = await alex.json<{ copied: number; conflicts: FileConflict[] }>(`/v1/containers/${dates.id}/sync-back`, { json: { blockIds: [noteId] } });
		expect(second.copied).toBe(0);
		conflict = second.conflicts[0]!;
		expect(conflict).toMatchObject({ status: "open", kind: "text", source: "sync-back", blockId: noteId, container: null, theirs: { kind: "project", name: "Grid dates", containerId: dates.id, userId: alex.id } });
		// Nothing was lost: the workspace keeps its note, the project's version is kept with the conflict.
		expect(await workspaceNote()).toContain("Date: June 3");
		await until(() => events.some((e) => e.name === "conflict.opened" && (e.payload as FileConflict).id === conflict.id), 5000, "the event");
		const { notifications } = await alex.json<{ notifications: Notification[] }>("/v1/notifications");
		expect(notifications[0]).toMatchObject({ kind: "needs_input", title: "Conflict in Launch plan", body: expect.stringContaining('the note "Launch plan"'), href: `/northport/w/launch/conflicts?id=${conflict.id}` });
	}, 120_000);

	test("everyone in the workspace sees it; only editors settle it; other organizations do not know it exists", async () => {
		expect((await viewer.json<{ conflicts: FileConflict[] }>(`/v1/workspaces/${wsId}/conflicts`)).conflicts.map((c) => c.id)).toEqual([conflict.id]);
		const detail = await viewer.json<FileConflictDetail>(`/v1/workspaces/${wsId}/conflicts/${conflict.id}`);
		expect(detail.text).toMatchObject({ base: expect.stringContaining("Date: May"), ours: expect.stringContaining("Date: June 3"), theirs: expect.stringContaining("Date: July 1") });
		expect((await viewer.request(`/v1/workspaces/${wsId}/conflicts/${conflict.id}/resolve`, { json: { pick: "theirs" } })).status).toBe(403);
		expect((await mallory.request(`/v1/workspaces/${wsId}/conflicts/${conflict.id}`)).status).toBe(404);
	});

	test("settling it per hunk writes the result, records it in the history and closes it", async () => {
		const detail = await alex.json<FileConflictDetail>(`/v1/workspaces/${wsId}/conflicts/${conflict.id}`);
		const merged = detail.text!.ours.replace("Date: June 3", "Date: June 3 (July 1 at the latest)");
		const done = await alex.json<{ conflict: FileConflict; sha: string | null }>(`/v1/workspaces/${wsId}/conflicts/${conflict.id}/resolve`, { json: { content: merged } });
		expect(done.conflict).toMatchObject({ status: "resolved", resolution: "merged", resolvedBy: "Alex Kim" });
		expect(done.sha).toMatch(/^[0-9a-f]{40}$/);
		await until(async () => (await workspaceNote()).includes("June 3 (July 1 at the latest)"), 5000, "the result in the note");
		const history = await alex.json<{ commits: { message: string; author: string }[] }>(`/v1/workspaces/${wsId}/history`);
		expect(history.commits[0]).toMatchObject({ author: "Alex Kim" });
		expect(history.commits[0]!.message).toStartWith("Resolved conflict in");
		expect((await alex.json<{ conflicts: FileConflict[] }>(`/v1/workspaces/${wsId}/conflicts`)).conflicts).toEqual([]);
		await until(() => events.some((e) => e.name === "conflict.resolved" && (e.payload as FileConflict).id === conflict.id), 5000, "the resolved event");
		expect((await alex.request(`/v1/workspaces/${wsId}/conflicts/${conflict.id}/resolve`, { json: { pick: "ours" } })).status).toBe(409);
	});
});

describe("a person saves a file the agent changed", () => {
	test("a clash is kept as a conflict instead of overwriting; keeping both leaves two files", async () => {
		await alex.json(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=uploads/brief.md`, { method: "PUT", json: { content: "one\ntwo\n" } });
		writeFileSync(join(home, "uploads/brief.md"), "one\ntwo (agent)\n");
		const saved = await alex.json<{ merged: boolean; conflict: FileConflict | null }>(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=uploads/brief.md`, { method: "PUT", json: { content: "one\ntwo (Alex)\n", base: "one\ntwo\n" } });
		expect(saved.conflict).toMatchObject({ source: "save", path: "uploads/brief.md", theirs: { kind: "person", name: "Alex Kim", userId: alex.id } });
		const kept = await alex.json<{ keptAs: string }>(`/v1/workspaces/${wsId}/conflicts/${saved.conflict!.id}/resolve`, { json: { pick: "both" } });
		expect(kept.keptAs).toBe("uploads/brief-2.md");
		const read = (path: string) => alex.json<{ content: string }>(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${path}`);
		expect((await read("uploads/brief.md")).content).toBe("one\ntwo (agent)\n");
		expect((await read("uploads/brief-2.md")).content).toBe("one\ntwo (Alex)\n");
	});
});
