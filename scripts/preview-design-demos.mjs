import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, relative, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";

// No dependencies, environment file, credentials, or framework runtime required.
const args = process.argv.slice(2);
const value = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i < 0 ? fallback : args[i + 1];
};
const host = value("--host", "127.0.0.1"),
  port = Number(value("--port", "4185"));
if (
  !["127.0.0.1", "0.0.0.0", "localhost"].includes(host) ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535
)
  throw Error("Use --host 127.0.0.1|0.0.0.0 and a port from 1024 to 65535.");
const root = fileURLToPath(new URL("../public/", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpeg": "image/jpeg",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/") {
      res.writeHead(302, { Location: "/design-demos/" });
      res.end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return;
    }
    let path = resolve(root, "." + decodeURIComponent(url.pathname));
    const within = relative(root, path);
    if (
      within.startsWith(".." + sep) ||
      within === ".." ||
      /^[A-Za-z]:/.test(within)
    ) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if ((await stat(path)).isDirectory()) path = resolve(path, "index.html");
    if (!(await stat(path)).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[extname(path)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : await readFile(path));
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});
server.on("error", (err) => {
  console.error(
    err.code === "EADDRINUSE"
      ? `Port ${port} is occupied. Use --port 4186.`
      : err.message,
  );
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Local: http://127.0.0.1:${port}/design-demos/`);
  if (host === "0.0.0.0")
    for (const list of Object.values(networkInterfaces()))
      for (const ip of list || [])
        if (ip.family === "IPv4" && !ip.internal)
          console.log(`Network: http://${ip.address}:${port}/design-demos/`);
  console.log(
    "Keep this terminal open. Ctrl+C stops the preview. No .env or npm install needed.",
  );
});
