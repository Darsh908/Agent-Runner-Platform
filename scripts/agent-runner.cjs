function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (data += chunk));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", (err) => reject(err));
  });
}

async function main() {
  const agentFile = process.argv[2];
  if (!agentFile) throw new Error("Missing agent file path argument.");

  const raw = await readStdin();
  // Debug log to see what is actually read from stdin
  console.error("agent-runner.cjs received stdin:", raw);
  const parsed = raw ? JSON.parse(raw) : {};
  const urls = parsed?.urls;
  if (!Array.isArray(urls) || urls.some((u) => typeof u !== "string")) {
    throw new Error('Expected stdin JSON like { "urls": ["https://..."] }.');
  }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require(agentFile);
  const fn =
    typeof mod === "function"
      ? mod
      : typeof mod?.run === "function"
      ? mod.run
      : typeof mod?.default === "function"
      ? mod.default
      : null;

  if (typeof fn !== "function") {
    throw new Error(
      "Agent module must export a function (module.exports = async ({url}) => ...), or export { run }."
    );
  }

  const results = [];
  for (const url of urls) {
    // eslint-disable-next-line no-await-in-loop
    const out = await fn({ url });
    if (out && typeof out === "object" && "url" in out && "data" in out) {
      results.push(out);
    } else {
      results.push({ url, data: out });
    }
  }

  process.stdout.write(JSON.stringify({ results }));
}

main().catch((err) => {
  const msg =
    err && typeof err === "object" && "stack" in err ? err.stack : String(err);
  process.stderr.write(`${msg}\n`);
  process.exit(1);
});
