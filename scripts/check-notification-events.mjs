import fs from "node:fs";
import ts from "typescript";
import { execFileSync } from "node:child_process";

const catalogSource = fs.readFileSync("src/lib/notifications/event-catalog.ts", "utf8");
const catalogEvents = [...catalogSource.matchAll(/^  ([a-z0-9_]+): \{ functionName: "([^"]+)"/gm)];
const eventNames = new Set(catalogEvents.map(match => match[1]));
for (const [, event, functionName] of catalogEvents) {
  if (!fs.existsSync(`supabase/functions/${functionName}/index.ts`)) throw Error(`${event}: missing Edge function ${functionName}`);
}
const files = execFileSync("rg", ["--files", "src"], { encoding: "utf8" }).trim().split("\n").filter(file => /\.tsx?$/.test(file));
const used = new Set(); let dynamicCalls = 0; let scheduled = 0;
function strings(node) {
  if (!node) return [];
  if (ts.isStringLiteral(node)) return [node.text];
  if (ts.isConditionalExpression(node)) return [...strings(node.whenTrue), ...strings(node.whenFalse)];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return strings(node.expression);
  return [];
}
for (const file of files) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["notifyJobEvent", "scheduleJobEvent"].includes(node.expression.text)) {
      if (node.expression.text === "scheduleJobEvent") {
        scheduled++;
        if (!ts.isAwaitExpression(node.parent) && !ts.isReturnStatement(node.parent)) throw Error(`${file}: notification persistence must be awaited`);
      }
      const object = node.arguments[0];
      const action = object && ts.isObjectLiteralExpression(object) ? object.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(source) === "action") : null;
      const values = action ? strings(action.initializer) : [];
      if (!values.length) dynamicCalls++;
      for (const value of values) { if (!eventNames.has(value)) throw Error(`${file}: unregistered event ${value}`); used.add(value); }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
const rules = JSON.parse(fs.readFileSync("src/lib/notifications/domain-events.json", "utf8"));
const seen = new Set();
for (const rule of rules) {
  if (seen.has(rule.event)) throw Error(`Duplicate domain event ${rule.event}`);
  seen.add(rule.event);
  if (!rule.recipients.length || !rule.operations.length || (rule.operations.includes("UPDATE") && !rule.fields.length)) throw Error(`Incomplete rule ${rule.event}`);
  const pathname = rule.path.split("?")[0].split("#")[0];
  if (!fs.existsSync(`src/app${pathname === "/" ? "" : pathname}/page.tsx`)) throw Error(`${rule.event}: missing destination ${pathname}`);
}
execFileSync(process.execPath, ["scripts/generate-notification-domain-migration.cjs", "--check"]);
console.log(`Verified ${eventNames.size} dispatcher actions, ${used.size} literal integrations across all src, ${scheduled} awaited schedules and ${rules.length} domain rules. ${dynamicCalls} dynamic dispatch call sites are covered separately by behavioral tests; this count is not a live-delivery guarantee.`);
