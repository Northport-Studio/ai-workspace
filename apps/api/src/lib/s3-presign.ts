/** SigV4 presigning lives in `@yard/shared/s3`, so runners sign with a bucket key the API never sees (decision 22). */
export { copySource, presign, type BucketConfig, type PresignInput } from "@yard/shared/s3";
