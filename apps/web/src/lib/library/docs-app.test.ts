// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { RedirectLookups } from "@yard/shared/redirects";
import { docsAppHref } from "./docs-app.ts";

/* W10 gaps step 6: the old workspace doc view's selection opens the doc in the Docs app. */

const lookups = (key: string | null, slug?: string): RedirectLookups => ({
	projectKey: async () => key,
	itemRef: async () => null,
	...(slug ? { docSlug: async () => slug } : {}),
});

describe("docsAppHref", () => {
	test("the old doc address becomes the doc in the project's Docs app", async () => {
		expect(await docsAppHref("acme", "site", "doc_1", lookups("SITE"))).toBe("/acme/SITE/docs/doc_1");
		expect(await docsAppHref("acme", "site", "doc_1", lookups("SITE", "launch-plan"))).toBe("/acme/SITE/docs/launch-plan");
	});

	test("a workspace with no project key has no Docs address", async () => {
		expect(await docsAppHref("acme", "gone", "doc_1", lookups(null))).toBeNull();
	});
});
