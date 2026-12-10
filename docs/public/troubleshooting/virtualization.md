---
title: "YRD-VIRT-001: Virtualization is turned off"
slug: troubleshooting/virtualization
description: Containers need the processor's virtualization feature, which is turned off.
section: Reference
order: 36
updated: 2026-12-07
covers:
  - packages/shared/src/runner-errors.ts
  - apps/server/src/deps/check.ts
---

**Error `YRD-VIRT-001`.** Containers on Windows and Mac run in a small virtual machine, which needs the processor's virtualization feature. It is turned off on this computer.

## Fix it (Windows)

1. Open **Task Manager → Performance → CPU** and look at *Virtualization*. If it says *Disabled*, it has to be turned on in the computer's firmware (BIOS/UEFI).
2. Restart the computer and open its firmware settings: the key is shown briefly while it starts (often F2, F10, F12 or Delete), or use **Settings → System → Recovery → Advanced startup → UEFI Firmware Settings**.
3. Turn on the setting named *Intel Virtualization Technology (VT-x)*, *Intel VT-d*, *AMD-V* or *SVM Mode*. Save and restart.
4. Open Yard for desktop again: it checks by itself.

A work computer may have this locked by its administrator: ask them, naming *virtualization for Docker Desktop*.

Macs have virtualization on; on a Mac this error usually means Docker Desktop is for the wrong processor: reinstall it.
