import { describe, expect, test } from "bun:test";
import { AppSpec } from "@yard/shared/protocol";
import { appConfigDiff } from "./app-diff.ts";

const gateway = AppSpec.parse({ kind: "service", start: "bun run --cwd apps/gateway start", ports: [{ name: "gateway", port: 8090 }], databases: [{ app: "redis", env: "REDIS_URL" }], dependsOn: ["redis"] });
const web = AppSpec.parse({ kind: "service", start: "bun run --cwd apps/web dev", ports: [{ port: 5173 }], env: { API_KEY: "{{secret:API_KEY}}" } });

describe("appConfigDiff", () => {
	test("a new app is every field as + lines", () => {
		expect(appConfigDiff(null, gateway)).toEqual({
			kind: "add",
			lines: [
				{ op: "+", key: "kind", text: "service" },
				{ op: "+", key: "start", text: "bun run --cwd apps/gateway start" },
				{ op: "+", key: "port", text: "gateway 8090, team" },
				{ op: "+", key: "uses", text: "redis as REDIS_URL" },
			],
		});
	});

	test("a changed app lists only what differs, - before +", () => {
		const next = AppSpec.parse({ ...web, start: "bun run --cwd apps/web start", ports: [{ port: 5173, forward: [{ path: "/gateway", app: "gateway" }] }], env: { ...web.env, PUBLIC_GATEWAY_URL: "/gateway" } });
		expect(appConfigDiff(web, next)).toEqual({
			kind: "change",
			lines: [
				{ op: "-", key: "start", text: "bun run --cwd apps/web dev" },
				{ op: "+", key: "start", text: "bun run --cwd apps/web start" },
				{ op: "+", key: "forward", text: "/gateway → gateway" },
				{ op: "+", key: "env", text: "PUBLIC_GATEWAY_URL = /gateway" },
			],
		});
	});

	test("the same spec has no lines, and a secret is only ever its reference", () => {
		expect(appConfigDiff(web, web)).toEqual({ kind: "change", lines: [] });
		expect(appConfigDiff(null, web).lines).toContainEqual({ op: "+", key: "env", text: "API_KEY = {{secret:API_KEY}}" });
	});
});
