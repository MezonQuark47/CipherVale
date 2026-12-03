#!/usr/bin/env node
// Preflight check for the Season 5 Confidential Gaming submission.
// Enforces the hard requirements in docs/REQUIREMENTS.md and CLAUDE.md.
// Usage: node scripts/preflight.mjs          (development: missing submission links are warnings)
//        node scripts/preflight.mjs --final  (before submitting: everything is an error)

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, extname, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FINAL = process.argv.includes("--final");
const DISCLAIMER = "This project is not audited, endorsed or operated by Zama. Use at your own risk.";
const DEADLINE = Date.parse("2026-12-15T11:59:00Z"); // Dec 14 23:59 AOE (UTC-12)
const SKIP_DIRS = new Set(["node_modules", ".git", "artifacts", "cache", "typechain-types", "types", "dist", "build", ".next", "out", "coverage", ".claude", "fhevmTemp", "deployments-local"]);

const errors = [];
const warnings = [];
const ok = [];
const fail = (m) => errors.push(m);
const warn = (m) => (FINAL ? errors : warnings).push(m);
const pass = (m) => ok.push(m);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const rel = (p) => relative(ROOT, p).replaceAll("\\", "/");
const read = (p) => readFileSync(p, "utf8");
const SELF = rel(fileURLToPath(import.meta.url));

// 1. README + disclaimer
const readme = join(ROOT, "README.md");
if (!existsSync(readme)) fail("README.md is missing at the project root.");
else {
  const text = read(readme);
  text.includes(DISCLAIMER) ? pass("README contains the exact disclaimer.") : fail(`README.md must contain the exact disclaimer: "${DISCLAIMER}"`);
  const h1 = (text.match(/^#\s+(.+)$/m) || [])[1] || "";
  if (/zama/i.test(h1)) fail(`README title contains "Zama": "${h1}"`);
  for (const section of ["How to play", "Why FHE", "Architecture", "Contract addresses", "Local setup", "Tests"]) {
    if (!new RegExp(`^#+\\s+.*${section}`, "im").test(text)) warn(`README has no "${section}" section.`);
  }
  if (!/sepolia\.etherscan\.io\/address\/0x[0-9a-fA-F]{40}/.test(text)) warn("README has no Sepolia Etherscan contract link.");
}

// 2. Disclaimer visible in the app (frontend source)
const FRONT_EXT = new Set([".tsx", ".ts", ".jsx", ".js", ".html", ".vue", ".svelte", ".astro", ".json"]);
const frontFiles = files.filter((f) => FRONT_EXT.has(extname(f)) && !/(^|\/)(contracts|test|tests|scripts|deploy|tasks|docs)\//.test(rel(f)));
const appHasDisclaimer = frontFiles.some((f) => read(f).includes(DISCLAIMER));
appHasDisclaimer ? pass("Frontend source contains the disclaimer.") : fail("The frontend must render the exact disclaimer text (footer + landing).");

// 3. Project name must not contain "Zama"
for (const f of files.filter((f) => basename(f) === "package.json")) {
  try {
    const name = JSON.parse(read(f)).name || "";
    if (/zama/i.test(name)) fail(`${rel(f)}: package name "${name}" contains "Zama".`);
  } catch { fail(`${rel(f)} is not valid JSON.`); }
}
for (const f of files.filter((f) => extname(f) === ".html" || /layout\.(t|j)sx?$/.test(f))) {
  const m = read(f).match(/<title>([^<]*)<\/title>|title:\s*["'`]([^"'`]+)["'`]/i);
  const title = m ? m[1] || m[2] : "";
  if (/zama/i.test(title)) fail(`${rel(f)}: page title "${title}" contains "Zama".`);
}
if (/zama/i.test(basename(ROOT))) fail(`Project folder/repo name "${basename(ROOT)}" contains "Zama".`);

// 4. Contracts: FHEVM usage, config, randomness rules
const sol = files.filter((f) => extname(f) === ".sol" && !/\/(mocks?|test)\//i.test(rel(f)));
if (sol.length === 0) fail("No Solidity contracts found.");
else {
  const all = sol.map(read).join("\n");
  /@fhevm\/solidity\/lib\/FHE\.sol/.test(all) ? pass("Contracts import @fhevm/solidity FHE library.") : fail("Contracts do not import @fhevm/solidity/lib/FHE.sol.");
  /ZamaEthereumConfig/.test(all) ? pass("Contracts inherit ZamaEthereumConfig.") : fail("No contract inherits ZamaEthereumConfig.");
  if (/\bTFHE\./.test(all) || /\bSepoliaConfig\b/.test(all)) fail("Legacy fhevm API found (TFHE.* or SepoliaConfig). Use FHE.* and ZamaEthereumConfig.");
  if (/block\.prevrandao|block\.difficulty|blockhash\s*\(/.test(all)) fail("Insecure randomness (prevrandao/difficulty/blockhash) found. Use FHE.rand*.");
  /FHE\.rand(Ebool|Euint\d+)/.test(all) ? pass("Onchain FHE randomness is used.") : warn("No FHE.rand* call found. If the game has chance, randomness must be onchain FHE.");
  if (/FHE\.makePubliclyDecryptable/.test(all) && !/FHE\.checkSignatures/.test(all)) fail("makePubliclyDecryptable is used but FHE.checkSignatures never verifies the result onchain.");
  /FHE\.allowThis/.test(all) && /FHE\.allow\(/.test(all) ? pass("ACL grants (allowThis + allow) present.") : fail("Missing FHE.allowThis / FHE.allow grants on encrypted state.");
  /ERC7984|IERC7984/.test(all) ? pass("ERC-7984 confidential token is used.") : warn("No ERC-7984 usage found. Required where applicable (stakes, pot, rewards).");
}

// 5. Tests
const tests = files.filter((f) => /(^|\/)test\/.+\.(t|j)s$/.test(rel(f)) && rel(f) !== SELF);
tests.length > 0 ? pass(`${tests.length} test file(s) found.`) : fail("No Hardhat tests found (test/*.ts).");

// 6. Sepolia deployment record
const sepoliaDeploy = files.filter((f) => /deployments\/sepolia\/.+\.json$/.test(rel(f)));
sepoliaDeploy.length > 0 ? pass("Sepolia deployment artifacts found.") : warn("No deployments/sepolia/*.json found. Contracts must be deployed on Sepolia.");

// 7. Required docs
for (const doc of ["docs/CONFIDENTIALITY.md", "docs/FAIRNESS.md"]) {
  const p = join(ROOT, doc);
  if (!existsSync(p) || read(p).trim().length < 400) fail(`${doc} is missing or too short.`);
  else pass(`${doc} present.`);
}

// 8. Secrets hygiene
const gi = join(ROOT, ".gitignore");
if (!existsSync(gi) || !/^\.env/m.test(read(gi))) fail(".gitignore must ignore .env files.");
const leaked = files.filter((f) => /(^|\/)\.env(\.local|\.production)?$/.test(rel(f)));
if (leaked.length) warn(`Env files present (make sure they are git-ignored): ${leaked.map(rel).join(", ")}`);
for (const f of files.filter((f) => [".ts", ".js", ".tsx", ".sol", ".json", ".md"].includes(extname(f)))) {
  if (/(PRIVATE_KEY|MNEMONIC)\s*[:=]\s*["'`](0x[0-9a-fA-F]{64}|(\w+\s){11,23}\w+)["'`]/.test(read(f))) fail(`Possible hardcoded secret in ${rel(f)}.`);
}

// 9. Submission sheet
const sub = join(ROOT, "docs/SUBMISSION.md");
if (existsSync(sub)) {
  const empty = read(sub).split("\n").filter((l) => /^\|[^|]+\*[^|]*\|\s*\|$/.test(l.trim()));
  empty.length ? warn(`docs/SUBMISSION.md has ${empty.length} empty required field(s).`) : pass("Submission sheet required fields filled.");
  const name = (read(sub).match(/^\|\s*Project name[^|]*\|\s*([^|]*)\|/m) || [])[1] || "";
  if (/zama/i.test(name)) fail(`Submission project name "${name.trim()}" contains "Zama".`);
}

// Report
const hours = Math.floor((DEADLINE - Date.now()) / 36e5);
console.log(`\nSeason 5 preflight ${FINAL ? "(FINAL)" : ""} — ${hours >= 0 ? `${Math.floor(hours / 24)}d ${hours % 24}h left until deadline` : "DEADLINE PASSED"}\n`);
for (const m of ok) console.log(`  ok    ${m}`);
for (const m of warnings) console.log(`  warn  ${m}`);
for (const m of errors) console.log(`  FAIL  ${m}`);
console.log(`\n${errors.length} error(s), ${warnings.length} warning(s).`);
process.exit(errors.length ? 1 : 0);
