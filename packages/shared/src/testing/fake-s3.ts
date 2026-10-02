/**
 * In-memory S3 double for tests. Accepts presigned PUT / GET / DELETE and
 * ListObjectsV2 on path-style URLs (`/<bucket>/<key>`). It checks that a
 * request is presigned and not expired, but does not verify the signature
 * itself — that is covered by the presigner's own test vector.
 */
export interface FakeS3 {
	url: string;
	bucket: string;
	objects: Map<string, Uint8Array>;
	/** Keys PUT so far, in order. */
	puts: string[];
	text(key: string): string | undefined;
	stop(): void;
}

export function startFakeS3(bucket = "horus-test"): FakeS3 {
	const objects = new Map<string, Uint8Array>();
	const puts: string[] = [];
	const xml = (body: string, status = 200) => new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, { status, headers: { "content-type": "application/xml" } });

	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			const [, reqBucket, ...rest] = url.pathname.split("/");
			if (reqBucket !== bucket) return xml("<Error><Code>NoSuchBucket</Code></Error>", 404);
			const key = decodeURIComponent(rest.join("/"));

			const signature = url.searchParams.get("X-Amz-Signature");
			const date = url.searchParams.get("X-Amz-Date");
			const expires = Number(url.searchParams.get("X-Amz-Expires") ?? 0);
			if (!signature || !date) return xml("<Error><Code>AccessDenied</Code></Error>", 403);
			const signedAt = Date.parse(date.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
			if (Number.isNaN(signedAt) || Date.now() > signedAt + expires * 1000) return xml("<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>", 403);

			if (req.method === "GET" && key === "" && url.searchParams.get("list-type") === "2") {
				const prefix = url.searchParams.get("prefix") ?? "";
				const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
				return xml(`<ListBucketResult><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key><Size>${objects.get(k)!.length}</Size></Contents>`).join("")}</ListBucketResult>`);
			}
			if (req.method === "PUT") {
				objects.set(key, new Uint8Array(await req.arrayBuffer()));
				puts.push(key);
				return new Response(null, { status: 200, headers: { etag: '"fake"' } });
			}
			if (req.method === "GET" || req.method === "HEAD") {
				const body = objects.get(key);
				if (!body) return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
				return new Response(req.method === "HEAD" ? null : new Blob([body.slice().buffer]), { headers: { "content-length": String(body.length) } });
			}
			if (req.method === "DELETE") {
				objects.delete(key);
				return new Response(null, { status: 204 });
			}
			return xml("<Error><Code>MethodNotAllowed</Code></Error>", 405);
		},
	});

	return {
		url: `http://localhost:${server.port}`,
		bucket,
		objects,
		puts,
		text: (key) => {
			const body = objects.get(key);
			return body ? new TextDecoder().decode(body) : undefined;
		},
		stop: () => server.stop(true),
	};
}
