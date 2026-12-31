import type { ResolvedVextDocsConfig } from "../types.js";
import {
  VEXT_BRAND_ASSET_VERSION,
  renderVextMarkSvg,
} from "../../brand/vext-brand.js";
import { VEXT_DOCS_SHELL_CSS } from "./vext-assets.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const DOCS_ASSET_VERSION = VEXT_BRAND_ASSET_VERSION + "-docs-v19";

function versionedAssetUrl(
  value: string,
  version = DOCS_ASSET_VERSION,
): string {
  const separator = value.includes("?") ? "&" : "?";
  return `${value}${separator}v=${version}`;
}

function renderCriticalBootScript(pathname: string): string {
  return `<script id="vext-docs-critical-boot">
(function () {
  try {
    var language = localStorage.getItem(${safeJson("vext-docs-language:" + pathname)});
    if (language === "en" || language === "zh-CN") document.documentElement.lang = language;
    var theme = localStorage.getItem("vext-docs-theme");
    if (theme === "system" || theme === "light" || theme === "dark") {
      document.documentElement.setAttribute("data-vext-docs-theme", theme);
    }
    var density = localStorage.getItem("vext-docs-density");
    if (density === "comfortable" || density === "compact") {
      document.documentElement.setAttribute("data-vext-docs-density", density);
    }
  } catch (_) {}
})();
</script>`;
}

function renderCriticalStyle(): string {
  return `<style id="vext-docs-critical-style">
${VEXT_DOCS_SHELL_CSS}
.vext-docs-panel { min-height: 260px; }
.vext-docs-nav-skeleton,
.vext-docs-loading {
  display: grid;
  gap: 12px;
}
.vext-docs-loading {
  padding: 18px;
}
.vext-docs-loading-card {
  min-height: 126px;
  padding: 16px;
  border: 1px solid var(--vext-line);
  border-radius: 8px;
  background: var(--vext-panel);
}
.vext-docs-nav-skeleton-line,
.vext-docs-loading-line {
  border-radius: 999px;
  background: var(--vext-line);
  opacity: 0.68;
}
.vext-docs-nav-skeleton-line {
  height: 30px;
}
.vext-docs-nav-skeleton-line.is-child {
  margin-left: 18px;
}
.vext-docs-loading-line {
  height: 10px;
  margin: 10px 0;
}
.vext-docs-loading-line.is-short {
  width: 30%;
}
.vext-docs-loading-line.is-medium {
  width: 55%;
}
</style>`;
}

export function renderVextDocsHTML(config: ResolvedVextDocsConfig): string {
  const title = config.ui.title;
  const chinese = config.ui.language === "zh-CN";
  const boot = {
    title,
    docsPath: config.path,
    assetsPath: config.assetsPublicPath,
    specPath: config.specPath,
    specPublicPath: config.specPublicPath,
    endpoints: config.publicEndpoints,
    ui: config.ui,
    tryItOut: config.tryItOut,
    assetVersion: DOCS_ASSET_VERSION,
    accessMode: config.access.mode,
    project: config.project,
  };

  return `<!doctype html>
<html lang="${chinese ? "zh-CN" : "en"}" data-vext-docs-theme="${escapeHtml(config.ui.theme)}" data-vext-docs-density="${escapeHtml(config.ui.density)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" type="image/svg+xml" href="${escapeHtml(versionedAssetUrl(config.publicEndpoints.faviconSvg, VEXT_BRAND_ASSET_VERSION))}">
  ${renderCriticalBootScript(config.path)}
  ${renderCriticalStyle()}
  <link rel="stylesheet" href="${escapeHtml(versionedAssetUrl(config.publicEndpoints.styleCss))}">
</head>
<body>
  <div id="vext-docs-root" class="vext-docs-shell">
    <header class="vext-docs-header">
      <button id="vext-docs-mobile-nav-toggle" class="vext-docs-mobile-nav-toggle" type="button" aria-controls="vext-docs-sidebar" aria-expanded="false">${chinese ? "目录" : "Menu"}</button>
      <div class="vext-docs-brand">${renderVextMarkSvg({ className: "vext-docs-brand-mark", ariaHidden: true })}<span>Vext Docs</span></div>
      <span class="vext-docs-header-project">${escapeHtml(title)}${config.project?.version ? " · " + escapeHtml(config.project.version) : ""}</span>
    </header>
    <div class="vext-docs-layout">
    <aside id="vext-docs-sidebar" class="vext-docs-sidebar">
      <div class="vext-docs-sidebar-tools">
        <div class="vext-docs-search-box">
          <svg class="vext-docs-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/></svg>
          <input id="vext-docs-search" class="vext-docs-search-input" type="search" placeholder="${chinese ? "搜索文档、路径或方法" : "Search documentation, paths or methods"}" aria-label="${chinese ? "搜索文档" : "Search documentation"}">
          <kbd aria-hidden="true">/</kbd>
        </div>
        <div class="vext-docs-nav-heading">
          <span class="vext-docs-nav-heading-label"><span data-nav-title></span><small data-nav-count></small></span>
          <span class="vext-docs-nav-heading-actions">
            <button type="button" data-nav-collapse aria-controls="vext-docs-nav"></button>
            <button type="button" class="vext-docs-sidebar-close">${chinese ? "返回文档" : "Back to docs"}</button>
          </span>
        </div>
      </div>
      <nav id="vext-docs-nav" aria-label="Documentation sections">
        <div class="vext-docs-nav-skeleton" aria-hidden="true">
          <div class="vext-docs-nav-skeleton-line"></div>
          <div class="vext-docs-nav-skeleton-line"></div>
          <div class="vext-docs-nav-skeleton-line is-child"></div>
          <div class="vext-docs-nav-skeleton-line is-child"></div>
          <div class="vext-docs-nav-skeleton-line"></div>
        </div>
      </nav>
    </aside>
    <div id="vext-docs-resizer" class="vext-docs-resizer" role="separator" aria-orientation="vertical" aria-label="Resize navigation" tabindex="0"></div>
    <main class="vext-docs-content">
      <div class="vext-docs-document">
      <div id="vext-docs-preferences" class="vext-docs-preferences"></div>
      <div id="vext-docs-status" class="vext-docs-status" role="status">${chinese ? "正在加载文档…" : "Loading documentation..."}</div>
      <div id="vext-docs-panel" class="vext-docs-panel" aria-busy="true">
        <div class="vext-docs-loading" aria-hidden="true">
          <div class="vext-docs-loading-card">
            <div class="vext-docs-loading-line is-short"></div>
            <div class="vext-docs-loading-line is-medium"></div>
            <div class="vext-docs-loading-line"></div>
          </div>
          <div class="vext-docs-loading-card">
            <div class="vext-docs-loading-line is-short"></div>
            <div class="vext-docs-loading-line is-medium"></div>
            <div class="vext-docs-loading-line"></div>
          </div>
        </div>
      </div>
      </div>
    </main>
    <aside id="vext-docs-console-dock" class="vext-docs-console-dock" hidden></aside>
    </div>
  </div>
  <noscript><p class="vext-docs-noscript">${chinese ? "浏览此文档需要启用 JavaScript。" : "JavaScript is required to browse this documentation."}</p></noscript>
  <script id="vext-docs-config" type="application/json">${safeJson(boot)}</script>
  <script src="${escapeHtml(versionedAssetUrl(config.publicEndpoints.appJs))}" defer></script>
</body>
</html>`;
}
