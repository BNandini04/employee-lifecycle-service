// This bootstrap intentionally uses only Node.js built-ins. It must be able
// to install the project's dependencies before loading any project package.
const { spawn, spawnSync } = require("node:child_process");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const { join, relative, resolve } = require("node:path");

const projectRoot = resolve(__dirname, "..");

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  const supported = (major === 22 && minor >= 12) || major === 24 || major >= 26;
  if (!supported) {
    console.error(`Use Node.js 22.12 or newer in the 22.x line, 24.x, or 26+; found ${process.versions.node}.`);
    process.exit(1);
  }
}

function loadEnvironmentFile() {
  const envPath = join(projectRoot, ".env");
  if (!existsSync(envPath)) return;

  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;

    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    process.env[match[1]] = value;
  }
}

function configureDefaults() {
  if (process.env.PORT === undefined) process.env.PORT = "8080";
  if (process.env.DATABASE_URL === undefined) process.env.DATABASE_URL = "file:./dev.db";
}

function dependenciesAreInstalled() {
  const packageJson = JSON.parse(readFileSync(join(projectRoot, "package.json"), "utf8"));
  const declaredPackages = [
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ];
  return declaredPackages.every((name) => existsSync(join(projectRoot, "node_modules", name, "package.json")));
}

function npmArguments(args) {
  const npmCli = process.env.npm_execpath;
  if (npmCli) return { command: process.execPath, args: [npmCli, ...args], shell: false };

  // npm start supplies npm_execpath. This fallback also supports running the
  // bootstrap directly in a shell where npm is on PATH.
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  return { command, args, shell: process.platform === "win32" };
}

function runNpm(args) {
  const npm = npmArguments(args);
  const result = spawnSync(npm.command, npm.args, {
    cwd: projectRoot,
    env: process.env,
    shell: npm.shell,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function runNode(args) {
  const env = { ...process.env };
  // The npm lifecycle metadata is only needed to launch npm itself. Keep it
  // out of the standalone Prisma CLI process.
  for (const key of Object.keys(env)) {
    if (key.toLowerCase().startsWith("npm_")) delete env[key];
  }
  // Prisma's schema engine requires its informational log level when it
  // initializes a fresh SQLite file; keep this internal setting scoped to
  // migration execution rather than changing the server's environment.
  env.RUST_LOG = "info";

  const result = spawnSync(process.execPath, args, {
    cwd: projectRoot,
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function configurePrismaSchemaEngine() {
  const enginesPath = join(projectRoot, "node_modules", "@prisma", "engines");
  const schemaEngine = readdirSync(enginesPath).find((name) => name.startsWith("schema-engine-"));
  if (!schemaEngine) throw new Error("Prisma schema engine was not found after dependency installation");

  if (process.env.PRISMA_SCHEMA_ENGINE_BINARY === undefined) {
    process.env.PRISMA_SCHEMA_ENGINE_BINARY = relative(projectRoot, join(enginesPath, schemaEngine));
  }
  if (process.env.RUST_LOG === undefined) process.env.RUST_LOG = "info";
}

function startServer() {
  const server = spawn(process.execPath, [join(projectRoot, "dist", "server.js")], {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
  });

  let stopping = false;
  const forwardSignal = (signal) => {
    if (stopping) return;
    stopping = true;
    server.kill(signal);
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));
  server.on("error", (error) => {
    console.error("Could not start the Express server:", error.message);
    process.exitCode = 1;
  });
  server.on("exit", (code, signal) => {
    process.exitCode = code ?? (signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 1);
  });
}

checkNodeVersion();
loadEnvironmentFile();
configureDefaults();

if (!dependenciesAreInstalled()) {
  console.log("Project dependencies are missing; installing them with npm ci...");
  runNpm(["ci"]);
}

configurePrismaSchemaEngine();
runNpm(["run", "prisma:generate"]);
runNode([join(projectRoot, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"]);
runNpm(["run", "build"]);
startServer();
