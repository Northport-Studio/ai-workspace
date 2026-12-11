// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { downloadUrl, fileRouteOf } from "./download.ts";

const API = "https://api.yard.example";

describe("fileRouteOf", () => {
	test("reads the workspace, path and project of the API's file route", () => {
		expect(fileRouteOf(`${API}/v1/workspaces/ws_abc123/file?path=${encodeURIComponent("uploads/a b.txt")}`, API)).toEqual({ workspaceId: "ws_abc123", path: "uploads/a b.txt", container: null });
		expect(fileRouteOf(`${API}/v1/workspaces/ws_abc123/file?path=src%2Fmain.ts&container=site`, API)).toEqual({ workspaceId: "ws_abc123", path: "src/main.ts", container: "site" });
	});

	test("anything else is not sent to the loopback listener", () => {
		expect(fileRouteOf("https://evil.example/v1/workspaces/ws_abc123/file?path=x", API)).toBeNull();
		expect(fileRouteOf(`${API}/v1/workspaces/ws_abc123/files?path=x`, API)).toBeNull();
		expect(fileRouteOf(`${API}/v1/workspaces/ws_abc123/file`, API)).toBeNull();
		expect(fileRouteOf("blob:https://app.yard.example/1234", API)).toBeNull();
	});

	test("the download address keeps the route and asks for an attachment", () => {
		expect(downloadUrl(`${API}/v1/workspaces/ws_abc123/file?path=x.txt`)).toBe(`${API}/v1/workspaces/ws_abc123/file?path=x.txt&download=1`);
	});
});
