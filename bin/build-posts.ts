import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import { resolveContentDir, resolveOutputDir } from "./build-config";
import { collectLocalImagePaths, extractSummary, parsePostFile, shouldIncludePost } from "./blog-content";
import { formatPostDate, formatPostYear } from "./format-date";

const footnoteState = {
  defs: new Map<string, string>(),
  refs: [] as string[],
  depth: 0
};

const mathBlockState = {
  blocks: [] as string[]
};

const siteUrl = "https://9sako6.com";

function protectMathBlocks(markdown: string): string {
  const replaceBlock = (source: string, pattern: RegExp) =>
    source.replace(pattern, (_match: string, leading: string, content: string) => {
      const index = mathBlockState.blocks.push(content.trim()) - 1;
      return `${leading}<div data-katex-block="${index}"></div>\n`;
    });

  return replaceBlock(
    replaceBlock(markdown, /(^|\n)\$\$([\s\S]*?)\$\$(?=\n|$)/g),
    /(^|\n)\\\[([\s\S]*?)\\\](?=\n|$)/g
  );
}

function restoreMathBlocks(html: string): string {
  return html.replace(/<div data-katex-block="(\d+)"><\/div>/g, (_match, index: string) => {
    const source = mathBlockState.blocks[Number(index)] ?? "";
    return `<div data-katex-display="${escapeHtml(encodeURIComponent(source))}"></div>`;
  });
}

marked.use({
  renderer: {
    heading(token) {
      const level = Math.min(token.depth + 1, 6);
      return `<h${level}>${this.parser.parseInline(token.tokens)}</h${level}>\n`;
    },
    blockquote(token) {
      const alertMatch = token.text.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)]\n([\s\S]+)$/);
      if (alertMatch) {
        const [, , body] = alertMatch;
        return `<aside class="message">${this.parser.parse(marked.lexer(body))}</aside>`;
      }

      return `<blockquote>\n${this.parser.parse(token.tokens)}</blockquote>\n`;
    },
    image(token) {
      const href = token.href?.split("?")[0] ?? "";
      const dimensions = currentImageDimensions[href];
      const title = token.title ? ` title="${escapeHtml(token.title)}"` : "";
      const width = dimensions ? ` width="${dimensions.width}"` : "";
      const height = dimensions ? ` height="${dimensions.height}"` : "";

      return `<img src="${escapeHtml(token.href ?? "")}" alt="${escapeHtml(token.text)}"${title}${width}${height} />`;
    }
  },
  hooks: {
    preprocess(markdown: string) {
      footnoteState.depth++;
      if (footnoteState.depth !== 1) {
        return markdown;
      }

      footnoteState.defs.clear();
      footnoteState.refs.length = 0;
      mathBlockState.blocks.length = 0;

      const withoutFootnotes = markdown.replace(
        /^\[\^([^\]\n]+)\]:[ \t]*([^\n]*(?:\n[ \t]+[^\n]*)*)/gm,
        (_match, label: string, content: string) => {
          footnoteState.defs.set(label, content.replace(/\n[ \t]+/g, "\n").trim());
          return "";
        }
      );

      return protectMathBlocks(withoutFootnotes);
    },
    postprocess(html: string) {
      footnoteState.depth--;
      if (footnoteState.depth !== 0) {
        return html;
      }

      const htmlWithMath = restoreMathBlocks(html);

      if (footnoteState.refs.length === 0) {
        return htmlWithMath;
      }

      const items = footnoteState.refs
        .map((label) => {
          const content = footnoteState.defs.get(label) ?? "";
          const rendered = marked.parseInline(content);
          return `<li id="footnote-${label}">${rendered} <a href="#footnote-ref-${label}" data-footnote-backref aria-label="Back to reference ${label}">↩</a></li>`;
        })
        .join("\n");

      return `${htmlWithMath}\n<section class="footnotes" aria-labelledby="footnote-label">\n<h2 id="footnote-label" class="sr-only">Footnotes</h2>\n<ol>\n${items}\n</ol>\n</section>\n`;
    }
  },
  extensions: [
    {
      name: "footnoteRef",
      level: "inline",
      start(src: string) {
        return src.match(/\[\^/)?.index;
      },
      tokenizer(src: string) {
        const match = /^\[\^([^\]\n]+)\]/.exec(src);
        if (match) {
          const label = match[1];
          if (!footnoteState.refs.includes(label)) {
            footnoteState.refs.push(label);
          }
          return {
            type: "footnoteRef",
            raw: match[0],
            label
          };
        }
      },
      renderer(token) {
        const label = (token as { label: string }).label;
        return `<sup><a id="footnote-ref-${label}" href="#footnote-${label}" data-footnote-ref aria-describedby="footnote-label">[${label}]</a></sup>`;
      }
    },
    {
      name: "message",
      level: "block",
      start(src: string) {
        return src.match(/^:::message/m)?.index;
      },
      tokenizer(src: string) {
        const match = src.match(/^:::message\n([\s\S]*?)\n:::/);
        if (match) {
          const token = {
            type: "message",
            raw: match[0],
            text: match[1].trim(),
            tokens: [] as marked.Token[]
          };
          this.lexer.blockTokens(token.text, token.tokens);
          return token;
        }
      },
      renderer(token) {
        return `<aside class="message">${this.parser.parse(token.tokens!)}</aside>`;
      }
    }
  ]
});

type PublishedPost = ReturnType<typeof parsePostFile> & {
  summary: string;
  localImages: string[];
  imageDimensions: Record<string, ImageDimensions>;
};

type ImageDimensions = {
  width: number;
  height: number;
};

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const contentDir = resolveContentDir(rootDir);
const staticDir = join(rootDir, "static");
const sourcePostsDir = join(contentDir, "posts");
const sourceImagesDir = join(contentDir, "public", "images");
const outputDir = resolveOutputDir(rootDir);
const outputPostsDir = join(outputDir, "posts");
const outputImagesDir = join(outputDir, "images");
const redirectsPath = join(outputDir, "_redirects");
const headersPath = join(outputDir, "_headers");
const markdownContentType = "text/markdown; charset=utf-8; variant=GFM";
const staticEntries = ["404.html", "about", "assets", "catalog", "favicon.ico"] as const;
const inlineTokensCss = readFileSync(join(rootDir, "src", "styles", "tokens.css"), "utf8");
const inlineSiteShellCss = readFileSync(join(rootDir, "src", "styles", "site-shell.css"), "utf8");
const inlineBlogCss = readFileSync(join(rootDir, "src", "styles", "blog.css"), "utf8");
const previewScript = readFileSync(join(rootDir, "src", "behaviors", "preview.js"), "utf8");
const mathScript = readFileSync(join(rootDir, "src", "behaviors", "render-math.js"), "utf8");
const assetVersion = createHash("sha256")
  .update(inlineTokensCss)
  .update("\n")
  .update(inlineSiteShellCss)
  .update("\n")
  .update(inlineBlogCss)
  .update(previewScript)
  .update(mathScript)
  .digest("hex")
  .slice(0, 12);
let currentImageDimensions: Record<string, ImageDimensions> = {};
const includeDrafts = process.env.BLOG_INCLUDE_DRAFTS === "true";
const allowMissingImages = process.env.BLOG_ALLOW_MISSING_IMAGES === "true";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function containsMath(markdown: string): boolean {
  return /(^|\n)\$\$[\s\S]*?\$\$(?=\n|$)|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$(?!\s)[^$\n]+?(?<!\s)\$/m.test(markdown);
}

function readPngDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 24 || buffer.toString("ascii", 1, 4) !== "PNG") {
    return null;
  }

  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20)
  };
}

function readJpegDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }

    const marker = buffer[offset + 1];
    offset += 2;

    if (marker === 0xd8 || marker === 0xd9) {
      continue;
    }

    const size = buffer.readUInt16BE(offset);
    if (size < 2 || offset + size > buffer.length) {
      break;
    }

    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      return {
        width: buffer.readUInt16BE(offset + 5),
        height: buffer.readUInt16BE(offset + 3)
      };
    }

    offset += size;
  }

  return null;
}

function readWebpDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 30 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WEBP") {
    return null;
  }

  const chunkType = buffer.toString("ascii", 12, 16);
  if (chunkType === "VP8 ") {
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff
    };
  }

  if (chunkType === "VP8L") {
    const b0 = buffer[21];
    const b1 = buffer[22];
    const b2 = buffer[23];
    const b3 = buffer[24];
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
    };
  }

  if (chunkType === "VP8X") {
    return {
      width: 1 + buffer[24] + (buffer[25] << 8) + (buffer[26] << 16),
      height: 1 + buffer[27] + (buffer[28] << 8) + (buffer[29] << 16)
    };
  }

  return null;
}

function readImageDimensions(path: string): ImageDimensions | null {
  const buffer = readFileSync(path);
  return readPngDimensions(buffer) ?? readJpegDimensions(buffer) ?? readWebpDimensions(buffer);
}

function collectImageDimensions(paths: string[]): Record<string, ImageDimensions> {
  return Object.fromEntries(
    paths.flatMap((imagePath) => {
      const relativePath = imagePath.replace(/^\/images\//, "");
      const sourcePath = join(sourceImagesDir, relativePath);
      if (!existsSync(sourcePath) && allowMissingImages) {
        return [];
      }

      const dimensions = readImageDimensions(sourcePath);
      return dimensions ? [[imagePath, dimensions]] : [];
    })
  );
}

function readPosts(): PublishedPost[] {
  const entries = readdirSync(sourcePostsDir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => {
      const path = join(sourcePostsDir, name);
      const raw = readFileSync(path, "utf8");
      return parsePostFile(path, raw);
    })
    .filter((post) => shouldIncludePost(post.meta, { includeDrafts }))
    .map((post) => {
      const localImages = collectLocalImagePaths(post.body);

      return {
        ...post,
        summary: extractSummary(post.body, post.meta.title),
        localImages,
        imageDimensions: collectImageDimensions(localImages)
      };
    })
    .sort((left, right) => new Date(right.meta.date).getTime() - new Date(left.meta.date).getTime());

  return entries;
}

function layout(
  title: string,
  description: string,
  body: string,
  options?: { includeMath?: boolean; includePreview?: boolean; pathname?: string; ogType?: "website" | "article"; alternateMarkdownPath?: string }
): string {
  const mathHead = options?.includeMath
    ? `
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/katex.min.css" />
    <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/katex.min.js"></script>
    <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/contrib/auto-render.min.js"></script>
    <script defer src="/src/behaviors/render-math.js?v=${assetVersion}"></script>`
    : "";
  const canonicalUrl = new URL(options?.pathname ?? "/", siteUrl).toString();
  const ogType = options?.ogType ?? "website";
  const alternateMarkdownLink = options?.alternateMarkdownPath
    ? `\n    <link rel="alternate" type="text/markdown" href="${escapeHtml(options.alternateMarkdownPath)}" />`
    : "";

  return `<!DOCTYPE html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="format-detection" content="telephone=no" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
    <meta property="og:site_name" content="9356" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:type" content="${escapeHtml(ogType)}" />
    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
    <meta name="twitter:card" content="summary" />
    <link rel="icon" href="/favicon.ico" sizes="any" />${alternateMarkdownLink}
    <style>${inlineTokensCss}
${inlineSiteShellCss}
${inlineBlogCss}</style>
    ${options?.includePreview ? `<script defer src="/src/behaviors/preview.js?v=${assetVersion}"></script>` : ""}
    ${mathHead}
  </head>
  <body>
    <a class="skip-link" href="#main-content">本文へ移動</a>
    ${body}
  </body>
</html>
`;
}

const introductionHtml = '<article class="article"><div class="article-content"><p>ソフトウェアエンジニア。</p><p><a href="https://github.com/9sako6">GitHub</a></p></div></article>';

function siteHeader(): string {
  return '<header class="site-head"><a class="wordmark" href="/">9356</a></header>';
}

function renderPostBody(post: PublishedPost): string {
  currentImageDimensions = post.imageDimensions;
  try {
    return marked.parse(post.body, { gfm: true }) as string;
  } finally {
    currentImageDimensions = {};
  }
}

function postArticle(post: PublishedPost, includeDate = true): string {
  const date = includeDate
    ? `<time class="article-date" datetime="${escapeHtml(post.meta.date)}">${escapeHtml(formatPostDate(post.meta.date))}</time>`
    : "";
  return `<article class="article">${date}<h1>${escapeHtml(post.meta.title)}</h1><div class="article-content"${containsMath(post.body) ? ' data-render-math="true"' : ""}>${renderPostBody(post)}</div></article>`;
}

function buildIndexPage(posts: PublishedPost[]): string {
  const items = posts.map((post) => `<li class="entry"><a class="entry-link" href="/posts/${post.slug}/"><time class="entry-date" datetime="${escapeHtml(post.meta.date)}">${escapeHtml(formatPostYear(post.meta.date))}</time><span class="entry-gap">&nbsp;</span><span class="entry-title">${escapeHtml(post.meta.title)}</span></a></li>`).join("\n");
  const templates = posts.map((post, index) => `<template id="post-${index}">${postArticle(post, false)}</template>`).join("\n");

  return layout(
    "9356",
    "ソフトウェアエンジニア。日々の記録と技術について。",
    `${siteHeader()}<main id="main-content" class="index" tabindex="-1"><h1 class="sr-only">記事一覧</h1><ul class="entries" aria-label="記事一覧">${items}</ul></main><aside class="preview" role="region" aria-label="プレビュー" hidden><div class="preview-body" tabindex="0" aria-label="本文"></div></aside><template id="about-preview">${introductionHtml}</template>${templates}`,
    { pathname: "/", ogType: "website", includePreview: true, includeMath: posts.some((post) => containsMath(post.body)) }
  );
}

function buildPostPage(post: PublishedPost): string {
  return layout(
    `${post.meta.title} | 9356`,
    post.meta.description || post.summary,
    `${siteHeader()}<main id="main-content" class="article-page" tabindex="-1">${postArticle(post)}</main>`,
    { includeMath: containsMath(post.body), pathname: `/posts/${post.slug}/`, ogType: "article", alternateMarkdownPath: `/posts/${post.slug}/index.md` }
  );
}

function buildGfmPostMarkdown(post: PublishedPost): string {
  return [`# ${post.meta.title}`, "", post.body.trim(), ""].join("\n");
}

function cleanOutput() {
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });
  rmSync(outputPostsDir, { recursive: true, force: true });
  rmSync(outputImagesDir, { recursive: true, force: true });
  mkdirSync(outputPostsDir, { recursive: true });
  mkdirSync(outputImagesDir, { recursive: true });
}

function copyStaticEntries() {
  for (const entry of staticEntries) {
    const sourcePath = join(staticDir, entry);
    const targetPath = join(outputDir, entry);

    if (entry.endsWith(".html")) {
      writeFileSync(targetPath, versionStylesheetLinks(readFileSync(sourcePath, "utf8")));
    } else {
      cpSync(sourcePath, targetPath, { recursive: true });
      const nestedIndexPath = join(targetPath, "index.html");
      if (existsSync(nestedIndexPath)) {
        writeFileSync(nestedIndexPath, versionStylesheetLinks(readFileSync(nestedIndexPath, "utf8")));
      }
    }
  }

  mkdirSync(join(outputDir, "src", "styles"), { recursive: true });
  mkdirSync(join(outputDir, "src", "behaviors"), { recursive: true });
  cpSync(join(rootDir, "src", "styles", "tokens.css"), join(outputDir, "src", "styles", "tokens.css"));
  cpSync(join(rootDir, "src", "styles", "site-shell.css"), join(outputDir, "src", "styles", "site-shell.css"));
  cpSync(join(rootDir, "src", "styles", "blog.css"), join(outputDir, "src", "styles", "blog.css"));
  cpSync(join(rootDir, "src", "behaviors", "render-math.js"), join(outputDir, "src", "behaviors", "render-math.js"));
  cpSync(join(rootDir, "src", "behaviors", "preview.js"), join(outputDir, "src", "behaviors", "preview.js"));
}

function versionStylesheetLinks(html: string): string {
  return html.replace(/href="(\/src\/styles\/(?:tokens|site-shell|blog)\.css)"/g, `href="$1?v=${assetVersion}"`);
}

function copyReferencedImages(posts: PublishedPost[]) {
  const paths = new Set(posts.flatMap((post) => post.localImages));

  for (const imagePath of paths) {
    const relativePath = imagePath.replace(/^\/images\//, "");
    const sourcePath = join(sourceImagesDir, relativePath);
    const targetPath = join(outputImagesDir, relativePath);

    if (!existsSync(sourcePath)) {
      if (allowMissingImages) {
        continue;
      }

      throw new Error(`Missing image: ${sourcePath}`);
    }

    mkdirSync(dirname(targetPath), { recursive: true });
    cpSync(sourcePath, targetPath);
  }
}

function writePosts(posts: PublishedPost[]) {
  writeFileSync(join(outputDir, "index.html"), buildIndexPage(posts));

  for (const post of posts) {
    const postDir = join(outputPostsDir, post.slug);
    mkdirSync(postDir, { recursive: true });
    writeFileSync(join(postDir, "index.html"), buildPostPage(post));
    writeFileSync(join(postDir, "index.md"), buildGfmPostMarkdown(post));
  }
}

function writeHeaders() {
  const lines = [
    "/",
    "  Cache-Control: no-store",
    "/index.html",
    "  Cache-Control: no-store",
    "/404.html",
    "  Cache-Control: no-store",
    "/posts/*",
    "  Cache-Control: no-store",
    "/about/*",
    "  Cache-Control: no-store",
    "/catalog/*",
    "  Cache-Control: no-store",
    "  X-Robots-Tag: noindex, nofollow",
    "/assets/*",
    "  Cache-Control: no-cache",
    "/images/*",
    "  Cache-Control: no-cache",
    "/posts/*/index.md",
    `  Content-Type: ${markdownContentType}`,
  ];

  writeFileSync(headersPath, lines.join("\n") + "\n");
}

function writeRedirects(posts: PublishedPost[]) {
  const postRedirects = posts.map((post) => `/posts/${post.slug} /posts/${post.slug}/ 308`);

  const lines = [
    "/posts / 308",
    "/posts/ / 308",
    "/about /about/ 308",
    ...postRedirects,
    "",
    "/ /index.html 200",
    "/favicon.ico /favicon.ico 200",
    "/about/* /about/:splat 200",
    "/assets/* /assets/:splat 200",
    "/posts/* /posts/:splat 200",
    "/images/* /images/:splat 200",
    "/src/* /src/:splat 200",
    "",
    "/* /404.html 404!"
  ];

  writeFileSync(redirectsPath, lines.join("\n") + "\n");
}

function main() {
  const posts = readPosts();
  cleanOutput();
  copyStaticEntries();
  writePosts(posts);
  copyReferencedImages(posts);
  writeRedirects(posts);
  writeHeaders();
}

main();
