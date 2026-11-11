/**
 * Actions and agents, with the scripted agent (docker/box/fake-agent.ts obeys `@@` lines in its prompt): a described
 * action is built by the agent in the action's own chat, which shows its proposal as a card; an agent step is a turn
 * in that chat; a failed run gets the agent's diagnosis.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let wsId: string;
let runnerId: string;

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	runnerId = runner.runnerId;
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Studio", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

interface Message {
	role: string;
	text: string;
	actionVersion?: { versionId: string; branch: string; files: { path: string; added: number }[]; problems: string[] };
}
interface Run {
	id: string;
	status: string;
	steps: { stepId: string; status: string; summary: string | null }[];
	diagnosis: { text: string } | null;
}

const runOf = (id: string) => alex.json<Run>(`/v1/action-runs/${id}`);

async function applied(title: string, yaml: string): Promise<string> {
	const action = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/actions`, { json: { title, files: [{ path: "action.yaml", content: yaml }] } });
	const { versions } = await alex.json<{ versions: { id: string }[] }>(`/v1/actions/${action.id}/versions`);
	await alex.json(`/v1/action-versions/${versions[0]!.id}/apply`, { method: "POST" });
	return action.id;
}

describe("actions and agents", () => {
	test("a described action is built by the agent in its own chat; its proposal shows as a card", async () => {
		const describe = [
			"Every release I greet the testers.",
			"@@write work/greet/action.yaml",
			"kind: action",
			"title: Greet testers",
			"steps:",
			'  - { id: hi, name: Say hi, kind: script, run: "echo hi testers" }',
			"@@end",
			"@@yard action propose greet-testers work/greet --summary First-version",
			"@@say Wrote it and proposed it.",
		].join("\n");
		// The runner chosen in the describe box (the agent is the workspace's rules' here: the scripted one).
		const made = await alex.json<{ id: string; draft: boolean; chatId: string | null }>(`/v1/workspaces/${wsId}/actions`, { json: { title: "Greet testers", describe, runnerId } });
		expect(made.draft).toBe(true);
		expect(made.chatId).toStartWith("cht_");
		let card: Message | undefined;
		await until(async () => {
			const chat = await alex.json<{ messages: Message[] }>(`/v1/chats/${made.chatId}`);
			card = chat.messages.find((m) => m.actionVersion);
			return !!card;
		}, 60_000, "the agent's proposal card");
		expect(card!.actionVersion).toMatchObject({ branch: "draft/greet-testers", problems: [], files: [{ path: "action.yaml" }] });
		// Nothing is live until a person applies it.
		expect((await alex.json<{ draft: boolean }>(`/v1/actions/${made.id}`)).draft).toBe(true);
		await alex.json(`/v1/action-versions/${card!.actionVersion!.versionId}/apply`, { method: "POST" });
		const run = await alex.json<Run>(`/v1/actions/${made.id}/runs`, { method: "POST", json: { inputs: {} } });
		await until(async () => (await runOf(run.id)).status === "succeeded", 30_000, "the described action to run");
	}, 120_000);

	test("files attached to a description reach the agent as context, like any message's", async () => {
		expect((await alex.request(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=uploads/menu-brunch.txt`, { method: "PUT", json: { content: "Brunch menu\n" } })).status).toBe(200);
		const made = await alex.json<{ id: string; chatId: string }>(`/v1/workspaces/${wsId}/actions`, { json: { title: "Menus", describe: "Turn menu pictures into PDFs.\n@@context", contextPaths: ["uploads/menu-brunch.txt"] } });
		let reply = "";
		await until(async () => {
			const chat = await alex.json<{ messages: Message[] }>(`/v1/chats/${made.chatId}`);
			reply = chat.messages.filter((m) => m.role === "agent").at(-1)?.text ?? "";
			return !!reply;
		}, 60_000, "the agent's reply");
		expect(reply).toContain("menu-brunch.txt");
	}, 120_000);

	test("an agent step is a turn in the action's chat; the step passes with what the agent said", async () => {
		const id = await applied(
			"Check menu",
			`kind: action
title: Check menu
steps:
  - { id: trace, name: Trace, kind: script, run: "echo traced" }
  - id: check
    name: Check the text
    kind: agent
    prompt: "@@say Checked the text: 2 prices fixed"
`,
		);
		const run = await alex.json<Run>(`/v1/actions/${id}/runs`, { method: "POST", json: { inputs: {} } });
		await until(async () => ["succeeded", "failed"].includes((await runOf(run.id)).status), 60_000, "the agent step");
		const done = await runOf(run.id);
		expect(done.status).toBe("succeeded");
		expect(done.steps[1]).toMatchObject({ stepId: "check", status: "passed", summary: "Checked the text: 2 prices fixed" });
	}, 120_000);

	test("a failed run gets the agent's diagnosis", async () => {
		const id = await applied(
			"Upload",
			`kind: action
title: Upload
steps:
  - { id: upload, name: Upload, kind: script, run: "echo 'ERROR! ContentRoot ..\\\\content\\\\windows not found'; echo '@@say The depot file points at the Windows content folder; use files/builds instead.'; exit 8" }
`,
		);
		const run = await alex.json<Run>(`/v1/actions/${id}/runs`, { method: "POST", json: { inputs: {} } });
		await until(async () => !!(await runOf(run.id)).diagnosis, 60_000, "the diagnosis");
		const failed = await runOf(run.id);
		expect(failed.status).toBe("failed");
		expect(failed.diagnosis!.text).toContain("use files/builds instead");
	}, 120_000);
});
