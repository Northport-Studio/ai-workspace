import { z } from "zod";

// Zod tries `new Function("")` when a schema is made, to see whether it may compile parsers. A page whose CSP forbids
// eval always gets no, and the browser reports a violation in the console each time. Import this before any schema.
z.config({ jitless: true });
