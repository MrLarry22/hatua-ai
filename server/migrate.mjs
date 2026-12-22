#!/usr/bin/env node
// HatuaAI Database Migration CLI
// SPDX-License-Identifier: MIT
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "./db.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.SQLITE_PATH || path.join(__dirname, "..", "data", "hatua.sqlite");
const store = createStore({ dbPath, seedDemoUsers: process.env.SEED_DEMO_USERS !== "false" });
console.log("Applied migrations on", dbPath, "->", store.getMigrationVersions());
store.close();
