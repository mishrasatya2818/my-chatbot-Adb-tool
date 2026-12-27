import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import {
  fetchAndCacheSource,
  getClientSnapshot,
  handleChatRequest,
} from "./lib/oracle.ts";

const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/source", async (_req, res) => {
  const snapshot = await fetchAndCacheSource(false);
  res.json(getClientSnapshot(snapshot));
});

app.post("/api/source/refresh", async (_req, res) => {
  const snapshot = await fetchAndCacheSource(true);
  res.json(getClientSnapshot(snapshot));
});

app.post("/api/chat", async (req, res) => {
  await handleChatRequest(req, res);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });

  // Warm the website cache in the background without blocking startup
  void fetchAndCacheSource(false);
}

void startServer();
