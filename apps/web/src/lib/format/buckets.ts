import type { components } from "@yard/shared/client";

export const PROVIDER_LABEL: Record<components["schemas"]["StorageBucket"]["provider"], string> = { r2: "Cloudflare R2", s3: "Amazon S3", gcs: "Google Cloud Storage", s3c: "S3-compatible" };
