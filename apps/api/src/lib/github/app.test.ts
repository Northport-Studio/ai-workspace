import { generateKeyPairSync } from "node:crypto";
import { afterAll, describe, expect, test } from "bun:test";
import { startFakeGithub } from "@yard/shared/testing";
import type { Env } from "../../env.ts";
import { GithubApp, readScope } from "./app.ts";

const gh = startFakeGithub();
gh.addInstallation(7, "northport");
afterAll(() => gh.stop());

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const app = new GithubApp({
	GITHUB_API_URL: gh.url,
	GITHUB_APP_ID: "1",
	GITHUB_APP_SLUG: "yard",
	GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
	GITHUB_APP_CLIENT_ID: "Iv1.x",
	GITHUB_APP_CLIENT_SECRET: "s",
} as Env);

describe("installation tokens", () => {
	test("are asked for with the scope of their use, and cached per scope", async () => {
		await app.installationToken(7, readScope(["northport/atlas"]));
		await app.installationToken(7, readScope(["northport/atlas"]));
		// The history mirror writes the one repository it pushes to.
		await app.installationToken(7, { repositories: ["northport/history"], permissions: { contents: "write", metadata: "read" } });
		expect(gh.tokenRequests).toEqual([
			{ installationId: 7, body: { repositories: ["atlas"], permissions: { contents: "read", metadata: "read" } } },
			{ installationId: 7, body: { repositories: ["history"], permissions: { contents: "write", metadata: "read" } } },
		]);
		app.forgetInstallation(7);
		await app.installationToken(7, readScope(["northport/atlas"]));
		expect(gh.tokenRequests).toHaveLength(3);
	});
});
