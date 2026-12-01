import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const catalogPath = path.join(root, "src/lib/mobile-content/catalog.ts");
const mobileRoot = path.join(root, "anyjob-mobile/src");
const catalogSource = fs.readFileSync(catalogPath, "utf8");
const registeredKeys = new Set(
  [...catalogSource.matchAll(/entry\(\s*"([a-z0-9._-]+)"/g)].map((match) => match[1]),
);

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(fullPath);
    return /\.(ts|tsx)$/.test(entry.name) ? [fullPath] : [];
  });
}

const missing = [];
for (const file of sourceFiles(mobileRoot)) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/\bcopy\(\s*"([a-z0-9._-]+)"/g)) {
    if (!registeredKeys.has(match[1])) {
      missing.push(`${path.relative(root, file)}: ${match[1]}`);
    }
  }
}

if (missing.length) {
  console.error("Mobile content keys missing from MOBILE_CONTENT_CATALOG:");
  for (const item of missing) console.error(`- ${item}`);
  process.exit(1);
}

console.log(`Mobile content contract passed (${registeredKeys.size} static catalog keys checked).`);
