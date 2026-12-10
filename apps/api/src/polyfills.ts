/**
 * Loaded before anything else of the API. Passkey sign-in's certificate parsing (@peculiar/x509, through tsyringe)
 * needs the `Reflect` metadata polyfill in place before its own modules run. Bun's bundler runs a CommonJS side-effect
 * import after the ESM modules beside it, so a compiled `yard server instance` imports this file on its own first
 * (apps/server/src/cli/instance.ts).
 */
import "reflect-metadata";
