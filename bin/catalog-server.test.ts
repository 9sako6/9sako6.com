import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { createCatalogServer } from "./dev-server";

const rootDir = join(import.meta.dir, "..");

describe("catalog server", () => {
  test("ローカルのUIカタログはソースと参照CSSを配信する", async () => {
    const server = createCatalogServer(rootDir, 0);
    try {
      for (const path of ["/", "/catalog", "/catalog/"]) {
        const response = await fetch(new URL(path, server.url));
        expect(response.status).toBe(200);
        expect(await response.text()).toContain("UI Catalog");
      }
      const css = await fetch(new URL("/src/styles/tokens.css", server.url));
      expect(css.status).toBe(200);
      expect(await css.text()).toBe(readFileSync(join(rootDir, "src", "styles", "tokens.css"), "utf8"));
      expect((await fetch(new URL("/favicon.ico", server.url))).status).toBe(200);
      expect((await fetch(new URL("/missing", server.url))).status).toBe(404);
    } finally {
      server.stop(true);
    }
  });
});
