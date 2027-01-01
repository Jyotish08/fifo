import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function fifoProxyPlugin(env: Record<string, string>): Plugin {
  const judgeBase = (env.INSTABOX_JUDGE_URL || "").replace(/\/+$/, "");
  const fifoSecret = env.FIFO_SECRET || "";
  const portToken = env.INSTABOX_PORT_TOKEN || "";

  const isAllowedRoute = (pathname: string, method: string): boolean => {
    if (method === "GET" && pathname === "/health") return true;
    if (method === "GET" && pathname === "/problems") return true;
    if (method === "GET" && /^\/problems\/[^/]+$/.test(pathname)) return true;
    if (method === "POST" && pathname === "/judge") return true;
    return false;
  };

  return {
    name: "fifo-instabox-proxy",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || "";
        if (!rawUrl.startsWith("/api/")) return next();

        const method = (req.method || "GET").toUpperCase();
        const urlObj = new URL(rawUrl, "http://localhost");
        const upstreamPath = urlObj.pathname.slice(4); // strip "/api"

        if (!isAllowedRoute(upstreamPath, method)) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Not found" }));
          return;
        }

        if (!judgeBase) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "INSTABOX_JUDGE_URL is not configured" }));
          return;
        }

        try {
          const headers: Record<string, string> = {};
          if (portToken) {
            headers["Authorization"] = `Bearer ${portToken}`;
          }
          if (upstreamPath !== "/health" && fifoSecret) {
            headers["X-FIFO-Secret"] = fifoSecret;
          }

          let body: Buffer | undefined;
          if (method === "POST") {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            body = Buffer.concat(chunks);
            headers["Content-Type"] = "application/json";
          }

          const upstreamRes = await fetch(`${judgeBase}${upstreamPath}${urlObj.search}`, {
            method,
            headers,
            body,
          });

          const text = await upstreamRes.text();
          console.log(`[fifo-proxy] ${method} ${urlObj.pathname} -> ${upstreamRes.status}`);
          res.statusCode = upstreamRes.status;
          res.setHeader("Content-Type", upstreamRes.headers.get("content-type") || "application/json");
          res.end(text);
        } catch (err) {
          console.error(`[fifo-proxy] ${method} ${urlObj.pathname} -> ERROR:`, (err as Error).message);
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: `Upstream error: ${(err as Error).message}` }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss(), fifoProxyPlugin(env)],
    server: {
      port: 5173,
      host: "0.0.0.0",
    },
  };
});
