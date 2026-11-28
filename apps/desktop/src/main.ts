// Before any schema: the window's CSP forbids eval (apps/runner/src/desktop/server.ts).
import "@yard/shared/zod-jitless";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";

mount(App, { target: document.getElementById("app")! });
