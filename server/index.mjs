#!/usr/bin/env node
// HatuaAI Server Entrypoint
// SPDX-License-Identifier: MIT
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHatuaServer } from "./app.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const DB_PATH = process.env.SQLITE_PATH || path.join(__dirname, "..", "data", "hatua.sqlite");
const REQUIRE_AUTH = process.env.REQUIRE_AUTH === "true";
const SEED_DEMO_USERS = process.env.SEED_DEMO_USERS !== "false";

const { server } = createHatuaServer({
  dbPath: DB_PATH,
  seedDemoUsers: SEED_DEMO_USERS,
  requireAuth: REQUIRE_AUTH,
});

server.listen(PORT, () => {
  console.log(`HatuaAI full-stack server running on http://localhost:${PORT}`);
  console.log(`  • Screening PWA:      http://localhost:${PORT}/app/index.html`);
  console.log(`  • County Dashboard:   http://localhost:${PORT}/dashboard/index.html`);
  console.log(`  • Health & FHIR API:  http://localhost:${PORT}/api/v1/health | /fhir/metadata`);
  console.log(`  • SQLite database:    ${DB_PATH} (auth required: ${REQUIRE_AUTH})`);
});
