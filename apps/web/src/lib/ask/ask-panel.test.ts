// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { AgentDmDeps } from "#lib/chat-web/agent-dm.svelte.ts";
import { AskContextRegistry } from "./ask-context.svelte.ts";
import { AskSession, aboutLine, objectChip, plainBody, type AskContext } from "./ask-panel.svelte.ts";

function setup() {
	const data = new Map<string, string>();
	const at: { project: string | null; context: AskContext | null } = { project: "p1", context: { ref: "item:ENG-1", title: "Fix [login]" } };
	const went: string[] = [];
	let chatDeps!: AgentDmDeps;
	const dm = {
		chatId: null as string | null,
		error: null as string | null,
		composer: { value: "", setKey() {} },
		loadHistory: async () => {},
		blank: () => ((dm.chatId = null), (dm.error = null)),
		open: async (id: string) => ((dm.chatId = id), void (dm.error = id === "gone" ? "Not found" : null)),
	};
	const registry = new AskContextRegistry();
	const ask = new AskSession({
		org: () => ({ id: "o1", slug: "acme" }),
		me: () => ({ id: "u1", name: "Ada" }),
		projects: () => [],
		projectId: () => at.project,
		context: () => at.context,
		choice: () => ({ agent: "claude", accountId: "a1", account: "Mine", model: null }),
		goto: (href) => went.push(href),
		notify: () => {},
		storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) },
		registry,
		chat: (deps) => ((chatDeps = deps), dm as never),
	});
	return { ask, dm, at, data, went, registry, chat: chatDeps };
}

describe("ask", () => {
	test("a question names what it is about once, and again when that changes", () => {
		const { chat, dm, registry } = setup();
		dm.chatId = "c1";
		expect(chat.about!()).toBe("Looking at [[item:ENG-1]](Fix login)");
		expect(chat.about!()).toBe("");
		registry.set("files", [{ ref: "file:a.md", label: "a.md" }]);
		expect(chat.about!()).toBe("Looking at [[item:ENG-1]](Fix login), [[file:a.md]](a.md)");
		registry.drop("item:ENG-1");
		expect(chat.about!()).toBe("Looking at [[file:a.md]](a.md)");
		// A new chat has been told nothing yet; the dropped chip counts again after the question it was dropped for.
		dm.chatId = "c2";
		expect(chat.about!()).toBe("Looking at [[item:ENG-1]](Fix login), [[file:a.md]](a.md)");
	});

	test("each project keeps its own chat; one that is gone makes room for a new one", async () => {
		const { ask, chat, dm, at, data, went } = setup();
		await ask.show();
		expect(dm.chatId).toBeNull();
		dm.chatId = "c1";
		chat.changed!();
		expect(data.get("yard.ask.o1.p1")).toBe("c1");
		at.project = "p2";
		await ask.show();
		expect(dm.chatId).toBeNull();
		at.project = "p1";
		await ask.show();
		expect(dm.chatId).toBe("c1");
		ask.openInChat();
		expect(went).toEqual(["/acme/chat/agent/c1"]);
		data.set("yard.ask.o1.p3", "gone");
		at.project = "p3";
		await ask.show();
		expect(dm.chatId).toBeNull();
	});

	test("chips and lines", () => {
		expect(objectChip({ ref: "item:ENG-12", title: "Fix" })).toEqual({ ref: "item:ENG-12", label: "Fix", id: "ENG-12", icon: "circle-dot" });
		expect(objectChip({ title: "A page" })).toBeNull();
		expect(aboutLine([])).toBe("");
		expect(plainBody("See [[item:ENG-1]](Fix login)")).toBe("See Fix login");
	});
});
