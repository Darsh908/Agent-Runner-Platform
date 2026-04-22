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
  let parsed = {};
  if (raw && raw.trim().length > 0) {
    parsed = JSON.parse(raw);
  } else if (process.env.AGENT_INPUT && process.env.AGENT_INPUT.trim().length > 0) {
    parsed = JSON.parse(process.env.AGENT_INPUT);
  } else if (process.env.AGENT_URLS && process.env.AGENT_URLS.trim().length > 0) {
    parsed = { urls: JSON.parse(process.env.AGENT_URLS) };
  }

  const urls = parsed?.urls;
  if (!Array.isArray(urls) || urls.some((u) => typeof u !== "string")) {
    throw new Error(
      'Expected input like { "urls": ["https://..."] } via stdin, AGENT_INPUT, or AGENT_URLS.'
    );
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
