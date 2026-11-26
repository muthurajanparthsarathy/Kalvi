// Runs before `npm run dev`: generates the Prisma client only when it is
// missing or out of date with prisma/schema.prisma. Skipping when it is
// current avoids the Windows EPERM error from regenerating while another
// server process holds the query engine DLL open.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const schemaPath = path.resolve("prisma/schema.prisma");

let generatedSchemaPath;
try {
  const clientDir = path.dirname(require.resolve("@prisma/client/package.json"));
  generatedSchemaPath = path.resolve(clientDir, "../../.prisma/client/schema.prisma");
} catch {
  // @prisma/client not installed; let `prisma generate` report it.
}

const upToDate =
  generatedSchemaPath &&
  existsSync(generatedSchemaPath) &&
  readFileSync(generatedSchemaPath, "utf8") === readFileSync(schemaPath, "utf8");

if (!upToDate) {
  console.log("Prisma client missing or outdated, running prisma generate...");
  execSync("npx prisma generate", { stdio: "inherit" });
}
