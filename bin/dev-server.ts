import { readFileSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { resolveServeDir } from "./build-config";

const markdownContentType = "text/markdown; charset=utf-8; variant=GFM";

function toFilePath(rootDir: string, url: URL): { path: string; redirect?: string } {
  const pathname = decodeURIComponent(url.pathname);
  const normalized = normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  let relativePath = normalized.replace(/^[/\\]+/, "");

  if (!relativePath || relativePath.endsWith("/")) {
    relativePath = `${relativePath}index.html`;
  } else if (!relativePath.includes(".")) {
    return {
      path: join(rootDir, relativePath, "index.html"),
      redirect: `${pathname}/`
    };
  }

  return { path: join(rootDir, relativePath) };
}

export function createDevServer(rootDir: string, port = 3000) {
  const redirects = new Map(readFileSync(join(rootDir, "_redirects"), "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([source, , status]) => !source.includes("*") && /^30[1278]$/.test(status))
    .map(([source, target, status]) => [source, { target, status: Number(status) }]));

  return Bun.serve({
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const rule = redirects.get(url.pathname);
      if (rule) {
        const destination = new URL(rule.target, request.url);
        destination.search = url.search;
        return Response.redirect(destination, rule.status);
      }
      const { path, redirect } = toFilePath(rootDir, url);
      const file = Bun.file(path);

      if (redirect && (await file.exists())) {
        return Response.redirect(new URL(redirect, request.url), 301);
      }

      if (await file.exists()) {
        const headers = path.endsWith(".md") ? { "Content-Type": markdownContentType } : undefined;
        return new Response(file, { headers });
      }

      const notFoundFile = Bun.file(join(rootDir, "404.html"));
      if (await notFoundFile.exists()) {
        return new Response(notFoundFile, { status: 404 });
      }

      return new Response("Not Found", { status: 404 });
    }
  });
}

export function createCatalogServer(rootDir: string, port = 4173) {
  const staticDir = join(rootDir, "static");
  const srcDir = join(rootDir, "src");

  return Bun.serve({
    port,
    async fetch(request) {
      const url = new URL(request.url);
      let path: string | null = null;
      if (url.pathname === "/" || url.pathname === "/catalog" || url.pathname === "/catalog/") {
        path = join(staticDir, "catalog", "index.html");
      } else if (url.pathname === "/favicon.ico") {
        path = join(staticDir, "favicon.ico");
      } else if (url.pathname.startsWith("/src/")) {
        const relativePath = normalize(decodeURIComponent(url.pathname.slice("/src/".length)))
          .replace(/^(\.\.(\/|\\|$))+/, "");
        path = join(srcDir, relativePath);
      }

      if (!path) return new Response("Not Found", { status: 404 });

      const file = Bun.file(path);
      if (!(await file.exists())) return new Response("Not Found", { status: 404 });

      return new Response(file);
    }
  });
}

if (import.meta.main) {
  const cwd = resolve(process.cwd());
  const catalog = process.argv.includes("--catalog");
  const port = Number(process.env.PORT ?? (catalog ? "4173" : "3000"));
  const server = catalog ? createCatalogServer(cwd, port) : createDevServer(resolveServeDir(cwd), port);
  console.log(`Serving ${catalog ? "UI catalog" : resolveServeDir(cwd)} at ${server.url}`);
}
