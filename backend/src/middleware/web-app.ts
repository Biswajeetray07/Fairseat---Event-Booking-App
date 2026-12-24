import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express, { Router } from "express";

const BUILD_FOLDER = fileURLToPath(new URL("../../../frontend/dist", import.meta.url));

/** Missing files and unknown API paths must be a 404, and not the web app's page. */
const NOT_A_PAGE = /^\/(api|assets)(\/|$)/;

/**
 * Serves the built web app from the same address as the API. Browsers only send our sign in
 * cookie along when both are on the same site.
 */
export function serveWebApp(folder = BUILD_FOLDER): Router {
  if (!existsSync(join(folder, "index.html"))) {
    throw new Error('SERVE_WEB_APP needs a built web app. Run "npm run build" in frontend/ first.');
  }

  const router = Router();
  router.use((_req, res, next) => {
    // Stops other sites from showing ours in a frame and tricking people into clicking
    res.set("Content-Security-Policy", "frame-ancestors 'none'");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // These file names change with their content, so browsers can keep them for good
  router.use("/assets", express.static(join(folder, "assets"), { immutable: true, maxAge: "1y" }));
  router.use(express.static(folder, { index: false }));

  // Every other address is a page. The web app reads the address and shows the right one.
  router.use((req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || NOT_A_PAGE.test(req.path)) {
      next();
      return;
    }
    // Always ask again, or browsers would keep using the old version after an update
    res.set("Cache-Control", "no-cache");
    res.sendFile("index.html", { root: folder });
  });
  return router;
}
