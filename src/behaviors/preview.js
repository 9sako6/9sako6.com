const preview = document.querySelector(".preview");
const previewBody = document.querySelector(".preview-body");
const entries = [...document.querySelectorAll(".entry")];
const entryLinks = entries.map((entry) => entry.querySelector(".entry-link"));
const wordmark = document.querySelector(".site-head .wordmark");
const narrow = matchMedia("(max-width:650px)");
const hold = { radius: 26, slack: 12 };
const entrySources = entries.map((row, id) => ({
  element: row,
  link: row.querySelector(".entry-link"),
  templateId: `post-${id}`,
  label: `${row.querySelector(".entry-title").textContent}のプレビュー`
}));
const aboutSource = { link: wordmark, templateId: "about-preview", label: "9356の紹介" };
let active = null;
let activeRow = null;
let activeEntry = -1;
let origin = null;
let floor = 0;
let returnFocus = null;
let hoverSuppressed = false;
let suppressedEntry = -1;
let lastPoint = { x: -1, y: -1 };

function showPreview(source) {
  if (active !== source) {
    const content = document.getElementById(source.templateId).content.cloneNode(true);
    content.querySelectorAll("img").forEach((image) => {
      image.loading = "lazy";
      image.decoding = "async";
    });
    previewBody.replaceChildren(content);
    window.renderArticleMath?.(previewBody);
    previewBody.scrollTop = 0;
    active = source;
  }
  preview.hidden = false;
  preview.setAttribute("aria-label", source.label);
  document.documentElement.classList.add("preview-open");
  if ((source.element ?? null) !== activeRow) {
    activeRow?.classList.remove("is-previewing");
    activeRow = source.element ?? null;
    activeRow?.classList.add("is-previewing");
  }
  returnFocus = source.link;
}

function hidePreview() {
  const focused = preview.contains(document.activeElement);
  preview.hidden = true;
  active = null;
  activeRow?.classList.remove("is-previewing");
  activeRow = null;
  activeEntry = -1;
  origin = null;
  document.documentElement.classList.remove("preview-open");
  if (focused && returnFocus) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

function entryAt(x, y) {
  for (let index = 0; index < entryLinks.length; index += 1) {
    for (const rect of entryLinks[index].getClientRects()) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return index;
    }
  }
  return -1;
}

function inPath(x, y) {
  if (activeEntry < 0 || !origin) return false;
  if (Math.hypot(x - origin.x, y - origin.y) < hold.radius) return true;
  if (x < origin.x - hold.slack || y > floor + hold.slack) return false;
  const box = preview.getBoundingClientRect();
  const width = box.left - origin.x;
  if (width <= 0) return false;
  const edge = origin.y + ((x - origin.x) / width) * (box.top - origin.y);
  return y >= edge - hold.slack;
}

function showEntry(index, x, y) {
  const source = entrySources[index];
  if (active !== source) showPreview(source);
  active = source;
  activeEntry = index;
  origin = { x, y };
  floor = entries[index].getBoundingClientRect().bottom;
}

function move(x, y, index) {
  if (activeEntry >= 0 && active && inPath(x, y)) return;
  if (index >= 0 && index !== activeEntry) showEntry(index, x, y);
}

wordmark.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "touch" || narrow.matches || hoverSuppressed) return;
  if (active !== aboutSource) showPreview(aboutSource);
  activeEntry = -1;
  origin = null;
});

document.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch" || narrow.matches) return;
  lastPoint = { x: event.clientX, y: event.clientY };
  const index = entryAt(event.clientX, event.clientY);
  if (hoverSuppressed) {
    if (index === suppressedEntry) return;
    hoverSuppressed = false;
  }
  move(event.clientX, event.clientY, index);
});

document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest("a,.preview")) hidePreview();
});

document.addEventListener("keydown", (event) => {
  if (!preview.hidden && event.key === "Escape") {
    event.preventDefault();
    hoverSuppressed = true;
    suppressedEntry = entryAt(lastPoint.x, lastPoint.y);
    hidePreview();
  }
});

narrow.addEventListener("change", hidePreview);
window.addEventListener("pagehide", hidePreview);
