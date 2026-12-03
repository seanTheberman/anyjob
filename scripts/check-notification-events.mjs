import fs from "node:fs";
import { execFileSync } from "node:child_process";

const catalogPath = "src/lib/notifications/event-catalog.ts";
const catalogSource = fs.readFileSync(catalogPath, "utf8");
const catalogEvents = [...catalogSource.matchAll(/^  ([a-z0-9_]+): \{ functionName: "([^"]+)"/gm)];
const eventNames = new Set(catalogEvents.map((match) => match[1]));

if (eventNames.size < 60) {
  throw new Error(`Notification catalog unexpectedly contains only ${eventNames.size} events`);
}

for (const [, event, functionName] of catalogEvents) {
  if (["email-verification", "forgot-password"].includes(functionName)) continue;
  if (!fs.existsSync(`supabase/functions/${functionName}/index.ts`)) {
    throw new Error(`${event} references missing Edge Function ${functionName}`);
  }
}

const routeFiles = execFileSync("rg", ["--files", "src/app/api"], { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter((file) => file.endsWith("/route.ts"));
const usedEvents = new Map();

for (const file of routeFiles) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/notifyJobEvent\(\{\s*action:\s*["']([^"']+)/g)) {
    usedEvents.set(match[1], file);
  }
}

const missing = [...usedEvents].filter(([event]) => !eventNames.has(event));
if (missing.length) {
  throw new Error(`Routes use unregistered notification events:\n${missing.map(([event, file]) => `- ${event}: ${file}`).join("\n")}`);
}

console.log(`Verified ${eventNames.size} notification events and ${usedEvents.size} literal route integrations`);
