import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { models, serverBase } from "./models.ts";

let server: ReturnType<typeof Bun.serve>;
let url: string;

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		async fetch(req) {
			const path = new URL(req.url).pathname;
			if (path === "/v1/models") return Response.json({ data: [{ id: "qwen3:8b" }, { id: "gemma:2b" }] });
			if (path === "/api/show") {
				const { model } = (await req.json()) as { model: string };
				return Response.json({ capabilities: model === "qwen3:8b" ? ["completion", "tools"] : ["completion"] });
			}
			if (path === "/api/v0/models") return Response.json({ data: [{ id: "qwen3:8b", capabilities: ["tool_use"] }, { id: "gemma:2b" }] });
			return new Response("no", { status: 404 });
		},
	});
	url = `http://127.0.0.1:${server.port}`;
});
afterAll(() => server.stop(true));

describe("the models action's script", () => {
	test("the address as typed: with or without a scheme, a slash or /v1", () => {
		expect(serverBase("localhost:11434/v1/")).toBe("http://localhost:11434");
		expect(serverBase(" https://llm.example.com/ ")).toBe("https://llm.example.com");
	});
	test("Ollama says which models take tools", async () => {
		expect(await models({ url: `${url}/v1`, kind: "Ollama" })).toEqual([
			{ id: "qwen3:8b", label: "qwen3:8b", tools: true },
			{ id: "gemma:2b", label: "gemma:2b", tools: false },
		]);
	});
	test("LM Studio says it through its own list; what it does not say is null", async () => {
		expect((await models({ url, kind: "lmstudio" })).map((m) => m.tools)).toEqual([true, null]);
	});
	test("another server: the models, tools unknown", async () => {
		expect((await models({ url, kind: "vllm" })).map((m) => m.tools)).toEqual([null, null]);
	});
	test("a server that cannot be reached says where", async () => {
		await expect(models({ url: "http://127.0.0.1:1", kind: null })).rejects.toThrow("Could not reach");
	});
});
