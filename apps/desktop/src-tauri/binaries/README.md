The release pipeline puts the compiled `yard` here before `tauri build`, named for each target as Tauri's sidecars
need: `yard-aarch64-apple-darwin`, `yard-x86_64-apple-darwin`, `yard-x86_64-pc-windows-msvc.exe`,
`yard-x86_64-unknown-linux-gnu` (`bun run release build desktop`, scripts/release/desktop.ts). Nothing is committed here.
