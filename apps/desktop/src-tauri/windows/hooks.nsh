; Installer steps of our own (tauri.conf.json → bundle.windows.nsis.installerHooks).
;
; Tauri's installer closes the app (yard-desktop.exe) before copying, but not what the app started from the install
; folder: `yard.exe desktop` (the window's backend) and `yard.exe server` (a Yard server on this computer). Closed by
; force, the app leaves them running, so copying the new yard.exe fails with "Error opening file for writing", and an
; Ignore keeps the old one. They are stopped here, after the app itself. Only processes run from this install folder's
; yard.exe: the background runner runs its own copy in the data folder and keeps running.

!macro YARD_STOP_BACKEND
  ; `$$_` is PowerShell's `$_` (NSIS would read `$_` as a variable of its own).
  ; The installer is a 32-bit program, so `powershell.exe` here is the 32-bit one, and its Get-Process leaves `Path`
  ; empty for a 64-bit process: matched on it, no yard.exe was ever stopped. Win32_Process gives every process's path
  ; whatever the caller's bitness.
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $$_.Name -eq 'yard.exe' -and $$_.ExecutablePath -eq '$INSTDIR\yard.exe' } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Milliseconds 700"`
  Pop $0
!macroend

; Whatever still holds yard.exe open (a process this user cannot stop, a scanner), the file is moved aside: Windows lets a
; running executable be renamed, not overwritten. The new yard.exe is then written next to it, and the old one is
; deleted now if it can be, else at the next restart.
!macro YARD_SET_ASIDE
  Push $1
  Delete "$INSTDIR\yard.exe.old*"
  StrCpy $1 0
  yard_aside_next:
    IntOp $1 $1 + 1
    IfFileExists "$INSTDIR\yard.exe.old$1" yard_aside_next
  ClearErrors
  IfFileExists "$INSTDIR\yard.exe" 0 yard_aside_done
  Rename "$INSTDIR\yard.exe" "$INSTDIR\yard.exe.old$1"
  IfErrors 0 +3
    DetailPrint "yard.exe is in use and could not be moved aside"
    Goto yard_aside_done
  Delete /REBOOTOK "$INSTDIR\yard.exe.old$1"
  yard_aside_done:
  Pop $1
!macroend

!macro NSIS_HOOK_PREINSTALL
  ; The app first (asks, as Tauri's own step does; that step then finds it closed), then what it left running, then the
  ; file itself in case something still holds it.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro YARD_STOP_BACKEND
  !insertmacro YARD_SET_ASIDE
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro YARD_STOP_BACKEND
!macroend
