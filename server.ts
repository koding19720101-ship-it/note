import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import app from "./api/index";

function getRequestBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : (protoHeader || req.protocol || "https").split(",")[0].trim();
  const host = req.get("host");
  return host ? `${proto}://${host}` : "";
}

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  app.get("/robots.txt", (req, res) => {
    const baseUrl = getRequestBaseUrl(req);
    const sitemapUrl = baseUrl ? `${baseUrl}/sitemap.xml` : "/sitemap.xml";
    res.type("text/plain; charset=utf-8").send(
      [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        "Disallow: /*?auth_bridge=",
        "",
        `Sitemap: ${sitemapUrl}`,
        "",
      ].join("\n")
    );
  });

  app.get("/sitemap.xml", (req, res) => {
    const baseUrl = getRequestBaseUrl(req);
    const loc = baseUrl ? `${baseUrl}/` : "/";
    res.type("application/xml; charset=utf-8").send(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "  <url>",
        `    <loc>${loc}</loc>`,
        "    <changefreq>weekly</changefreq>",
        "    <priority>1.0</priority>",
        "  </url>",
        "</urlset>",
        "",
      ].join("\n")
    );
  });

  // Vite middleware for dev or static serving for prod
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
