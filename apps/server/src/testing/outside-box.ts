/**
 * Preloaded before every runner test (`bunfig.toml`). Run inside a Yard box (an agent turn, a terminal), the tests
 * inherit that box's own `yard` session: a test that starts the real `yard` command with `...process.env` would send
 * its requests to the box's runner (`YARD_CLI_DIR`) instead of the runner the test started, and be refused there with
 * "Yard does not know this box's session". Each test sets what it needs; none of the surrounding box's is kept.
 */
for (const name of ["YARD_CLI_DIR", "YARD_BOX_SESSION", "YARD_TURN", "YARD_BOX", "YARD_RUN_DIR", "YARD_TEST_PROGRESS"]) delete process.env[name];
