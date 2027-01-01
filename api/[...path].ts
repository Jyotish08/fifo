export const config = {
  runtime: "nodejs",
};

const isAllowedRoute = (pathname: string, method: string): boolean => {
  if (method === "GET" && pathname === "/health") return true;
  if (method === "GET" && pathname === "/problems") return true;
  if (method === "GET" && /^\/problems\/[^/]+$/.test(pathname)) return true;
  if (method === "POST" && pathname === "/judge") return true;
  return false;
};

export default async function handler(req: any, res: any) {
  const judgeBase = (process.env.INSTABOX_JUDGE_URL || "").replace(/\/+$/, "");
  const fifoSecret = process.env.FIFO_SECRET || "";
  const portToken = process.env.INSTABOX_PORT_TOKEN || "";

  const method = (req.method || "GET").toUpperCase();
  const rawUrl = req.url || "/api/health";
  const urlObj = new URL(rawUrl, "https://localhost");
  const upstreamPath = urlObj.pathname.startsWith("/api/")
    ? urlObj.pathname.slice(4)
    : urlObj.pathname;

  if (!isAllowedRoute(upstreamPath, method)) {
    return res.status(404).json({ error: "Not found" });
  }

  if (!judgeBase) {
    return res.status(500).json({ error: "INSTABOX_JUDGE_URL is not configured" });
  }

  try {
    const headers: Record<string, string> = {};
    if (portToken) {
      headers["Authorization"] = `Bearer ${portToken}`;
    }
    if (upstreamPath !== "/health" && fifoSecret) {
      headers["X-FIFO-Secret"] = fifoSecret;
    }

    let body: string | undefined;
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
      body = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
    }

    const upstreamRes = await fetch(`${judgeBase}${upstreamPath}${urlObj.search}`, {
      method,
      headers,
      body,
    });

    const text = await upstreamRes.text();
    res.status(upstreamRes.status);
    res.setHeader("Content-Type", upstreamRes.headers.get("content-type") || "application/json");
    return res.send(text);
  } catch (err: any) {
    return res.status(502).json({ error: `Upstream error: ${err?.message || String(err)}` });
  }
}
