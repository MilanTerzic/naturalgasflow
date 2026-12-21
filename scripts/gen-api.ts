// lovable-skill: expo-backend-api@11. A newer skill release replaces this file; extend behavior in app code.
//
// `bun run gen:api` regenerates the phone's typed client; `bun run gen:api --check` exits 1 when it is stale.
import path from "node:path";
import { createServer } from "vite";

import { ContractError, generateFromServer, versionProblems } from "./api-contract";

const check = process.argv.includes("--check");
const root = path.resolve(import.meta.dirname, "..");
process.env["LOVABLE_API_CONTRACT_CLI"] = "1";

const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
});
let exitCode = 0;
try {
  for (const problem of versionProblems(root)) {
    console.error(`${problem}; the publish build refuses it`);
    exitCode = 1;
  }
  const result = await generateFromServer(server, { check });
  if (check && result.changed.length > 0) {
    console.error(`stale: ${result.changed.join(", ")}. Run bun run gen:api.`);
    exitCode = 1;
  } else if (result.changed.length > 0) {
    console.log(`wrote ${result.changed.join(", ")} (${result.operations} operations)`);
  } else {
    console.log(`up to date (${result.operations} operations)`);
  }
} catch (error) {
  console.error(error instanceof ContractError ? error.message : error);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
