/**
 * Runs the API and the web app together for local development.
 * The runner is started separately (`bun run dev:server`) once it is enrolled.
 */
const procs = [
	Bun.spawn(["bun", "--filter", "@yard/api", "dev"], { stdout: "inherit", stderr: "inherit" }),
	Bun.spawn(["bun", "--filter", "@yard/web", "dev"], { stdout: "inherit", stderr: "inherit" }),
];

const stop = () => {
	for (const p of procs) p.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

await Promise.race(procs.map((p) => p.exited));
stop();
