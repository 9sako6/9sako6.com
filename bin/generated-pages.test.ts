import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createDevServer } from "./dev-server";
import { formatPostDate, formatPostYear } from "./format-date";

const rootDir = join(import.meta.dir, "..");
const fixtureContentDir = join(rootDir, "bin", "fixtures", "blog-content");
const generatedDistDir = join(tmpdir(), `9sako6-generated-pages-test-${Date.now()}`);

function readGeneratedFile(path: string): string {
  return readFileSync(join(generatedDistDir, path), "utf8");
}

beforeAll(async () => {
  const proc = Bun.spawn(["bun", "run", "generate"], {
    cwd: rootDir,
    env: {
      ...process.env,
      BLOG_CONTENT_DIR: fixtureContentDir,
      BLOG_OUTPUT_DIR: generatedDistDir
    },
    stdout: "inherit",
    stderr: "inherit"
  });

  const code = await proc.exited;
  if (code !== 0) {
    throw new Error(`bun run generate exited with ${code}`);
  }
});

afterAll(() => {
  rmSync(generatedDistDir, { recursive: true, force: true });
});

describe("generated pages", () => {
  test("一覧は年だけを表示し、記事を開くと年月日も読める", () => {
    const index = readGeneratedFile("index.html");
    const dates = [...index.matchAll(/<time class="entry-date" datetime="([^"]+)">([^<]+)<\/time>/g)];
    expect(dates).toHaveLength(2);
    expect(dates.map((match) => match[2])).toEqual(["2024", "2024"]);
    expect(readGeneratedFile("posts/why-not-how/index.html")).toContain(">2024.01.02</time>");
    expect(formatPostYear("2023-12-31T16:00:00Z")).toBe("2024");
    expect(formatPostDate("2023-12-31T16:00:00Z")).toBe("2024.01.01");
  });

  test("プレビューでも記事本文を読め、紹介は短い文とGitHubリンクだけ", () => {
    const index = readGeneratedFile("index.html");
    const previews = [...index.matchAll(/<template id="post-\d+">([\s\S]*?)<\/template>/g)];
    expect(previews).toHaveLength(2);
    for (const [, preview] of previews) {
      expect(preview).toContain("本文です。");
      expect(preview).not.toContain("<time");
    }
    const profile = index.match(/<template id="about-preview">([\s\S]*?)<\/template>/)![1];
    expect(existsSync(join(generatedDistDir, "profile"))).toBe(false);
    expect(profile).toContain("ソフトウェアエンジニア。");
    expect(profile).toContain('href="https://github.com/9sako6">GitHub</a>');
    expect(readGeneratedFile("about/index.html")).toContain("ブログ執筆宣言");
  });

  test("各ページに本文への入口と見出しがある", () => {
    for (const path of ["index.html", "about/index.html", "404.html", "posts/why-not-how/index.html"]) {
      const html = readGeneratedFile(path);
      expect(html).toContain('href="#main-content"');
      expect(html).toMatch(/<main id="main-content"[^>]*tabindex="-1"/);
      expect(html).toContain("<h1");
      expect(html).toContain('class="wordmark" href="/">9356</a>');
    }
    expect(readGeneratedFile("index.html")).toContain('rel="canonical" href="https://9sako6.com/"');
  });

  test("旧一覧だけをトップへ転送し、個別記事とMarkdownはそのまま読める", async () => {
    const server = createDevServer(generatedDistDir, 0);
    try {
      for (const path of ["/posts", "/posts/"]) {
        const response = await fetch(new URL(path + "?from=archive", server.url), { redirect: "manual" });
        expect(response.status).toBe(308);
        expect(new URL(response.headers.get("location")!).pathname).toBe("/");
        expect(new URL(response.headers.get("location")!).search).toBe("?from=archive");
      }
      for (const path of ["/", "/about/", "/posts/why-not-how/"]) {
        const response = await fetch(new URL(path, server.url), { redirect: "manual" });
        expect(response.status).toBe(200);
      }
      const markdown = await fetch(new URL("/posts/why-not-how/index.md", server.url));
      expect(markdown.status).toBe(200);
      expect(markdown.headers.get("content-type")).toBe("text/markdown; charset=utf-8; variant=GFM");
      expect(await markdown.text()).toContain('# なぜ "How"');
      for (const path of ["/profile", "/profile/", "/missing/"]) {
        expect((await fetch(new URL(path, server.url), { redirect: "manual" })).status).toBe(404);
      }
    } finally {
      server.stop(true);
    }
  });

  test("記事一覧はカテゴリで分けず作成日時の降順にする", () => {
    const html = readGeneratedFile("index.html");
    const newerPostPosition = html.indexOf('href="/posts/yukicoder909/"');
    const olderPostPosition = html.indexOf('href="/posts/why-not-how/"');

    expect(newerPostPosition).toBeGreaterThan(-1);
    expect(olderPostPosition).toBeGreaterThan(-1);
    expect(newerPostPosition).toBeLessThan(olderPostPosition);
    expect(html.match(/class="entries"/g)).toHaveLength(1);
    expect(html).not.toContain('class="post-index-section"');
    expect(html).not.toContain(">Random</h2>");
    expect(html).not.toContain(">Competitive Programming</h2>");
  });

  test("固定ページのCSS参照は生成後にバージョン付きURLになる", () => {
    const html = readGeneratedFile("about/index.html");

    expect(html).toMatch(/href="\/src\/styles\/tokens\.css\?v=[a-f0-9]{12}"/);
    expect(html).toMatch(/href="\/src\/styles\/site-shell\.css\?v=[a-f0-9]{12}"/);
    expect(html).not.toContain('href="/src/styles/site-shell.css"');
  });

  test("共通トークンを全ページへ埋め込み、UIカタログは検索対象にしない", async () => {
    const index = readGeneratedFile("index.html");
    expect(index).toContain("--color-bg: #fff;");
    expect(readGeneratedFile("src/styles/tokens.css")).toBe(readFileSync(join(rootDir, "src", "styles", "tokens.css"), "utf8"));

    const catalog = readGeneratedFile("catalog/index.html");
    expect(catalog).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(catalog).toMatch(/href="\/src\/styles\/tokens\.css\?v=[a-f0-9]{12}"/);
    expect(index).not.toContain('href="/catalog/"');

    const server = createDevServer(generatedDistDir, 0);
    try {
      const response = await fetch(new URL("/catalog/", server.url), { redirect: "manual" });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("UI Catalog");
    } finally {
      server.stop(true);
    }
  });

  test("固定ページ用の画像アセットも生成先に含める", () => {
    const asset = readFileSync(join(generatedDistDir, "assets", "ghost-01.png"));
    const readerAsset = readFileSync(join(generatedDistDir, "assets", "reader-ghost.png"));
    const chefAsset = readFileSync(join(generatedDistDir, "assets", "chef-ghost.png"));

    expect(asset.byteLength).toBeGreaterThan(10_000);
    expect(readerAsset.byteLength).toBeGreaterThan(10_000);
    expect(chefAsset.byteLength).toBeGreaterThan(10_000);
  });

  test("公開記事は GFM の Markdown 表現を持つ", () => {
    const markdownPath = join(generatedDistDir, "posts", "why-not-how", "index.md");

    expect(existsSync(markdownPath)).toBe(true);

    const markdown = readFileSync(markdownPath, "utf8");

    expect(markdown).toContain('# なぜ "How" の記事を書きたくないか');
    expect(markdown).toContain("> [!NOTE]\n> 世の中にある \"How\" の記事を批判するつもりは毛頭ありません。");
    expect(markdown).not.toContain("---\n");
    expect(markdown).not.toContain(":::message");
  });

  test("記事 HTML は Markdown 表現を alternate として示す", () => {
    const html = readGeneratedFile("posts/why-not-how/index.html");

    expect(html).toContain('<link rel="alternate" type="text/markdown" href="/posts/why-not-how/index.md" />');
  });

  test("GFM Alert は記事 HTML では既存の message 表示になる", () => {
    const html = readGeneratedFile("posts/why-not-how/index.html");

    expect(html).toContain('<aside class="message">');
    expect(html).toContain("世の中にある &quot;How&quot; の記事を批判するつもりは毛頭ありません。");
    expect(html).not.toContain("[!NOTE]");
  });

  test("Markdown 表現は GFM variant の Content-Type を宣言する", () => {
    const headers = readGeneratedFile("_headers");

    expect(headers).toContain("/posts/*/index.md");
    expect(headers).toContain("Content-Type: text/markdown; charset=utf-8; variant=GFM");
  });

  test("HTMLはキャッシュせず、画像は再検証する", () => {
    const headers = readGeneratedFile("_headers");

    expect(headers).toContain("/\n  Cache-Control: no-store");
    expect(headers).toContain("/index.html\n  Cache-Control: no-store");
    expect(headers).toContain("/404.html\n  Cache-Control: no-store");
    expect(headers).toContain("/posts/*\n  Cache-Control: no-store");
    expect(headers).toContain("/about/*\n  Cache-Control: no-store");
    expect(headers).toContain("/catalog/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow");
    expect(headers).toContain("/assets/*\n  Cache-Control: no-cache");
    expect(headers).toContain("/images/*\n  Cache-Control: no-cache");
  });
});
