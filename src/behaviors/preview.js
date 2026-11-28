const preview = document.querySelector(".preview");
const previewBody = document.querySelector(".preview-body");
const sources = [
  { link: document.querySelector(".site-head .wordmark"), templateId: "about-preview", label: "9356の紹介" },
  ...[...document.querySelectorAll(".entry")].map((row, id) => ({
    link: row.querySelector(".entry-link"),
    templateId: `post-${id}`,
    label: `${row.querySelector(".entry-title").textContent}のプレビュー`
  }))
];
const narrow = matchMedia("(max-width:650px)");
let active = null;
let openTimer;
let closeTimer;
let returnFocus = null;
let hoverSuppressed = false;

function showPreview(source) {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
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
  returnFocus = source.link;
}

function hidePreview() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  const focused = preview.contains(document.activeElement);
  preview.hidden = true;
  active = null;
  if (focused && returnFocus) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

sources.forEach((source) => {
  source.link.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "touch" || narrow.matches || hoverSuppressed) return;
    clearTimeout(closeTimer);
    clearTimeout(openTimer);
    openTimer = setTimeout(() => showPreview(source), 90);
  });
  source.link.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch" || narrow.matches) return;
    clearTimeout(openTimer);
    closeTimer = setTimeout(() => {
      if (!preview.contains(document.activeElement)) hidePreview();
    }, 280);
  });
});
preview.addEventListener("pointerenter", () => clearTimeout(closeTimer));
preview.addEventListener("pointerleave", () => {
  if (!narrow.matches && !preview.contains(document.activeElement)) {
    closeTimer = setTimeout(hidePreview, 280);
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!preview.hidden && !event.target.closest(".preview")) hidePreview();
});
document.addEventListener("keydown", (event) => {
  if (!preview.hidden && event.key === "Escape") {
    event.preventDefault();
    hoverSuppressed = true;
    hidePreview();
  }
});
document.addEventListener("pointermove", () => { hoverSuppressed = false; });
document.addEventListener("focusin", (event) => {
  if (!narrow.matches && !preview.hidden && !event.target.closest(".wordmark,.entry-link,.preview")) {
    hidePreview();
  }
});
narrow.addEventListener("change", hidePreview);
window.addEventListener("pagehide", hidePreview);
