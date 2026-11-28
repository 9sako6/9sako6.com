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

if (import.meta.main) {
  const rootDir = resolveServeDir(resolve(process.cwd()));
  const server = createDevServer(rootDir, Number(process.env.PORT ?? "3000"));
  console.log(`Serving ${rootDir} at ${server.url}`);
}
