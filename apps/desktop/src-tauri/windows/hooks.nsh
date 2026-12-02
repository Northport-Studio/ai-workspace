; Installer steps of our own (tauri.conf.json → bundle.windows.nsis.installerHooks).
;
; Tauri's installer closes the app (yard-desktop.exe) before copying, but not what the app started from the install
; folder: `yard.exe desktop` (the window's backend) and `yard.exe server` (a Yard server on this computer). Closed by
; force, the app leaves them running, so copying the new yard.exe fails with "Error opening file for writing", and an
; Ignore keeps the old one. They are stopped here, after the app itself. Only processes run from this install folder's
; yard.exe: the background runner runs its own copy in the data folder and keeps running.

!macro YARD_STOP_BACKEND
  ; `$$_` is PowerShell's `$_` (NSIS would read `$_` as a variable of its own).
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-Process -Name yard -ErrorAction SilentlyContinue | Where-Object { $$_.Path -eq '$INSTDIR\yard.exe' } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 700"`
  Pop $0
!macroend

!macro NSIS_HOOK_PREINSTALL
  ; The app first (asks, as Tauri's own step does; that step then finds it closed), then what it left running.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro YARD_STOP_BACKEND
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro YARD_STOP_BACKEND
!macroend
