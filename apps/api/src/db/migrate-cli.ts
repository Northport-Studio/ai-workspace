import { loadEnv } from "../env.ts";
import { createDb, resolveDatabaseUrl } from "./client.ts";

const env = loadEnv();
const handle = await createDb(resolveDatabaseUrl(env));
await handle.migrate();
await handle.close();
console.log(`migrations applied (${handle.kind})`);
