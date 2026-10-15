import { describe, expect, test } from "bun:test";
import { parseChatActions, stripChatActions } from "./actions.ts";

describe("chat actions", () => {
	test("feedback and connect offers are read from the fence; anything else is dropped", () => {
		const reply = 'I cannot generate video here.\n\n```json chat-actions\n[{"kind":"feedback","title":"Video generation","summary":"Make short clips from a prompt"},{"kind":"connect","target":"integration","integration":"luma","label":"Connect Luma"},{"kind":"launch-rockets"},{"kind":"connect","target":"nowhere","label":"x"}]\n```';
		expect(parseChatActions(reply)).toEqual([
			{ kind: "feedback", title: "Video generation", summary: "Make short clips from a prompt" },
			{ kind: "connect", target: "integration", integration: "luma", label: "Connect Luma" },
		]);
		expect(stripChatActions(reply)).toBe("I cannot generate video here.");
		expect(parseChatActions("```json chat-actions\nnot json\n```")).toEqual([]);
		expect(parseChatActions("no fence at all")).toEqual([]);
	});

	test("a spec offer keeps what it names; one without instructions is dropped", () => {
		const reply =
			'That needs a project.\n\n```json chat-actions\n[{"kind":"spec","title":"Add the Yard logo","instructions":"Put the logo in assets/","blocks":["b1"],"repos":["ai-workspace"],"files":["uploads/yard-logo.png"]},{"kind":"spec","title":"x"},{"kind":"spec","title":"Bare","instructions":"Just do it"}]\n```';
		expect(parseChatActions(reply)).toEqual([
			{ kind: "spec", title: "Add the Yard logo", instructions: "Put the logo in assets/", blocks: ["b1"], repos: ["ai-workspace"], files: ["uploads/yard-logo.png"], unresolved: [] },
			{ kind: "spec", title: "Bare", instructions: "Just do it", blocks: [], repos: [], files: [], unresolved: [] },
		]);
	});

	test("a configure offer and environment feedback are kept; malformed ones are dropped", () => {
		const reply =
			'The box has no GPU.\n\n```json chat-actions\n[{"kind":"configure","target":"workspace-runner","label":"Turn on the GPU","text":"Use the runner\'s GPU in the Runner settings."},{"kind":"feedback","area":"environment","title":"ffmpeg is missing","summary":"ffmpeg: command not found"},{"kind":"configure","target":"runner-host","label":"x","text":"y"},{"kind":"configure","target":"workspace-resources","label":"More memory"}]\n```';
		expect(parseChatActions(reply)).toEqual([
			{ kind: "configure", target: "workspace-runner", label: "Turn on the GPU", text: "Use the runner's GPU in the Runner settings." },
			{ kind: "feedback", area: "environment", title: "ffmpeg is missing", summary: "ffmpeg: command not found" },
		]);
	});

	test("feedback with an unknown area still renders, without the area", () => {
		const one = (area: string) => '```json chat-actions\n[{"kind":"feedback","area":"' + area + '","title":"T","summary":"S"}]\n```';
		expect(parseChatActions(one("agent"))).toEqual([{ kind: "feedback", title: "T", summary: "S" }]);
		expect(parseChatActions(one("environment"))).toEqual([{ kind: "feedback", area: "environment", title: "T", summary: "S" }]);
	});

	test("app proposals are kept with their spec filled in, beyond the cap of four; invalid ones are dropped", () => {
		const app = (name: string) => ({ kind: "app", repo: "shop", name, spec: { kind: "service", start: "bun run dev", ports: [{ port: 5173 }] } });
		const actions = [
			{ ...app("web"), why: "package.json has vite dev", project: "checkout" },
			{ kind: "app", repo: "shop", name: "Bad Name", spec: { kind: "service" } },
			{ kind: "app", repo: "shop", name: "db", spec: { kind: "nosql" } },
			...Array.from({ length: 14 }, (_, i) => app(`app-${i}`)),
			...Array.from({ length: 5 }, () => ({ kind: "feedback", title: "t", summary: "s" })),
		];
		const parsed = parseChatActions(`Here are your apps.\n\n\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``);
		const apps = parsed.filter((a) => a.kind === "app");
		expect(apps).toHaveLength(12);
		expect(parsed.filter((a) => a.kind === "feedback")).toHaveLength(4);
		const first = apps[0]!;
		if (first.kind !== "app") throw new Error("not an app");
		expect(first).toMatchObject({ repo: "shop", name: "web", why: "package.json has vite dev", project: "checkout" });
		expect(first.spec).toMatchObject({ kind: "service", start: "bun run dev", workdir: null, dependsOn: [], visibility: "team" });
		expect(first.spec.ports[0]).toMatchObject({ name: "web", port: 5173, protocol: "http", public: true });
	});

	test("an investigation's suggested next steps are read with how to go on; one without a title or with another way is dropped", () => {
		const actions = [
			{ kind: "next", title: "Retry failed webhook deliveries", why: "Deliveries are sent once.", suggest: "work" },
			{ kind: "next", title: "Decide what a delivery guarantees", suggest: "spec" },
			{ kind: "next", title: "Show delivery state in the list", why: "People cannot see failures.", suggest: "prototype" },
			{ kind: "next", title: "", suggest: "work" },
			{ kind: "next", title: "Deploy it", suggest: "deploy" },
		];
		expect(parseChatActions(`It is sent once.\n\n\`\`\`json chat-actions\n${JSON.stringify(actions)}\n\`\`\``)).toEqual([
			{ kind: "next", title: "Retry failed webhook deliveries", why: "Deliveries are sent once.", suggest: "work" },
			{ kind: "next", title: "Decide what a delivery guarantees", why: "", suggest: "spec" },
			{ kind: "next", title: "Show delivery state in the list", why: "People cannot see failures.", suggest: "prototype" },
		]);
	});

	test("an app proposal carries its secrets by name; a malformed one is dropped, not the app", () => {
		const spec = { kind: "service", start: "bun run start", ports: [{ port: 3000 }], env: { APP_URL: "{{app.web.url}}" } };
		const secrets = [
			{ name: "SECRET_ENCRYPTION_KEYS", generate: { bytes: 32, encoding: "base64", prefix: "k1:" }, why: "keyId:base64(32 bytes)" },
			{ name: "STRIPE_SECRET_KEY" },
			{ name: "SESSION_SECRET", generate: {} },
			{ name: "STRIPE_SECRET_KEY", generate: { bytes: 32 } },
			{ name: "not a name" },
			{ name: "TOO_SHORT", generate: { bytes: 4 } },
			{ name: "BAD_PREFIX", generate: { prefix: "a b" } },
			"nonsense",
		];
		const [action, plain] = parseChatActions(`x\n\n\`\`\`json chat-actions\n${JSON.stringify([{ kind: "app", repo: "shop", name: "api", spec, secrets }, { kind: "app", repo: "shop", name: "db", spec: { kind: "database", engine: "postgres" }, secrets: "none" }])}\n\`\`\``);
		if (action?.kind !== "app" || plain?.kind !== "app") throw new Error("expected two app actions");
		expect(action.spec.env).toEqual({ APP_URL: "{{app.web.url}}" });
		expect(action.secrets).toEqual([
			{ name: "SECRET_ENCRYPTION_KEYS", generate: { bytes: 32, encoding: "base64", prefix: "k1:" }, why: "keyId:base64(32 bytes)" },
			{ name: "STRIPE_SECRET_KEY" },
			{ name: "SESSION_SECRET", generate: { bytes: 32, encoding: "base64" } },
		]);
		expect(plain.secrets).toEqual([]);
	});
});
