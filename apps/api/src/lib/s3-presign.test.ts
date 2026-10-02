import { describe, expect, test } from "bun:test";
import { presign, type BucketConfig } from "./s3-presign.ts";

describe("presign", () => {
	test("matches the example in the AWS Signature Version 4 documentation", () => {
		// https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
		const url = presign(
			{
				endpoint: "https://examplebucket.s3.amazonaws.com",
				region: "us-east-1",
				bucket: "examplebucket",
				accessKeyId: "AKIAIOSFODNN7EXAMPLE",
				secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
				virtualHost: true,
			},
			{ method: "GET", key: "test.txt", expiresIn: 86400, now: new Date("2013-05-24T00:00:00Z") },
		);
		expect(url).toBe(
			"https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
		);
	});

	const r2: BucketConfig = { endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto", bucket: "northport-horus", accessKeyId: "key", secretAccessKey: "secret" };

	test("path-style URLs put the bucket first and encode keys safely", () => {
		const url = new URL(presign(r2, { method: "PUT", key: "orgs/org_1/workspaces/ws_1/files/canvas/my note (1).md", expiresIn: 600 }));
		expect(url.host).toBe("acct.r2.cloudflarestorage.com");
		expect(url.pathname).toBe("/northport-horus/orgs/org_1/workspaces/ws_1/files/canvas/my%20note%20%281%29.md");
		expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
		expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
	});

	test("the signature covers the method, the key and the expiry", () => {
		const now = new Date("2026-01-01T00:00:00Z");
		const sig = (input: Parameters<typeof presign>[1]) => new URL(presign(r2, { now, ...input })).searchParams.get("X-Amz-Signature");
		const base = sig({ method: "GET", key: "a.txt", expiresIn: 600 });
		expect(sig({ method: "PUT", key: "a.txt", expiresIn: 600 })).not.toBe(base);
		expect(sig({ method: "GET", key: "b.txt", expiresIn: 600 })).not.toBe(base);
		expect(sig({ method: "GET", key: "a.txt", expiresIn: 601 })).not.toBe(base);
		expect(sig({ method: "GET", key: "a.txt", expiresIn: 600 })).toBe(base);
	});

	test("expiry is capped at seven days", () => {
		expect(new URL(presign(r2, { method: "GET", key: "a", expiresIn: 10 ** 9 })).searchParams.get("X-Amz-Expires")).toBe(String(7 * 24 * 3600));
	});
});
