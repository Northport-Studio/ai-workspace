import { createHash, createHmac } from "node:crypto";

export interface BucketConfig {
	/** e.g. `https://<account>.r2.cloudflarestorage.com`, `https://s3.eu-west-1.amazonaws.com`, `https://storage.googleapis.com`. */
	endpoint: string;
	/** `auto` for R2 and GCS. */
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
	/** The endpoint host already names the bucket (`https://bucket.s3.amazonaws.com`), so the path is only the key. */
	virtualHost?: boolean;
}

export interface PresignInput {
	method: "GET" | "PUT" | "DELETE" | "HEAD";
	key: string;
	/** Seconds the URL stays valid. Maximum 7 days. */
	expiresIn: number;
	/** Extra query parameters to sign (e.g. `list-type`, `prefix`). */
	query?: Record<string, string>;
	/**
	 * Headers the request must carry, signed with it (e.g. `x-amz-copy-source` for a server-side copy). The holder must
	 * send exactly these values; the request is refused otherwise.
	 */
	headers?: Record<string, string>;
	/** Override "now"; used by tests. */
	now?: Date;
}

/** RFC 3986 encoding as SigV4 requires it. `/` is kept in object keys. */
function encode(value: string, keepSlash = false): string {
	const out = encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
	return keepSlash ? out.replace(/%2F/g, "/") : out;
}

const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const sha256 = (data: string) => createHash("sha256").update(data).digest("hex");

/**
 * A presigned URL (AWS Signature Version 4, query-string form). Works with
 * S3, Cloudflare R2 and Google Cloud Storage's S3-compatible endpoint. The
 * holder can perform exactly this method on exactly this key until it
 * expires; no credentials leave the API.
 */
export function presign(config: BucketConfig, input: PresignInput): string {
	const endpoint = new URL(config.endpoint);
	const now = input.now ?? new Date();
	const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
	const date = amzDate.slice(0, 8);
	const scope = `${date}/${config.region}/s3/aws4_request`;
	const expires = Math.min(Math.max(1, Math.floor(input.expiresIn)), 7 * 24 * 3600);

	const basePath = endpoint.pathname.replace(/\/$/, "");
	const path = `${basePath}${config.virtualHost ? "" : `/${encode(config.bucket)}`}${input.key ? `/${encode(input.key, true)}` : config.virtualHost ? "/" : ""}`;

	const signed: Record<string, string> = { host: endpoint.host };
	for (const [k, v] of Object.entries(input.headers ?? {})) signed[k.toLowerCase()] = v.trim();
	const headerNames = Object.keys(signed).sort();
	const query: Record<string, string> = {
		...input.query,
		"X-Amz-Algorithm": "AWS4-HMAC-SHA256",
		"X-Amz-Credential": `${config.accessKeyId}/${scope}`,
		"X-Amz-Date": amzDate,
		"X-Amz-Expires": String(expires),
		"X-Amz-SignedHeaders": headerNames.join(";"),
	};
	const canonicalQuery = Object.keys(query)
		.sort()
		.map((k) => `${encode(k)}=${encode(query[k]!)}`)
		.join("&");

	const canonicalRequest = [input.method, path, canonicalQuery, `${headerNames.map((h) => `${h}:${signed[h]}`).join("\n")}\n`, headerNames.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
	const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
	const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, date), config.region), "s3"), "aws4_request");
	const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");

	return `${endpoint.protocol}//${endpoint.host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** The `x-amz-copy-source` value that names `key` in `config`'s bucket: a server-side copy's source. */
export function copySource(config: Pick<BucketConfig, "bucket">, key: string): string {
	return `/${encode(config.bucket)}/${encode(key, true)}`;
}
