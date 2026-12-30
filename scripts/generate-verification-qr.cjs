// Run from the repo root. Uses the existing Expo dependency at development time only.
const { toQR } = require("../anyjob-mobile/node_modules/toqr");
const { writeFileSync } = require("node:fs");
for (const [role, path] of [
  ["buyer", "/dashboard/account#kyc"],
  ["provider", "/pro/profile#kyc"],
]) {
  const url = "https://www.anyjob.ie/login?redirect=" + encodeURIComponent(path);
  const bits = toQR(url);
  const width = Math.sqrt(bits.length);
  const cells = Array.from(bits, (v, i) =>
    v ? `M${(i % width) + 4} ${Math.floor(i / width) + 4}h1v1h-1z` : "",
  ).join("");
  writeFileSync(
    `public/verify-${role}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width + 8} ${width + 8}" shape-rendering="crispEdges"><title>${url}</title><rect width="100%" height="100%" fill="white"/><path d="${cells}"/></svg>\n`,
  );
}
