import { VEXT_FAVICON_SVG } from "../../brand/vext-brand.js";
import { docsChineseText } from "./vext-ui-text.js";

// Shared by the first paint and the complete stylesheet. These tokens are
// local to the built-in renderer and do not change the framework brand palette.
const darkDocsColors = `
  color-scheme: dark;
  --vext-bg: #0e141c;
  --vext-nav: #111923;
  --vext-panel: #141e2a;
  --vext-panel-soft: #1a2634;
  --vext-line: #293543;
  --vext-line-soft: #202c39;
  --vext-text: #edf3fa;
  --vext-body: #c4d0dd;
  --vext-muted: #90a4b7;
  --vext-weak: #798ea3;
  --vext-accent: #4ce0c5;
  --vext-primary: #49e0bf;
  --vext-primary-text: #092923;
  --vext-accent-soft: rgba(39, 208, 168, .112);
  --vext-code: #edf3fa;
  --vext-code-bg: #0a1017;
  --vext-code-fg: #c4d0dd;
  --vext-json-key: #8fcdff;
  --vext-json-string: #8ee5b5;
  --vext-json-number: #ffb677;
  --vext-json-other: #c6afff;
  --vext-get: #79bafa;
  --vext-warn: #f6b769;
  --vext-danger: #ff8c92;
  --vext-success: #8ee5b5;
  --vext-mark-bg: #67501f;
`;

export const VEXT_DOCS_SHELL_CSS: string = `
:root {
  color-scheme: light;
  --vext-bg: #fff;
  --vext-nav: #f6f8fb;
  --vext-panel: #fff;
  --vext-panel-soft: #eef2f7;
  --vext-line: #d7e0e9;
  --vext-line-soft: #e3eaf1;
  --vext-text: #152336;
  --vext-body: #394f62;
  --vext-muted: #556b80;
  --vext-weak: #60758a;
  --vext-accent: #007563;
  --vext-primary: #007c68;
  --vext-primary-text: white;
  --vext-accent-soft: #e0f7f0;
  --vext-code: #152336;
  --vext-code-bg: #f7f9fc;
  --vext-code-fg: #394f62;
  --vext-json-key: #145f9e;
  --vext-json-string: #09744d;
  --vext-json-number: #ae4b05;
  --vext-json-other: #7350a1;
  --vext-get: #176ab8;
  --vext-warn: #965000;
  --vext-danger: #b73349;
  --vext-success: #09744d;
  --vext-mark-bg: #fff1b8;
  --vext-card-shadow: none;
  --vext-card-shadow-hover: none;
  --vext-density-scale: 1;
  --vext-docs-top: 60px;
  --vext-docs-gap: clamp(20px, 2.2vw, 42px);
  --vext-docs-font: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  --vext-docs-mono: "SFMono-Regular", Consolas, "Liberation Mono", "Noto Sans Mono CJK SC", monospace;
}
:root[data-vext-docs-theme="dark"] {
${darkDocsColors}
}
@media (prefers-color-scheme: dark) {
  :root[data-vext-docs-theme="system"] {
${darkDocsColors}
  }
}
:root[data-vext-docs-density="compact"] {
  --vext-docs-top: 50px;
  --vext-docs-gap: 18px;
}
@media (max-width: 720px) {
  :root { --vext-docs-top: 52px; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { margin: 0; height: 100%; overflow: hidden; }
body {
  background: var(--vext-bg);
  color: var(--vext-body);
  font: 14px/1.55 var(--vext-docs-font);
}
.vext-docs-shell {
  height: 100dvh;
  display: grid;
  grid-template-rows: var(--vext-docs-top) minmax(0, 1fr);
}
.vext-docs-layout {
  display: grid;
  grid-template-columns: var(--vext-docs-sidebar-width, 288px) 0 minmax(0, 1fr);
  min-height: 0;
  min-width: 0;
}
.vext-docs-header {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 0 24px 0 18px;
  border-bottom: 1px solid var(--vext-line);
  background: var(--vext-nav);
  min-width: 0;
  z-index: 10;
}
.vext-docs-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--vext-text);
  font-weight: 700;
  font-size: 19px;
  letter-spacing: -.6px;
  flex: none;
  white-space: nowrap;
}
.vext-docs-brand-mark { width: 32px; height: 32px; flex: none; }
.vext-docs-header-project {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-right: auto;
}
.vext-docs-header-actions {
  display: flex;
  gap: 6px;
  align-items: center;
  flex: none;
  margin-left: auto;
}
.vext-docs-sidebar {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--vext-line);
  background: var(--vext-nav);
}
.vext-docs-sidebar-tools { padding: 15px 14px 0; }
.vext-docs-sidebar nav { overflow-y: auto; flex: 1; padding: 2px 11px 14px; }
.vext-docs-resizer { width: 6px; margin-left: -3px; z-index: 8; }
.vext-docs-content {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  scroll-padding-top: 0;
  overflow-anchor: none;
  scrollbar-gutter: stable;
  container: vext-docs / inline-size;
}
.vext-docs-document {
  max-width: 1580px;
  min-width: 0;
  margin-inline: auto;
  padding: 0 var(--vext-docs-gap) 40px;
}
.vext-docs-search-box {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 2px 9px;
  border: 1px solid var(--vext-line);
  border-radius: 8px;
  background: var(--vext-bg);
  color: var(--vext-muted);
}
.vext-docs-search-box:focus-within { outline: 2px solid var(--vext-accent); outline-offset: 1px; }
.vext-docs-search-box > .vext-docs-search-input:focus { outline: none; }
.vext-docs-search-box > .vext-docs-search-input {
  flex: 1;
  width: 100%;
  min-width: 0;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.55;
  padding: 6px 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--vext-text);
}
.vext-docs-search-box kbd {
  font: 11px/1.5 var(--vext-docs-mono);
  color: var(--vext-muted);
  border: 1px solid var(--vext-line);
  border-radius: 4px;
  padding: 1px 5px;
  background: var(--vext-panel-soft);
}
.vext-docs-sidebar-close { display: none; }
.vext-docs-layout.vext-docs-nav-collapsed { grid-template-columns: minmax(0, 1fr); }
.vext-docs-nav-collapsed > .vext-docs-sidebar,
.vext-docs-nav-collapsed > .vext-docs-resizer { display: none; }
@media (max-width: 980px) {
  .vext-docs-layout { display: block; }
  .vext-docs-content { height: 100%; }
  .vext-docs-sidebar, .vext-docs-resizer { display: none; }
  .vext-docs-nav-open .vext-docs-sidebar { display: flex; height: 100%; width: 100%; }
  .vext-docs-nav-open .vext-docs-content { display: none; }
  .vext-docs-sidebar-close { display: inline-flex; }
  .vext-docs-header .vext-docs-header-project, .vext-docs-header .vext-docs-source-switcher { display: none; }
  .vext-docs-header { padding: 0 14px; gap: 10px; }
}
@media (max-width: 720px) {
  .vext-docs-header { padding: 0 10px; gap: 6px; }
  .vext-docs-brand { font-size: 16px; gap: 5px; }
  .vext-docs-brand-mark { width: 26px; height: 26px; }
  .vext-docs-header-actions { gap: 4px; }
  .vext-docs-brand { margin-right: auto; }
  #vext-docs-active-spec { display: none; }
}
@media (max-width: 380px) {
  .vext-docs-header { padding-inline: 6px; gap: 3px; }
  .vext-docs-brand-mark { display: none; }
}
`;

export const VEXT_DOCS_STYLE_CSS: string = `
${VEXT_DOCS_SHELL_CSS}
* { scrollbar-width: thin; scrollbar-color: var(--vext-line) transparent; }

/* Keep native overflow behavior, with a visible track where Docs displays code. */
:is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre) {
  scrollbar-width: auto;
  scrollbar-color: var(--vext-muted) var(--vext-panel-soft);
}
@media (forced-colors: none) {
  @supports selector(::-webkit-scrollbar) {
    /* Non-auto standard values override these native Chromium and Safari parts. */
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre) {
      scrollbar-color: auto;
    }
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre)::-webkit-scrollbar {
      width: 14px;
      height: 14px;
    }
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre)::-webkit-scrollbar-track,
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre)::-webkit-scrollbar-corner {
      background: var(--vext-panel-soft);
    }
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre)::-webkit-scrollbar-thumb {
      min-width: 24px;
      min-height: 24px;
      border: 2px solid var(--vext-panel-soft);
      border-radius: 8px;
      background: var(--vext-muted);
    }
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre)::-webkit-scrollbar-thumb:hover {
      background: var(--vext-accent);
    }
    :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre)::-webkit-scrollbar-thumb:active {
      background: var(--vext-text);
    }
  }
}
@media (forced-colors: active) {
  :is(.vext-docs-tryout-result, .vext-docs-example-preview pre, .vext-docs-code-sample pre, .vext-docs-response-trace pre) {
    scrollbar-color: auto;
  }
}
code, pre { font-family: var(--vext-docs-mono); }
:where(button, select, input, textarea, summary) { font: inherit; color: inherit; }
:where(button, summary) { cursor: pointer; }
button {
  min-height: 33px;
  padding: 5px 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  background: transparent;
  color: var(--vext-body);
  border: 1px solid transparent;
  border-radius: 7px;
  font-size: 13px;
}
button:disabled { opacity: .45; cursor: default; }
button:hover:not(:disabled), summary:hover { color: var(--vext-text); background: var(--vext-panel-soft); }
:where(button, a, input, textarea, select, summary, [tabindex]):focus-visible {
  outline: 2px solid var(--vext-accent);
  outline-offset: 2px;
}
.vext-docs-resizer { position: relative; cursor: col-resize; touch-action: none; }
.vext-docs-resizer:hover, .vext-docs-resizing .vext-docs-resizer { background: var(--vext-accent); opacity: .5; }
.vext-docs-resizing { user-select: none; cursor: col-resize; }
.vext-docs-header-actions > button, .vext-docs-header-actions > a,
.vext-docs-header-actions > details > summary, .vext-docs-mobile-nav-toggle {
  display: inline-flex;
  align-items: center;
  padding: 5px 9px;
  min-height: 33px;
  border-radius: 8px;
  font-size: 13px;
  white-space: nowrap;
}
.vext-docs-search-tools {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  margin-bottom: 4px;
}
.vext-docs-search-tools select {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 2px;
  font-size: 12px;
  background: transparent;
  color: var(--vext-muted);
  border: 0;
}
.vext-docs-search-tools select option { background: var(--vext-panel); color: var(--vext-body); }
.vext-docs-search-tools button { min-height: 27px; padding: 3px 5px; font-size: 12px; }
.vext-docs-nav-heading, .vext-docs-nav-heading-label, .vext-docs-nav-heading-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.vext-docs-nav-heading {
  justify-content: space-between;
  margin: 10px 0 6px 3px;
  color: var(--vext-muted);
  font-size: 11px;
  letter-spacing: 1px;
  font-weight: 650;
}
.vext-docs-nav-heading [data-nav-count] {
  padding: 1px 5px;
  font: 12px var(--vext-docs-mono);
  letter-spacing: 0;
  background: var(--vext-panel-soft);
  border-radius: 4px;
}
.vext-docs-nav-heading-actions button {
  min-height: 24px;
  min-width: 25px;
  padding: 2px 4px;
  color: var(--vext-muted);
}
.vext-docs-nav-empty { padding: 24px 8px; text-align: center; color: var(--vext-muted); }
.vext-docs-nav-empty p { margin: 0; }
.vext-docs-nav-empty button { color: var(--vext-accent); }
@media (max-height: 820px) and (min-width: 981px) {
  .vext-docs-nav-heading { margin-top: 5px; }
}
.vext-docs-spec-panel { min-width: 0; }
.vext-docs-spec-panel pre { max-height: 45vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .vext-docs-header-actions > button, .vext-docs-header-actions > details > summary, .vext-docs-mobile-nav-toggle {
    min-height: 30px; padding: 5px 7px; font-size: 12px;
  }
}
.vext-docs-ui-controls {
  grid-column: 1 / -1;
  align-self: end;
}

.vext-docs-search-tools {
  grid-column: 1 / -1;
  align-self: end;
}

.vext-docs-source-switcher {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.vext-docs-source-button {
  min-height: 30px;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel);
  color: var(--vext-muted);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  padding: 6px 10px;
}

.vext-docs-source-button[aria-pressed="true"],
.vext-docs-source-button:hover,
.vext-docs-source-button:focus-visible {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
}

.vext-docs-ui-controls label {
  display: inline-grid;
  gap: 3px;
  color: var(--vext-muted);
  font-size: 11px;
}

.vext-docs-ui-controls select {
  height: 30px;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel);
  color: var(--vext-text);
  font: inherit;
  font-size: 12px;
  padding: 0 8px;
}

.vext-docs-filter-button,
.vext-docs-copy-button,
.vext-docs-overview-button {
  min-height: 28px;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel);
  color: var(--vext-muted);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  padding: 5px 8px;
}

.vext-docs-filter-button[aria-pressed="true"],
.vext-docs-filter-button:hover,
.vext-docs-filter-button:focus-visible,
.vext-docs-copy-button:hover,
.vext-docs-copy-button:focus-visible,
.vext-docs-overview-button:hover,
.vext-docs-overview-button:focus-visible {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
}

.vext-docs-copy-button.is-copied {
  border-color: var(--vext-success);
  color: var(--vext-success);
}

.vext-docs-preferences:not(:has(> :not([hidden]))) { display: none; }
.vext-docs-preferences { padding: 22px 0 26px; border-bottom: 1px solid var(--vext-line); }
.vext-docs-preference-frame { position: relative; min-width: 0; }
.vext-docs-preference-caption {
  display: flex; align-items: center; min-height: 27px; margin: 0 0 10px; padding-inline-end: 74px;
  color: var(--vext-accent); font-size: 11px; font-weight: 650; letter-spacing: 1.1px; text-transform: uppercase;
}
.vext-docs-preference-tabs {
  display: flex;
  gap: 22px;
  overflow-x: auto;
  border-bottom: 1px solid var(--vext-line);
  margin-bottom: 18px;
}
.vext-docs-preference-tabs > button {
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  padding: 9px 0 13px;
  color: var(--vext-muted);
  font-weight: 600;
  font-size: 14px;
  flex: none;
}
.vext-docs-preference-tabs > button[aria-selected="true"] { color: var(--vext-accent); border-bottom-color: var(--vext-accent); }
.vext-docs-preference-panel { min-width: 0; }
.vext-docs-preference-panel:not([open]) { display: none; }
.vext-docs-preference-panel > summary {
  position: absolute;
  top: 0;
  inset-inline-end: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 27px;
  width: max-content;
  border: 1px solid var(--vext-line);
  border-radius: 7px;
  padding: 3px 8px;
  font-size: 12px;
  color: var(--vext-muted);
}
.vext-docs-preference-panel > summary .vext-docs-icon { width: 13px; height: 13px; }
.vext-docs-preference-panel h2 { margin: 0 0 12px; font-size: 23px; color: var(--vext-text); }
.vext-docs-preference-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}
.vext-docs-preference-card, .vext-docs-ui-controls {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 17px 18px;
  border: 1px solid var(--vext-line);
  border-radius: 10px;
  background: var(--vext-panel);
  overflow-wrap: anywhere;
}
.vext-docs-preference-card p { margin: 0; }
.vext-docs-preference-card code { color: var(--vext-accent); }
.vext-docs-auth-body { min-width: 0; }
.vext-docs-credential {
  display: grid;
  gap: 14px;
  min-width: 0;
  margin-top: 14px;
  border: 1px solid var(--vext-line);
  border-radius: 10px;
  padding: 17px 18px;
  background: var(--vext-panel);
}
.vext-docs-credential:first-child { margin-top: 0; }
.vext-docs-credential-heading,
.vext-docs-credential-badges,
.vext-docs-credential-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.vext-docs-credential-heading { justify-content: space-between; }
.vext-docs-credential-heading strong { color: var(--vext-text); }
.vext-docs-credential-place { color: var(--vext-muted); font-size: 11px; font-weight: 650; letter-spacing: 1.1px; text-transform: uppercase; }
.vext-docs-credential-state { border-radius: 5px; padding: 3px 8px; font-size: 12px; color: var(--vext-muted); background: var(--vext-panel-soft); }
.vext-docs-credential-state[data-configured="true"] { color: var(--vext-accent); background: var(--vext-accent-soft); }
.vext-docs-credential-actions > button.vext-docs-auth-apply,
.vext-docs-credential-actions > button.vext-docs-auth-single-clear,
button.vext-docs-auth-clear {
  min-height: 27px;
  font-size: 12px;
  padding: 3px 7px;
  gap: 5px;
}
.vext-docs-credential-actions > button.vext-docs-auth-single-clear,
button.vext-docs-auth-clear { border-color: transparent; background: transparent; }
button.vext-docs-auth-clear, button.vext-docs-auth-clear:hover:not(:disabled) { color: var(--vext-danger); }
.vext-docs-auth-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.vext-docs-auth-status { margin: 0; color: var(--vext-muted); font-size: 12px; }
.vext-docs-auth label { display: grid; gap: 7px; color: var(--vext-body); font-size: 13px; }
.vext-docs-auth input {
  width: 100%;
  height: 37px;
  min-width: 0;
  border: 1px solid var(--vext-line);
  border-radius: 7px;
  background: var(--vext-code-bg);
  padding: 0 10px;
  color: var(--vext-text);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.55;
}
#vext-docs-authorize {
  background: var(--vext-accent-soft);
  border: 1px solid color-mix(in srgb, var(--vext-accent) 42%, transparent);
  color: var(--vext-accent);
  font-weight: 600;
  padding: 6px 10px;
  line-height: 18px;
  order: -1;
}
#vext-docs-authorize > small { font: 11px var(--vext-docs-mono); color: inherit; }
.vext-docs-display-shortcut { flex: none; }
@media (max-width: 1100px) { .vext-docs-density-shortcut { display: none !important; } }
@media (max-width: 720px) {
  .vext-docs-display-shortcut, #vext-docs-authorize > small { display: none !important; }
  .vext-docs-header .vext-docs-header-actions { gap: 5px; }
  #vext-docs-authorize { padding: 5px 8px; gap: 4px; }
  #vext-docs-authorize .vext-docs-icon { width: 14px; }
}
@media (max-width: 380px) {
  #vext-docs-authorize { padding-inline: 6px; }
  #vext-docs-authorize .vext-docs-icon { display: none; }
}
@container vext-docs (max-width: 830px) {
  .vext-docs-preference-grid { grid-template-columns: minmax(0, 1fr); }
  .vext-docs-preference-tabs { gap: 17px; }
  .vext-docs-preference-tabs > button { font-size: 13px; }
}
@container vext-docs (max-width: 620px) {
  .vext-docs-credential { padding: 12px; }
  .vext-docs-preference-tabs { gap: 14px; }
  .vext-docs-preference-tabs > button { font-size: 12px; }
}
@media (max-width: 380px) {
  .vext-docs-preference-tabs { gap: 12px; }
  .vext-docs-preference-tabs > button { font-size: 11px; }
}

.vext-docs-status-ready {
  position: absolute;
  width: 1px; height: 1px;
  overflow: hidden; clip-path: inset(100%);
}
.vext-docs-status {
  color: var(--vext-muted);
  margin-bottom: 12px;
}

.vext-docs-panel {
  background: var(--vext-panel-soft);
  border: 1px solid var(--vext-line);
  border-radius: 8px;
  overflow: visible;
  padding: 10px 0 18px;
}

.vext-docs-panel[data-vext-docs-view="overview"],
.vext-docs-panel:has(> .vext-docs-section > .vext-docs-code-item) {
  background: transparent;
  border: 0;
  padding: 0;
}

.vext-docs-panel[data-vext-docs-view="overview"] .vext-docs-code-item {
  margin: 0;
}

.vext-docs-outline {
  display: none;
}

.vext-docs-outline[hidden] {
  display: none !important;
}

@media (min-width: 1400px) {
  .vext-docs-document:has(.vext-docs-outline:not([hidden])) {
    display: grid;
    gap: 0 18px;
    grid-template-columns: minmax(0, 1fr) 230px;
    grid-template-areas: "preferences preferences" "status status" "panel outline";
  }

  .vext-docs-status { grid-area: status; }
  .vext-docs-panel { grid-area: panel; }
  .vext-docs-preferences { grid-area: preferences; }

  .vext-docs-outline {
    display: block;
    grid-area: outline;
    align-self: start;
    position: sticky;
    top: 18px;
    max-height: calc(100vh - 36px);
    overflow-y: auto;
    border: 1px solid var(--vext-line);
    border-radius: 8px;
    background: var(--vext-panel);
    padding: 12px;
    margin-top: 26px;
  }
}

.vext-docs-outline-title {
  margin: 0 0 8px;
  color: var(--vext-text);
  font-size: 13px;
  font-weight: 700;
}

.vext-docs-outline-link {
  display: block;
  border-radius: 5px;
  color: var(--vext-muted);
  font-size: 12px;
  line-height: 1.35;
  padding: 6px 7px;
  text-decoration: none;
}

.vext-docs-outline-module {
  margin-top: 5px; width: 100%; border: 0; background: transparent;
  color: var(--vext-text); font-weight: 650; text-align: start;
}
.vext-docs-outline-member { margin-inline-start: 8px; }
.vext-docs-outline-subsection { margin-inline-start: 19px; }
.vext-docs-outline-link[data-active] { color: var(--vext-accent); background: var(--vext-accent-soft); }
.vext-docs-outline-link:hover,
.vext-docs-outline-link:focus-visible {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
}

.vext-docs-empty,
.vext-docs-error {
  padding: 18px;
  color: var(--vext-muted);
}

.vext-docs-loading {
  display: grid;
  gap: 14px;
  padding: 18px;
}

.vext-docs-loading-card,
.vext-docs-nav-skeleton-line {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  background: linear-gradient(90deg, var(--vext-panel-soft), var(--vext-panel), var(--vext-panel-soft));
  background-size: 220% 100%;
  animation: vext-docs-loading-pulse 1.3s ease-in-out infinite;
}

.vext-docs-loading-card {
  display: grid;
  gap: 10px;
  min-height: 126px;
  border: 1px solid var(--vext-line);
  padding: 16px;
}

.vext-docs-loading-line {
  height: 10px;
  max-width: 100%;
  border-radius: 999px;
  background: var(--vext-line);
  opacity: 0.65;
}

.vext-docs-loading-line.is-short {
  width: 42%;
}

.vext-docs-loading-line.is-medium {
  width: 68%;
}

.vext-docs-nav-skeleton {
  display: grid;
  gap: 8px;
  padding-top: 12px;
}

.vext-docs-nav-skeleton-line {
  height: 30px;
}

.vext-docs-nav-skeleton-line.is-child {
  margin-left: 18px;
  width: calc(100% - 18px);
}

@keyframes vext-docs-loading-pulse {
  from {
    background-position: 120% 0;
  }

  to {
    background-position: -120% 0;
  }
}

.vext-docs-operation { min-width: 0; }
.vext-docs-operation + .vext-docs-operation { margin-top: 42px; }
.vext-docs-operation-body { min-width: 0; }

.vext-docs-method {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 26px;
  border-radius: 4px;
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
  font-weight: 700;
  font-size: 12px;
}

.vext-docs-path {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  color: var(--vext-code);
  overflow-wrap: anywhere;
}

.vext-docs-summary {
  margin: 4px 0 0;
  color: var(--vext-muted);
  line-height: 1.55;
}

.vext-docs-meta {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.vext-docs-badge {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  border: 1px solid var(--vext-line);
  border-radius: 4px;
  padding: 0 7px;
  color: var(--vext-muted);
  font-size: 12px;
}

.vext-docs-source-link {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  border: 1px solid var(--vext-line);
  border-radius: 4px;
  padding: 0 7px;
  color: var(--vext-accent);
  font-size: 12px;
  text-decoration: none;
}

.vext-docs-source-link:hover,
.vext-docs-source-link:focus-visible {
  background: var(--vext-accent-soft);
}

.vext-docs-code-item {
  margin: 0;
  padding: 26px 0 36px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.vext-docs-code-crumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
  margin-bottom: 15px;
  color: var(--vext-muted);
  font-size: 13px;
}
.vext-docs-code-crumb > button {
  min-height: 27px; padding: 3px 7px 3px 0; color: var(--vext-muted);
  border-color: transparent; background: transparent;
}
.vext-docs-section:has(> .vext-docs-code-item) > .vext-docs-section-heading {
  padding-inline: 0;
  color: var(--vext-muted);
}
.vext-docs-section > .vext-docs-code-item {
  padding-block: 12px 26px;
}
.vext-docs-section > .vext-docs-code-item > .vext-docs-code-title {
  padding-bottom: 0;
  border: 0;
  font-size: clamp(21px, 2vw, 30px);
}

.vext-docs-code-item + .vext-docs-code-item {
  margin-top: 24px;
}

.vext-docs-code-title {
  margin: 0 0 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--vext-line);
  font-size: 16px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.vext-docs-code-desc,
.vext-docs-code-section {
  margin: 16px 0 0;
  padding-top: 16px;
  border-top: 1px solid var(--vext-line);
  color: var(--vext-muted);
  line-height: 1.6;
}

.vext-docs-code-desc {
  overflow-wrap: anywhere;
  word-break: break-word;
}

.vext-docs-code-desc p {
  margin: 0 0 8px;
}

.vext-docs-code-desc p:last-child,
.vext-docs-code-list:last-child,
.vext-docs-code-inline-block:last-child {
  margin-bottom: 0;
}

.vext-docs-code-list {
  margin: 8px 0;
  padding-left: 20px;
}

.vext-docs-code-list li {
  margin: 4px 0;
}

.vext-docs-code-inline-block {
  margin: 8px 0;
  padding: 10px 12px;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel-soft);
  color: var(--vext-code);
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.vext-docs-code-section strong {
  display: block;
  margin-bottom: 8px;
  color: var(--vext-text);
}

@media (max-width: 980px) {
  .vext-docs-header {
    grid-template-columns: minmax(0, 1fr);
  }

  .vext-docs-ui-controls,
  .vext-docs-search-tools {
    grid-column: 1 / -1;
  }
}

.vext-docs-model-note {
  color: var(--vext-muted);
  font-size: 13px;
}

.vext-docs-section {
  border-bottom: 1px solid var(--vext-line);
  padding: 12px 0 22px;
}

.vext-docs-section:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.vext-docs-section-heading {
  margin: 0;
  padding: 2px 22px 8px;
  font-size: 15px;
  line-height: 1.35;
}

.vext-docs-detail {
  margin-top: 12px;
}

.vext-docs-detail h3,
.vext-docs-detail h4 {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.35;
}

.vext-docs-detail p {
  margin: 0 0 8px;
  color: var(--vext-muted);
  line-height: 1.55;
}

.vext-docs-response-explorer {
  display: block;
}

.vext-docs-response-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
  max-width: 100%;
  overflow-x: auto;
}

.vext-docs-response-tab {
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel);
  color: var(--vext-muted);
  cursor: pointer;
  flex: 0 0 auto;
  font: inherit;
  font-size: 13px;
  padding: 8px 10px;
  text-align: center;
  white-space: nowrap;
}

.vext-docs-response-tab[aria-selected="true"] {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
  font-weight: 650;
}

.vext-docs-response-panel {
  min-width: 0;
}

.vext-docs-metadata {
  margin-top: 8px;
}

.vext-docs-metadata summary {
  cursor: pointer;
  color: var(--vext-muted);
  font-size: 12px;
}

.vext-docs-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
}

.vext-docs-table {
  width: 100%;
  min-width: 620px;
  border-collapse: collapse;
  font-size: 13px;
}

.vext-docs-table th,
.vext-docs-table td {
  border-bottom: 1px solid var(--vext-line);
  padding: 8px 10px;
  text-align: left;
  vertical-align: top;
}

.vext-docs-table th {
  background: var(--vext-panel-soft);
  color: var(--vext-text);
  font-weight: 650;
}

.vext-docs-table tr:last-child td {
  border-bottom: 0;
}

.vext-docs-table td::before {
  content: none;
}

.vext-docs-table code,
.vext-docs-path code {
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
}

.vext-docs-code-section pre {
  margin: 8px 0 0;
  padding: 12px;
  max-width: 100%;
  overflow: auto;
  border-radius: 6px;
  background: var(--vext-code-bg);
  color: var(--vext-code-fg);
}

.vext-docs-tryout {
  margin-top: 12px;
  border-top: 1px dashed var(--vext-line);
  padding-top: 12px;
}

.vext-docs-tryout summary {
  cursor: pointer;
  color: var(--vext-accent);
  font-weight: 600;
}

.vext-docs-tryout-grid {
  display: grid;
  gap: 10px;
  margin-top: 10px;
}

.vext-docs-tryout-target,
.vext-docs-auth-note,
.vext-docs-server-vars,
.vext-docs-custom-server,
.vext-docs-hook-note,
.vext-docs-kv-section,
.vext-docs-code-samples,
.vext-docs-history,
.vext-docs-response-toolbar {
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel-soft);
  padding: 10px;
}

.vext-docs-tryout-target {
  color: var(--vext-muted);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.vext-docs-tryout-tabs,
.vext-docs-sample-tabs {
  display: grid;
  gap: 10px;
}

.vext-docs-tablist {
  display: flex;
  flex-wrap: nowrap;
  gap: 6px;
  align-items: center;
  overflow-x: auto;
  padding-bottom: 2px;
}

.vext-docs-tab {
  min-width: 0;
  color: var(--vext-muted);
}

.vext-docs-tab[aria-selected="true"] {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
  font-weight: 650;
}

.vext-docs-tabpanel {
  min-height: 132px;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel-soft);
  padding: 10px;
}

.vext-docs-tabpanel[hidden] {
  display: none;
}

.vext-docs-server-vars[hidden],
.vext-docs-custom-server[hidden] {
  display: none !important;
}

.vext-docs-tryout-panel-grid {
  display: grid;
  gap: 10px;
}

.vext-docs-tryout-target strong,
.vext-docs-auth-note strong,
.vext-docs-server-vars strong,
.vext-docs-custom-server strong,
.vext-docs-hook-note strong,
.vext-docs-kv-section strong,
.vext-docs-code-samples strong,
.vext-docs-history strong {
  display: block;
  margin-bottom: 8px;
  color: var(--vext-text);
}

.vext-docs-kv-section {
  display: grid;
  gap: 8px;
}

.vext-docs-server-vars,
.vext-docs-custom-server {
  display: grid;
  gap: 8px;
}

.vext-docs-kv-empty {
  margin: 0;
  color: var(--vext-muted);
  font-size: 13px;
  line-height: 1.5;
}

.vext-docs-kv-row {
  display: grid;
  grid-template-columns: minmax(90px, 0.8fr) minmax(120px, 1.2fr) auto;
  gap: 6px;
  align-items: center;
}

.vext-docs-kv-row button,
.vext-docs-tryout-actions button,
.vext-docs-response-toolbar button,
.vext-docs-history button,
.vext-docs-code-samples button {
  min-height: 30px;
}

.vext-docs-tryout-actions,
.vext-docs-response-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.vext-docs-tryout-status {
  min-width: 120px;
  color: var(--vext-muted);
  font-size: 13px;
}

.vext-docs-auth-note,
.vext-docs-hook-note {
  color: var(--vext-muted);
  font-size: 13px;
  line-height: 1.55;
}

.vext-docs-auth-note ul,
.vext-docs-history-list {
  margin: 8px 0 0;
  padding-left: 18px;
}

.vext-docs-auth-note p {
  margin: 8px 0;
}

.vext-docs-auth-note li,
.vext-docs-history-list li {
  margin: 4px 0;
}

.vext-docs-effective-headers {
  margin: 8px 0 0;
  padding: 10px;
  overflow: auto;
  border-radius: 6px;
  background: var(--vext-code-bg);
  color: var(--vext-code-fg);
  font-size: 12px;
  white-space: pre-wrap;
}

.vext-docs-code-samples {
  display: grid;
  gap: 10px;
}

.vext-docs-code-sample {
  display: grid;
  gap: 8px;
}

.vext-docs-code-sample-header {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}

.vext-docs-code-sample pre {
  margin: 0;
  max-width: 100%;
  max-height: 65dvh;
  min-width: 0;
  overflow: auto;
  border-radius: 6px;
  background: var(--vext-code-bg);
  color: var(--vext-code-fg);
  padding: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.vext-docs-code-sample pre.vext-docs-no-wrap { white-space: pre; }
.vext-docs-code-samples, .vext-docs-code-sample, .vext-docs-sample-tabs { min-width: 0; }
.vext-docs-console-dock [data-console-tab="samples"] .vext-docs-console-body > .vext-docs-tabpanels {
  height: 100%; min-height: 220px;
}
.vext-docs-console-dock [data-console-tab="samples"] .vext-docs-tabpanel:not([hidden]) { min-height: 0; }
.vext-docs-console-dock [data-console-tab="samples"] .vext-docs-console-body > .vext-docs-tabpanels > .vext-docs-tabpanel:not([hidden]),
.vext-docs-console-dock .vext-docs-code-samples,
.vext-docs-console-dock .vext-docs-sample-tabs,
.vext-docs-console-dock .vext-docs-sample-tabs > .vext-docs-tabpanels,
.vext-docs-console-dock .vext-docs-sample-tabs .vext-docs-tabpanel:not([hidden]) {
  display: flex; flex: 1; flex-direction: column; min-height: 0;
}
.vext-docs-console-dock [data-console-tab="samples"] .vext-docs-console-body > .vext-docs-tabpanels > .vext-docs-tabpanel:not([hidden]) {
  height: 100%;
}
.vext-docs-console-dock .vext-docs-code-sample { grid-template-rows: auto minmax(0, 1fr); min-height: 0; }
.vext-docs-console-dock .vext-docs-code-sample pre { max-height: none; }
.vext-docs-code-samples > p { margin: 0; }
.vext-docs-history-header { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.vext-docs-history-header > strong { margin: 0 auto 0 0; }
.vext-docs-history-list { list-style: none; padding-inline-start: 0; }
.vext-docs-history-list li {
  padding: 8px;
  border: 1px solid var(--vext-line);
  border-radius: 7px;
  overflow-wrap: anywhere;
}
.vext-docs-history-list li > :is(p, details) { margin: 4px 0; }
.vext-docs-history-list time, .vext-docs-history-list small { color: var(--vext-muted); }
.vext-docs-history-list [data-status="error"] { color: var(--vext-danger); }
.vext-docs-history-list [data-status="success"] { color: var(--vext-accent); }

.vext-docs-history-list button {
  width: 100%;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel);
  color: var(--vext-text);
  cursor: pointer;
  font: inherit;
  padding: 8px 10px;
  text-align: left;
}

.vext-docs-history-list button:hover,
.vext-docs-history-list button:focus-visible {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
}

.vext-docs-tryout label {
  display: grid;
  gap: 5px;
  color: var(--vext-muted);
  font-size: 13px;
}

.vext-docs-tryout input,
.vext-docs-tryout select,
.vext-docs-tryout textarea {
  width: 100%;
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  background: var(--vext-panel);
  padding: 8px 10px;
  color: var(--vext-text);
  font: inherit;
}

.vext-docs-tryout textarea {
  min-height: 76px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
}

.vext-docs-tryout .vext-docs-copy-button {
  border: 1px solid var(--vext-line);
  background: var(--vext-panel);
  color: var(--vext-muted);
}

.vext-docs-tryout-result {
  margin: 8px 0 0;
  padding: 12px;
  overflow: auto;
  border-radius: 6px;
  background: var(--vext-code-bg);
  color: var(--vext-code-fg);
  min-width: 0;
  min-height: 90px;
  max-height: min(65dvh, 520px);
  overflow-wrap: anywhere;
}
.vext-docs-tryout-result > pre {
  margin: 0;
  padding: 0;
  max-height: none;
  overflow: visible;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.vext-docs-tryout-result > pre[data-response-mode="raw"] { white-space: pre; }
.vext-docs-response-toolbar > [aria-pressed="true"],
.vext-docs-body-mode > [aria-pressed="true"] {
  background: var(--vext-accent-soft);
  border-color: var(--vext-accent);
  color: var(--vext-accent);
}
.vext-docs-response-toolbar > .vext-docs-copy-button { margin-inline-start: auto; }
.vext-docs-response-summary { margin: 0; overflow-wrap: anywhere; }
.vext-docs-response-trace pre { max-height: 24dvh; overflow: auto; }
.vext-docs-console-dock [data-console-tab="response"] .vext-docs-console-body > .vext-docs-tabpanels {
  height: 100%;
  min-height: 230px;
}
.vext-docs-console-dock [data-console-tab="response"] .vext-docs-tabpanel:not([hidden]) {
  height: 100%;
  min-height: 0;
}
.vext-docs-console-dock .vext-docs-response-panel {
  height: 100%;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}
.vext-docs-console-dock .vext-docs-tryout-result { min-height: 0; max-height: none; }
}

.vext-docs-load-more {
  width: calc(100% - 44px);
  margin: 4px 22px 26px;
  border: 1px dashed var(--vext-line);
  border-radius: 8px;
  background: var(--vext-panel);
  color: var(--vext-accent);
  cursor: pointer;
  font: inherit;
  font-weight: 650;
  padding: 12px;
}

.vext-docs-load-more:hover,
.vext-docs-load-more:focus-visible {
  background: var(--vext-accent-soft);
}

.vext-docs-nav-button {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--vext-text);
  text-align: left;
  padding: 8px 10px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  cursor: pointer;
}

.vext-docs-nav-button[aria-current="page"] {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
  font-weight: 650;
}

.vext-docs-nav-button:hover,
.vext-docs-nav-button:focus-visible {
  background: var(--vext-accent-soft);
}

.vext-docs-nav-button.is-empty, .vext-docs-overview-card.is-empty { color: var(--vext-muted); }
.vext-docs-nav-category {
  display: flex;
  align-items: stretch;
}

.vext-docs-nav-category > .vext-docs-nav-caret-button {
  width: 21px;
  height: auto;
}

.vext-docs-nav-category > .vext-docs-nav-button {
  min-width: 0;
  padding-left: 0;
}

.vext-docs-nav-tree {
  margin: 2px 0 8px 0;
  padding-left: 16px;
  display: grid;
  gap: 2px;
}

.vext-docs-nav-children {
  margin: 2px 0 8px 10px;
  padding-left: 8px;
  border-left: 1px solid var(--vext-line);
  display: grid;
  gap: 2px;
}

.vext-docs-nav-branch,
.vext-docs-nav-leaf,
.vext-docs-nav-child {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--vext-muted);
  text-align: left;
  padding: 6px 8px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  font-size: 13px;
  line-height: 1.35;
  min-width: 0;
}

.vext-docs-nav-leaf,
.vext-docs-nav-child {
  cursor: pointer;
}

.vext-docs-nav-branch {
  background: var(--vext-panel-soft);
  color: var(--vext-text);
  font-weight: 600;
  cursor: default;
}

.vext-docs-nav-caret-button {
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  padding: 0;
  cursor: pointer;
}

.vext-docs-nav-caret-button:hover,
.vext-docs-nav-caret-button:focus-visible {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
}

.vext-docs-nav-caret {
  width: 0;
  height: 0;
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  border-left: 5px solid currentColor;
  color: var(--vext-muted);
  flex: 0 0 auto;
  transition: transform 120ms ease;
}

.vext-docs-nav-caret-button[aria-expanded="true"] .vext-docs-nav-caret {
  transform: rotate(90deg);
}

.vext-docs-nav-caret-spacer {
  width: 5px;
  flex: 0 0 auto;
}

.vext-docs-nav-leaf-spacer {
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
}

.vext-docs-nav-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.vext-docs-nav-branch .vext-docs-nav-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vext-docs-nav-count {
  flex: 0 0 auto;
  color: var(--vext-muted);
  font-size: 12px;
  font-weight: 500;
}

.vext-docs-nav-method {
  flex: 0 0 auto;
  min-width: 36px;
  color: var(--vext-warn);
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
}

.vext-docs-nav-method[data-method="get"] { color: #39b89c; }
.vext-docs-nav-param {
  color: var(--vext-muted);
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-weight: 500;
}

.vext-docs-mark {
  border-radius: 3px;
  background: var(--vext-mark-bg);
  color: var(--vext-code);
  padding: 0 2px;
}

.vext-docs-overview-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 13px;
  margin-top: 22px;
}

.vext-docs-overview-card {
  justify-content: flex-start;
  gap: 13px;
  border: 1px solid var(--vext-line);
  border-radius: 10px;
  background: var(--vext-nav);
  padding: 15px 16px;
  white-space: normal;
  text-align: left;
  width: 100%;
}

.vext-docs-overview-card strong {
  margin-inline-start: auto;
  color: var(--vext-text);
  font: 600 21px var(--vext-docs-mono);
}
.vext-docs-overview-card .vext-docs-icon { color: var(--vext-accent); width: 19px; height: 19px; }
.vext-docs-overview-card .vext-docs-overview-label { display: flex; align-items: center; gap: 13px; min-width: 0; }
@container vext-docs (max-width: 720px) {
  .vext-docs-overview-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .vext-docs-overview-card { padding: 10px; gap: 7px; }
  .vext-docs-overview-card strong { font-size: 16px; }
  .vext-docs-overview-card .vext-docs-icon { width: 15px; height: 15px; }
}
@container vext-docs (max-width: 420px) {
  .vext-docs-overview-card .vext-docs-icon { display: none; }
}

.vext-docs-overview-card span {
  color: var(--vext-muted);
  font-size: 12px;
}

.vext-docs-project {
  display: grid;
  gap: 12px;
  margin-top: 18px;
  border-top: 1px solid var(--vext-line);
  padding-top: 16px;
}

.vext-docs-project h3 {
  margin: 0;
  font-size: 16px;
}

.vext-docs-command-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.vext-docs-command-group {
  min-width: 0;
  border: 1px solid var(--vext-line);
  border-radius: 8px;
  background: var(--vext-panel);
  padding: 10px;
}

.vext-docs-command-group h4 {
  margin: 0 0 8px;
  font-size: 13px;
}

.vext-docs-command-list {
  display: grid;
  gap: 8px;
}

.vext-docs-command-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: start;
}

.vext-docs-command-main {
  min-width: 0;
  display: grid;
  gap: 4px;
}

.vext-docs-command-main code {
  max-width: 100%;
  overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
}

.vext-docs-command-main span {
  color: var(--vext-muted);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.vext-docs-nav-leaf[aria-current="location"] {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
  font-weight: 650;
}

.vext-docs-nav-branch:hover,
.vext-docs-nav-branch:focus-visible,
.vext-docs-nav-leaf:hover,
.vext-docs-nav-leaf:focus-visible,
.vext-docs-nav-child:hover,
.vext-docs-nav-child:focus-visible {
  background: var(--vext-accent-soft);
  color: var(--vext-accent);
}

.vext-docs-noscript {
  padding: 16px;
}

@media (prefers-reduced-motion: reduce) {
  .vext-docs-operation,
  .vext-docs-code-item,
  .vext-docs-sidebar,
  .vext-docs-resizer::after {
    transition: none;
  }

}

@media (max-width: 980px) {
  .vext-docs-panel {
    padding: 8px 0 12px;
  }

  .vext-docs-code-item {
    margin: 12px 0 18px;
  }

  .vext-docs-method {
    justify-self: start;
    min-width: 72px;
  }

  .vext-docs-section-heading {
    padding-left: 14px;
    padding-right: 14px;
  }

  .vext-docs-response-tabs {
    flex-wrap: wrap;
    overflow-x: visible;
    padding-bottom: 0;
  }

  .vext-docs-response-tab {
    min-width: 0;
    white-space: normal;
  }

  .vext-docs-kv-row {
    grid-template-columns: 1fr;
  }

  .vext-docs-code-sample pre {
    max-width: 100%;
  }

  .vext-docs-table-wrap {
    overflow: visible;
    border: 0;
  }

  .vext-docs-table {
    min-width: 0;
    border-collapse: separate;
    border-spacing: 0;
  }

  .vext-docs-table thead {
    display: none;
  }

  .vext-docs-table tbody,
  .vext-docs-table tr,
  .vext-docs-table td {
    display: block;
    width: 100%;
  }

  .vext-docs-table tr {
    margin-bottom: 10px;
    border: 1px solid var(--vext-line);
    border-radius: 8px;
    background: var(--vext-panel);
    overflow: hidden;
  }

  .vext-docs-table td {
    display: grid;
    grid-template-columns: minmax(88px, 34%) minmax(0, 1fr);
    gap: 10px;
    border-bottom: 1px solid var(--vext-line);
    overflow-wrap: anywhere;
  }

  .vext-docs-table td::before {
    content: attr(data-label);
    color: var(--vext-muted);
    font-weight: 650;
  }

  .vext-docs-table tr:last-child td {
    border-bottom: 1px solid var(--vext-line);
  }

  .vext-docs-table td:last-child {
    border-bottom: 0;
  }

  .vext-docs-load-more {
    width: 100%;
    margin: 4px 0 22px;
  }
}

.vext-docs-panel:has(> .vext-docs-operation) {
  border: 0;
  padding: 0;
  background: transparent;
}

.vext-docs-operation-header { padding-top: 20px; }
.vext-docs-breadcrumb, .vext-docs-titlebar, .vext-docs-breadcrumb-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.vext-docs-breadcrumb { color: var(--vext-muted); font-size: 12px; justify-content: space-between; }
.vext-docs-breadcrumb > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vext-docs-titlebar { flex-wrap: wrap; margin: 12px 0 6px; }
.vext-docs-titlebar .vext-docs-meta { margin: 0; }
.vext-docs-breadcrumb .vext-docs-metadata { margin: 0; }
.vext-docs-breadcrumb .vext-docs-metadata summary { padding: 3px; white-space: nowrap; }
.vext-docs-summary {
  margin: 0;
  color: var(--vext-text);
  font-size: clamp(23px, 2vw, 30px);
  font-weight: 660;
  line-height: 1.42;
  letter-spacing: -.6px;
  overflow-wrap: anywhere;
}
.vext-docs-operation-header > .vext-docs-code-desc {
  margin: 0 0 3px;
  padding: 0;
  border: 0;
  color: var(--vext-muted);
  line-height: 1.7;
}
.vext-docs-auth-badge {
  min-height: 0;
  padding: 2px 7px;
  color: var(--vext-accent);
  background: var(--vext-accent-soft);
  font-size: 12px;
  border: 0;
  border-radius: 5px;
}
.vext-docs-reader-tabs {
  position: sticky;
  top: 0;
  z-index: 4;
  padding-top: 14px;
  background: var(--vext-bg);
}
.vext-docs-operation-route, .vext-docs-route-actions, .vext-docs-example-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}
.vext-docs-operation-route {
  min-height: 54px;
  padding: 9px 11px 9px 15px;
  border: 1px solid var(--vext-line);
  border-radius: 10px;
  background: var(--vext-nav);
  gap: 12px;
}
.vext-docs-operation-route .vext-docs-method {
  padding: 7px 10px;
  min-width: 0;
  min-height: 0;
  font: 700 13px/1 var(--vext-docs-mono);
  border-radius: 5px;
  color: var(--vext-warn);
  background: color-mix(in srgb, var(--vext-warn) 13%, transparent);
}
.vext-docs-operation-route .vext-docs-method[data-method="get"] {
  color: #39b89c;
  background: rgba(16, 200, 178, .1);
}
.vext-docs-operation-route .vext-docs-path {
  flex: 1;
  min-width: 0;
  color: var(--vext-text);
  font: 500 15px/1.6 var(--vext-docs-mono);
  letter-spacing: .1px;
}
.vext-docs-secondary-button { border-color: var(--vext-line); background: var(--vext-panel); }
button.vext-docs-primary-button {
  min-height: 33px;
  color: var(--vext-primary-text);
  background: var(--vext-primary);
  border-color: transparent;
  font-weight: 650;
  padding: 5px 15px;
}
button.vext-docs-primary-button:hover:not(:disabled) {
  color: var(--vext-primary-text);
  background: var(--vext-primary);
  filter: brightness(1.07);
}
.vext-docs-reader-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-top: 10px;
  border-bottom: 1px solid var(--vext-line);
}
.vext-docs-reader-bar > .vext-docs-tablist {
  min-width: 0;
  gap: 26px;
  padding: 0;
  overflow: visible;
}
.vext-docs-reader-bar [data-pair] { min-height: 28px; padding: 3px 7px; font-size: 12px; }
.vext-docs-reader-bar [data-pair][aria-pressed="true"] { color: var(--vext-accent); background: var(--vext-accent-soft); }
.vext-docs-reader-bar > .vext-docs-tablist > .vext-docs-tab {
  padding: 13px 2px 14px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  margin-bottom: -1px;
  background: transparent;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.55;
  flex: none;
}
.vext-docs-reader-bar > .vext-docs-tablist > .vext-docs-tab[aria-selected="true"] {
  border-bottom-color: var(--vext-accent);
  color: var(--vext-accent);
  font-weight: 600;
}
.vext-docs-reader > .vext-docs-tabpanels > .vext-docs-tabpanel {
  min-width: 0;
  min-height: 0;
  border: 0;
  padding: 22px 0 0;
  background: transparent;
}
.vext-docs-response-tabs .vext-docs-tablist { flex-wrap: wrap; }
.vext-docs-response-tabs .vext-docs-tab {
  background: var(--vext-nav);
  border-color: var(--vext-line);
  font: 600 13px var(--vext-docs-mono);
  min-height: 32px;
}
.vext-docs-response-tabs .vext-docs-tab[aria-selected="true"] {
  border-color: var(--vext-accent);
  background: var(--vext-accent-soft);
}
.vext-docs-response-tabs .vext-docs-tabpanels { display: none; }
.vext-docs-reading-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.32fr) minmax(355px, 1fr);
  align-items: start;
  gap: clamp(18px, 2cqw, 32px);
}
.vext-docs-reading-columns > :only-child { grid-column: 1 / -1; }
.vext-docs-reading-examples { position: sticky; top: 142px; min-width: 0; }
.vext-docs-field-header { display: flex; align-items: center; flex-wrap: wrap; gap: 9px; margin-bottom: 10px; }
.vext-docs-field-header h3 { margin: 0 auto 0 0; font-size: 16px; color: var(--vext-text); }
.vext-docs-field-header input {
  max-width: 170px;
  min-width: 0;
  padding: 4px 9px;
  border: 1px solid var(--vext-line);
  border-radius: 8px;
  background: var(--vext-bg);
  color: var(--vext-text);
  font-size: 12px;
}
.vext-docs-field-header input::placeholder { color: var(--vext-weak); }
.vext-docs-field-table .vext-docs-field-copy {
  min-width: 19px;
  margin-inline-start: 3px;
  padding: 0;
  border: 0;
  background: transparent;
  opacity: 0;
}
.vext-docs-field-copy > .vext-docs-icon { width: 13px; height: 13px; }
.vext-docs-field-table tr:hover .vext-docs-field-copy,
.vext-docs-field-table .vext-docs-field-copy:focus-visible,
.vext-docs-field-table .vext-docs-field-copy.is-copied { opacity: 1; }
.vext-docs-reader .vext-docs-detail { margin: 0 0 22px; }
.vext-docs-field-table {
  --vext-docs-row-padding: 11px;
  border: 1px solid var(--vext-line);
  border-radius: 10px;
  overflow: visible;
}
.vext-docs-field-table .vext-docs-table { display: block; min-width: 0; }
.vext-docs-field-table :is(thead, tbody) { display: block; }
.vext-docs-field-table tr {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 40%) minmax(0, 19%) minmax(0, 1fr);
  padding: 0;
  border: 0;
  margin: 0;
}
.vext-docs-field-table.is-two-column tr { grid-template-columns: minmax(0, 62%) minmax(0, 1fr); }
.vext-docs-field-legend { color: var(--vext-muted); font-size: 12px; }
.vext-docs-field-table [data-field-toggle] { width: 26px; min-height: 26px; margin-inline-end: 5px; }
.vext-docs-field-table [data-field-toggle]:focus-visible { outline: 2px solid var(--vext-accent); }
.vext-docs-field-table tr + tr, .vext-docs-field-table tbody { border-top: 1px solid var(--vext-line-soft); }
.vext-docs-field-table :is(td, th) {
  display: block;
  border: 0 !important;
  min-width: 0;
  overflow-wrap: anywhere;
  padding: var(--vext-docs-row-padding) 9px;
}
.vext-docs-field-table th { padding-block: 8px; background: var(--vext-nav); color: var(--vext-muted); font-size: 12px; }
.vext-docs-field-table td::before { content: none; }
.vext-docs-field-table .vext-docs-required-col {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(100%);
  padding: 0;
}
.vext-docs-field-table td:first-child { font: 550 13px/1.5 var(--vext-docs-mono); color: var(--vext-text); }
.vext-docs-field-table td:nth-child(3) { font: 12px/1.6 var(--vext-docs-mono); color: var(--vext-json-other); }
.vext-docs-field-table:not(.is-two-column) td:last-child { padding-inline-end: 11px; font-size: 12.5px; line-height: 1.62; }
.vext-docs-field-table td button { padding: 0 3px; font: inherit; }
.vext-docs-field-table td button[data-field-name] { display: inline; padding: 0; border: 0; text-align: left; white-space: normal; overflow-wrap: anywhere; }
.vext-docs-required-marker { color: var(--vext-danger); margin-inline-start: 3px; }
.vext-docs-example-line.is-highlighted,
.vext-docs-example-line:focus-visible,
.vext-docs-reader tr.is-highlighted { background: var(--vext-accent-soft); }
.vext-docs-example-layout {
  display: grid;
  grid-template-columns: minmax(220px, 26%) minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.vext-docs-example-nav { display: grid; gap: 10px; min-width: 0; }
.vext-docs-example-nav button {
  justify-content: start;
  padding: 11px 12px;
  color: var(--vext-text);
  white-space: normal;
  text-align: start;
}
.vext-docs-example-nav button[aria-pressed="true"] { border-color: var(--vext-accent); background: var(--vext-accent-soft); }
.vext-docs-example-preview {
  min-width: 0;
  border: 1px solid var(--vext-line);
  border-radius: 11px;
  background: var(--vext-panel);
  overflow: hidden;
}
.vext-docs-example-preview > .vext-docs-example-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: space-between;
  min-height: 34px;
  padding: 7px 13px 3px;
}
.vext-docs-no-example {
  margin: 0; padding: 12px 14px; border: 1px solid var(--vext-line); border-radius: 8px;
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px;
}
.vext-docs-example-caption { margin: 0; padding: 9px 14px; font-size: 12.5px; color: var(--vext-muted); }
.vext-docs-example-title { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
.vext-docs-example-title > code { font: 600 12px var(--vext-docs-mono); color: var(--vext-body); overflow-wrap: anywhere; }
.vext-docs-example-title { flex: 1 1 165px; }
.vext-docs-example-picker { display: flex; align-items: center; gap: 7px; min-width: 0; width: 100%; }
.vext-docs-example-picker > span { flex: none; font-size: 12px; color: var(--vext-muted); }
.vext-docs-example-picker > select {
  width: 100%; min-width: 0; min-height: 33px; padding-inline: 10px;
  color: var(--vext-text); background: var(--vext-panel-soft);
  border: 1px solid var(--vext-line); border-radius: 7px; font: inherit;
  text-overflow: ellipsis;
}
.vext-docs-example-picker > select:focus-visible { outline: 2px solid var(--vext-accent); outline-offset: -2px; }
.vext-docs-example-picker-narrow { display: none; }
.vext-docs-operation-description > button,
.vext-docs-operation-description > .vext-docs-description-summary { display: none; }
.vext-docs-example-source { font-size: 11.5px; border-radius: 5px; padding: 2px 7px; color: var(--vext-accent); background: var(--vext-accent-soft); }
.vext-docs-example-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; margin-inline-start: auto; }
.vext-docs-example-tools button { min-height: 26px; font-size: 12px; padding: 3px 7px; }
.vext-docs-example-actions:empty { display: none; }
.vext-docs-example-actions > .vext-docs-example-source + small { margin-inline-end: auto; }
.vext-docs-icon { display: inline-block; width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.vext-docs-icon-only { min-width: 30px; min-height: 30px; padding: 4px; }
#vext-docs-mobile-nav-toggle { padding: 5px; border-radius: 7px; font-size: 13px; }
.vext-docs-icon-only > .vext-docs-control-label { position: absolute; width: 1px; height: 1px; clip-path: inset(100%); overflow: hidden; white-space: nowrap; }
.vext-docs-breadcrumb-tools :is(button, summary) { min-height: 27px; border: 0; background: transparent; }
.vext-docs-operation-route > .vext-docs-copy-button { border: 0; background: transparent; }
.vext-docs-example-actions .vext-docs-primary-button { padding-inline: 12px; min-height: 32px; }
.vext-docs-example-actions { padding: 7px 13px 10px; flex-wrap: wrap; }
.vext-docs-example-actions [data-example-result] { flex-basis: 100%; min-width: 0; border-top: 1px solid var(--vext-line); }
.vext-docs-example-preview pre {
  margin: 0;
  padding: 14px 0;
  border: 0;
  border-top: 1px solid var(--vext-line);
  border-radius: 0;
  position: relative;
  max-height: max(310px, calc(100dvh - 455px));
  overflow: auto;
  background: var(--vext-code-bg);
  color: var(--vext-code-fg);
  font: 13px/1.85 var(--vext-docs-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  counter-reset: vext-docs-line;
}
.vext-docs-reading-examples .vext-docs-example-preview pre { max-height: max(260px, calc(100dvh - 490px)); }
.vext-docs-example-preview pre.vext-docs-no-wrap { white-space: pre; }
.vext-docs-example-preview:has(> .vext-docs-example-actions:empty) > .vext-docs-example-toolbar {
  min-height: 44px;
  border-bottom: 1px solid var(--vext-line);
}
.vext-docs-example-preview:has(> .vext-docs-example-actions:empty) > pre { border-top: 0; }
.vext-docs-example-line { counter-increment: vext-docs-line; }
.vext-docs-example-line::before {
  content: counter(vext-docs-line);
  width: 30px;
  display: inline-block;
  margin-right: 15px;
  color: var(--vext-weak);
  text-align: right;
  font-size: 11px;
  user-select: none;
}
.vext-docs-token-key { color: var(--vext-json-key); }
.vext-docs-token-string { color: var(--vext-json-string); }
.vext-docs-token-number { color: var(--vext-json-number); }
.vext-docs-token-other { color: var(--vext-json-other); }
:root[data-vext-docs-density="compact"] .vext-docs-operation-header { padding-top: 8px; }
:root[data-vext-docs-density="compact"] .vext-docs-operation-route { min-height: 45px; padding-block: 6px; }
:root[data-vext-docs-density="compact"] .vext-docs-reader-bar > .vext-docs-tablist > button { padding-block: 10px; }
:root[data-vext-docs-density="compact"] .vext-docs-field-table { --vext-docs-row-padding: 6px; }
@media (min-width: 1650px) {
  .vext-docs-field-table { --vext-docs-row-padding: 13px; }
  .vext-docs-field-table td:is(:first-child, :last-child) { font-size: 14px; }
  .vext-docs-field-table td:nth-child(3) { font-size: 13px; }
}
@container vext-docs (max-width: 930px) {
  .vext-docs-reading-columns { display: block; }
  .vext-docs-reading-examples, .vext-docs-reader [data-pair] { display: none; }
}
@container vext-docs (max-width: 760px) {
  .vext-docs-document { padding-inline: 18px; }
  .vext-docs-titlebar .vext-docs-summary { font-size: 23px; }
  .vext-docs-operation-route { gap: 7px; }
  .vext-docs-operation-route .vext-docs-method { font-size: 12px; padding: 6px 7px; }
  .vext-docs-operation-route .vext-docs-icon { width: 14px; }
  .vext-docs-example-layout { display: block; }
  .vext-docs-operation-description > button { display: inline-flex; margin-block: 4px 8px; }
  .vext-docs-operation-description:not(.is-expanded) > .vext-docs-code-desc,
  .vext-docs-operation-description.is-expanded > .vext-docs-description-summary { display: none; }
  .vext-docs-operation-description:not(.is-expanded) > .vext-docs-description-summary {
    display: block; margin: 4px 0; overflow-wrap: anywhere;
  }
  .vext-docs-example-nav { display: flex; margin-bottom: 10px; flex-wrap: wrap; }
  .vext-docs-example-nav button { padding: 8px; font-size: 12px; }
  .vext-docs-example-layout:has(.vext-docs-example-picker-narrow) > .vext-docs-example-nav,
  .vext-docs-example-picker-narrow + .vext-docs-example-name { display: none; }
  .vext-docs-example-picker.vext-docs-example-picker-narrow { display: flex; }
  .vext-docs-reader-bar > .vext-docs-tablist { width: 100%; justify-content: space-between; gap: 4px; }
  .vext-docs-reader-tabs .vext-docs-tab .vext-docs-icon { display: none; }
  .vext-docs-operation-header { padding-top: 13px; }
  .vext-docs-operation-route .vext-docs-path { font-size: 13px; }
}
@container vext-docs (max-width: 620px) {
  html[lang="en"] .vext-docs-reader-bar > .vext-docs-tablist {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 10px;
  }
  html[lang="en"] .vext-docs-reader-bar > .vext-docs-tablist > .vext-docs-tab {
    padding: 9px 0;
    white-space: normal;
    text-align: center;
    font-size: 12px;
  }
}
@container vext-docs (max-width: 565px) {
  .vext-docs-document { padding-inline: 14px; }
  .vext-docs-reader-tabs { padding-top: 10px; }
  .vext-docs-reader-bar { margin-top: 5px; }
  .vext-docs-breadcrumb-tools :is(button, summary) { min-height: 26px; }
  .vext-docs-operation-header > .vext-docs-code-desc { font-size: 13px; }
  .vext-docs-example-preview pre { font-size: 12px; max-height: max(320px, calc(100dvh - 420px)); }
  .vext-docs-example-line::before { width: 24px; margin-right: 9px; }
  .vext-docs-titlebar .vext-docs-summary { font-size: 22px; }
  .vext-docs-breadcrumb-tools { gap: 2px; }
  .vext-docs-operation-route { flex-wrap: wrap; padding: 8px 9px; gap: 6px; }
  .vext-docs-route-actions { flex-basis: 100%; }
  .vext-docs-route-actions button { flex: 1; min-height: 31px; font-size: 12px; }
  .vext-docs-reader-bar > .vext-docs-tablist > .vext-docs-tab { padding-block: 12px; font-size: 13px; flex: 0 1 auto; }
  .vext-docs-field-table thead { position: absolute; clip-path: inset(100%); width: 1px; height: 1px; }
  .vext-docs-field-table tr { grid-template-columns: minmax(0, 1fr) minmax(0, max-content); }
  .vext-docs-field-table td { padding-block: 11px 2px; }
  .vext-docs-field-table .vext-docs-field-copy { opacity: 1; }
  .vext-docs-field-table td:last-child { grid-column: 1 / -1; padding: 2px 12px 10px; }
  .vext-docs-reader > .vext-docs-tabpanels > .vext-docs-tabpanel { padding-top: 16px; }
}
@media (max-width: 720px) {
  .vext-docs-titlebar .vext-docs-summary { font-size: 22px; }
}

/* The same editor is docked on wide layouts and sits in the reader on narrow layouts. */
.vext-docs-console-dock {
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--vext-line);
  background: var(--vext-nav);
}
@media (min-width: 1280px) {
  .vext-docs-layout:has(> .vext-docs-console-dock:not([hidden])) {
    grid-template-columns: var(--vext-docs-sidebar-width, 288px) 0 minmax(0, 1fr) clamp(445px, 35vw, 605px);
  }
  .vext-docs-layout.vext-docs-nav-collapsed:has(> .vext-docs-console-dock:not([hidden])) {
    grid-template-columns: minmax(0, 1fr) clamp(445px, 35vw, 605px);
  }
}
.vext-docs-tryout:not([open]) { display: none; }
.vext-docs-tryout[open] {
  margin: 12px 0 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
.vext-docs-tryout[open] { position: relative; }
.vext-docs-console-dock .vext-docs-tryout[open] { margin: 0; height: 100%; overflow: hidden; }
.vext-docs-tryout > summary {
  position: absolute;
  inset-block-start: 0;
  inset-inline-end: 0;
  z-index: 3;
  min-height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px;
  color: var(--vext-muted);
  border-radius: 7px;
  border: 1px solid transparent;
  font-size: 13px;
  font-weight: 400;
}
.vext-docs-tryout > summary::-webkit-details-marker { display: none; }
.vext-docs-console-dock .vext-docs-tryout > summary {
  inset-block-start: 17px;
  inset-inline-end: 18px;
  width: 30px;
}
.vext-docs-console-dock .vext-docs-tryout > summary .vext-docs-control-label {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(100%);
  overflow: hidden;
}
.vext-docs-tryout-grid { display: flex; flex-direction: column; gap: 0; min-height: 0; margin: 0; }
.vext-docs-console-dock .vext-docs-tryout-grid { height: calc(100dvh - var(--vext-docs-top)); }
.vext-docs-console-fixed { flex: none; min-width: 0; }
.vext-docs-console-title {
  display: flex; align-items: center; gap: 6px;
  margin: 0; padding-inline-end: 110px; min-height: 30px; color: var(--vext-text); font-size: 16px;
}
.vext-docs-console-dock .vext-docs-console-fixed { padding: 17px 18px 0; }
.vext-docs-console-route {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 39px;
  margin-top: 6px;
  font-size: 12px;
}
.vext-docs-console-dock .vext-docs-console-route {
  margin-top: 13px;
  padding: 7px 10px;
  border: 1px solid var(--vext-line);
  border-radius: 10px;
  background: var(--vext-bg);
}
.vext-docs-console-route .vext-docs-method {
  font: 700 11px/1 var(--vext-docs-mono);
  min-height: 0;
  min-width: 0;
  padding: 4px 6px;
  color: var(--vext-warn);
  background: color-mix(in srgb, var(--vext-warn) 13%, transparent);
}
.vext-docs-console-route .vext-docs-method[data-method="get"] { color: #39b89c; background: rgba(16, 200, 178, .1); }
.vext-docs-console-route .vext-docs-tryout-target {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font: 12px/1.55 var(--vext-docs-mono);
  overflow-wrap: anywhere;
}
.vext-docs-console-route .vext-docs-copy-button { border-color: transparent; background: transparent; }
.vext-docs-console-summary {
  display: flex; align-items: center; justify-content: space-between; gap: 4px;
  min-width: 0; padding: 6px 12px; border-bottom: 1px solid var(--vext-line);
}
.vext-docs-console-summary > :first-child {
  min-width: 0; text-align: start; white-space: normal; overflow-wrap: anywhere;
}
.vext-docs-console-summary > :last-child { flex: none; color: var(--vext-accent); }
.vext-docs-console-summary > button {
  min-height: 26px; padding: 3px 7px; border-color: transparent; background: transparent; font-size: 12px;
}
.vext-docs-console-body > .vext-docs-console-environment { display: none; }
.vext-docs-console-environment {
  display: grid;
  gap: 7px;
  min-width: 0;
}

.vext-docs-console-environment > label {
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
}
.vext-docs-console-environment > p { margin: 0; color: var(--vext-muted); font-size: 12px; }
.vext-docs-console-environment input,
.vext-docs-console-environment select {
  width: 100%; min-width: 0; padding: 7px 10px;
  background: var(--vext-code-bg); color: var(--vext-text);
  border: 1px solid var(--vext-line); border-radius: 7px; font: inherit;
}
.vext-docs-console-fixed > .vext-docs-tablist {
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 5px;
  margin-top: 11px;
  border-bottom: 1px solid var(--vext-line);
  padding: 0;
  flex: none;
  overflow: visible;
}
.vext-docs-console-fixed > .vext-docs-tablist > .vext-docs-tab {
  padding: 9px 2px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: transparent;
  line-height: 1.55;
}
.vext-docs-console-fixed > .vext-docs-tablist > .vext-docs-tab[aria-selected="true"] {
  border-bottom-color: var(--vext-accent);
  color: var(--vext-accent);
  background: transparent;
}
.vext-docs-console-body { padding-block: 15px 16px; min-width: 0; }
.vext-docs-console-dock .vext-docs-console-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px 19px 24px;
}
.vext-docs-console-body > .vext-docs-tabpanels > .vext-docs-tabpanel { padding: 0; border: 0; background: transparent; }
.vext-docs-request-fields { display: grid; gap: 13px; }
.vext-docs-tryout .vext-docs-request-fields label { gap: 6px; }
.vext-docs-tryout .vext-docs-request-fields input { padding: 7px 10px; border-radius: 7px; background: var(--vext-code-bg); }
.vext-docs-request-fields > p { margin: 0; color: var(--vext-muted); font-size: 12.5px; line-height: 1.65; }
.vext-docs-request-fields > p:has(.vext-docs-icon) { display: flex; align-items: flex-start; gap: 7px; }
.vext-docs-request-fields > p .vext-docs-icon { width: 14px; height: 14px; margin-top: 3px; }
.vext-docs-body-examples { display: grid; gap: 13px; }
.vext-docs-body-examples small { color: var(--vext-muted); font-size: 12px; }
.vext-docs-body-examples > div { display: flex; flex-wrap: wrap; gap: 5px; }
.vext-docs-body-examples button {
  min-height: 28px;
  padding: 3px 7px;
  font-size: 12px;
  white-space: normal;
}
.vext-docs-body-media {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  margin: 0; font-size: 14px;
}
.vext-docs-body-mode { display: flex; flex-wrap: wrap; gap: 5px; }
.vext-docs-body-media > code {
  padding: 2px 7px; border-radius: 5px; background: var(--vext-panel-soft);
  color: var(--vext-muted); font: 500 11.5px/1.55 var(--vext-docs-font);
  overflow-wrap: anywhere;
}
.vext-docs-body-panel:has(> .vext-docs-body-media) { gap: 13px; }
.vext-docs-tryout-actions {
  position: sticky;
  bottom: 0;
  z-index: 2;
  margin: auto 0 0;
  padding: 10px 0;
  border-top: 1px solid var(--vext-line);
  background: var(--vext-nav);
  flex: none;
}
.vext-docs-tryout-actions button.vext-docs-primary-button { margin-inline-start: auto; padding-inline: 12px; }
.vext-docs-tryout-status { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.vext-docs-console-dock .vext-docs-tryout-actions { padding: 13px 17px; }
.vext-docs-tryout .vext-docs-request-fields input[type="file"] {
  min-width: 0;
  border-radius: 7px;
  padding: 4.5px 10px;
  background: var(--vext-code-bg);
  font: 13px/1.55 var(--vext-docs-font);
}
.vext-docs-tryout input[type="file"]::file-selector-button {
  font: inherit;
  color: var(--vext-text);
  border: 1px solid var(--vext-line);
  border-radius: 6px;
  padding: 2px 8px;
  background: var(--vext-panel-soft);
}
.vext-docs-tryout input[type="file"]:not(:disabled)::file-selector-button:hover {
  border-color: var(--vext-muted);
  cursor: pointer;
}
.vext-docs-tryout input[type="file"]:focus-visible::file-selector-button { border-color: var(--vext-accent); }
.vext-docs-tryout input[type="file"]:disabled::file-selector-button { opacity: .55; }
.vext-docs-tryout textarea { min-height: clamp(190px, 35vh, 500px); }
.vext-docs-file-error:not([hidden]) { color: var(--vext-danger); }
.vext-docs-file-summary { display: block; color: var(--vext-muted); font-size: 12px; overflow-wrap: anywhere; }
.vext-docs-layout:has(.vext-docs-tryout[open]) [data-pair] { display: none; }
@media (max-width: 1279px) {
  .vext-docs-operation-body:has(> .vext-docs-tryout[open]) .vext-docs-reader { display: none; }
  .vext-docs-tryout[open] > summary { color: var(--vext-accent); border-color: var(--vext-line); }
  .vext-docs-tryout[open] .vext-docs-console-route { flex-wrap: wrap; }
  .vext-docs-console-route > span:first-child { white-space: nowrap; }
  .vext-docs-tryout-grid { min-height: 400px; }
  .vext-docs-tryout-actions { padding-inline: 2px; }
}
@container vext-docs (max-width: 620px) {
  .vext-docs-operation-body:has(> .vext-docs-tryout[open]) .vext-docs-titlebar {
    margin-top: 5px;
    min-height: 33px;
  }
  .vext-docs-operation-body:has(> .vext-docs-tryout[open]) .vext-docs-breadcrumb-tools :is(button, summary) {
    min-height: 27px;
  }
  .vext-docs-console-route .vext-docs-tryout-target { line-height: 1.6; }
  .vext-docs-console-fixed > .vext-docs-tablist { column-gap: 3px; }
}
@container vext-docs (max-width: 565px) {
  .vext-docs-request-fields > p { font-size: 12px; }
}
@media (max-width: 720px) {
  .vext-docs-console-fixed > .vext-docs-tablist > .vext-docs-tab { font-size: 12px; padding-block: 7px; }
}
.vext-docs-kv-row {
  grid-template-columns: auto minmax(0, 0.8fr) minmax(0, 1.2fr) auto;
}

.vext-docs-kv-row > input[type="checkbox"] {
  width: auto;
  margin: 0;
}

.vext-docs-model-fields { overflow: auto; }
.vext-docs-model-fields > .vext-docs-table { min-width: 760px; }
@media (max-width: 980px) {
  .vext-docs-model-fields > .vext-docs-table { display: table; }
  .vext-docs-model-fields .vext-docs-table thead { display: table-header-group; }
  .vext-docs-model-fields .vext-docs-table tbody { display: table-row-group; }
  .vext-docs-model-fields .vext-docs-table tr { display: table-row; }
  .vext-docs-model-fields .vext-docs-table td { display: table-cell; }
  .vext-docs-model-fields .vext-docs-table td::before { content: none; }
}
.vext-docs-reader .vext-docs-table td {
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.vext-docs-kv-row:has(> input[type="checkbox"]:not(:checked)) > :not([type="checkbox"]) { opacity: .72; }
.vext-docs-example-actions [aria-pressed="true"] {
  color: var(--vext-accent);
  border-color: var(--vext-accent);
}


`;

export const VEXT_DOCS_FAVICON_SVG: string = VEXT_FAVICON_SVG;

export const VEXT_DOCS_APP_JS: string = `
(() => {
  const configEl = document.getElementById("vext-docs-config");
  const rootEl = document.getElementById("vext-docs-root");
  const statusEl = document.getElementById("vext-docs-status");
  const panelEl = document.getElementById("vext-docs-panel");
  const navEl = document.getElementById("vext-docs-nav");
  const searchEl = document.getElementById("vext-docs-search");
  const contentEl = document.querySelector(".vext-docs-content");
  const sidebarEl = document.querySelector(".vext-docs-sidebar");
  const mobileNavButton = document.getElementById("vext-docs-mobile-nav-toggle");
  const headerEl = document.querySelector(".vext-docs-header");
  const searchToolsEl = document.querySelector(".vext-docs-sidebar-tools");
  const docOptionsEl = document.getElementById("vext-docs-preferences");
  const layoutEl = document.querySelector(".vext-docs-layout");
  const resizerEl = document.getElementById("vext-docs-resizer");
  const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "trace"];
  const MOBILE_NAV_MEDIA_QUERY = "(max-width: 980px)";
  const OPERATION_RENDER_CHUNK_SIZE = 40;
  const SIDEBAR_WIDTH_STORAGE_KEY = "vext-docs-sidebar-width";
  const THEME_STORAGE_KEY = "vext-docs-theme";
  const DENSITY_STORAGE_KEY = "vext-docs-density";
  const REQUEST_HISTORY_STORAGE_KEY = "vext-docs-request-history";
  const CUSTOM_SERVER_VALUE = "__vext_docs_custom_server__";
  const SAME_ORIGIN_SERVER_VALUE = "";
  const SIDEBAR_MIN_WIDTH = 235;
  const SIDEBAR_MAX_WIDTH = 410;
  const SIDEBAR_DEFAULT_WIDTH = 288;
  const VIEW_FILTERS = [
    ["all", "All"],
    ["backend-api", "HTTP API"],
    ["frontend-route", "Pages"],
    ["service", "Services"],
    ["utils", "Utils"],
    ["model", "Models"],
    ["component", "Components"],
    ["plugin", "Plugins"],
    ["middleware", "Middlewares"],
    ["job", "Jobs"],
  ];
  const OPTIONAL_CODE_VIEWS = [
    ["locale", "Locales"],
    ["config", "Config"],
    ["style", "Styles"],
    ["preload", "Preload"],
  ];
  const codeViews = () => [...VIEW_FILTERS.slice(3), ...OPTIONAL_CODE_VIEWS];
  const PROJECT_SCRIPT_GROUPS = [
    ["development", "Development"],
    ["production", "Production"],
    ["verification", "Verification"],
  ];

  const readConfig = () => {
    if (!configEl || !configEl.textContent) return null;
    try {
      return JSON.parse(configEl.textContent);
    } catch {
      return null;
    }
  };

  const clear = (node) => {
    while (node.firstChild) node.removeChild(node.firstChild);
  };

  const text = (value) => String(value ?? "");
  const chineseText = ${JSON.stringify(docsChineseText)};
  const uiBindings = new WeakMap();
  const iconLabels = new WeakMap();
  let language = document.documentElement.lang === "zh-CN" ? "zh-CN" : "en";
  const translateUi = (key) => language === "zh-CN" && Object.hasOwn(chineseText, key) ? chineseText[key] : key;
  const uiMessage = (key, ...values) => () => translateUi(key).replace(/\\{(\\d+)\\}/gu, (_, index) => text(values[index]));
  const uiError = (key, ...values) => {
    const message = uiMessage(key, ...values);
    return Object.assign(new Error(message()), {uiMessage: message});
  };
  const applyUiLabel = (node, attribute, value) => {
    const label = typeof value === "function" ? value() : translateUi(value);
    if (attribute === "text") (iconLabels.get(node) || node).textContent = label;
    else node.setAttribute(attribute, label);
  };
  const labelUi = (node, key, attribute = "text") => {
    const labels = uiBindings.get(node) || new Map();
    labels.set(attribute, key);
    uiBindings.set(node, labels);
    node.dataset.vextDocsL10n = "";
    applyUiLabel(node, attribute, key);
    return node;
  };
  const addControlIcon = (node, shape, iconOnly = false) => {
    const shapes = {
      menu: "M3 4h18v16H3z M9 4v16",
      settings: "M3 6h18 M3 12h18 M3 18h18 M8 4v4 M16 10v4 M11 16v4",
      terminal: "M3 4h18v16H3z M7 8l4 4-4 4 M13 16h4",
      code: "M9 7l-5 5 5 5 M15 7l5 5-5 5",
      copy: "M8 8h12v12H8z M16 8V4H4v12h4",
      link: "M9 15l6-6 M7 17l-1 1a3 3 0 01-4-4l5-5a3 3 0 014 0 M17 7l1-1a3 3 0 014 4l-5 5a3 3 0 01-4 0",
      lock: "M5 10h14v11H5z M8 10V7a4 4 0 018 0v3",
      close: "M5 5l14 14 M19 5L5 19",
      check: "M5 12l4 4L19 6",
      fold: "m8 8 4-4 4 4 M4 12h16 m-12 4 4 4 4-4",
      rows: "M4 6h16 M4 12h16 M4 18h16",
      info: "M12 11v5 M12 8h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
      server: "M3 4h18v6H3z M3 14h18v6H3z M7 7h1 M7 17h1",
      file: "M6 3h8l4 4v14H6z M13 3v5h5 M9 12h6 M9 16h6",
      play: "M7 4l13 8-13 8z",
    };
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("class", "vext-docs-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(namespace, "path");
    path.setAttribute("d", shapes[shape]);
    svg.appendChild(path);
    const label = document.createElement("span");
    label.className = "vext-docs-control-label";
    label.textContent = node.textContent;
    node.replaceChildren(svg, label);
    iconLabels.set(node, label);
    node.classList.toggle("vext-docs-icon-only", iconOnly);
    return node;
  };
  const languageKey = () => "vext-docs-language:" + (config.path || config.docsPath || location.pathname);
  const projectLanguage = () => config.ui?.language === "zh-CN" ? "zh-CN" : "en";
  const personalLanguage = () => readStoredChoice(languageKey(), ["en", "zh-CN"], "");
  const updateLanguage = (value) => {
    language = value || projectLanguage();
    document.documentElement.lang = language;
    for (const element of document.querySelectorAll("[data-vext-docs-l10n]")) {
      for (const [attribute, key] of uiBindings.get(element) || []) applyUiLabel(element, attribute, key);
    }
  };

  const isDeclaredModel = (doc) => doc && doc.kind === "model" && doc.model && typeof doc.model.sourceId === "string";

  const clampSidebarWidth = (value) => Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));

  const currentSidebarWidth = () => {
    if (!sidebarEl) return SIDEBAR_DEFAULT_WIDTH;
    return clampSidebarWidth(sidebarEl.getBoundingClientRect().width || SIDEBAR_DEFAULT_WIDTH);
  };

  const applySidebarWidth = (value) => {
    if (!rootEl) return;
    rootEl.style.setProperty("--vext-docs-sidebar-width", clampSidebarWidth(value) + "px");
  };

  const readStoredSidebarWidth = () => {
    try {
      const rawValue = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (rawValue == null || rawValue === "") return 0;
      const value = Number(rawValue);
      return Number.isFinite(value) ? clampSidebarWidth(value) : 0;
    } catch {
      return 0;
    }
  };

  const writeStoredSidebarWidth = (value) => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clampSidebarWidth(value)));
    } catch {
      // Ignore storage errors in locked-down browsers.
    }
  };

  const setupSidebarResize = () => {
    if (!rootEl || !sidebarEl || !resizerEl) return;
    const storedWidth = readStoredSidebarWidth();
    if (storedWidth) applySidebarWidth(storedWidth);

    let activePointerId = null;
    let startX = 0;
    let startWidth = 0;

    const updateWidth = (width) => {
      const nextWidth = clampSidebarWidth(width);
      applySidebarWidth(nextWidth);
      resizerEl.setAttribute("aria-valuenow", String(nextWidth));
      return nextWidth;
    };

    resizerEl.setAttribute("aria-valuemin", String(SIDEBAR_MIN_WIDTH));
    resizerEl.setAttribute("aria-valuemax", String(SIDEBAR_MAX_WIDTH));
    resizerEl.setAttribute("aria-valuenow", String(currentSidebarWidth()));

    const handlePointerMove = (event) => {
      if (activePointerId !== event.pointerId) return;
      updateWidth(startWidth + event.clientX - startX);
    };

    const finishResize = (event) => {
      if (activePointerId !== event.pointerId) return;
      const width = currentSidebarWidth();
      writeStoredSidebarWidth(width);
      if (resizerEl.hasPointerCapture(event.pointerId)) resizerEl.releasePointerCapture(event.pointerId);
      document.documentElement.classList.remove("vext-docs-resizing");
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", finishResize);
      document.removeEventListener("pointercancel", finishResize);
      activePointerId = null;
    };

    resizerEl.addEventListener("pointerdown", (event) => {
      if (window.matchMedia(MOBILE_NAV_MEDIA_QUERY).matches) return;
      activePointerId = event.pointerId;
      startX = event.clientX;
      startWidth = currentSidebarWidth();
      resizerEl.setPointerCapture(event.pointerId);
      document.addEventListener("pointermove", handlePointerMove);
      document.addEventListener("pointerup", finishResize);
      document.addEventListener("pointercancel", finishResize);
      document.documentElement.classList.add("vext-docs-resizing");
      event.preventDefault();
    });

    resizerEl.addEventListener("dblclick", () => {
      try {
        localStorage.removeItem(SIDEBAR_WIDTH_STORAGE_KEY);
      } catch {
        // Ignore storage errors in locked-down browsers.
      }
      updateWidth(SIDEBAR_DEFAULT_WIDTH);
    });

    resizerEl.addEventListener("pointermove", handlePointerMove);
    resizerEl.addEventListener("pointerup", finishResize);
    resizerEl.addEventListener("pointercancel", finishResize);
    resizerEl.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const delta = event.key === "ArrowRight" ? 12 : -12;
      const width = updateWidth(currentSidebarWidth() + delta);
      writeStoredSidebarWidth(width);
      event.preventDefault();
    });
  };

  const closeMobileNavigation = () => {
    if (!rootEl || !mobileNavButton || !sidebarEl) return;
    rootEl.classList.remove("vext-docs-nav-open");
    mobileNavButton.setAttribute("aria-expanded", "false");

  };

  const openMobileNavigation = () => {
    if (!rootEl || !mobileNavButton || !sidebarEl) return;
    rootEl.classList.add("vext-docs-nav-open");
    mobileNavButton.setAttribute("aria-expanded", "true");
    searchEl?.focus({preventScroll: true});
  };

  const escapeDetails = (details) => {
    details.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !details.open || event.defaultPrevented) return;
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus({preventScroll: true});
    });
  };

  const setupMobileNavigation = () => {
    if (!rootEl || !mobileNavButton || !sidebarEl) return;
    const media = window.matchMedia(MOBILE_NAV_MEDIA_QUERY);

    mobileNavButton.addEventListener("click", () => {
      if (!media.matches) {
        const collapsed = layoutEl.classList.toggle("vext-docs-nav-collapsed");
        mobileNavButton.setAttribute("aria-expanded", String(!collapsed));
      } else if (rootEl.classList.contains("vext-docs-nav-open")) {
        closeMobileNavigation();
      } else {
        openMobileNavigation();
      }
    });
    const close = sidebarEl.querySelector(".vext-docs-sidebar-close");
    if (close) {
      labelUi(close, "Back to docs");
      close.addEventListener("click", () => {
        closeMobileNavigation();
        mobileNavButton.focus({preventScroll: true});
      });
    }

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented && rootEl.classList.contains("vext-docs-nav-open")) {
        closeMobileNavigation();
        mobileNavButton.focus({preventScroll: true});
      }
    });

    if (!media.matches) mobileNavButton.setAttribute("aria-expanded", "true");
    const handleViewportChange = () => {
      closeMobileNavigation();
      if (!media.matches) mobileNavButton.setAttribute("aria-expanded", String(!layoutEl.classList.contains("vext-docs-nav-collapsed")));
    };
    if (media.addEventListener) {
      media.addEventListener("change", handleViewportChange);
    } else if (media.addListener) {
      media.addListener(handleViewportChange);
    }
  };

  const readStoredChoice = (key, allowed, fallback) => {
    try {
      const value = localStorage.getItem(key);
      return allowed.includes(value) ? value : fallback;
    } catch {
      return fallback;
    }
  };

  const writeStoredChoice = (key, value) => {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      // Ignore storage errors in locked-down browsers.
    }
  };

  const applyThemeAndDensity = (theme, density) => {
    document.documentElement.setAttribute("data-vext-docs-theme", theme);
    document.documentElement.setAttribute("data-vext-docs-density", density);
  };

  const renderSourceSwitcher = () => {
    const header = headerEl;
    if (!header) return;
    if (!hasMultipleSources()) {
      if (sourceSwitcherEl) {
        sourceSwitcherEl.remove();
        sourceSwitcherEl = null;
      }
      return;
    }
    if (!sourceSwitcherEl) {
      sourceSwitcherEl = document.createElement("div");
      sourceSwitcherEl.className = "vext-docs-source-switcher";
      labelUi(sourceSwitcherEl, "Documentation sources", "aria-label");
      header.insertBefore(sourceSwitcherEl, header.querySelector(".vext-docs-header-actions"));
    }
    clear(sourceSwitcherEl);
    for (const source of state.sources) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vext-docs-source-button";
      button.textContent = source.operationCount
        ? source.label + " (" + source.operationCount + ")"
        : source.label;
      button.setAttribute("aria-pressed", source.id === state.activeSourceId ? "true" : "false");
      if (source.description) button.title = source.description;
      button.addEventListener("click", () => switchSource(source.id));
      sourceSwitcherEl.appendChild(button);
    }
  };

  const switchSource = (sourceId) => {
    if (!sourceId || sourceId === state.activeSourceId) return;
    captureSourceState();
    for (const console of operationConsoles()) console.saveDraft?.();
    clearActiveAuth();
    state.activeSourceId = sourceId;
    applySourceState(sourceId);
    history.pushState(null, "", linkForAnchor(state.anchor));
    renderSourceSwitcher();
    closeMobileNavigation();
    loadDocsForActiveSource();
  };

  let preferenceTrigger = null;
  let preferenceScroll = 0;
  let preferenceFrame;
  let preferenceTabs;
  let refreshAuthorization = () => {};
  const preferenceViews = new Map();
  const preferenceOrder = ["vext-docs-auth", "vext-docs-server-settings", "vext-docs-display-settings"];
  const currentSettingsConsole = () => activeConsole || panelEl.querySelector(".vext-docs-tryout");
  const renderPreferenceTabs = () => {
    if (!preferenceFrame) return;
    preferenceFrame.hidden = !preferenceFrame.querySelector("details[open]");
    const available = preferenceOrder.map((id) => preferenceViews.get(id))
      .filter(view => view?.panel.isConnected &&
        (view.panel.id !== "vext-docs-server-settings" || currentSettingsConsole() || hasMultipleSources()));
    for (const view of preferenceViews.values()) view.tab.hidden = !available.includes(view);
    for (const view of available) {
      view.tab.setAttribute("aria-selected", String(view.panel.open));
      view.tab.tabIndex = view.panel.open ? 0 : -1;
      view.tab.onkeydown = (event) => {
        const index = available.indexOf(view);
        const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: available.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        available[(next + available.length) % available.length].tab.click();
      };
    }
  };
  const openPreference = (panel, trigger, {fromTab = false} = {}) => {
    closeMobileNavigation();
    closeSpecPreview();
    const previous = preferenceFrame?.querySelector("details[open]");
    if (previous === panel) {
      if (!fromTab) panel.open = false;
      return;
    }
    if (previous) {
      previous.closeView?.();
      previous.open = false;
    } else preferenceScroll = contentEl.scrollTop;
    if (!fromTab) preferenceTrigger = trigger;
    panel.openView?.();
    panel.open = true;
    renderPreferenceTabs();
    contentEl.scrollTop = 0;
    const focus = fromTab ? preferenceViews.get(panel.id)?.tab : panel.querySelector("summary");
    focus?.focus({preventScroll: true});
  };
  const bindPreference = (panel, trigger, text) => {
    if (!preferenceFrame) {
      preferenceFrame = document.createElement("section");
      preferenceFrame.className = "vext-docs-preference-frame";
      preferenceFrame.hidden = true;
      preferenceTabs = document.createElement("div");
      preferenceTabs.className = "vext-docs-preference-tabs";
      preferenceTabs.setAttribute("role", "tablist");
      labelUi(preferenceTabs, "Settings", "aria-label");
      preferenceTabs.addEventListener("keydown", (event) => {
        const opened = preferenceFrame.querySelector("details[open]");
        if (event.key !== "Escape" || !opened) return;
        event.preventDefault();
        opened.open = false;
      });
      const caption = labelUi(document.createElement("p"), "Documentation settings");
      caption.className = "vext-docs-preference-caption";
      preferenceFrame.append(caption, preferenceTabs);
      docOptionsEl.appendChild(preferenceFrame);
    }
    const savedTab = preferenceViews.get(panel.id)?.tab;
    addControlIcon(panel.querySelector("summary"), "close");
    const tab = savedTab || createSecondaryButton(text, (event) => {
      openPreference(preferenceViews.get(panel.id).panel, event.currentTarget, {fromTab: true});
    });
    tab.id = panel.id + "-tab";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panel.id);
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    preferenceViews.set(panel.id, {panel, tab});
    for (const id of preferenceOrder) {
      const entry = preferenceViews.get(id);
      if (entry) preferenceTabs.appendChild(entry.tab);
    }
    trigger?.setAttribute("aria-controls", panel.id);
    trigger?.setAttribute("aria-expanded", String(panel.open));
    panel.addEventListener("toggle", () => {
      if (!panel.isConnected) return;
      trigger?.setAttribute("aria-expanded", String(panel.open));
      if (!panel.open) panel.closeView?.();
      renderPreferenceTabs();
      if (!panel.open && !preferenceFrame.querySelector("details[open]")) {
        preferenceTrigger?.focus({preventScroll: true});
        preferenceTrigger = null;
        contentEl.scrollTop = preferenceScroll;
      }
    });
    preferenceFrame.appendChild(panel);
    renderPreferenceTabs();
  };
  const setupServerPreferences = () => {
    const panel = document.createElement("details");
    panel.id = "vext-docs-server-settings";
    panel.className = "vext-docs-preference-panel";
    escapeDetails(panel);
    const grid = document.createElement("div");
    grid.className = "vext-docs-preference-grid";
    const target = document.createElement("div");
    target.className = "vext-docs-preference-card";
    const source = document.createElement("div");
    source.className = "vext-docs-preference-card";
    const targetUrl = document.createElement("code");
    source.append(labelUi(document.createElement("span"), "Documentation sources"), targetUrl);
    grid.append(target, source);
    panel.append(labelUi(document.createElement("summary"), "Done"),
      labelUi(document.createElement("h2"), "Request server"), grid);
    let restore;
    panel.closeView = () => { restore?.(); restore = null; };
    panel.openView = () => {
      restore?.();
      const console = currentSettingsConsole();
      target.hidden = !console;
      targetUrl.textContent = activeSource()?.label || "/";
      const returnControls = console?.moveServerControls(target);
      const sources = sourceSwitcherEl;
      if (sources) source.appendChild(sources);
      restore = () => {
        returnControls?.();
        if (sources?.isConnected && sources === sourceSwitcherEl) {
          headerEl.insertBefore(sources, headerEl.querySelector(".vext-docs-header-actions"));
        }
      };
    };
    bindPreference(panel, null, "Request server");
  };

  const setupUiControls = () => {
    if (!searchEl || !headerEl || !searchToolsEl) return;
    const header = headerEl;
    searchEl.classList.add("vext-docs-search-input");

    const controls = document.createElement("div");
    controls.className = "vext-docs-ui-controls";

    const createSelect = (labelText, options, value, onChange) => {
      const label = document.createElement("label");
      const span = document.createElement("span");
      labelUi(span, labelText);
      const select = document.createElement("select");
      for (const [optionValue, optionLabel] of options) {
        const option = document.createElement("option");
        option.value = optionValue;
        labelUi(option, optionLabel);
        select.appendChild(option);
      }
      select.value = value;
      select.addEventListener("change", () => onChange(select.value));
      label.appendChild(span);
      label.appendChild(select);
      return label;
    };

    const defaultTheme = config && config.ui && config.ui.theme ? config.ui.theme : "system";
    const defaultDensity = config && config.ui && config.ui.density ? config.ui.density : "comfortable";
    const theme = readStoredChoice(THEME_STORAGE_KEY, ["system", "light", "dark"], defaultTheme);
    const density = readStoredChoice(DENSITY_STORAGE_KEY, ["comfortable", "compact"], defaultDensity);
    applyThemeAndDensity(theme, density);

    const themeControl = createSelect("Theme", [["system", "System"], ["light", "Light"], ["dark", "Dark"]], theme, (value) => {
      applyThemeAndDensity(value, document.documentElement.getAttribute("data-vext-docs-density") || "comfortable");
      writeStoredChoice(THEME_STORAGE_KEY, value);
    });
    const densityControl = createSelect("Density", [["comfortable", "Comfortable"], ["compact", "Compact"]], density, (value) => {
      applyThemeAndDensity(document.documentElement.getAttribute("data-vext-docs-theme") || "system", value);
      writeStoredChoice(DENSITY_STORAGE_KEY, value);
    });
    controls.append(themeControl, densityControl);
    const settings = document.createElement("details");
    settings.id = "vext-docs-display-settings";
    settings.className = "vext-docs-preference-panel";
    escapeDetails(settings);
    settings.append(labelUi(document.createElement("summary"), "Done"),
      labelUi(document.createElement("h2"), "Settings"), controls);
    const settingsButton = addControlIcon(createSecondaryButton("Settings", () => openPreference(settings, settingsButton)), "settings", true);
    bindPreference(settings, settingsButton, "Settings");
    setupServerPreferences();
    const themeShortcut = createSecondaryButton("Theme", () => {
      const select = themeControl.querySelector("select");
      const dark = select.value === "dark" || select.value === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches;
      select.value = dark ? "light" : "dark";
      select.dispatchEvent(new Event("change"));
    });
    themeShortcut.classList.add("vext-docs-display-shortcut");
    const densityShortcut = createSecondaryButton("Density", () => {
      const select = densityControl.querySelector("select");
      select.value = select.value === "compact" ? "comfortable" : "compact";
      select.dispatchEvent(new Event("change"));
    });
    densityShortcut.classList.add("vext-docs-display-shortcut", "vext-docs-density-shortcut");
    let personal = personalLanguage();
    const choice = createSelect("Interface language", [["", "Follow project"], ["en", "English"], ["zh-CN", "简体中文"]], personal, (value) => applyLanguage(value));
    const languageSelect = choice.querySelector("select");
    controls.appendChild(choice);
    const readingMode = createSecondaryButton("Continuous reading", () => {
      if (state.view !== "backend-api" && state.view !== "frontend-route") return;
      state.continuous = !state.continuous;
      settings.open = false;
      updateReadingMode(readingMode);
      changeOperationReadingMode();
    });
    readingMode.id = "vext-docs-reading-mode";
    readingMode.setAttribute("aria-pressed", String(state.continuous));
    controls.appendChild(readingMode);
    const languageToggle = createSecondaryButton("", () => applyLanguage(language === "en" ? "zh-CN" : "en"));
    labelUi(languageToggle, () => language === "en" ? "中文" : "EN");
    labelUi(languageToggle, () => translateUi(language === "en" ? "Switch to Chinese" : "Switch to English"), "aria-label");
    function applyLanguage(value) {
      personal = value;
      writeStoredChoice(languageKey(), personal);
      languageSelect.value = personal;
      updateLanguage(personal);
    }
    if (mobileNavButton) addControlIcon(labelUi(mobileNavButton, "Menu"), "menu", true);
    if (sidebarEl) labelUi(sidebarEl.querySelector("nav"), "Documentation sections", "aria-label");
    if (resizerEl) labelUi(resizerEl, "Resize navigation", "aria-label");
    labelUi(searchEl, "Search documentation, paths or methods", "placeholder");
    labelUi(searchEl, "Search documentation", "aria-label");
    const headerActions = document.createElement("div");
    headerActions.className = "vext-docs-header-actions";
    headerActions.append(languageToggle, settingsButton, densityShortcut, themeShortcut);
    header.appendChild(headerActions);
    const specLink = document.createElement("a");
    specLink.textContent = "OpenAPI";
    specLink.className = "vext-docs-secondary-button";
    specLink.id = "vext-docs-active-spec";
    specLink.hidden = true;
    const specPanel = document.createElement("section");
    specPanel.id = "vext-docs-spec-preview";
    specPanel.className = "vext-docs-spec-panel";
    specPanel.hidden = true;
    specLink.setAttribute("aria-controls", specPanel.id);
    specLink.setAttribute("aria-expanded", "false");
    headerActions.appendChild(specLink);
    docOptionsEl.appendChild(specPanel);
    specLink.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !state.spec) return;
      event.preventDefault();
      if (!specPanel.hidden) {
        closeSpecPreview();
        return;
      }
      const json = JSON.stringify(state.spec, null, 2);
      const actions = document.createElement("div");
      actions.className = "vext-docs-example-actions";
      const raw = document.createElement("a");
      raw.href = specLink.href;
      labelUi(raw, "Open OpenAPI JSON");
      const close = createSecondaryButton("Close OpenAPI", () => {
        closeSpecPreview();
        specLink.focus({preventScroll: true});
      });
      actions.append(createCopyButton("Copy OpenAPI", () => json), raw, close);
      specPanel.append(actions, createBlock(json.slice(0, 20000)));
      if (json.length > 20000) specPanel.appendChild(labelUi(document.createElement("small"), "Partial preview"));
      specPanel.hidden = false;
      specLink.setAttribute("aria-expanded", "true");
      close.focus({preventScroll: true});
    });
    specPanel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeSpecPreview();
      specLink.focus({preventScroll: true});
    });
    updateLanguage(personal);
    renderSourceSwitcher();

    const createFilterControls = () => {
      const filters = document.createElement("div");
      filters.className = "vext-docs-search-tools";
      filters.setAttribute("role", "group");
      labelUi(filters, "Search categories", "aria-label");
      const scope = document.createElement("select");
      labelUi(scope, "Search categories", "aria-label");
      for (const [view, label] of VIEW_FILTERS) {
        const option = new Option("", view);
        labelUi(option, view === "all" ? "All categories" : label);
        scope.appendChild(option);
      }
      scope.value = state.searchScope;
      scope.dataset.searchScope = "";
      scope.addEventListener("change", () => {
        state.searchScope = scope.value;
        resetFilteredNavigation();
        if (!state.loading) renderNav();
      });
      const reset = createSecondaryButton("Reset", () => {
        state.searchScope = "all";
        state.query = "";
        resetFilteredNavigation();
        syncSearchInputs("", null);
        updateSearchFilterButtons();
        if (!state.loading) renderNav();
        searchEl.focus({preventScroll: true});
      });
      reset.className = "vext-docs-nav-reset";
      filters.append(scope, reset);
      return filters;
    };
    const heading = searchToolsEl.querySelector(".vext-docs-nav-heading");
    searchToolsEl.insertBefore(createFilterControls(), heading);
    labelUi(heading.querySelector("[data-nav-title]"), "Documentation directory");
    const collapse = heading.querySelector("[data-nav-collapse]");
    addControlIcon(labelUi(collapse, "Collapse all"), "fold", true);

    document.addEventListener("keydown", (event) => {
      const tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : "";
      const editable = tag === "input" || tag === "textarea" || tag === "select" || event.target?.isContentEditable;
      if ((event.key === "/" && !editable) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
        const mobile = matchMedia(MOBILE_NAV_MEDIA_QUERY).matches;
        if (mobile) openMobileNavigation();
        if (!mobile && layoutEl.classList.contains("vext-docs-nav-collapsed")) mobileNavButton.click();
        const input = searchEl;
        input?.focus();
        input?.select();
        event.preventDefault();
      }
    });
  };

  const syncSearchInputs = (value, source) => {
    for (const input of document.querySelectorAll(".vext-docs-search-input")) {
      if (input !== source) input.value = value;
    }
  };

  const bindSearchInputs = () => {
    for (const input of document.querySelectorAll(".vext-docs-search-input")) {
      if (input.dataset.vextDocsBound === "true") continue;
      input.dataset.vextDocsBound = "true";
      input.addEventListener("input", () => {
        state.query = input.value;
        resetFilteredNavigation();
        syncSearchInputs(state.query, input);
        if (!state.loading) renderNav();
      });
    }
  };

  const setupOutline = () => {
    if (!contentEl || outlineEl) return;
    outlineEl = document.createElement("aside");
    outlineEl.className = "vext-docs-outline";
    labelUi(outlineEl, "Page outline", "aria-label");
    panelEl.before(outlineEl);
  };

  const copyText = async (value) => {
    const payload = text(value);
    if (!payload) return false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(payload);
      return true;
    }
    const textarea = document.createElement("textarea");
    textarea.value = payload;
    textarea.setAttribute("readonly", "readonly");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  };

  const createCopyButton = (label, getValue) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vext-docs-copy-button";
    labelUi(button, label);
    let feedbackTimer;
    button.setAttribute("aria-live", "polite");
    button.addEventListener("click", async () => {
      window.clearTimeout(feedbackTimer);
      try {
        const ok = await copyText(typeof getValue === "function" ? getValue() : getValue);
        labelUi(button, ok ? "Copied" : "Select to copy");
        button.classList.toggle("is-copied", ok);
      } catch {
        labelUi(button, "Copy failed");
      } finally {
        feedbackTimer = window.setTimeout(() => {
          labelUi(button, label);
          button.classList.remove("is-copied");
        }, 1200);
      }
    });
    return button;
  };

  const renderProjectCommands = (parent) => {
    const project = config.project || {};
    const scripts = Array.isArray(project.scripts) ? project.scripts : [];
    if (!project.name && !project.version && scripts.length === 0) return;

    const section = document.createElement("section");
    section.className = "vext-docs-project";
    const heading = document.createElement("h3");
    labelUi(heading, "Project commands");
    section.appendChild(heading);

    const meta = document.createElement("div");
    meta.className = "vext-docs-meta";
    if (project.name) appendBadge(meta, "package: " + project.name);
    if (project.version) appendBadge(meta, "version: " + project.version);
    if (project.type) appendBadge(meta, "type: " + project.type);
    if (meta.children.length > 0) section.appendChild(meta);

    if (scripts.length > 0) {
      const groups = document.createElement("div");
      groups.className = "vext-docs-command-groups";
      for (const [groupValue, groupLabel] of PROJECT_SCRIPT_GROUPS) {
        const groupScripts = scripts.filter((script) => script.group === groupValue);
        if (groupScripts.length === 0) continue;
        const group = document.createElement("section");
        group.className = "vext-docs-command-group";
        const groupHeading = document.createElement("h4");
        labelUi(groupHeading, groupLabel);
        group.appendChild(groupHeading);
        const list = document.createElement("div");
        list.className = "vext-docs-command-list";
        for (const script of groupScripts) {
          const row = document.createElement("div");
          row.className = "vext-docs-command-row";
          const main = document.createElement("div");
          main.className = "vext-docs-command-main";
          const command = document.createElement("code");
          command.textContent = script.command;
          const value = document.createElement("span");
          value.textContent = script.value;
          main.appendChild(command);
          main.appendChild(value);
          row.appendChild(main);
          row.appendChild(createCopyButton("Copy", script.command));
          list.appendChild(row);
        }
        group.appendChild(list);
        groups.appendChild(group);
      }
      if (groups.children.length > 0) section.appendChild(groups);
    } else {
      const empty = document.createElement("p");
      empty.className = "vext-docs-code-desc";
      labelUi(empty, "No package scripts were found for this project.");
      section.appendChild(empty);
    }

    parent.appendChild(section);
  };

  const linkForAnchor = (anchor) => {
    const url = new URL(window.location.href);
    if (hasMultipleSources() && state.activeSourceId) {
      const params = new URLSearchParams();
      params.set("source", state.activeSourceId);
      params.set("view", state.view);
      if (anchor) params.set("id", anchor);
      url.hash = params.toString();
    } else {
      url.hash = anchor || (state.view === "overview" ? "" : new URLSearchParams({ view: state.view }).toString());
    }
    return url.toString();
  };

  const updateSearchFilterButtons = () => {
    const select = searchToolsEl?.querySelector("[data-search-scope]");
    if (select) select.value = state.searchScope;
    const scope = state.searchScope;
    for (const button of document.querySelectorAll(".vext-docs-filter-button")) {
      button.setAttribute("aria-pressed", button.dataset.scope === scope ? "true" : "false");
    }
  };

  const state = {
    activeSourceId: "all",
    sources: [],
    view: "overview",
    query: "",
    anchor: "",
    collapsedGroups: new Set(),
    collapsedSearchGroups: new Set(),
    collapsedNav: new Set(),
    collapsedSearchNav: new Set(),
    searchScope: "all",
    spec: null,
    codeDocs: { items: [] },
    authTarget: "",
    continuous: false,
    loading: true,
    loadSequence: 0,
  };

  const resetFilteredNavigation = () => {
    state.collapsedSearchGroups.clear();
    state.collapsedSearchNav.clear();
  };

  let outlineEl = null;
  let sourceSwitcherEl = null;
  const sourceStateCache = new Map();

  const resolveInitialView = (config) => {
    const view = config && config.ui ? config.ui.defaultView : "overview";
    if (view === "api") return "backend-api";
    if (view === "code") return "service";
    return "overview";
  };

  const appendBadge = (parent, label) => {
    const badge = document.createElement("span");
    badge.className = "vext-docs-badge";
    badge.textContent = label;
    parent.appendChild(badge);
    return badge;
  };

  const hasMultipleSources = () => Array.isArray(state.sources) && state.sources.length > 1;

  const activeSource = () => {
    if (!Array.isArray(state.sources) || state.sources.length === 0) return null;
    return state.sources.find((source) => source.id === state.activeSourceId) || state.sources.find((source) => source.default) || state.sources[0];
  };

  const endpointUrl = (endpoint) => {
    const url = new URL(endpoint, window.location.href);
    if (hasMultipleSources() && state.activeSourceId) {
      url.searchParams.set("source", state.activeSourceId);
    }
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : url.toString();
  };

  const parseHashState = () => {
    const raw = window.location.hash.slice(1);
    if (!raw.includes("=")) {
      try { return { anchor: decodeURIComponent(raw) }; }
      catch { return { anchor: raw }; }
    }
    const params = new URLSearchParams(raw);
    return {
      source: params.get("source") || "",
      view: params.get("view") || "",
      anchor: params.get("id") || params.get("anchor") || "",
    };
  };

  const captureSourceState = () => {
    if (!state.activeSourceId) return;
    sourceStateCache.set(state.activeSourceId, {
      view: state.view,
      query: state.query,
      anchor: state.anchor,
      collapsedGroups: new Set(state.collapsedGroups),
      collapsedNav: new Set(state.collapsedNav),
      searchScope: state.searchScope,
      continuous: state.continuous,
    });
  };

  const applySourceState = (sourceId) => {
    resetFilteredNavigation();
    const cached = sourceStateCache.get(sourceId);
    if (cached) {
      state.view = cached.view;
      state.query = cached.query;
      state.anchor = cached.anchor;
      state.collapsedGroups = new Set(cached.collapsedGroups);
      state.collapsedNav = new Set(cached.collapsedNav);
      state.searchScope = cached.searchScope;
      state.continuous = cached.continuous;
      syncSearchInputs(state.query, null);
      return;
    }
    state.view = resolveInitialView(config);
    state.query = "";
    state.anchor = "";
    state.collapsedGroups = new Set();
    state.collapsedNav = new Set();
    state.searchScope = "all";
    state.continuous = false;
    syncSearchInputs("", null);
  };

  const isLocalDocsPage = () => {
    const host = window.location.hostname.toLowerCase();
    return host === "localhost" || host === "::1" || host === "127.0.0.1" || host.startsWith("127.");
  };

  const sourceLinkHref = (doc) => {
    if (isDeclaredModel(doc)) return "";
    const location = doc && doc.sourceLocation ? doc.sourceLocation : null;
    if (!isLocalDocsPage() || !config.endpoints || !config.endpoints.source || !location || !location.file) {
      return "";
    }
    const params = new URLSearchParams();
    params.set("file", location.file);
    if (location.line) params.set("line", String(location.line));
    return config.endpoints.source + "?" + params.toString();
  };

  const appendSourceLink = (parent, doc) => {
    const href = sourceLinkHref(doc);
    if (!href) return;
    const link = document.createElement("a");
    link.className = "vext-docs-source-link";
    link.href = href;
    labelUi(link, "Open source");
    labelUi(link, "Open source file", "title");
    parent.appendChild(link);
  };

  const AUTH_CHANGE_EVENT = "vext-docs-auth-change";

  const authContext = (server = "") => {
    const base = new URL(server || "/", window.location.href);
    return JSON.stringify([
      config.path || config.docsPath || window.location.pathname,
      state.activeSourceId,
      base.origin + base.pathname.replace(/\\/+$/u, ""),
    ]);
  };

  const authStorageKey = (name, context) => "vext-docs-auth-v19:" + JSON.stringify([context, name]);
  const sessionAuth = new Map();

  const readStoredAuth = (name, context = state.authTarget || authContext()) => {
    try {
      return sessionAuth.get(authStorageKey(name, context)) ?? sessionStorage.getItem(authStorageKey(name, context)) ?? "";
    } catch {
      return sessionAuth.get(authStorageKey(name, context)) || "";
    }
  };

  const writeStoredAuth = (name, value, context = state.authTarget || authContext()) => {
    const key = authStorageKey(name, context);
    sessionAuth.set(key, value);
    try {
      if (value) {
        sessionStorage.setItem(key, value);
      } else {
        sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors in locked-down browsers.
    }
  };

  const emitAuthChange = () => {
    refreshAuthorization();
    document.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
    for (const panel of document.querySelectorAll(".vext-docs-tryout")) panel.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
  };

  const clearActiveAuth = () => {
    const scope = state.authTarget || defaultAuthContext();
    for (const {name} of getSupportedAuthSchemes()) writeStoredAuth(name, "", scope);
    state.authTarget = "";
  };

  const createBlock = (value) => {
    const pre = document.createElement("pre");
    pre.textContent = value;
    return pre;
  };

  const isDescriptionCodeLine = (line) => {
    return /^(?:\\{|\\[|middlewares?:|plugins?:|routes?:|(?:config|src)\\/[^\\s]+\\.(?:ts|tsx|js|jsx|mjs|cjs)$|const\\s+|let\\s+|var\\s+|await\\s+|return\\s+|import\\s+|export\\s+|app\\.|define[A-Z]|[A-Za-z_$][\\w$.-]*\\s*[:=])/u.test(line);
  };

  const appendFormattedDescription = (parent, value) => {
    const raw = text(value);
    if (!raw.trim()) return;

    const wrap = document.createElement("div");
    wrap.className = "vext-docs-code-desc";
    let list = null;
    let codeLines = [];

    const flushCode = () => {
      if (codeLines.length === 0) return;
      const pre = document.createElement("pre");
      pre.className = "vext-docs-code-inline-block";
      pre.textContent = codeLines.join("\\n");
      wrap.appendChild(pre);
      codeLines = [];
    };

    const flushList = () => {
      list = null;
    };

    for (const rawLine of raw.split(/\\r?\\n/u)) {
      const line = rawLine.trimEnd();
      const trimmed = line.trim();
      if (!trimmed) {
        flushCode();
        flushList();
        continue;
      }

      const bullet = /^[-*]\\s+(.+)$/u.exec(trimmed);
      if (bullet) {
        flushCode();
        if (!list) {
          list = document.createElement("ul");
          list.className = "vext-docs-code-list";
          wrap.appendChild(list);
        }
        const li = document.createElement("li");
        li.textContent = bullet[1];
        list.appendChild(li);
        continue;
      }

      if (isDescriptionCodeLine(trimmed)) {
        flushList();
        codeLines.push(trimmed);
        continue;
      }

      flushCode();
      flushList();
      const p = document.createElement("p");
      p.textContent = trimmed;
      wrap.appendChild(p);
    }

    flushCode();
    if (wrap.childNodes.length > 0) parent.appendChild(wrap);
  };

  const createDetail = (titleText) => {
    const section = document.createElement("section");
    section.className = "vext-docs-detail";
    const title = document.createElement("h3");
    labelUi(title, titleText);
    section.appendChild(title);
    return section;
  };

  const createDataTable = (headers, rows) => {
    if (!rows.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "vext-docs-table-wrap";
    const table = document.createElement("table");
    table.className = "vext-docs-table";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const header of headers) {
      const cell = document.createElement("th");
      labelUi(cell, header);
      headRow.appendChild(cell);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const row of rows) {
      const tr = document.createElement("tr");
      row.forEach((value, index) => {
        const cell = document.createElement("td");
        labelUi(cell, headers[index] || "", "data-label");
        if (typeof value === "function" || headers[index] === "Property" ||
            ["Required", "Optional", "Unique"].includes(headers[index]) && ["yes", "no"].includes(value)) {
          labelUi(cell, value);
        }
        else cell.textContent = text(value);
        tr.appendChild(cell);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  };

  const appendTableSection = (parent, titleText, headers, rows) => {
    const table = createDataTable(headers, rows);
    if (!table) return;
    const section = document.createElement("div");
    section.className = "vext-docs-code-section";
    const label = document.createElement("strong");
    labelUi(label, titleText);
    section.appendChild(label);
    section.appendChild(table);
    parent.appendChild(section);
  };

  const appendDeclaredModelDetails = (parent, model) => {
    const yesNo = (value) => value === undefined ? "—" : uiMessage(value ? "yes" : "no");
    const primaryKey = model.primaryKey;
    const rows = [
      ["Name", model.name],
      ["Source", model.sourceId],
      ["Parse status", uiMessage(model.parseStatus)],
      ["Primary key", primaryKey === undefined ? "—" : primaryKey.join(", ") || uiMessage("None")],
    ];
    if (model.sourceId !== model.parserId) rows.push(["Parser", model.parserId]);
    if (model.storage) rows.push(["Storage", [model.storage.name, model.storage.kind].filter(Boolean).join(" · ")]);
    appendTableSection(parent, "Model", ["Property", "Value"], rows);
    const declaredFields = createDataTable(
      ["Field", "Type", "Primary key", "Nullable", "Kind", "List", "Mapped name", "Native type", "Has default", "Description"],
      (model.fields || []).map((field) => [
        field.name, field.type ?? "—", yesNo(primaryKey && primaryKey.includes(field.name)), yesNo(field.nullable),
        field.kind ?? "—", yesNo(field.isList), field.mappedName ?? "—", field.nativeType ?? "—",
        yesNo(field.hasDefault), [field.description, field.enum && "enum: " + field.enum.join(", ")].filter(Boolean).join(" "),
      ]),
    );
    if (declaredFields) {
      const section = createDetail("Declared fields");
      declaredFields.classList.add("vext-docs-model-fields");
      declaredFields.tabIndex = 0;
      labelUi(declaredFields, "Declared fields", "aria-label");
      section.appendChild(declaredFields);
      parent.appendChild(section);
    }
    appendTableSection(parent, "Indexes", ["Fields", "Unique"],
      (model.indexes || []).map((index) => [index.fields.join(", "), yesNo(index.unique)]));
  };

  const appendModelDetails = (parent, doc) => {
    const model = doc && doc.model ? doc.model : null;
    if (!model) return;
    if (isDeclaredModel(doc)) {
      appendDeclaredModelDetails(parent, model);
      return;
    }

    const basicRows = [
      ["Registry key", model.registryKey || ""],
      ["Name", model.name || ""],
      ["Collection", model.collection || ""],
      ["Connection", model.connection ? JSON.stringify(model.connection) : ""],
      ["Depth", model.depth === undefined ? "" : String(model.depth)],
    ].filter((row) => row[1]);
    appendTableSection(parent, "Model", ["Property", "Value"], basicRows);

    appendTableSection(
      parent,
      "Schema fields",
      ["Field", "Required", "Type", "Description", "Raw"],
      Array.isArray(model.fields)
        ? model.fields.map((field) => [
            field.name,
            field.required ? "yes" : "no",
            field.type || "",
            [
              field.description || "",
              Array.isArray(field.enum) && field.enum.length > 0 ? "enum: " + field.enum.join(", ") : "",
            ].filter(Boolean).join(" "),
            field.raw || "",
          ])
        : [],
    );

    appendTableSection(
      parent,
      "Enums",
      ["Name", "Values"],
      Array.isArray(model.enums)
        ? model.enums.map((entry) => [entry.name, entry.values.join(", ")])
        : [],
    );

    appendTableSection(
      parent,
      "Options",
      ["Name", "Value"],
      Array.isArray(model.options)
        ? model.options.map((entry) => [entry.name, entry.value])
        : [],
    );

    appendTableSection(
      parent,
      "Indexes",
      ["Keys", "Unique", "Options"],
      Array.isArray(model.indexes)
        ? model.indexes.map((entry) => [
            entry.keys,
            entry.unique === undefined ? "" : entry.unique ? "yes" : "no",
            entry.options || "",
          ])
        : [],
    );

    const methodRows = [];
    if (model.methods && Array.isArray(model.methods.instance)) {
      for (const name of model.methods.instance) methodRows.push(["instance", name]);
    }
    if (model.methods && Array.isArray(model.methods.static)) {
      for (const name of model.methods.static) methodRows.push(["static", name]);
    }
    appendTableSection(parent, "Methods", ["Scope", "Name"], methodRows);

    appendTableSection(
      parent,
      "Hooks",
      ["Operation", "Phases"],
      Array.isArray(model.hooks)
        ? model.hooks.map((entry) => [entry.operation, entry.phases.join(", ")])
        : [],
    );

    if (model.parseNote) {
      const note = document.createElement("p");
      note.className = "vext-docs-model-note";
      note.textContent = model.parseNote;
      parent.appendChild(note);
    }
  };

  const appendPluginDetails = (parent, doc) => {
    const plugin = doc && doc.plugin ? doc.plugin : null;
    if (!plugin) return;

    const lifecycle = plugin.lifecycle || {};
    const lifecycleText = [
      lifecycle.setup ? "setup" : "",
      lifecycle.onReady ? "onReady" : "",
      lifecycle.onClose ? "onClose" : "",
    ].filter(Boolean).join(", ");
    const rows = [
      ["Name", plugin.name || ""],
      ["Dependencies", Array.isArray(plugin.dependencies) ? plugin.dependencies.join(", ") : ""],
      ["After", Array.isArray(plugin.after) ? plugin.after.join(", ") : ""],
      ["Lifecycle", lifecycleText],
      ["App extensions", Array.isArray(plugin.extensions) ? plugin.extensions.join(", ") : ""],
      ["Global middleware", plugin.globalMiddlewares ? "yes" : ""],
    ].filter((row) => row[1]);
    appendTableSection(parent, "Plugin", ["Property", "Value"], rows);
  };

  const appendJobDetails = (parent, doc) => {
    const job = doc && doc.job;
    if (!job) return;
    const fields = job.fieldStates || {};
    const declared = (key, value) => fields[key] === "unknown" ? uiMessage("unknown (static evidence unavailable)") :
      value == null ? uiMessage("not declared") : String(value);
    appendTableSection(parent, "Scheduled job (static declaration)", ["Property", "Value"], [
      ["Name", job.name == null ? uiMessage("unknown; inferred path label: {0}", job.inferredName || doc.sourceFile || "") : job.name],
      ["Cron", declared("cron", job.cron)],
      ["Lease TTL (milliseconds)", declared("leaseTtl", job.leaseTtl)],
      ["Effective Redis lease TTL", job.effectiveLeaseTtl == null ? uiMessage("unknown / Redis not selected") : job.effectiveLeaseTtl],
      ["Coordination", job.coordinationMode || uiMessage("unknown")],
      ["Module shape", job.moduleShapeState || uiMessage("unknown")],
      ["Shape reason", job.moduleShapeReason || uiMessage("none")],
      ["Declaration count", job.declarationCardinality == null ? uiMessage("unknown") : job.declarationCardinality],
      ["Input scope", job.inputScope || uiMessage("unknown")],
      ["Runtime verified", "false"],
      ["Declared timezone", declared("timezone", job.timezone)],
      ["Effective cron timezone (task > config > UTC)", job.effectiveTimezone || uiMessage("unknown / not applicable")],
      ["Task enabled", declared("enabled", job.enabled)],
      ["Global/task switches", job.schedulingEnabled == null ? uiMessage("unknown") : String(job.schedulingEnabled)],
      ["Parse state", job.parseState || uiMessage("unknown")],
    ]);
    const note = document.createElement("p");
    labelUi(note, uiMessage("These are static declarations; this page does not prove task discovery or runtime execution. {0}",
      Array.isArray(job.parseNotes) ? job.parseNotes.join("; ") : ""));
    parent.appendChild(note);
  };

  const appendMiddlewareDetails = (parent, doc) => {
    const middleware = doc && doc.middleware ? doc.middleware : null;
    if (!middleware) return;

    const rows = [
      ["Name", middleware.name || ""],
      ["Type", middleware.type || ""],
      ["Default options", middleware.defaultOptions || ""],
      ["Route usage", middleware.usage || ""],
    ].filter((row) => row[1]);
    appendTableSection(parent, "Middleware", ["Property", "Value"], rows);
  };

  const resolveLocalRef = (ref) => {
    if (typeof ref !== "string" || !ref.startsWith("#/")) return null;
    try {
      let current = state.spec;
      for (const part of decodeURIComponent(ref.slice(2)).split("/")) {
        const key = part.replace(/~1/gu, "/").replace(/~0/gu, "~");
        if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) return null;
        current = current[key];
      }
      return current && typeof current === "object" ? current : null;
    } catch {
      return null;
    }
  };

  const resolveSchema = (schema, refs = new Set(), budget = { remaining: 600 }, depth = 0) => {
    if (!schema || typeof schema !== "object" || budget.remaining-- <= 0 || depth > 16) return null;
    if (schema.$ref) {
      const target = resolveLocalRef(schema.$ref);
      if (!target || refs.has(schema.$ref)) return schema;
      const next = new Set(refs).add(schema.$ref);
      const resolved = resolveSchema(target, next, budget, depth + 1);
      const { $ref, ...siblings } = schema;
      return resolved ? { ...resolved, ...siblings } : schema;
    }
    if (!Array.isArray(schema.allOf)) return schema;
    const properties = new Map(Object.entries(schema.properties || {}));
    const required = new Set(schema.required || []);
    for (const branch of schema.allOf) {
      const member = resolveSchema(branch, refs, budget, depth + 1);
      if (!member || member.$ref || member.allOf || member.anyOf || member.oneOf || member.type && member.type !== "object") return schema;
      for (const [key, field] of Object.entries(member.properties || {})) {
        if (properties.has(key) && properties.get(key) !== field) return schema;
        properties.set(key, field);
      }
      for (const name of member.required || []) required.add(name);
    }
    return { ...schema, type: "object", properties: Object.fromEntries(properties), required: [...required], allOf: undefined };
  };

  const describeSchema = (value, depth = 0) => {
    const schema = resolveSchema(value);
    if (!schema || depth > 4) return "";
    if (schema.$ref) return schema.$ref;
    if (Object.hasOwn(schema, "const")) return typeof schema.const;
    const composition = ["oneOf", "anyOf", "allOf"].find((key) => Array.isArray(schema[key]));
    if (composition) return composition + " (" + schema[composition].length + ")";
    const type = schema.format === "binary" ? "file" : schema.items
      ? (describeSchema(schema.items, depth + 1) || "object") + "[]"
      : schema.type || (schema.properties ? "object" : "");
    return [type, schema.format && schema.format !== "binary" ? schema.format : "", schema.nullable ? "nullable" : ""].filter(Boolean).join(" ");
  };

  const formatExample = (value) => {
    if (value === undefined) return "";
    return typeof value === "string" ? value : JSON.stringify(value);
  };

  const schemaDescription = (schema) => [
    schema.description,
    Object.hasOwn(schema, "const") ? "const: " + JSON.stringify(schema.const) : "",
    Array.isArray(schema.enum) ? "enum: " + schema.enum.map((value) => JSON.stringify(value)).join(", ") : "",
    ...["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "pattern", "default"].flatMap(
      (key) => Object.hasOwn(schema, key) ? [key + ": " + JSON.stringify(schema[key])] : [],
    ),
  ].filter(Boolean).join("\\n");

  const schemaRows = (schema, direction) => {
    const rows = [];
    const budget = { remaining: 600 };
    let truncated = false;
    const walk = (node, path, required, parents, refs, depth) => {
      if (budget.remaining <= 0 || depth > 14) {
        truncated = true;
        return;
      }
      const field = resolveSchema(node, refs, budget);
      if (!field) return;
      if (direction === "request" && field.readOnly || direction === "response" && field.writeOnly) return;
      const nextRefs = node.$ref ? new Set(refs).add(node.$ref) : refs;
      const items = resolveSchema(field.items, nextRefs, budget);
      const structure = items || field;
      const properties = Object.entries(structure.properties || {});
      const name = path.at(-1);
      const id = JSON.stringify(path);
      const fullPath = path.reduce((label, segment) => {
        if (segment === null) return label + "[]";
        // Quote literal keys so copying a.b cannot be confused with nesting.
        if (!/^[$_\\p{ID_Start}][$\\p{ID_Continue}]*$/u.test(segment)) {
          return label + "[" + JSON.stringify(segment) + "]";
        }
        return label ? label + "." + segment : segment;
      }, "");
      const filterPath = path.map((segment, index) => segment === null ? "[]" : (index ? "." : "") + segment).join("");
      let ancestry = parents;
      if (name !== undefined || !properties.length) {
        rows.push({id, name: name ?? "(body)", fullPath, filterPath, path, required, parents, field, children: properties.length > 0});
        ancestry = [...parents, id];
      }
      const prefix = items ? [...path, null] : path;
      const itemRefs = field.items?.$ref ? new Set(nextRefs).add(field.items.$ref) : nextRefs;
      for (const [key, child] of properties) {
        walk(child, [...prefix, key], structure.required?.includes(key), ancestry, itemRefs, depth + 1);
        if (budget.remaining <= 0) { truncated = true; break; }
      }
    };
    walk(schema, [], false, [], new Set(), 0);
    return { rows, truncated };
  };

  const createSchemaSection = (title, schema, direction, preference, locate, mediaToggle, examplePath) => {
    if (!schema || typeof schema !== "object") return null;
    const section = createDetail(title);
    const heading = document.createElement("div");
    heading.className = "vext-docs-field-header";
    heading.appendChild(section.firstElementChild);
    const { rows, truncated } = schemaRows(schema, direction);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const descriptions = new Map(rows.map((row) => [row.id, schemaDescription(row.field)]));
    const hasDescriptions = truncated || [...descriptions.values()].some((description) => description.trim());
    const search = document.createElement("input");
    search.type = "search";
    search.value = preference.filter || "";
    labelUi(search, "Filter fields", "placeholder");
    labelUi(search, "Filter fields", "aria-label");
    const tableHost = document.createElement("div");
    const expanded = preference.expanded || (preference.expanded = new Map());
    const render = () => {
      const query = search.value.trim().toLowerCase();
      const matches = new Set();
      if (query) {
        for (const row of rows) {
          if (!row.fullPath.toLowerCase().includes(query) && !row.filterPath.toLowerCase().includes(query)) continue;
          matches.add(row.id);
          for (const parent of row.parents) matches.add(parent);
        }
      }
      const open = (row) => expanded.get(row.id) ?? row.parents.length === 0;
      const visible = rows.filter((row) => query ? matches.has(row.id) : row.parents.every((id) => open(byId.get(id))));
      const table = createDataTable(
        hasDescriptions ? ["Field", "Required", "Type", "Description"] : ["Field", "Required", "Type"],
        visible.map((row) => [
          row.name, row.required ? "yes" : "no", describeSchema(row.field),
          ...(hasDescriptions ? [descriptions.get(row.id)] : []),
        ]),
      );
      clear(tableHost);
      if (!table) {
        labelUi(tableHost, "No matching fields");
        return;
      }
      tableHost.removeAttribute("data-vext-docs-l10n");
      table.classList.add("vext-docs-field-table");
      table.classList.toggle("is-two-column", !hasDescriptions);
      table.querySelector("th:nth-child(2)").classList.add("vext-docs-required-col");
      [...table.querySelectorAll("tbody tr")].forEach((tr, index) => {
        const row = visible[index];
        const cell = tr.cells[0];
        if (row.required) labelUi(cell, uiMessage("{0} (required)", row.name), "aria-label");
        tr.cells[1].classList.add("vext-docs-required-col");
        labelUi(tr.cells[1], row.required ? "yes" : "no");
        const match = examplePath?.(row.path);
        if (match) tr.dataset.examplePath = JSON.stringify(match);
        cell.style.paddingInlineStart = Math.min(row.parents.length * 14 + 10, 64) + "px";
        if (row.children) {
          const toggle = createSecondaryButton(open(row) ? "−" : "+", () => {
            expanded.set(row.id, !open(row));
            render();
            [...tableHost.querySelectorAll("[data-field-toggle]")].find((item) => item.dataset.fieldToggle === row.id)?.focus({preventScroll: true});
          });
          toggle.dataset.fieldToggle = row.id;
          toggle.setAttribute("aria-expanded", String(Boolean(open(row))));
          labelUi(toggle, "Toggle fields", "aria-label");
          cell.prepend(toggle);
        }
        if (row.fullPath) {
          if (locate) {
            const fieldButton = createSecondaryButton(row.name, () => locate(match), false);
            cell.childNodes.forEach((child) => { if (child.nodeType === 3) child.remove(); });
            fieldButton.dataset.fieldName = "";
            cell.appendChild(fieldButton);
          }
          if (row.required) {
            const marker = document.createElement("span");
            marker.className = "vext-docs-required-marker";
            marker.setAttribute("aria-hidden", "true");
            marker.textContent = "*";
            cell.appendChild(marker);
          }
          const copy = addControlIcon(createCopyButton("Copy path", () => row.fullPath), "copy", true);
          copy.classList.add("vext-docs-field-copy");
          copy.title = row.fullPath;
          cell.appendChild(copy);
        }
      });
      tableHost.appendChild(table);
    };
    search.addEventListener("input", () => { preference.filter = search.value; render(); });
    if (rows.some(({required}) => required)) {
      const legend = labelUi(document.createElement("small"), "* Required");
      legend.className = "vext-docs-field-legend";
      heading.appendChild(legend);
    }
    heading.appendChild(search);
    section.append(heading, tableHost);
    if (truncated) {
      const note = document.createElement("p");
      labelUi(note, "The field preview is limited. See the original schema for more.");
      section.appendChild(note);
    }
    if (mediaToggle) section.prepend(mediaToggle);
    const raw = document.createElement("details");
    const summary = document.createElement("summary");
    labelUi(summary, "Original schema");
    escapeDetails(raw);
    raw.appendChild(summary);
    raw.addEventListener("toggle", () => {
      if (raw.open && raw.children.length === 1) raw.appendChild(createBlock(JSON.stringify(schema, null, 2)));
    });
    section.appendChild(raw);
    render();
    return section;
  };

  const getFirstContentEntry = (content) => {
    const first = Object.entries(content || {})[0];
    return first ? { contentType: first[0], entry: first[1] || {} } : null;
  };

  const standardExamples = (entry) => {
    if (!entry || typeof entry !== "object") return [];
    const named = Object.entries(entry.examples || {}).flatMap(([key, definition]) => {
      const item = definition?.$ref ? resolveLocalRef(definition.$ref) : definition;
      const available = item && Object.hasOwn(item, "value");
      if (!available && !item?.externalValue && !definition?.$ref) return [];
      return [{ key, name: item?.summary || key, description: item?.description, value: item?.value, available }];
    });
    if (named.length && (named.some(({ available }) => available) || !Object.hasOwn(entry, "example"))) {
      const counts = new Map();
      for (const {name} of named) counts.set(name, (counts.get(name) || 0) + 1);
      return named.map((example) => counts.get(example.name) > 1
        ? { ...example, name: example.name + " (" + example.key + ")" } : example);
    }
    return Object.hasOwn(entry, "example") ? [{ key: "", name: "", value: entry.example, available: true }] : [];
  };

  const requestExamples = (operation) => {
    const examples = [];
    for (const parameter of operation.parameters || []) {
      for (const example of standardExamples(parameter)) {
        examples.push({ ...example, name: example.name || parameter.name,
          parameter, members: [{ parameter, value: example.value }] });
      }
    }
    for (const [media, entry] of Object.entries(operation.requestBody?.content || {})) {
      for (const example of standardExamples(entry)) {
        examples.push({ ...example, name: example.name || media, media, members: [{ media, value: example.value }] });
      }
    }
    const groups = operation["x-vext-docs-request-groups"];
    const grouped = [];
    const consumed = new Set();
    for (const [key, definition] of Object.entries(groups || {})) {
      if (!definition || typeof definition !== "object" || Array.isArray(definition)) continue;
      const expected = [];
      let invalid = false;
      for (const [location, names] of Object.entries(definition)) {
        if (location === "body" && typeof names === "string") {
          expected.push((example) => example.media === names);
        } else if (["param", "header", "query"].includes(location) && Array.isArray(names) && names.every((name) => typeof name === "string")) {
          const parameterLocation = location === "param" ? "path" : location;
          for (const name of names) expected.push((example) => example.parameter?.in === parameterLocation && example.parameter.name === name);
        } else invalid = true;
      }
      const members = [];
      let summary;
      for (const match of expected) {
        const matches = examples.filter((example) => example.key === key && match(example));
        for (const member of matches) consumed.add(member);
        if (matches.length !== 1 || !matches[0].available || members.includes(matches[0].members[0])) {
          invalid = true;
          continue;
        }
        summary ||= matches[0];
        members.push(matches[0].members[0]);
      }
      const value = {};
      for (const member of members) {
        if (member.media) value.body = member.value;
        else {
          const region = member.parameter.in === "path" ? "param" : member.parameter.in;
          value[region] = { ...value[region], [member.parameter.name]: member.value };
        }
      }
      grouped.push({ key, name: summary?.name || key, description: summary?.description, value,
        available: !invalid && members.length >= 2, members });
    }
    return [...grouped, ...examples.filter((example) => !consumed.has(example))];
  };

  const exampleText = (value, media) => isJsonBodyType(media) || !media || typeof value !== "string"
    ? JSON.stringify(value, null, 2) : value;

  const appendHighlightedJson = (node, line) => {
    // String matching precedes numbers and literals so text inside strings is never reinterpreted.
    const tokens = /"(?:[^"\\\\]|\\\\.)*"|-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b|\\b(?:true|false|null)\\b/gu;
    let end = 0;
    for (const match of line.matchAll(tokens)) {
      node.append(line.slice(end, match.index));
      end = match.index + match[0].length;
      const token = document.createElement("span");
      const kind = match[0][0] === '"' ? (/^\\s*:/u.test(line.slice(end)) ? "key" : "string")
        : /^[-\\d]/u.test(match[0]) ? "number" : "other";
      token.className = "vext-docs-token-" + kind;
      token.textContent = match[0];
      node.appendChild(token);
    }
    node.append(line.slice(end));
  };

  const linkExampleLines = (pre, value, json, limit, onLine) => {
    const preview = json.slice(0, limit);
    const lines = preview.split("\\n");
    const addressable = Math.min(1000, lines.length - Number(limit < json.length));
    const markers = new Map();
    let nextLine = 0;
    const walk = (item, path) => {
      if (nextLine >= addressable) return;
      markers.set(nextLine++, path);
      if (!item || typeof item !== "object") return;
      const keys = Object.keys(item);
      if (!keys.length) return;
      for (const key of keys) {
        if (nextLine >= addressable) break;
        walk(item[key], [...path, Array.isArray(item) ? Number(key) : key]);
      }
      nextLine++;
    };
    walk(value, []);
    const rendered = new Map();
    const focusable = [];
    let tabStop;
    let active;
    const focusLine = (line) => {
      if (tabStop) tabStop.tabIndex = -1;
      tabStop = line;
      line.tabIndex = 0;
      line.focus({preventScroll: true});
    };
    clear(pre);
    for (let index = 0; index < addressable; index++) {
      const mark = markers.get(index);
      const line = document.createElement("span");
      line.className = "vext-docs-example-line";
      appendHighlightedJson(line, lines[index]);
      if (mark && onLine) {
        line.tabIndex = focusable.length ? -1 : 0;
        tabStop ||= line;
        const position = focusable.push(line) - 1;
        line.addEventListener("keydown", (event) => {
          const next = { ArrowUp: position - 1, ArrowDown: position + 1,
            Home: 0, End: focusable.length - 1 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          const target = focusable[next];
          if (target) {
            focusLine(target);
            target.scrollIntoView({block: "nearest"});
          }
        });
        line.dataset.exampleLine = JSON.stringify(mark);
        const fieldPath = mark.map((part) => typeof part === "number" ? null : part);
        for (const event of ["mouseenter", "focus"]) line.addEventListener(event, () => onLine(fieldPath));
        for (const event of ["mouseleave", "blur"]) line.addEventListener(event, () => onLine(null));
        const key = JSON.stringify(fieldPath);
        if (!rendered.has(key)) rendered.set(key, line);
      }
      pre.appendChild(line);
      if (index + 1 < lines.length) pre.append("\\n");
    }
    if (addressable < lines.length) pre.append(lines.slice(addressable).join("\\n"));
    return (path) => {
      const line = rendered.get(JSON.stringify(path));
      active?.classList.remove("is-highlighted");
      active = line;
      if (!line) return false;
      line.classList.add("is-highlighted");
      // Scroll the example only. The corresponding schema row stays in place.
      pre.scrollTop += line.getBoundingClientRect().top - pre.getBoundingClientRect().top - 12;
      focusLine(line);
      return true;
    };
  };

  const createWrapButton = (pre, wrapped = true, update) => {
    pre.classList.toggle("vext-docs-no-wrap", !wrapped);
    const button = createSecondaryButton("Wrap lines", () => {
      wrapped = !pre.classList.toggle("vext-docs-no-wrap");
      button.setAttribute("aria-pressed", String(wrapped));
      update?.(wrapped);
    });
    button.setAttribute("aria-pressed", String(wrapped));
    return button;
  };

  const createExamplePreview = (example, renderActions, onLine, picker) => {
    const section = document.createElement("div");
    section.className = "vext-docs-example-preview";
    const toolbar = document.createElement("div");
    toolbar.className = "vext-docs-example-toolbar";
    const heading = document.createElement("div");
    heading.className = "vext-docs-example-title";
    const name = document.createElement("code");
    name.className = "vext-docs-example-name";
    name.textContent = example?.name || example?.media || (example ? "JSON" : "");
    name.title = name.textContent;
    const source = document.createElement("span");
    source.className = "vext-docs-example-source";
    labelUi(source, "Documented example");
    if (picker) heading.appendChild(picker);
    if (!picker || picker.classList.contains("vext-docs-example-picker-narrow")) heading.appendChild(name);
    const tools = document.createElement("div");
    tools.className = "vext-docs-example-tools";
    toolbar.append(heading, tools);
    if (example) section.appendChild(toolbar);
    if (!example?.available) {
      const note = labelUi(document.createElement("p"), example ? "The example value is unavailable." : "No documented example.");
      note.className = "vext-docs-example-caption";
      section.appendChild(note);
      return section;
    }
    const value = exampleText(example.value, example.media);
    const pre = createBlock(value.slice(0, 20000));
    const show = (limit) => {
      if (typeof example.value !== "string" &&
          (!example.media || isJsonBodyType(example.media) || typeof example.value === "object")) {
        const locate = linkExampleLines(pre, example.value, value, limit, onLine);
        section.locateExampleLine = locate;
      } else pre.textContent = value.slice(0, limit);
    };
    show(20000);
    const actions = document.createElement("div");
    actions.className = "vext-docs-example-actions";
    tools.appendChild(createCopyButton("Copy example", () => value));
    if (value.length > 20000) {
      const note = document.createElement("p");
      labelUi(note, "Partial preview");
      let expanded = false;
      const expand = createSecondaryButton("Expand example", () => {
        expanded = !expanded;
        show(expanded ? value.length : 20000);
        note.hidden = expanded;
        labelUi(expand, expanded ? "Collapse example" : "Expand example");
        expand.setAttribute("aria-expanded", String(expanded));
      });
      expand.setAttribute("aria-expanded", "false");
      tools.append(note, expand);
    }
    tools.appendChild(createWrapButton(pre));
    actions.appendChild(source);
    renderActions?.(actions, example);
    section.append(actions, pre);
    if (example.description) {
      const caption = document.createElement("p");
      caption.className = "vext-docs-example-caption";
      caption.textContent = example.description;
      section.appendChild(caption);
    }
    return section;
  };

  const createHeadersSection = (headers) => {
    const rows = Object.entries(headers || {}).map(([name, header]) => [
      name, describeSchema(header?.schema), header?.description || "",
    ]);
    const table = createDataTable(["Name", "Type", "Description"], rows);
    if (!table) return null;
    const section = createDetail("Headers");
    section.appendChild(table);
    return section;
  };

  const responseStatusSort = (entries) => entries.sort(([left], [right]) =>
    left.localeCompare(right, "en", { numeric: true }));

  const operationReading = new Map();
  const operationDrafts = new Map();
  const operationIdentity = (method, path) => JSON.stringify([state.activeSourceId, method, path]);
  const operationReadingState = (method, path) => {
    const id = operationIdentity(method, path);
    if (!operationReading.has(id)) {
      operationReading.set(id, { response: new Map(), fields: new Map(), scroll: new Map(), sideBySide: true });
    }
    return operationReading.get(id);
  };

  const selectValues = (options, selected, label, onChange, format = (key) => key) => {
    const select = document.createElement("select");
    labelUi(select, label, "aria-label");
    for (const option of options) select.appendChild(new Option(format(option), option));
    select.value = selected;
    select.addEventListener("change", () => onChange(select.value));
    return select;
  };

  const createOperationReader = (method, path, operation, console, anchorStatus, route) => {
    const reading = operationReadingState(method, path);
    const statuses = responseStatusSort(Object.entries(operation.responses || {})).map(([status]) => status);
    const responseHasExample = (status) => Object.values(operation.responses[status]?.content || {})
      .some((entry) => standardExamples(entry).some(({available}) => available));
    const hasResponseExamples = statuses.some(responseHasExample);
    const initialStatus = statuses.find((status) => /^2/u.test(status) && responseHasExample(status)) ||
      statuses.find((status) => /^2/u.test(status)) || statuses[0];
    if (statuses.includes(anchorStatus)) {
      reading.status = anchorStatus;
      reading.tab = hasResponseExamples ? "response-examples" : "responses";
    } else if (!statuses.includes(reading.status)) reading.status = initialStatus;
    const request = requestExamples(operation);
    const requestMedia = Object.keys(operation.requestBody?.content || {});
    if (!requestMedia.includes(reading.requestMedia)) reading.requestMedia = requestMedia[0];
    const initialTabs = [
      ...(operation.parameters?.length || requestMedia.length ? [["parameters","Parameters"]] : []),
      ...(request.length ? [["request-examples","Request examples"]] : []),
      ...(statuses.length ? [["responses","Responses"]] : []),
      ...(hasResponseExamples ? [["response-examples","Response examples"]] : []),
    ];
    const host = document.createElement("div");
    host.className = "vext-docs-reader";
    const panels = new Map(initialTabs.map(([id]) => [id, document.createElement("section")]));
    const fields = (key) => {
      if (!reading.fields.has(key)) reading.fields.set(key, {});
      return reading.fields.get(key);
    };
    const drawPreview = (panel, examples, index, select, renderActions, compact = false, onLine) => {
      let destination = panel;
      let picker;
      if (examples.length > 1) {
        const choices = examples.map((_, key) => String(key));
        if (compact || examples.length > 4) {
          const control = selectValues(choices, String(index), "Choose example", (key) => select(Number(key)),
            (key) => examples[key].name || String(Number(key) + 1));
          control.dataset.readerControl = "example";
          control.title = control.selectedOptions[0].text;
          picker = wrapControl(compact ? "Example" : uiMessage("Examples ({0})", choices.length), control);
          picker.className = compact ? "vext-docs-example-picker" :
            "vext-docs-example-picker vext-docs-example-picker-narrow";
        }
        if (!compact) {
          const layout = document.createElement("div");
          layout.className = "vext-docs-example-layout";
          const buttons = document.createElement("div");
          buttons.className = "vext-docs-example-nav";
          destination = document.createElement("div");
          layout.append(buttons, destination);
          panel.appendChild(layout);
          for (const key of choices) {
            const button = createSecondaryButton(examples[key].name || String(Number(key) + 1), () => {
              select(Number(key));
              panel.querySelector('.vext-docs-example-nav [aria-pressed="true"]')?.focus({preventScroll: true});
            }, false);
            button.setAttribute("aria-pressed", String(Number(key) === index));
            buttons.appendChild(button);
          }
        }
      }
      const preview = createExamplePreview(examples[index], renderActions, onLine, picker);
      destination.appendChild(preview);
      return preview;
    };

    const pair = createSecondaryButton("Side by side", () => {
      console?.invalidate?.();
      reading.sideBySide = !reading.sideBySide;
      draw(reading.tab);
    });
    pair.dataset.pair = "";
    pair.hidden = true;

    const draw = (tab) => {
      const panel = panels.get(tab);
      if (!panel) return;
      const control = panel.contains(document.activeElement) && document.activeElement.dataset.readerControl;
      drawPanel(tab, panel);
      if (control) panel.querySelector('[data-reader-control="' + control + '"]')?.focus({preventScroll: true});
    };

    const drawPanel = (tab, panel) => {
      pair.hidden = true;
      clear(panel);
      const requestTab = tab === "parameters" || tab === "request-examples";
      const selection = requestTab ? reading : reading.response.get(reading.status) || {};
      if (!requestTab) reading.response.set(reading.status, selection);
      let examples = requestMedia.length > 1
        ? request.filter((example) =>
          (!example.media || example.media === reading.requestMedia) &&
          example.members.every(({media}) => !media || media === reading.requestMedia))
        : request;
      let responseMedia = [];
      let entry;
      if (!requestTab) {
        const notes = document.createElement("div");
        const statusTabs = createTabs(statuses.map((status) => ({id: status, label: status, content: document.createElement("div"), localize: false})),
          reading.status, "vext-docs-response-tabs", (status) => {
            if (status === reading.status) return;
            reading.status = status;
            draw(tab);
            panel.querySelector(".vext-docs-response-tabs [aria-selected=true]")?.focus();
          });
        notes.appendChild(statusTabs.element);
        const response = operation.responses[reading.status];
        const description = document.createElement("p");
        const content = response?.content || {};
        // The generator's fallback 500 has a bare reference to the shared error schema.
        if (reading.status === "500" && response?.description === "Internal server error" &&
            Object.keys(response).length === 2 && Object.keys(content).length === 1 &&
            content["application/json"]?.schema?.$ref === "#/components/schemas/ErrorResponse" &&
            Object.keys(content["application/json"]).length === 1 &&
            Object.keys(content["application/json"].schema).length === 1) {
          labelUi(description, "Internal server error");
        } else if (response?.description) description.textContent = response.description;
        else labelUi(description, "No response description provided.");
        notes.appendChild(description);
        responseMedia = Object.keys(content);
        if (!responseMedia.includes(selection.media)) selection.media = responseMedia.find((key) => standardExamples(content[key]).length) || responseMedia[0];
        if (responseMedia.length > 1) {
          const picker = selectValues(responseMedia, selection.media, "Response media type", (media) => {
            selection.media = media;
            draw(tab);
          });
          picker.dataset.readerControl = "response-media";
          notes.appendChild(picker);
        }
        panel.appendChild(notes);
        entry = content[selection.media];
        examples = standardExamples(entry).map((example) => ({ ...example, media: selection.media }));
        if (tab === "responses") {
          const headers = createHeadersSection(response?.headers);
          if (headers) panel.appendChild(headers);
        }
      }
      const mediaKey = requestTab ? reading.requestMedia || "request" : selection.media;
      const choices = selection.examples || (selection.examples = new Map());
      const chosen = Math.min(choices.get(mediaKey) || 0, Math.max(examples.length - 1, 0));
      const select = (index) => {
        console?.invalidate?.();
        choices.set(mediaKey, index);
        if (requestTab && examples[index]?.media) reading.requestMedia = examples[index].media;
        draw(tab);
      };
      const actions = requestTab && console ? console.exampleActions : null;
      const mediaPicker = () => {
        if (!requestTab || requestMedia.length < 2) return null;
        const picker = selectValues(requestMedia, reading.requestMedia, "Request media type", (media) => {
          console?.invalidate?.();
          reading.requestMedia = media;
          draw(tab);
        });
        picker.dataset.readerControl = "request-media";
        return picker;
      };
      if (tab === "request-examples" || tab === "response-examples") {
        const picker = mediaPicker();
        if (picker) panel.appendChild(picker);
        if (tab === "response-examples" && !examples.some(({available}) => available)) {
          const hint = document.createElement("div");
          hint.className = "vext-docs-no-example";
          hint.append(labelUi(document.createElement("span"), "No example is available for this response."),
            createSecondaryButton("View response documentation", () => readerTabs.activate("responses", true)));
          panel.appendChild(hint);
        } else drawPreview(panel, examples, chosen, select, actions);
        return;
      }
      const columns = document.createElement("div");
      columns.className = "vext-docs-reading-columns";
      const definitions = document.createElement("div");
      let side = null;
      let preview = null;
      const active = examples[chosen];
      const examplePath = (location) => (segments) => {
        if (!active?.available) return null;
        if (!requestTab) return segments;
        if (location === "body") {
          if (!active.members.some(({media}) => media === reading.requestMedia)) return null;
          return active.members.length > 1 ? ["body", ...segments] : segments;
        }
        const field = active.members.find(({parameter}) => parameter?.in === location && parameter.name === segments[0]);
        if (!field) return null;
        if (active.members.length === 1) return segments.slice(1);
        return [location === "path" ? "param" : location, ...segments];
      };
      const highlightField = (path) => {
        for (const row of definitions.querySelectorAll("[data-example-path]")) {
          row.classList.toggle("is-highlighted", path !== null && row.dataset.examplePath === JSON.stringify(path));
        }
      };
      const locate = (path) => {
        if (!side || !side.getClientRects().length) {
          if (active?.available) readerTabs.activate(requestTab ? "request-examples" : "response-examples", true);
          return;
        }
        side.note.hidden = !!path && !!preview.locateExampleLine?.(path);
        if (!side.note.hidden) {
          let current = active?.value;
          const exists = path?.every((part) => {
            const key = part === null ? 0 : part;
            if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) return false;
            current = current[key];
            return true;
          });
          labelUi(side.note, exists ? "This field has no visible line in the example preview." : "This field is absent from the example.");
        }
      };
      if (tab === "parameters") {
        const parameters = operation.parameters || [];
        for (const location of ["path", "query", "header", "cookie"]) {
          const list = parameters.filter((parameter) => parameter.in === location);
          if (!list.length) continue;
          const parameterSchema = {
            properties: Object.fromEntries(list.map((parameter) => [parameter.name, {
              ...resolveSchema(parameter.schema),
              description: parameter.description ?? parameter.schema?.description,
            }])),
            required: list.filter((parameter) => parameter.required).map(({name}) => name),
          };
          definitions.appendChild(createSchemaSection(location, parameterSchema, "request", fields(location),
            locate, null, examplePath(location)));
        }
        const picker = mediaPicker();
        const body = createSchemaSection("Request body", operation.requestBody?.content?.[reading.requestMedia]?.schema,
          "request", fields(reading.requestMedia), locate, picker, examplePath("body"));
        if (body) definitions.appendChild(body);
        else if (picker) definitions.appendChild(picker);
      } else {
        const body = createSchemaSection("Fields", entry?.schema, "response", fields(reading.status + selection.media),
          locate, null, examplePath("response"));
        if (body) definitions.appendChild(body);
      }
      columns.appendChild(definitions);
      if (examples.some(({available}) => available)) {
        pair.hidden = false;
        pair.setAttribute("aria-pressed", String(reading.sideBySide));
        if (reading.sideBySide) {
          side = document.createElement("aside");
          side.className = "vext-docs-reading-examples";
          preview = drawPreview(side, examples, chosen, select, actions, true, highlightField);
          side.note = document.createElement("p");
          side.note.hidden = true;
          side.note.setAttribute("role", "status");
          side.appendChild(side.note);
          columns.appendChild(side);
        }
      }
      panel.appendChild(columns);
    };

    if (!panels.size) {
      host.appendChild(route);
      return host;
    }
    const tab = panels.has(reading.tab) ? reading.tab : initialTabs[0][0];
    const icons = { parameters: "rows", "request-examples": "code", responses: "file", "response-examples": "code" };
    const readerTabs = createTabs(initialTabs.map(([id, label]) => ({id, label, icon: icons[id], content: panels.get(id)})), tab, "vext-docs-reader-tabs", (id, previousScroll) => {
      if (reading.tab && reading.tab !== id) {
        console?.invalidate?.();
        if (console?.open && !wideConsole.matches) console.closeForReading();
        reading.scroll.set(reading.tab, previousScroll);
      }
      const changed = reading.tab !== id;
      reading.tab = id;
      draw(id);
      if (changed && host.isConnected) {
        const top = reading.scroll.get(id);
        if (top !== undefined) contentEl.scrollTop = top;
        else if (state.continuous) host.closest(".vext-docs-operation")?.scrollIntoView({block: "start"});
        else contentEl.scrollTop = 0;
      }
    });
    const bar = document.createElement("div");
    bar.className = "vext-docs-reader-bar";
    bar.append(readerTabs.tablist, pair);
    readerTabs.element.append(route, bar);
    host.append(readerTabs.element, readerTabs.panels);
    return host;
  };

  const getSecuritySchemes = () => {
    const schemes = state.spec && state.spec.components && state.spec.components.securitySchemes;
    return schemes && typeof schemes === "object" ? schemes : {};
  };

  const authSlot = (scheme) => {
    if (scheme?.type === "http" && text(scheme.scheme).toLowerCase() === "bearer") {
      return { where: "header", field: "authorization", bearer: true };
    }
    if (scheme?.type !== "apiKey" || typeof scheme.name !== "string" || !scheme.name.trim()) return null;
    if (scheme.in === "query") return { where: "query", field: scheme.name };
    const field = scheme.name.toLowerCase();
    if (scheme.in === "header" && !["cookie", "cookie2", "set-cookie", "host", "content-length"].includes(field)) {
      return { where: "header", field };
    }
    return null;
  };

  const getSupportedAuthSchemes = () => Object.entries(getSecuritySchemes())
    .filter(([, scheme]) => authSlot(scheme))
    .map(([name, scheme]) => ({ name, scheme }));

  const getOperationSecurity = (operation) => {
    if (operation && Array.isArray(operation.security)) return operation.security;
    return state.spec && Array.isArray(state.spec.security) ? state.spec.security : [];
  };

  const allowsAnonymous = (requirements) => requirements.some(
    (requirement) => requirement && Object.keys(requirement).length === 0
  );

  const describeOperationSecurity = (operation) => {
    if (operation && Array.isArray(operation.security) && operation.security.length === 0) return translateUi("no auth");
    const requirements = getOperationSecurity(operation);
    const names = Array.from(new Set(requirements.flatMap((requirement) => Object.keys(requirement || {}))));
    return names.length > 0 ? uiMessage(allowsAnonymous(requirements) ? "optional auth: {0}" : "auth: {0}", names.join(", "))()
      : translateUi("no auth");
  };

  const renderAuthControls = () => {
    const existing = document.getElementById("vext-docs-auth");
    existing?.remove();
    const previousTrigger = document.getElementById("vext-docs-authorize");
    const schemes = getSupportedAuthSchemes();
    if (Object.keys(getSecuritySchemes()).length === 0) {
      previousTrigger?.remove();
      preferenceViews.get("vext-docs-auth")?.tab.remove();
      preferenceViews.delete("vext-docs-auth");
      refreshAuthorization = () => {};
      renderPreferenceTabs();
      return;
    }
    const header = headerEl?.querySelector(".vext-docs-header-actions");
    if (!header) return;
    const details = document.createElement("details");
    details.id = "vext-docs-auth";
    details.className = "vext-docs-auth vext-docs-preference-panel";
    escapeDetails(details);
    details.append(labelUi(document.createElement("summary"), "Done"),
      labelUi(document.createElement("h2"), "Authorization"));
    const frame = document.createElement("div");
    frame.className = "vext-docs-preference-grid";
    const body = document.createElement("div");
    body.className = "vext-docs-auth-body";
    const scopeCard = document.createElement("div");
    scopeCard.className = "vext-docs-preference-card";
    const scopeTarget = document.createElement("code");
    const scopeOperation = document.createElement("code");
    const scopeState = document.createElement("p");
    scopeCard.append(labelUi(document.createElement("strong"), "Current operation"), scopeOperation,
      labelUi(document.createElement("strong"), "Request server"), scopeTarget, scopeState);
    frame.append(body, scopeCard);
    const inputs = [];
    const scope = state.authTarget || defaultAuthContext();
    const status = document.createElement("p");
    status.className = "vext-docs-auth-status";
    status.setAttribute("role", "status");
    labelUi(status, schemes.length
      ? "Credentials apply to this source and server for this browser session."
      : "These schemes rely on browser sessions or an external sign-in.");
    for (const { name, scheme } of schemes) {
      const label = document.createElement("label");
      const labelText = document.createElement("span");
      const slot = authSlot(scheme);
      labelUi(labelText, () => scheme.type === "apiKey" ? scheme.name : "Authorization · Bearer");
      const input = document.createElement("input");
      input.type = "password";
      input.autocomplete = "off";
      input.setAttribute("aria-label", name);
      input.addEventListener("input", () => refreshAuthorization());
      const setPlaceholder = () => labelUi(input, readStoredAuth(name, scope) ? "Configured" :
        scheme.type === "http" ? "Bearer token" : "API key", "placeholder");
      setPlaceholder();
      const apply = () => {
        if (!input.value.trim()) return;
        writeStoredAuth(name, input.value.trim(), scope);
        input.value = "";
        setPlaceholder();
        labelUi(status, uiMessage("Credentials saved for {0}.", name));
        emitAuthChange();
      };
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        apply();
      });
      label.appendChild(labelText);
      label.appendChild(input);
      const credential = document.createElement("div");
      credential.className = "vext-docs-credential";
      const heading = document.createElement("div");
      heading.className = "vext-docs-credential-heading";
      const badges = document.createElement("div");
      badges.className = "vext-docs-credential-badges";
      const schemeTitle = document.createElement("strong");
      schemeTitle.textContent = name;
      const itemState = document.createElement("span");
      itemState.className = "vext-docs-credential-state";
      badges.append(schemeTitle, itemState);
      const place = labelUi(document.createElement("span"), slot.where === "query" ? "Query" : "Header");
      place.className = "vext-docs-credential-place";
      heading.append(badges, place);
      const controls = document.createElement("div");
      controls.className = "vext-docs-credential-actions";
      const applyButton = addControlIcon(createSecondaryButton("Apply", apply), "check");
      applyButton.classList.add("vext-docs-primary-button", "vext-docs-auth-apply");
      const clearSingle = createSecondaryButton("Clear", () => {
        input.value = "";
        writeStoredAuth(name, "", scope);
        setPlaceholder();
        labelUi(status, uiMessage("Credentials cleared for {0}.", name));
        for (const console of operationConsoles()) {
          console.clearManualAuth?.(scope, slot);
        }
        emitAuthChange();
      });
      clearSingle.classList.add("vext-docs-auth-single-clear");
      controls.append(applyButton, clearSingle);
      credential.append(heading, label, controls);
      body.appendChild(credential);
      inputs.push({ name, slot, input, itemState, applyButton, clearSingle, setPlaceholder });
    }
    const actions = document.createElement("div");
    actions.className = "vext-docs-auth-actions";
    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "vext-docs-auth-clear";
    labelUi(clearButton, "Clear credentials");
    clearButton.addEventListener("click", () => {
      for (const { name, input, setPlaceholder } of inputs) {
        input.value = "";
        writeStoredAuth(name, "", scope);
        setPlaceholder();
      }
      for (const console of operationConsoles()) {
        console.clearManualAuth?.(scope);
      }
      labelUi(status, "Credentials cleared.");
      emitAuthChange();
    });
    actions.appendChild(clearButton);
    actions.appendChild(status);
    body.appendChild(actions);
    details.appendChild(frame);
    details.open = Boolean(existing?.open);
    const trigger = previousTrigger || createSecondaryButton("Authorize", (event) => {
      const panel = document.getElementById("vext-docs-auth");
      if (panel) openPreference(panel, event.currentTarget);
    });
    trigger.id = "vext-docs-authorize";
    if (!previousTrigger) {
      addControlIcon(trigger, "lock");
      const badge = document.createElement("small");
      badge.setAttribute("aria-hidden", "true");
      trigger.appendChild(badge);
      header.prepend(trigger);
    }
    refreshAuthorization = () => {
      const consoles = operationConsoles();
      let configured = 0;
      let clearable = false;
      for (const { name, slot, input, itemState, applyButton, clearSingle } of inputs) {
        const stored = Boolean(readStoredAuth(name, scope));
        if (stored) configured++;
        itemState.dataset.configured = String(stored);
        labelUi(itemState, stored ? "Configured" : "Not configured");
        applyButton.disabled = !input.value.trim();
        clearSingle.disabled = !stored && !input.value &&
          !consoles.some((console) => console.hasManualAuth?.(scope, slot));
        clearable ||= !clearSingle.disabled;
      }
      clearButton.disabled = !clearable && !consoles.some((console) => console.hasManualAuth?.(scope));
      trigger.querySelector("small").textContent = configured + "/" + schemes.length;
      scopeTarget.textContent = JSON.parse(scope)[2];
      const selected = operationsForAnchor(state.anchor)[0];
      scopeOperation.textContent = selected ? selected.method.toUpperCase() + " " + selected.path : translateUi("No operation selected");
      labelUi(scopeState, configured
        ? uiMessage("{0} credential(s) configured. Not verified.", configured)
        : "Not configured");
    };
    details.openView = refreshAuthorization;
    refreshAuthorization();
    bindPreference(details, trigger, "Authorization");
  };

  const defaultAuthContext = () => {
    const server = resolveInitialServerValue();
    try {
      return authContext(server === CUSTOM_SERVER_VALUE ? normalizeCustomServerUrl(customServerDefaultUrl()) : resolveServerUrl(server, new Map()));
    } catch {
      return authContext();
    }
  };

  const selectedAuthSlots = (requirements, chosen) => {
    const schemes = getSecuritySchemes();
    const selected = requirements[chosen];
    if (!selected || typeof selected !== "object" || Array.isArray(selected)) return null;
    return Object.keys(selected).map((name) => ({
      name,
      slot: authSlot(Object.hasOwn(schemes, name) ? schemes[name] : null),
    }));
  };

  const buildAuthParts = (slots, scope) => {
    const headers = [];
    const query = [];
    for (const {name, slot} of slots || []) {
      const value = readStoredAuth(name, scope);
      if (!slot || !value) continue;
      if (slot.where === "header") {
        headers.push([slot.field, slot.bearer && !/^Bearer /iu.test(value) ? "Bearer " + value : value]);
      } else if (!query.some(([key]) => key === slot.field)) {
        query.push([slot.field, value]);
      }
    }
    return { headers: Object.fromEntries(headers), query };
  };

  const authInputProblem = (slots, request, url) => {
    if (!slots) return uiMessage("Choose an authorization option.");
    const seen = new Map();
    for (const {name, slot} of slots) {
      if (!slot) continue;
      const key = slot.where + ":" + slot.field;
      if (seen.has(key)) {
        const existing = seen.get(key);
        return () => uiMessage("Authorization conflict: {0} and {1} use the same {2} field ({3}).", existing, name, translateUi(slot.where), slot.field)();
      }
      seen.set(key, name);
    }
    for (const {name, slot} of slots) {
      if (!slot) return uiMessage("Missing or unsupported authorization: {0}", name);
      const values = slot.where === "query" ? url.searchParams.getAll(slot.field) : [request.headers[slot.field]];
      if (values.length > 1) return uiMessage("Multiple values for authorization query field: {0}", slot.field);
      const value = text(values[0]).trim();
      if (!value || slot.bearer && !/^Bearer +[^ ]/iu.test(value)) return uiMessage("Missing or unsupported authorization: {0}", name);
    }
    return null;
  };

  const describeAuthInjection = (slots, scope) => {
    if (!slots) return [uiMessage("Choose an authorization option.")];
    if (!slots.length) return [uiMessage("No automatic authorization for this selection.")];
    return slots.map(({name, slot}) => {
      if (!slot) return uiMessage("{0} relies on browser credentials or an external sign-in. Use manual Send.", name);
      return () => uiMessage("{0} · {1} {2} · {3}", name, translateUi(slot.where), slot.field,
        translateUi(readStoredAuth(name, scope) ? "Configured" : "Not configured"))();
    });
  };

  const canTryOperation = (method, path, operation) =>
    method !== "trace" && getOperationKind(operation, path) !== "frontend-route" &&
    config.ui?.tryItOut === true && activeSource()?.tryItOut !== false &&
    operation["x-vext-docs-tryItOut"] !== false;

  let wideConsole;
  const consoleDock = document.getElementById("vext-docs-console-dock");
  let activeConsole = null;

  const syncConsolePlacement = (console) => {
    if (console.open && activeConsole !== console) {
      if (activeConsole) {
        const previous = activeConsole;
        activeConsole = null;
        previous.open = false;
        syncConsolePlacement(previous);
      }
      activeConsole = console;
    } else if (!console.open && activeConsole === console) activeConsole = null;
    const docked = console.open && wideConsole.matches;
    const host = docked ? consoleDock : console.readerHost;
    if (console.parentElement !== host) {
      const focused = console.contains(document.activeElement) ? document.activeElement : null;
      host.appendChild(console);
      focused?.focus({preventScroll: true});
    }
    consoleDock.hidden = !consoleDock.childElementCount;
    labelUi(console.querySelector("summary"), docked ? "Close console" : "Back to docs");
  };
  const setupConsoleDock = () => {
    wideConsole = window.matchMedia("(min-width: 1280px)");
    wideConsole.addEventListener("change", () => {
      if (activeConsole) syncConsolePlacement(activeConsole);
    });
  };
  const operationConsoles = () => [
    ...panelEl.querySelectorAll(".vext-docs-tryout"), ...consoleDock.children,
  ];
  const clearDocumentPanel = () => {
    const serverPanel = preferenceViews.get("vext-docs-server-settings")?.panel;
    if (serverPanel?.open) {
      serverPanel.closeView?.();
      serverPanel.open = false;
    }
    activeConsole = null;
    clear(consoleDock);
    consoleDock.hidden = true;
    clear(panelEl);
  };

  const createOperation = (method, path, operation, anchorStatus) => {
    const item = document.createElement("article");
    item.className = "vext-docs-operation";
    item.id = operationAnchorId(method, path);

    const methodEl = document.createElement("span");
    methodEl.className = "vext-docs-method";
    methodEl.textContent = method.toUpperCase();
    methodEl.dataset.method = method;
    const route = document.createElement("div");
    route.className = "vext-docs-operation-route";
    route.appendChild(methodEl);

    const body = document.createElement("div");
    body.className = "vext-docs-operation-body";
    const pathEl = document.createElement("p");
    pathEl.className = "vext-docs-path";
    pathEl.textContent = path;
    route.appendChild(pathEl);

    const heading = document.createElement("div");
    heading.className = "vext-docs-operation-header";
    const breadcrumb = document.createElement("div");
    breadcrumb.className = "vext-docs-breadcrumb";
    const trail = document.createElement("span");
    trail.textContent = path.split("/").filter(Boolean).join(" / ") || "/";
    const tools = document.createElement("div");
    tools.className = "vext-docs-breadcrumb-tools";
    tools.appendChild(addControlIcon(createCopyButton("Copy link", () => linkForAnchor(item.id)), "link", true));
    breadcrumb.append(trail, tools);
    const titlebar = document.createElement("div");
    titlebar.className = "vext-docs-titlebar";
    const summary = document.createElement("h1");
    summary.className = "vext-docs-summary";
    const description = text(operation.description);
    const title = operation.summary || (description.length <= 120 && description) || operation.operationId;
    if (title) summary.textContent = text(title);
    else if (description) summary.textContent = path;
    else labelUi(summary, "No summary");
    titlebar.appendChild(summary);
    heading.append(breadcrumb, titlebar);
    if (description && description !== title) {
      if (description.length <= 320) appendFormattedDescription(heading, description);
      else {
        const disclosure = document.createElement("div");
        disclosure.className = "vext-docs-operation-description";
        const excerpt = document.createElement("p");
        excerpt.className = "vext-docs-description-summary";
        const firstLine = description.trim().split(/\\n/u)[0];
        const firstSentence = firstLine.match(/^.{60,185}?[。！？.!?]/u)?.[0];
        excerpt.textContent = (firstSentence || firstLine.slice(0, 175)).trim() + "…";
        const expand = createSecondaryButton("Read full description", () => {
          const expanded = disclosure.classList.toggle("is-expanded");
          labelUi(expand, expanded ? "Collapse description" : "Read full description");
          expand.setAttribute("aria-expanded", String(expanded));
        });
        expand.setAttribute("aria-expanded", "false");
        disclosure.append(excerpt, expand);
        appendFormattedDescription(disclosure, description);
        heading.appendChild(disclosure);
      }
    }
    body.appendChild(heading);

    const meta = document.createElement("div");
    meta.className = "vext-docs-meta";
    if (operation.deprecated) appendBadge(meta, "deprecated");
    if (operation["x-vext-docs-tryItOut"] === false) appendBadge(meta, "try it out disabled");
    const security = describeOperationSecurity(operation);
    if (security) {
      const badge = getSupportedAuthSchemes().length
        ? createSecondaryButton(security, () => {
            const auth = document.getElementById("vext-docs-auth");
            if (auth) openPreference(auth, badge);
          }, false)
        : document.createElement("span");
      labelUi(badge, () => describeOperationSecurity(operation));
      badge.classList.add("vext-docs-auth-badge");
      meta.appendChild(badge);
    }
    route.appendChild(addControlIcon(createCopyButton("Copy path", () => path), "copy", true));
    if (meta.childNodes.length > 0) titlebar.appendChild(meta);

    const metadata = createOperationMetadata(method, path, operation);
    if (metadata) {
      escapeDetails(metadata);
      tools.prepend(metadata);
    }

    const console = canTryOperation(method, path, operation) ? createTryItOut(method, path, operation, body) : null;
    if (console) {
      const actions = document.createElement("div");
      actions.className = "vext-docs-route-actions";
      const open = createSecondaryButton("Try it out", () => {
        if (console.open) console.open = false;
        else {
          console.openFromReader();
          console.querySelector("summary").focus({preventScroll: true});
        }
      });
      open.setAttribute("aria-expanded", "false");
      console.addEventListener("toggle", () => {
        open.setAttribute("aria-expanded", String(console.open));
        labelUi(open, console.open ? "Close console" : "Try it out");
      });
      open.classList.add("vext-docs-primary-button");
      actions.append(addControlIcon(createSecondaryButton("Code samples", () => console.openTab("samples")), "code"),
        addControlIcon(open, "terminal"));
      route.appendChild(actions);
    }
    body.appendChild(createOperationReader(method, path, operation, console, anchorStatus, route));
    if (console) body.appendChild(console);

    item.appendChild(body);
    return item;
  };

  let tabIdSequence = 0;

  const createTabs = (items, initialId, className, onActivate) => {
    const wrapper = document.createElement("div");
    wrapper.className = className || "vext-docs-tabs";
    const tablist = document.createElement("div");
    tablist.className = "vext-docs-tablist";
    tablist.setAttribute("role", "tablist");
    wrapper.appendChild(tablist);

    const panels = document.createElement("div");
    panels.className = "vext-docs-tabpanels";
    wrapper.appendChild(panels);

    const tabs = [];
    const activate = (id, focus) => {
      const previousScroll = contentEl.scrollTop;
      for (const entry of tabs) {
        const selected = entry.id === id;
        entry.button.setAttribute("aria-selected", selected ? "true" : "false");
        entry.button.tabIndex = selected ? 0 : -1;
        entry.panel.hidden = !selected;
        if (selected && focus) {
          entry.button.focus({preventScroll: true});
          const strip = tablist.getBoundingClientRect();
          const button = entry.button.getBoundingClientRect();
          if (button.right > strip.right) tablist.scrollLeft += button.right - strip.right + 2;
          else if (button.left < strip.left) tablist.scrollLeft += button.left - strip.left - 2;
        }
      }
      if (typeof onActivate === "function") onActivate(id, previousScroll);
    };

    items.forEach((item, index) => {
      const unique = "vext-docs-tab-" + ++tabIdSequence + "-" + item.id;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vext-docs-tab";
      button.id = unique;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", unique + "-panel");
      if (item.localize === false) button.textContent = item.label;
      else labelUi(button, item.label);
      if (item.icon) addControlIcon(button, item.icon);
      button.addEventListener("click", () => activate(item.id, false));
      button.addEventListener("keydown", (event) => {
        const current = tabs.findIndex((entry) => entry.id === item.id);
        let next = current;
        if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        activate(tabs[next].id, true);
      });
      tablist.appendChild(button);

      const panel = document.createElement("div");
      panel.className = "vext-docs-tabpanel";
      panel.id = unique + "-panel";
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", unique);
      panel.appendChild(item.content);
      panels.appendChild(panel);
      tabs.push({ id: item.id, button, panel });
      if (index !== 0) panel.hidden = true;
    });

    activate(initialId || (tabs[0] && tabs[0].id), false);
    return { element: wrapper, tablist, panels, activate };
  };

  let fileDescriptionId = 0;
  const createMultipartEditor = (entry, panel, restored) => {
    const schema = resolveSchema(entry && entry.schema) || {};
    const required = new Set(Array.isArray(schema.required) ? schema.required : []);
    const fields = [];
    const unsupported = [];
    const draftLabel = document.createElement("small");
    draftLabel.className = "vext-docs-file-summary";
    draftLabel.setAttribute("role", "status");
    draftLabel.hidden = true;
    panel.appendChild(draftLabel);
    const markEdited = () => {
      draftLabel.hidden = false;
      labelUi(draftLabel, "Request draft edited");
    };
    const fileErrors = new Map();
    const binary = (item) => item && item.type === "string" && item.format === "binary";
    for (const [name, property] of Object.entries(schema.properties || {})) {
      const multiple = property && property.type === "array" && binary(property.items);
      const file = binary(property) || multiple;
      if (!file && (!property || !["string", "integer", "number", "boolean"].includes(property.type))) {
        unsupported.push(name);
        continue;
      }
      const input = document.createElement("input");
      input.type = file ? "file" : "text";
      input.name = name;
      input.required = required.has(name);
      if (multiple) input.multiple = true;
      input.addEventListener("input", markEdited);
      if (!file) {
        const saved = restored && Object.prototype.hasOwnProperty.call(restored, name) ? restored[name] : undefined;
        input.value = typeof saved === "string" ? saved : "";
        input.placeholder = String(property.example ?? property.default ?? property.type);
      }
      const label = wrapControl(name, input);
      if (input.required) {
        const marker = document.createElement("span");
        marker.className = "vext-docs-required-marker";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = "*";
        label.firstElementChild.appendChild(marker);
      }
      panel.appendChild(label);
      if (file) {
        const id = "vext-docs-file-status-" + ++fileDescriptionId;
        const type = entry?.encoding?.[name]?.contentType || (multiple ? property.items : property).contentMediaType;
        const help = labelUi(document.createElement("small"), () => [
          translateUi("Choose the file for this request."),
          type ? uiMessage("Documented file type: {0}", type)() : "",
          property.description,
        ].filter(Boolean).join(" "));
        help.className = "vext-docs-file-summary";
        help.id = id;
        const error = document.createElement("small");
        error.className = "vext-docs-file-summary vext-docs-file-error";
        error.id = id + "-error";
        error.setAttribute("role", "status");
        error.hidden = true;
        input.setAttribute("aria-describedby", id + " " + error.id);
        input.addEventListener("change", () => {
          error.hidden = true;
          input.removeAttribute("aria-invalid");
        });
        fileErrors.set(input, error);
        panel.append(help, error);
      }
      fields.push(input);
    }
    const note = document.createElement("p");
    labelUi(note, "The browser sets the multipart boundary. Reselect files after restoring history.");
    if (unsupported.length) labelUi(note, () => translateUi("The browser sets the multipart boundary. Reselect files after restoring history.") +
      " " + uiMessage("Unsupported fields: {0}", unsupported.join(", "))());
    panel.appendChild(note);
    return {
      snapshot: () => Object.fromEntries(fields.filter(input => input.type !== "file").map(input => [input.name, input.value])),
      fill(value, restore) {
        const names = [];
        for (const field of fields) {
          if (field.type === "file") continue;
          const present = Object.hasOwn(value || {}, field.name);
          field.value = present ? text(value[field.name]) : "";
          if (present) names.push(field.name);
        }
        markEdited();
        if (!restore) labelUi(draftLabel, names.length
          ? uiMessage("Filled {0}. Choose the matching file before sending.", names.join(", "))
          : "Choose the matching file before sending.");
      },
      body(validate) {
        if (!fields.length || Array.from(required).some(name => !fields.some(input => input.name === name))) {
          throw new Error("Cannot encode this multipart schema. Use a client that supports its required fields.");
        }
        const data = new FormData();
        for (const input of fields) {
          const file = input.type === "file";
          if (validate && input.required && (file ? !input.files.length : !input.value.trim())) {
            const problem = uiError("Required field: {0}", input.name);
            if (file) {
              const error = fileErrors.get(input);
              labelUi(error, problem.uiMessage);
              error.hidden = false;
              input.setAttribute("aria-invalid", "true");
            }
            throw Object.assign(problem, { tab: "body", field: input.name });
          }
          if (file) {
            for (const item of input.files) data.append(input.name, item);
          } else if (input.value !== "") data.append(input.name, input.value);
        }
        return data;
      },
    };
  };

  const createSimpleJsonForm = (schema, textarea, commit) => {
    const region = document.createElement("div");
    const form = document.createElement("div");
    form.className = "vext-docs-tryout-panel-grid";
    const error = document.createElement("p");
    const raw = textarea.parentElement;
    const rawButton = createSecondaryButton("Raw body", () => {
      setMode(false);
      textarea.focus();
    });
    const setMode = (useForm) => {
      form.hidden = !useForm;
      raw.hidden = useForm;
      rawButton.setAttribute("aria-pressed", String(!useForm));
      formButton.setAttribute("aria-pressed", String(useForm));
    };
    const scalar = (item) => ["string", "integer", "number", "boolean"].includes(resolveSchema(item)?.type);
    const shape = resolveSchema(schema);
    const supportsObject = (item) => item && item.type === "object" && item.properties &&
      !item.oneOf && !item.anyOf && !item.allOf && !item.patternProperties;
    const fields = Object.entries(shape?.properties || {}).filter(([, item]) => !resolveSchema(item)?.readOnly);
    const supported = supportsObject(shape) && fields.length <= 50 && fields.every(([, item]) =>
      scalar(item) || item.type === "array" && supportsObject(resolveSchema(item.items)) &&
        Object.values(resolveSchema(item.items).properties).every(scalar));

    const formButton = createSecondaryButton("JSON form", () => {
      if (!form.hidden) return;
      let draft;
      try { draft = JSON.parse(textarea.value); } catch { draft = null; }
      if (!supported || !draft || typeof draft !== "object" || Array.isArray(draft) ||
        formatResponseBody(textarea.value, "application/json") === textarea.value &&
        JSON.stringify(draft, null, 2) !== textarea.value ||
        fields.some(([key, item]) => item.type === "array" && Object.hasOwn(draft, key) &&
          (!Array.isArray(draft[key]) || draft[key].length > 50 ||
            draft[key].some((value) => !value || typeof value !== "object" || Array.isArray(value))))) {
        labelUi(error, "This body stays in the raw editor because a form could change its content.");
        return;
      }
      error.textContent = "";
      const sync = () => {
        textarea.value = JSON.stringify(draft, null, 2);
        commit();
      };
      const control = (parent, key, target, field) => {
        const schema = resolveSchema(field);
        if (target[key] !== undefined && target[key] !== null &&
          typeof target[key] !== (schema.type === "integer" ? "number" : schema.type)) return;
        const choices = schema.enum || (schema.type === "boolean" ? [true, false] : null);
        const input = choices ? document.createElement("select") : document.createElement("input");
        if (choices) {
          input.appendChild(new Option(translateUi("Not selected"), ""));
          choices.forEach((value) => input.appendChild(new Option(text(value), JSON.stringify(value))));
          input.value = target[key] === undefined ? "" : JSON.stringify(target[key]);
        } else {
          input.type = schema.type === "integer" || schema.type === "number" ? "number" : "text";
          if (schema.type === "number") input.step = "any";
          input.value = text(target[key]);
        }
        input.addEventListener("input", () => {
          if (choices && !input.value || input.type === "number" && input.value === "") delete target[key];
          else target[key] = choices ? JSON.parse(input.value) : input.type === "number" ? Number(input.value) : input.value;
          sync();
        });
        parent.appendChild(wrapControl(key, input));
      };
      const render = () => {
        clear(form);
        for (const [key, schema] of fields) {
          if (schema.type !== "array") {
            control(form, key, draft, schema);
            continue;
          }
          const group = createDetail(key);
          const items = draft[key] || [];
          items.forEach((item, index) => {
            const row = document.createElement("fieldset");
            const label = document.createElement("legend");
            label.textContent = key + "[" + index + "]";
            row.appendChild(label);
            for (const [name, field] of Object.entries(resolveSchema(schema.items).properties)) {
              if (!resolveSchema(field).readOnly) control(row, name, item, field);
            }
            row.appendChild(createSecondaryButton("Remove", () => {
              items.splice(index, 1);
              sync();
              render();
            }));
            group.appendChild(row);
          });
          const add = createSecondaryButton("Add row", () => {
            if (!Object.hasOwn(draft, key)) draft[key] = items;
            items.push({});
            sync();
            render();
          });
          add.disabled = items.length >= 50;
          group.appendChild(add);
          form.appendChild(group);
        }
      };
      render();
      setMode(true);
      form.querySelector("input,select,button")?.focus();
    });
    const mode = document.createElement("div");
    mode.className = "vext-docs-body-mode";
    mode.append(rawButton, formButton);
    setMode(false);
    error.setAttribute("role", "status");
    region.append(error, form);
    return { region, mode };
  };

  const createTryItOut = (method, path, operation, readerHost) => {
    const methodName = method.toUpperCase();
    const operationKey = operationIdentity(method, path);
    const sourceId = state.activeSourceId;
    const details = document.createElement("details");
    details.className = "vext-docs-tryout";
    details.readerHost = readerHost;
    details.dataset.operation = operationAnchorId(method, path);
    const summary = document.createElement("summary");
    addControlIcon(labelUi(summary, "Back to docs"), "close");
    details.appendChild(summary);

    let returnLocation;
    const rememberReaderPosition = () => {
      if (!details.open) returnLocation = { node: document.activeElement, top: contentEl.scrollTop };
    };
    summary.addEventListener("click", rememberReaderPosition);
    details.openFromReader = () => {
      rememberReaderPosition();
      details.open = true;
      syncConsolePlacement(details);
    };
    details.closeForReading = () => {
      returnLocation = null;
      details.open = false;
      syncConsolePlacement(details);
    };
    let initialized = false;
    const bodyMedia = new Set(Object.keys(operation.requestBody?.content || {}));
    const editableMember = ({ parameter, media }) => media
      ? !["GET", "HEAD"].includes(methodName) && bodyMedia.has(media) &&
        (supportedBodyType(media) || bodyMediaType(media) === "multipart/form-data")
      : parameter?.in === "path" || parameter?.in === "query" && !isAuthLikeQuery(parameter.name) ||
        parameter?.in === "header" && !isAuthLikeHeader(parameter.name);
    const allowedExample = (example) => example.available && example.members.length > 0 && example.members.every(editableMember);
    let lastResponse = operationDrafts.get(operationKey)?.lastResponse || null;
    let exampleResultView = operationDrafts.get(operationKey)?.exampleResultView || "";
    const showExampleResult = (actions) => {
      actions.querySelector("[data-example-result]")?.remove();
      if (!lastResponse?.example || !lastResponse.request) return;
      const received = lastResponse;
      const result = document.createElement("section");
      result.dataset.exampleResult = "";
      const heading = document.createElement("p");
      labelUi(heading, () => translateUi("Last example request") + " · " + received.example + " · " +
        translateUi(received.statusLine) + " · " + received.elapsed + "ms");
      const select = (view) => {
        exampleResultView = view;
        showExampleResult(actions);
        actions.querySelector("[data-example-result] [aria-pressed=true]")?.focus({preventScroll: true});
      };
      const request = createSecondaryButton("Request", () => select("request"));
      const response = createSecondaryButton("Response preview", () => select("response"));
      request.setAttribute("aria-pressed", String(exampleResultView === "request"));
      response.setAttribute("aria-pressed", String(exampleResultView === "response"));
      result.append(heading, request, response, createSecondaryButton("Open result in console", () => details.openTab("response")));
      if (exampleResultView) {
        const isRequest = exampleResultView === "request";
        const body = isRequest ? received.request.body : received.body;
        const target = document.createElement("p");
        target.textContent = received.request.method + " " + received.request.url;
        result.appendChild(target);
        if (isRequest) result.appendChild(createBlock(formatHeaderLines(received.request.headers).join("\\n")));
        if (body) {
          result.appendChild(createBlock(body.slice(0, 12000)));
          if (body.length > 12000 || isRequest && received.request.partialBody) {
            result.appendChild(labelUi(document.createElement("p"), "Partial preview"));
          }
          if (!isRequest) result.appendChild(createCopyButton("Copy body", () => received.body));
        } else {
          result.appendChild(labelUi(document.createElement("p"), isRequest ? "No request body" :
            typeof received.error === "function" ? received.error : received.binary ? () => received.binary : "No response body"));
        }
      }
      actions.appendChild(result);
    };
    const syncExampleResults = () => {
      readerHost.querySelectorAll("[data-example-controls]").forEach(showExampleResult);
    };
    const buildTryItOutPanel = () => {
      if (initialized) return;
      initialized = true;

    const grid = document.createElement("div");
    grid.className = "vext-docs-tryout-grid";
    const fixed = document.createElement("div");
    fixed.className = "vext-docs-console-fixed";
    fixed.appendChild(addControlIcon(labelUi(document.createElement("h2"), "Request console"), "terminal"));
    fixed.firstElementChild.className = "vext-docs-console-title";
    const consoleBody = document.createElement("div");
    consoleBody.className = "vext-docs-console-body";
    const environment = document.createElement("div");
    environment.className = "vext-docs-console-environment";
    consoleBody.appendChild(environment);

    const serverSelect = document.createElement("select");
    for (const option of getServerOptions()) {
      const item = document.createElement("option");
      item.value = option.value;
      if (option.label === "Same origin" || option.label === "Custom server...") labelUi(item, option.label);
      else item.textContent = option.label;
      serverSelect.appendChild(item);
    }
    serverSelect.value = resolveInitialServerValue();
    environment.appendChild(wrapControl("Server", serverSelect));
    const serverSummary = document.createElement("div");
    serverSummary.className = "vext-docs-console-summary";
    const preferenceLink = (label, id, icon) => {
      const button = createSecondaryButton(label, () => {
        const panel = preferenceViews.get(id)?.panel;
        if (panel) openPreference(panel, button);
      });
      return addControlIcon(button, icon);
    };
    const summaryServer = preferenceLink("Request server", "vext-docs-server-settings", "server");
    const summaryAuth = getSupportedAuthSchemes().length
      ? preferenceLink("Authorization", "vext-docs-auth", "lock")
      : document.createElement("small");
    labelUi(summaryServer, "Request server", "aria-label");
    serverSummary.append(summaryServer, summaryAuth);

    const customServerInput = document.createElement("input");
    customServerInput.placeholder = "https://api.example.com";
    customServerInput.value = customServerDefaultUrl();
    const customServerPanel = document.createElement("div");
    customServerPanel.className = "vext-docs-custom-server";
    const customServerTitle = document.createElement("strong");
    labelUi(customServerTitle, "Custom server");
    customServerPanel.appendChild(customServerTitle);
    customServerPanel.appendChild(wrapControl("Base URL", customServerInput));
    environment.appendChild(customServerPanel);

    const serverVariableInputs = new Map();
    const serverVariablesPanel = document.createElement("div");
    serverVariablesPanel.className = "vext-docs-server-vars";
    environment.appendChild(serverVariablesPanel);

    const targetPreview = document.createElement("code");
    targetPreview.className = "vext-docs-tryout-target";
    const responseTarget = document.createElement("code");
    responseTarget.className = targetPreview.className;
    const targetLabel = labelUi(document.createElement("span"), "Request draft");
    let draftUrl = "";
    let activeConsoleTab;
    const corsPreview = document.createElement("p");
    environment.appendChild(corsPreview);
    const consoleRoute = document.createElement("div");
    consoleRoute.className = "vext-docs-console-route";
    const methodBadge = document.createElement("span");
    methodBadge.className = "vext-docs-method";
    methodBadge.dataset.method = method.toLowerCase();
    methodBadge.textContent = methodName;
    consoleRoute.append(targetLabel, methodBadge, targetPreview, responseTarget);
    fixed.appendChild(consoleRoute);

    const paramsPanel = document.createElement("div");
    paramsPanel.className = "vext-docs-tryout-panel-grid";
    const pathInputs = [];
    for (const name of getPathParamNames(path, operation)) {
      const input = document.createElement("input");
      input.name = name;
      input.required = true;
      input.placeholder = name;
      pathInputs.push(input);
      paramsPanel.appendChild(wrapControl(uiMessage("Path {0}", name), input));
    }

    const queryEditor = createKeyValueEditor(
      "Query parameters",
      getParameterRows(operation, "query"),
      "Raw query fallback",
      buildQueryPlaceholder(operation),
      "No declared query parameters. Add a row to send manual query values.",
    );
    paramsPanel.appendChild(queryEditor.element);

    const headersEditor = createKeyValueEditor(
      "Headers",
      getParameterRows(operation, "header"),
      "Raw headers JSON fallback",
      "{\\n  \\"x-request-id\\": \\"demo\\"\\n}",
      "No declared request headers. Add a row to send manual headers.",
    );
    const headersPanel = document.createElement("div");
    const requirements = getOperationSecurity(operation);
    const authSelection = document.createElement("select");
    if (requirements.length > 1) {
      const unselected = document.createElement("option");
      unselected.value = "";
      labelUi(unselected, "Choose an authorization option");
      authSelection.appendChild(unselected);
      requirements.forEach((requirement, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        if (!requirement || typeof requirement !== "object" || Array.isArray(requirement)) {
          labelUi(option, "Unknown authorization option");
        } else if (Object.keys(requirement).length) option.textContent = Object.keys(requirement).join(" + ");
        else labelUi(option, "Anonymous");
        authSelection.appendChild(option);
        if (requirement && typeof requirement === "object" && !Array.isArray(requirement) && !Object.keys(requirement).length) authSelection.value = option.value;
      });
      headersPanel.appendChild(wrapControl("Authorization option", authSelection));
    } else authSelection.appendChild(new Option("", "0"));
    const chosenAuth = () => !requirements.length ? [] : selectedAuthSlots(requirements, Number.parseInt(authSelection.value, 10));
    headersPanel.className = "vext-docs-tryout-panel-grid";
    headersPanel.appendChild(headersEditor.element);
    const headersAuthStatus = createHeadersAuthStatus(chosenAuth, () => authContext(resolveTargetServer()));
    headersPanel.appendChild(headersAuthStatus.element);
    if (hasTryItOutHookConfig()) headersPanel.appendChild(createHookNote());

    let bodyInput = null;
    let contentTypeInput = null;
    let multipart = null;
    const bodyDrafts = new Map();
    const bodyViews = new Map();
    const examplesForBody = requestExamples(operation).filter(example =>
      allowedExample(example) && example.members.some(({media}) => bodyMediaType(media) === "multipart/form-data"));
    const bodyToolbar = document.createElement("div");
    bodyToolbar.className = "vext-docs-body-media";
    let bodyMode;
    const bodyEditor = document.createElement("div");
    bodyEditor.className = "vext-docs-tryout-panel-grid";
    const renderBody = (draft) => {
      clear(bodyEditor);
      bodyMode?.remove();
      const type = contentTypeInput.value;
      bodyInput = null;
      multipart = null;
      if (bodyMediaType(type) === "multipart/form-data") {
        let view = bodyViews.get(type);
        if (!view) {
          const element = document.createElement("div");
          element.className = "vext-docs-request-fields";
          view = { element, editor: createMultipartEditor(operation.requestBody.content[type], element, draft) };
          const examples = examplesForBody.filter(example => example.members.some(({media}) => media === type));
          if (examples.length) {
            const exampleList = document.createElement("div");
            exampleList.className = "vext-docs-body-examples";
            exampleList.appendChild(labelUi(document.createElement("small"), "Load example"));
            const choices = document.createElement("div");
            for (const example of examples) {
              const name = example.name === type ? "Documented example" : example.name;
              choices.appendChild(createSecondaryButton(name, () => details.fillExample(example), example.name === type));
            }
            exampleList.appendChild(choices);
            element.appendChild(exampleList);
          }
          const sendNote = labelUi(document.createElement("p"),
            "Sending uploads the selected files to the chosen server. Check the target address before you send.");
          sendNote.className = "vext-docs-upload-hint";
          element.appendChild(addControlIcon(sendNote, "info"));
          bodyViews.set(type, view);
        }
        bodyEditor.appendChild(view.element);
        multipart = view.editor;
      } else {
        bodyInput = document.createElement("textarea");
        bodyInput.placeholder = buildBodyPlaceholder(operation, type);
        bodyInput.value = typeof draft === "string" ? draft : "";
        labelUi(bodyInput, "Request body", "aria-label");
        const raw = document.createElement("div");
        raw.appendChild(bodyInput);
        bodyEditor.appendChild(raw);
        if (isJsonBodyType(type) && operation.requestBody?.content?.[type]?.schema) {
          const form = createSimpleJsonForm(operation.requestBody.content[type].schema, bodyInput, () => inputChanged());
          bodyMode = form.mode;
          bodyToolbar.appendChild(bodyMode);
          bodyEditor.appendChild(form.region);
        }
      }
    };
    const bodyPanel = document.createElement("div");
    bodyPanel.className = "vext-docs-tryout-panel-grid vext-docs-body-panel";
    if (!["get", "head"].includes(method.toLowerCase())) {
      contentTypeInput = document.createElement("select");
      const contentTypes = Object.keys(operation.requestBody && operation.requestBody.content || {});
      for (const contentType of contentTypes.length ? contentTypes : ["", "application/json", "text/plain", "application/x-www-form-urlencoded"]) {
        const option = document.createElement("option");
        option.value = contentType;
        if (contentType) option.textContent = contentType; else labelUi(option, "No declared media type");
        contentTypeInput.appendChild(option);
      }
      if (contentTypes.length === 1) {
        const badge = document.createElement("code");
        badge.textContent = contentTypes[0];
        bodyToolbar.appendChild(badge);
      } else bodyToolbar.appendChild(wrapControl("Content type", contentTypeInput));
      bodyPanel.append(bodyToolbar, bodyEditor);
      renderBody();
    } else {
      const emptyBody = document.createElement("p");
      emptyBody.className = "vext-docs-kv-empty";
      labelUi(emptyBody, uiMessage("No request body for {0} requests.", methodName));
      bodyPanel.appendChild(emptyBody);
    }

    const actions = document.createElement("div");
    actions.className = "vext-docs-tryout-actions";
    const button = document.createElement("button");
    button.type = "button";
    labelUi(button, "Send");
    button.className = "vext-docs-primary-button";

    const copyUrl = createCopyButton("Copy URL", () =>
      activeConsoleTab === "response" ? lastResponse?.request?.url || "" : draftUrl);
    consoleRoute.appendChild(addControlIcon(copyUrl, "copy", true));
    const renderTarget = () => {
      const viewingResponse = activeConsoleTab === "response";
      const request = lastResponse?.request;
      targetPreview.hidden = viewingResponse;
      responseTarget.hidden = !viewingResponse;
      methodBadge.hidden = viewingResponse && !request;
      const displayedMethod = viewingResponse ? request?.method : methodName;
      methodBadge.textContent = displayedMethod || "";
      methodBadge.dataset.method = displayedMethod?.toLowerCase() || "";
      labelUi(targetLabel, !viewingResponse ? "Request draft" :
        lastResponse?.transportFailed ? "Attempted request" : "Last request");
      if (request) labelUi(responseTarget, () => request.url);
      else labelUi(responseTarget, "No request sent.");
      copyUrl.disabled = !(viewingResponse ? request?.url : draftUrl);
    };

    const copyResponse = createCopyButton("Copy body", () => lastResponse?.body || "");
    copyResponse.disabled = true;

    const status = document.createElement("span");
    status.className = "vext-docs-tryout-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    actions.append(status, addControlIcon(button, "play"));

    const samples = createCodeSamplesSection(() => displayRequest(collectRequest()));

    const history = createRequestHistorySection(operationKey, () => authContext(resolveTargetServer()), (snapshot) => {
      restoreSnapshot(snapshot);
      tabs.activate(snapshot.pathValues?.length || snapshot.queryRows?.length ? "params" : "body", true);
    });

    const responseToolbar = document.createElement("div");
    responseToolbar.className = "vext-docs-response-toolbar";
    const prettyButton = createSecondaryButton("Pretty body", () => {
      responseMode = "pretty";
      renderResponseResult();
    });
    const rawButton = createSecondaryButton("Raw body", () => {
      responseMode = "raw";
      renderResponseResult();
    });
    const responseSummary = document.createElement("strong");
    responseSummary.className = "vext-docs-response-summary";
    const trace = document.createElement("details");
    trace.className = "vext-docs-response-trace";
    const traceLines = document.createElement("pre");
    trace.append(labelUi(document.createElement("summary"), "Response details"), traceLines);
    responseToolbar.append(prettyButton, rawButton, trace, copyResponse);

    const result = document.createElement("section");
    result.className = "vext-docs-tryout-result";
    result.tabIndex = 0;
    labelUi(result, "Response body", "aria-label");
    let responseMode = "pretty";
    const responsePanel = document.createElement("div");
    responsePanel.className = "vext-docs-response-panel";
    const responseHead = document.createElement("div");
    responseHead.append(responseSummary, responseToolbar);
    responsePanel.append(responseHead, result);

    let updateConsole = () => {};
    const tabs = createTabs(
      [
        ...(contentTypeInput ? [{ id: "body", label: "Body", content: bodyPanel }] :
          [{ id: "params", label: "Params", content: paramsPanel }]),
        { id: "headers", label: "Headers", content: headersPanel },
        ...(contentTypeInput ? [{ id: "params", label: "Params", content: paramsPanel }] : []),
        { id: "samples", label: "Samples", content: samples.element },
        { id: "history", label: "History", content: history.element },
        { id: "response", label: "Response", content: responsePanel },
      ],
      pathInputs.length || getParameterRows(operation, "query").some(({required}) => required)
        ? "params" : contentTypeInput ? "body" : "params",
      "vext-docs-tryout-tabs",
      (id) => {
        activeConsoleTab = id;
        grid.dataset.consoleTab = id;
        renderTarget();
        if (id === "headers") updateConsole();
        samples.show(id === "samples");
        actions.hidden = id === "history" || id === "response";
      },
    );
    details.selectTab = (id) => tabs.activate(id, true);
    fixed.appendChild(tabs.tablist);
    consoleBody.appendChild(tabs.panels);
    grid.append(fixed, serverSummary, consoleBody, actions);
    details.serverEnvironment = environment;

    const resolveTargetServer = () => serverSelect.value === CUSTOM_SERVER_VALUE
      ? normalizeCustomServerUrl(customServerInput.value)
      : resolveServerUrl(serverSelect.value, serverVariableInputs);

    const collectRequest = (validate = false, example = null) => {
      const serverUrl = resolveTargetServer();
      const scope = authContext(serverUrl);
      const auth = buildAuthParts(chosenAuth(), scope);
      let inputs = pathInputs;
      let query = queryEditor.values();
      let rawQuery = queryEditor.rawInput.value;
      let manualHeaders;
      let contentType = contentTypeInput?.value || "";
      let body;
      if (example) {
        const params = new Map();
        query = [];
        rawQuery = "";
        const headers = [];
        contentType = "";
        body = "";
        for (const {parameter, media, value} of example.members) {
          if (media) {
            contentType = media;
            body = encodeExampleBody(media, value);
          } else if (parameter.in === "path") params.set(parameter.name, text(value));
          else if (parameter.in === "query") query.push({
            key: parameter.name, value: Array.isArray(value) ? value : text(value),
            schema: parameter.schema, style: parameter.style, explode: parameter.explode, enabled: true, provided: true,
          });
          else if (parameter.in === "header") headers.push([parameter.name, text(value)]);
        }
        inputs = pathInputs.map(({name}) => ({name, value: params.get(name) || ""}));
        manualHeaders = normalizeHeaders(Object.fromEntries(headers));
      } else {
        manualHeaders = { ...normalizeHeaders(headersEditor.valuesObject()), ...normalizeHeaders(parseHeaders(headersEditor.rawInput.value)) };
        if (bodyInput && contentType && !supportedBodyType(contentType)) throw uiError("This console does not encode {0}. Use a client that supports this media type; no request was sent.", contentType);
        body = multipart ? multipart.body(validate) : bodyInput ? bodyInput.value : "";
      }
      const queryParts = collectQueryParts(query, rawQuery, auth.query);
      const target = buildTryItOutUrl(serverUrl, path, inputs, queryParts);
      const headers = { ...auth.headers, ...manualHeaders };
      const hasBody = Boolean(body) || Boolean(example && contentType);
      let autoContentTypeHeader = false;
      if (body instanceof FormData) delete headers["content-type"];
      else if (hasBody && contentType && !headers["content-type"]) {
        headers["content-type"] = contentType;
        autoContentTypeHeader = true;
      }
      return {
        method: methodName,
        target,
        headers,
        authHeaders: auth.headers,
        manualHeaders,
        autoContentTypeHeader,
        body,
        hasBody,
        server: serverSelect.value,
        resolvedServer: serverUrl,
        missingPath: inputs.find(({value}) => !value)?.name,
        displayUrl: resolveDisplayUrl(target),
        exampleInputs: example ? { pathValues: inputs, queryRows: query, contentType } : null,
      };
    };

    const collectSnapshot = () => ({
      operationKey,
      scope: authContext(resolveTargetServer()),
      server: serverSelect.value,
      customServer: customServerInput.value,
      serverVariables: [...serverVariableInputs].map(([name, input]) => [name, input.value]),
      pathValues: pathInputs.map((input) => ({ name: input.name, value: input.value })),
      queryRows: queryEditor.snapshot(),
      queryRaw: queryEditor.rawInput.value,
      headerRows: headersEditor.snapshot(),
      headerRaw: headersEditor.rawInput.value,
      body: multipart ? multipart.snapshot() : bodyInput ? bodyInput.value : "",
      contentType: contentTypeInput ? contentTypeInput.value : "",
    });

    function restoreSnapshot(snapshot, inMemory = false) {
      if (!snapshot || snapshot.operationKey !== operationKey || !inMemory && snapshot.scope !== authContext(resolveTargetServer())) return;
      details.invalidate();
      if (inMemory) {
        const optionValues = Array.from(serverSelect.options).map((option) => option.value);
        serverSelect.value = optionValues.includes(snapshot.server)
          ? snapshot.server
          : resolveInitialServerValue();
        customServerInput.value = snapshot.customServer || customServerInput.value || customServerDefaultUrl();
      }
      for (const input of pathInputs) {
        const next = (snapshot.pathValues || []).find((entry) => entry.name === input.name);
        input.value = next ? next.value : "";
      }
      queryEditor.restore(snapshot.queryRows || []);
      queryEditor.rawInput.value = snapshot.queryRaw || "";
      headersEditor.restore(snapshot.headerRows || []);
      headersEditor.rawInput.value = snapshot.headerRaw || "";
      if (contentTypeInput && Array.from(contentTypeInput.options).some(option => option.value === snapshot.contentType)) contentTypeInput.value = snapshot.contentType;
      if (contentTypeInput) {
        bodyDrafts.clear();
        bodyViews.clear();
        for (const [media, draft] of snapshot.mediaDrafts || []) bodyDrafts.set(media, draft);
        previousType = contentTypeInput.value;
        renderBody(snapshot.body);
      }
      if (inMemory) {
        renderCustomServer();
        renderServerVariables();
        for (const [name, value] of snapshot.serverVariables || []) {
          const input = serverVariableInputs.get(name);
          if (input) input.value = value;
        }
      }
      replacedDraft = null;
      filled = [];
      undoFill.hidden = true;
      updateConsole();
    }

    const manualAuthPredicates = (slot) => ({
      header: slot ? (key) => slot.where === "header" && text(key).toLowerCase() === slot.field : isAuthLikeHeader,
      query: slot ? (key) => slot.where === "query" && key === slot.field : isAuthLikeQuery,
    });
    const hasRawHeader = (predicate, clearInvalid) => {
      try {
        return Object.keys(parseHeaders(headersEditor.rawInput.value)).some((key) => predicate(key));
      } catch {
        return clearInvalid && Boolean(headersEditor.rawInput.value.trim());
      }
    };
    const hasRawQuery = (predicate) =>
      Array.from(new URLSearchParams(queryEditor.rawInput.value).keys()).some(predicate);
    details.hasManualAuth = (scope, slot) => {
      if (scope && scope !== previousTarget) return false;
      const { header, query } = manualAuthPredicates(slot);
      return headersEditor.snapshot().some(({key}) => header(key)) ||
        queryEditor.snapshot().some(({key}) => query(key)) ||
        hasRawHeader(header, !slot) || hasRawQuery(query);
    };
    details.clearManualAuth = (scope, slot) => {
      if (scope && scope !== previousTarget) return;
      const { header, query } = manualAuthPredicates(slot);
      headersEditor.removeKeys(header);
      queryEditor.removeKeys(query);
      // Keep unrelated values in raw input. An invalid whole header draft can only be cleared globally.
      if (hasRawHeader(header, !slot)) headersEditor.rawInput.value = stripRawHeaders(headersEditor.rawInput.value, header);
      if (hasRawQuery(query)) queryEditor.rawInput.value = filterRawQuery(queryEditor.rawInput.value, (key) => !query(key));
      updateConsole();
    };
    let previousTarget;
    updateConsole = () => {
      let paramsCount = queryEditor.values().length;
      let headersCount = headersEditor.values().length;
      try {
        const scope = authContext(resolveTargetServer());
        const oldTarget = previousTarget;
        const changedTarget = oldTarget && oldTarget !== scope;
        previousTarget = scope;
        if (state.authTarget !== scope && (details.open || details.settingsOpen)) {
          state.authTarget = scope;
          renderAuthControls();
        }
        if (changedTarget) {
          for (const {name} of getSupportedAuthSchemes()) writeStoredAuth(name, "", oldTarget);
          replacedDraft = null;
          undoFill.hidden = true;
          details.clearManualAuth();
          history.render();
        }
        const request = collectRequest();
        paramsCount = new URL(request.target, location.href).searchParams.size;
        headersCount = Object.keys(request.headers).length;
        const cors = isCrossOriginUrl(request.resolvedServer || request.target) ? "Browser CORS rules apply." : "Same-origin request.";
        const previewUrl = draftUrl = displayRequest(request).displayUrl;
        uiBindings.delete(targetPreview);
        targetPreview.removeAttribute("data-vext-docs-l10n");
        const pathStart = previewUrl.indexOf("/", previewUrl.indexOf("://") + 3);
        const pieces = pathStart < 0 ? [previewUrl] :
          [previewUrl.slice(0, pathStart), ...previewUrl.slice(pathStart).split(/(?=[/?&#])/u)];
        targetPreview.replaceChildren();
        pieces.forEach((piece, index) => {
          if (index) targetPreview.appendChild(document.createElement("wbr"));
          targetPreview.append(piece);
        });
        labelUi(corsPreview, cors);
        const target = new URL(request.resolvedServer || request.target, location.href);
        const crossOrigin = target.origin !== location.origin;
        labelUi(summaryServer, () => translateUi(crossOrigin ? "Request server" : "Same origin") + " · " + target.host);
        const authSlots = chosenAuth();
        const configured = authSlots?.length && authSlots.every(({name, slot}) => slot && readStoredAuth(name, scope));
        labelUi(summaryAuth, !requirements.length || authSlots?.length === 0 ? "Public" : configured ? "Configured" : "Not configured");
        headersAuthStatus.render(request);
        samples.refresh();
      } catch (error) {
        draftUrl = "";
        labelUi(targetPreview, typeof error?.uiMessage === "function" ? error.uiMessage : text(error?.message || error));
        headersAuthStatus.render(null);
        samples.refresh();
      }
      refreshAuthorization();
      renderTarget();
      for (const [id, label, count] of [
        ["params", "Params", paramsCount + pathInputs.filter((input) => input.value).length],
        ["headers", "Headers", headersCount],
      ]) {
        const tab = tabs.tablist.querySelector('[aria-controls$="-' + id + '-panel"]');
        labelUi(tab, count ? () => translateUi(label) + " (" + count + ")" : label);
      }
    };

    const renderServerVariables = () => {
      clear(serverVariablesPanel);
      serverVariableInputs.clear();
      const server = serverSelect.value === CUSTOM_SERVER_VALUE ? null : getServerDefinition(serverSelect.value);
      const variables = server && server.variables && typeof server.variables === "object"
        ? server.variables
        : {};
      const entries = Object.entries(variables);
      if (entries.length === 0) {
        serverVariablesPanel.hidden = true;
        return;
      }
      serverVariablesPanel.hidden = false;
      const title = document.createElement("strong");
      labelUi(title, "Server variables");
      serverVariablesPanel.appendChild(title);
      for (const [name, variable] of entries) {
        const typed = variable && typeof variable === "object" ? variable : {};
        const values = Array.isArray(typed.enum) ? typed.enum.map((item) => text(item)) : [];
        const control = values.length > 0 ? document.createElement("select") : document.createElement("input");
        if (values.length > 0) {
          for (const value of values) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = value;
            control.appendChild(option);
          }
        }
        control.name = name;
        control.value = text(typed.default || values[0] || "");
        control.title = text(typed.description || "");
        serverVariableInputs.set(name, control);
        bindUpdate(control);
        serverVariablesPanel.appendChild(wrapControl(name, control));
      }
    };

    const renderCustomServer = () => {
      customServerPanel.hidden = serverSelect.value !== CUSTOM_SERVER_VALUE;
      if (!customServerPanel.hidden && !customServerInput.value && customServerDefaultUrl()) {
        customServerInput.value = customServerDefaultUrl();
      }
    };

    const renderResponseResult = () => {
      clear(result);
      const current = lastResponse;
      renderTarget();
      prettyButton.setAttribute("aria-pressed", String(responseMode === "pretty"));
      rawButton.setAttribute("aria-pressed", String(responseMode === "raw"));
      copyResponse.disabled = prettyButton.disabled = rawButton.disabled = !current?.body;
      responseSummary.hidden = !current;
      trace.hidden = !current?.request;
      if (!current) {
        labelUi(result, "No request sent.");
        return;
      }
      uiBindings.get(result).delete("text");
      labelUi(responseSummary, () => [
        translateUi(current.statusLine), current.elapsed + "ms", current.example,
      ].filter(Boolean).join(" · "));
      if (current.body) {
        const block = createBlock(responseMode === "pretty" ? current.prettyBody : current.body);
        block.dataset.responseMode = responseMode;
        result.appendChild(block);
      } else if (current.binary || current.error) {
        const note = document.createElement("p");
        labelUi(note, typeof current.error === "function" ? current.error : () => current.binary || current.error);
        result.appendChild(note);
      } else result.appendChild(labelUi(document.createElement("p"), "No response body"));
      if (current.request) labelUi(traceLines, () => [
        translateUi("Request headers"), ...formatHeaderLines(current.request.headers), "",
        translateUi("Response headers"), ...current.headers, "", ...current.diagnostics.map(translateUi),
      ].join("\\n"));
    };

    let replacedDraft = null;
    let filled = [];

    const changeMedia = (media) => {
      if (media === previousType || !bodyMedia.has(media)) return;
      bodyDrafts.set(previousType, multipart ? multipart.snapshot() : bodyInput.value);
      contentTypeInput.value = media;
      previousType = media;
      renderBody(bodyDrafts.get(media));
    };
    const memberValue = ({ parameter, media }) => {
      if (media) return media === contentTypeInput?.value ? multipart?.snapshot() ?? bodyInput.value : bodyDrafts.get(media) ?? "";
      if (parameter.in === "path") return pathInputs.find((input) => input.name === parameter.name)?.value;
      const editor = parameter.in === "query" ? queryEditor : headersEditor;
      const name = parameter.in === "header" ? parameter.name.toLowerCase() : parameter.name;
      return editor.snapshot().find(({key}) => (parameter.in === "header" ? key.toLowerCase() : key) === name);
    };
    const applyMember = ({ parameter, media }, value, restore = false) => {
      if (media) {
        changeMedia(media);
        if (multipart) multipart.fill(value, restore);
        else bodyInput.value = restore ? value || "" : encodeExampleBody(media, value);
        return "body";
      }
      if (parameter.in === "path") {
        const input = pathInputs.find((item) => item.name === parameter.name);
        if (input) input.value = text(value);
        return "params";
      }
      const editor = parameter.in === "query" ? queryEditor : headersEditor;
      const matches = (key) => parameter.in === "header" ? key.toLowerCase() === parameter.name.toLowerCase() : key === parameter.name;
      const row = editor.rows.find(({key}) => matches(key.value));
      const next = restore ? value : {value: Array.isArray(value) ? value.join(",") : text(value), enabled: value !== undefined, provided: value !== undefined};
      if (row) {
        editor.setValue(row, next?.value, next?.provided);
        row.enabled.checked = row.enabled.disabled || Boolean(next?.enabled);
      } else if (next?.enabled) editor.addRow({key: parameter.name, ...next});
      return parameter.in === "header" ? "headers" : "params";
    };
    const undoFill = createSecondaryButton("Restore draft", () => {
      if (!replacedDraft) return;
      for (const {member, previous} of replacedDraft.values()) applyMember(member, previous, true);
      replacedDraft = null;
      filled = [];
      undoFill.hidden = true;
      updateConsole();
    });
    undoFill.hidden = true;
    actions.appendChild(undoFill);
    const fillExample = (example) => {
      if (!allowedExample(example)) return;
      details.invalidate();
      const keyOf = (member) => member.media || member.parameter.in + ":" + member.parameter.name;
      const selected = new Set(example.members.map(keyOf));
      const previousFill = new Map(filled.map((entry) => [keyOf(entry.member), entry]));
      const same = (value, previous) => JSON.stringify(value) === JSON.stringify(previous);
      const backup = replacedDraft || new Map();
      for (const entry of filled) {
        if (selected.has(keyOf(entry.member))) continue;
        if (same(memberValue(entry.member), entry.applied)) applyMember(entry.member, entry.previous, true);
      }
      const applied = [];
      const filledTabs = new Set();
      for (const member of example.members) {
        const key = keyOf(member);
        const current = memberValue(member);
        const previous = previousFill.get(key);
        if (!previous || !same(current, previous.applied)) backup.set(key, {member, previous: current});
        filledTabs.add(applyMember(member, member.value));
        applied.push({ member, previous: backup.get(key)?.previous, applied: memberValue(member) });
      }
      replacedDraft = backup;
      filled = applied;
      undoFill.hidden = backup.size === 0;
      updateConsole();
      tabs.activate(["body", "params", "headers"].find((tab) => filledTabs.has(tab)) || "params", true);
    };
    details.fillExample = fillExample;

    const inputChanged = () => {
      details.invalidate();
      updateConsole();
    };
    const bindUpdate = (node) => {
      node.addEventListener("input", inputChanged);
      node.addEventListener("change", inputChanged);
    };
    serverSelect.addEventListener("change", () => {
      renderCustomServer();
      renderServerVariables();
      updateConsole();
    });
    bindUpdate(serverSelect);
    bindUpdate(customServerInput);
    for (const input of pathInputs) bindUpdate(input);
    bindUpdate(authSelection);
    queryEditor.onChange = inputChanged;
    headersEditor.onChange = inputChanged;
    bindUpdate(bodyEditor);
    // 监听绑定面板自身，切换操作移除DOM后即可回收，不在document保留旧面板闭包。
    details.addEventListener(AUTH_CHANGE_EVENT, inputChanged);
    let previousType = contentTypeInput && contentTypeInput.value;
    if (contentTypeInput) {
      contentTypeInput.addEventListener("change", () => {
        const media = contentTypeInput.value;
        if (bodyMedia.has(media)) changeMedia(media);
        else {
          bodyDrafts.set(previousType, bodyInput.value);
          previousType = media;
          renderBody(bodyDrafts.get(previousType));
        }
        inputChanged();
      });
    }

    let revision = 0;
    let confirming = null;
    let busy = false;
    const cancelConfirmation = () => {
      if (!confirming) return false;
      const {row, unlock} = confirming;
      confirming = null;
      row.remove();
      unlock(false);
      return true;
    };
    details.invalidate = () => {
      revision += 1;
      cancelConfirmation();
    };
    details.cancelConfirmation = cancelConfirmation;

    const requestInputProblem = (request, quick) => {
      if (request.missingPath) return { tab: "params", field: request.missingPath, message: uiMessage("Required path parameter: {0}", request.missingPath) };
      const url = new URL(request.target, location.href);
      for (const parameter of operation.parameters || []) {
        const {name, in: where, schema} = parameter;
        if (where === "cookie" && parameter.required && quick) {
          return { tab: "headers", message: "This example needs a browser-managed cookie. Use manual Send." };
        }
        if (where !== "query" && where !== "header") continue;
        const value = where === "query" ? url.searchParams.get(name) : request.headers[name.toLowerCase()];
        const tab = where === "header" ? "headers" : "params";
        if (value == null && parameter.required) return { tab, field: name, message: uiMessage(where === "header" ? "Required header parameter: {0}" : "Required query parameter: {0}", name) };
        if (value == null || !schema || schema.type === "array") continue;
        let typed = value;
        if (schema.type === "integer" || schema.type === "number") typed = value.trim() ? Number(value) : NaN;
        if (schema.type === "boolean" && ["true", "false"].includes(value)) typed = value === "true";
        const problem = knownValueProblem(typed, schema, name);
        if (problem) return { tab, field: name, message: problem };
      }
      if (operation.requestBody?.required && !request.hasBody && !request.body) return { tab: "body", message: "A request body is required." };
      const contentType = request.headers["content-type"];
      if (request.body && isJsonBodyType(contentType) && typeof request.body === "string") {
        let value;
        try { value = JSON.parse(request.body); }
        catch { return { tab: "body", message: "Invalid JSON request body." }; }
        const entry = operation.requestBody?.content?.[bodyMediaType(contentType)] || operation.requestBody?.content?.[contentType];
        const problem = knownValueProblem(value, entry?.schema, "Body");
        if (problem) return { tab: "body", message: problem };
      }
      if (quick) {
        const message = authInputProblem(chosenAuth(), request, url);
        if (message) return { tab: "headers", message };
      }
      return null;
    };

    const waitForConfirmation = (actions, method, url, changes) => new Promise((resolve) => {
      const row = document.createElement("div");
      row.className = "vext-docs-example-confirm";
      const target = document.createElement("code");
      target.textContent = method + " " + url;
      row.appendChild(target);
      if (changes.length) {
        const disclosure = document.createElement("details");
        disclosure.open = true;
        disclosure.appendChild(labelUi(document.createElement("summary"), "The request hook changed the query or body."));
        for (const [label, before, after] of changes) {
          disclosure.append(labelUi(document.createElement("strong"), label));
          for (const [caption, value] of [["Before Hook", before], ["After Hook", after]]) {
            disclosure.append(labelUi(document.createElement("p"), caption), createBlock(value.slice(0, 2400)));
          }
        }
        row.appendChild(disclosure);
      }
      const confirm = createSecondaryButton("", () => {
        if (confirming?.row !== row) return;
        confirming = null;
        row.remove();
        resolve(true);
      });
      labelUi(confirm, () => (language === "zh-CN" ? "确认发送 " : "Confirm send ") + method);
      const cancel = createSecondaryButton("Cancel", cancelConfirmation);
      row.append(confirm, cancel);
      actions.appendChild(row);
      confirming = { row, unlock: resolve };
      row.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          cancelConfirmation();
        }
      });
      cancel.focus();
    });

    const send = async (example = null, actions = null, trigger = null) => {
      if (busy || !details.isConnected || !canTryOperation(method, path, operation)) return;
      busy = true;
      button.disabled = true;
      if (trigger) trigger.disabled = true;
      readerHost.querySelectorAll("[data-example-result]").forEach((node) => node.remove());
      const feedback = example ? labelUi(actions.querySelector("[data-example-feedback]"), "Sending...") : status;
      labelUi(feedback, "Sending...");
      const startedRevision = revision;
      const isCurrent = () => details.isConnected && revision === startedRevision && canTryOperation(method, path, operation);
      const hookDiagnostics = [];
      const hookContext = { method: methodName, path, operation, source: activeSource() };
      const securitySchemes = getSecuritySchemes();
      let historyEntry;
      let outcome;
      let secrets = [];
      let attempted = false;
      let startedAt;
      let requestDetails;
      let restoreTrigger = false;
      try {
        if (example && (!runtimeConfigReady || hookScriptFailed || !allowedExample(example))) {
          throw new Error("Example verification is unavailable.");
        }
        const original = collectRequest(true, example);
        const snapshot = original.exampleInputs ? {
          ...original.exampleInputs,
          operationKey,
          scope: authContext(original.resolvedServer),
        } : collectSnapshot();
        secrets = requestSecrets(original);
        if (original.missingPath) {
          const problem = requestInputProblem(original, Boolean(example));
          throw Object.assign(new Error(problem.message()), { tab: problem.tab, field: problem.field, uiMessage: problem.message });
        }
        const request = await applyBeforeRequestHook(original, hookContext, hookDiagnostics, Boolean(example));
        if (!isCurrent()) return;
        const originalUrl = new URL(original.target, location.href);
        const actualUrl = new URL(request.target, location.href);
        const changedTarget = originalUrl.origin !== actualUrl.origin || originalUrl.pathname !== actualUrl.pathname;
        if (example && (changedTarget || original.method !== request.method)) {
          throw new Error("The request hook changed the method or operation URL. Use manual Send.");
        }
        if (changedTarget) {
          request.headers = Object.fromEntries(Object.entries(request.headers).filter(([key, value]) =>
            !isAuthLikeHeader(key) && maskSecrets(value, secrets) === text(value)));
          actualUrl.search = filterRawQuery(actualUrl.search, (key) =>
            !isAuthLikeQuery(key) && actualUrl.searchParams.getAll(key).every((value) => maskSecrets(value, secrets) === value));
          request.target = actualUrl.href;
          const bodyValues = request.body instanceof FormData ? [...request.body.values()].filter((value) => typeof value === "string") : [request.body];
          if (maskSecrets(actualUrl.pathname, secrets) !== actualUrl.pathname ||
            bodyValues.some((value) => maskSecrets(value, secrets) !== text(value))) {
            throw new Error("The request hook changed the target while the request still contains credentials.");
          }
        }
        // Capture the sending source's credential projection before waiting for confirmation or a response.
        secrets = [...new Set([...secrets, ...requestSecrets(request)])].sort((a, b) => b.length - a.length);
        const projected = displayRequest(request, secrets);
        const actualTarget = projected.displayUrl;
        const problem = requestInputProblem(request, Boolean(example));
        if (problem) {
          const message = typeof problem.message === "function" ? problem.message : uiMessage(problem.message);
          const error = new Error(message());
          error.uiMessage = message;
          error.tab = problem.tab;
          error.field = problem.field;
          throw error;
        }
        const changes = [];
        if (example && actualUrl.search !== originalUrl.search) {
          changes.push(["Query parameters", new URL(displayRequest(original, secrets).target).search, new URL(actualTarget).search]);
        }
        if (example && request.body !== original.body) {
          changes.push(["Request body", maskSecrets(original.body, secrets), text(projected.body)]);
        }
        if (example && (!["GET", "HEAD"].includes(request.method) || request.server === CUSTOM_SERVER_VALUE ||
          actualUrl.origin !== location.origin || changes.length)) {
          labelUi(feedback, "Confirm the request below.");
          if (!await waitForConfirmation(actions, request.method, actualTarget, changes) || !isCurrent()) {
            labelUi(feedback, "Not sent.");
            restoreTrigger = isCurrent();
            return;
          }
        }
        // Hooks and manual headers must not override the browser-generated boundary.
        if (request.body instanceof FormData) delete request.headers["content-type"];
        const init = { method: request.method, headers: request.headers };
        if (example || requestSecrets(request).length) init.redirect = "error";
        if (request.hasBody || request.body) init.body = request.body;
        if (!details.isConnected) return;
        init.headers = new Headers(init.headers);
        requestDetails = {
          method: request.method,
          url: actualTarget,
          headers: projected.headers,
          body: typeof projected.body === "string" ? projected.body.slice(0, 12000) : "",
          partialBody: typeof projected.body === "string" && projected.body.length > 12000,
        };
        const recoverable = !changedTarget && request.method === original.method
          ? safeHistoryInput({
            ...snapshot,
            queryRows: actualUrl.search === originalUrl.search ? snapshot.queryRows : [],
          }, secrets) : null;
        historyEntry = {
          operationKey,
          scope: authContext(request.resolvedServer),
          method: request.method,
          url: actualTarget,
          time: new Date().toISOString(),
          example: maskSecrets(example?.name, secrets),
          input: recoverable && (recoverable.pathValues.length || recoverable.queryRows.length ||
            recoverable.body && Object.keys(recoverable.body).length) ? recoverable : null,
        };
        startedAt = performance.now();
        attempted = true;
        const response = await fetch(request.target, init);
        const elapsed = Math.round(performance.now() - startedAt);
        outcome = { status: response.status, elapsed };
        const media = response.headers.get("content-type") || "";
        const type = bodyMediaType(media);
        const isText = !type || isJsonBodyType(type) || type.startsWith("text/") ||
          type === "application/xml" || type === "application/javascript" || type.endsWith("+xml");
        const hasBody = request.method !== "HEAD" && ![204, 205, 304].includes(response.status);
        const binary = hasBody && !isText ? await response.blob() : null;
        const responseText = hasBody && !binary ? await response.text() : "";
        const responseHeaders = [];
        response.headers.forEach((value, key) => {
          responseHeaders.push(key + ": " + formatHeaderPreviewValue(key, value, securitySchemes));
        });
        const statusLine = response.status + " " + maskSecrets(response.statusText, secrets);
        const binaryDescription = binary ? media + " · " + binary.size + " bytes" : "";
        let received = {
          statusLine,
          url: actualTarget,
          request: { ...requestDetails, headers: { ...requestDetails.headers } },
          elapsed,
          example: example?.name,
          headers: responseHeaders,
          body: responseText,
          prettyBody: formatResponseBody(responseText, media),
          binary: binaryDescription,
          error: "",
          diagnostics: hookDiagnostics,
        };
        received = await applyAfterResponseHook(
          received,
          request,
          hookContext,
          hookDiagnostics,
        );
        received.body = maskSecrets(received.body, secrets);
        received.prettyBody = formatResponseBody(received.body, media);
        if (received.statusLine !== statusLine) received.statusLine = maskSecrets(received.statusLine, secrets);
        received.request = requestDetails;
        received.url = actualTarget;
        received.example = historyEntry.example;
        received.elapsed = elapsed;
        received.binary = maskSecrets(received.binary, secrets);
        received.error = maskSecrets(received.error, secrets);
        received.headers = responseHeaders.map((line) => maskSecrets(line, secrets));
        received.diagnostics = hookDiagnostics.map((line) => maskSecrets(line, secrets));
        if (!details.isConnected) return;
        lastResponse = received;
        exampleResultView = "";
        history.render();
        renderResponseResult();
        if (!example) tabs.activate("response", false);
        labelUi(feedback, example ? "" : "Done.");
        syncExampleResults();
      } catch (error) {
        if (!attempted && !isCurrent()) return;
        const describeError = () => maskSecrets(attempted
          ? translateUi(outcome.status === "ERR" ? "The browser did not receive a response." : "The browser could not read the response.")
          : error?.uiMessage?.() || translateUi(text(error?.message)), secrets);
        if (attempted && !outcome) outcome = { status: "ERR", elapsed: Math.round(performance.now() - startedAt) };
        if (!details.isConnected) return;
        if (attempted) lastResponse = {
          statusLine: "Request failed.",
          transportFailed: outcome.status === "ERR",
          request: requestDetails,
          example: historyEntry?.example,
          elapsed: outcome.elapsed,
          headers: [],
          body: "",
          prettyBody: "",
          error: describeError,
          diagnostics: hookDiagnostics.map((line) => maskSecrets(line, secrets)),
        };
        if (attempted) exampleResultView = "";
        renderResponseResult();
        if (attempted && !example) tabs.activate("response", false);
        if (error.tab) {
          if (example) details.openFromReader();
          tabs.activate(error.tab, true);
          const editor = error.tab === "params" ? queryEditor : headersEditor;
          const row = error.field && editor.rows.find(({key}) => key.value.toLowerCase() === error.field.toLowerCase());
          const control = (error.field && pathInputs.find(({name}) => name === error.field)) || row?.value ||
            (error.tab === "body" ? bodyInput || [...bodyEditor.querySelectorAll("input")].find((input) => input.name === error.field) :
              error.tab === "headers" && authSelection.isConnected ? authSelection : null);
          control?.focus();
        }
        labelUi(feedback, () => translateUi(attempted ? "Request failed." : "Not sent.") + " " + describeError());
        if (example && details.open) labelUi(status, () =>
          translateUi(attempted ? "Request failed." : "Not sent.") + " " + describeError());
      } finally {
        busy = false;
        button.disabled = false;
        if (trigger) trigger.disabled = false;
        if (outcome && historyEntry) pushRequestHistory({ ...historyEntry, ...outcome });
        if (details.isConnected) {
          history.render();
          syncExampleResults();
        }
        if (restoreTrigger && trigger?.isConnected) trigger.focus();
      }
    };
    details.verifyExample = send;
    button.addEventListener("click", () => send());

      details.saveDraft = () => {
        if (state.activeSourceId !== sourceId) return;
        try {
          const snapshot = collectSnapshot();
          // Retain the ordinary inputs in memory. Neither credentials nor File objects travel with them.
          snapshot.headerRows = snapshot.headerRows.filter(({key}) => !isAuthLikeHeader(key));
          snapshot.headerRaw = stripRawHeaders(snapshot.headerRaw);
          snapshot.queryRows = snapshot.queryRows.filter(({key}) => !isAuthLikeQuery(key));
          snapshot.queryRaw = filterRawQuery(snapshot.queryRaw, (key) => !isAuthLikeQuery(key));
          snapshot.mediaDrafts = [...bodyDrafts];
          snapshot.lastResponse = lastResponse;
          snapshot.exampleResultView = exampleResultView;
          operationDrafts.set(operationKey, snapshot);
        } catch {
          // A partial server URL cannot define a restoration context.
        }
      };
      details.appendChild(grid);
      renderCustomServer();
      renderServerVariables();
      const saved = operationDrafts.get(operationKey);
      if (saved) {
        restoreSnapshot(saved, true);
        lastResponse = saved.lastResponse || null;
        exampleResultView = saved.exampleResultView || "";
        syncExampleResults();
      }
      renderResponseResult();
      updateConsole();
      history.render();
    };

    details.invalidate = () => {};
    details.moveServerControls = (target) => {
      details.settingsOpen = true;
      buildTryItOutPanel();
      const environment = details.serverEnvironment;
      const home = environment.parentElement;
      target.appendChild(environment);
      return () => {
        details.settingsOpen = false;
        home.prepend(environment);
      };
    };
    details.exampleActions = (actions, example) => {
      if (!allowedExample(example)) {
        actions.appendChild(labelUi(document.createElement("small"), "This example is read-only."));
        return;
      }
      const locations = { path: "Path parameters", query: "Query parameters", header: "Request headers" };
      const location = document.createElement("small");
      labelUi(location, () => example.members.map(({parameter, media}) =>
        media || translateUi(locations[parameter.in] || parameter.in) + " " + parameter.name).join(" · "));
      actions.appendChild(location);
      const fill = createSecondaryButton("Use in console", () => {
        details.openFromReader();
        buildTryItOutPanel();
        details.fillExample(example);
      });
      actions.appendChild(labelUi(fill, "Fills request inputs without sending.", "title"));
      const feedback = document.createElement("span");
      feedback.dataset.exampleFeedback = "";
      feedback.setAttribute("role", "status");
      if (example.members.some(({media}) => bodyMediaType(media) === "multipart/form-data")) {
        labelUi(feedback, "Select files in the console before sending.");
      } else if (runtimeConfigReady && !hookScriptFailed) {
        const run = createSecondaryButton("Send example request", () => {
          buildTryItOutPanel();
          details.verifyExample(example, actions, run);
        });
        run.classList.add("vext-docs-primary-button");
        actions.appendChild(addControlIcon(run, "play"));
      }
      actions.dataset.exampleControls = "";
      actions.appendChild(feedback);
      showExampleResult(actions);
    };
    details.openTab = (id) => {
      details.openFromReader();
      buildTryItOutPanel();
      details.selectTab(id);
    };
    details.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && details.open) {
        event.stopPropagation();
        if (details.cancelConfirmation?.()) return;
        details.open = false;
      }
    });
    details.addEventListener("toggle", () => {
      if (!details.isConnected) return;
      syncConsolePlacement(details);
      if (details.open) {
        buildTryItOutPanel();
        details.dispatchEvent(new Event(AUTH_CHANGE_EVENT));
        if (!wideConsole.matches) {
          const heading = readerHost.querySelector(".vext-docs-operation-header");
          if (heading) {
            const anchor = contentEl.scrollTop + heading.getBoundingClientRect().bottom - contentEl.getBoundingClientRect().top;
            const hint = details.querySelector(".vext-docs-upload-hint");
            // Wrapped help can be scrolled into view without moving the initial editor position.
            const extraHelp = hint ? Math.max(0, hint.getBoundingClientRect().height - parseFloat(getComputedStyle(hint).lineHeight)) : 0;
            const scrollLimit = contentEl.scrollHeight - contentEl.clientHeight - extraHelp;
            contentEl.scrollTop = Math.min(anchor, Math.max(0, scrollLimit));
          }
          details.querySelector('[role="tab"][aria-selected="true"]')?.focus({preventScroll: true});
        }
      } else if (returnLocation) {
        const {node, top} = returnLocation;
        returnLocation = null;
        const focus = node?.isConnected && !details.contains(node) ? node
          : readerHost.querySelector(".vext-docs-operation-route .vext-docs-primary-button");
        focus?.focus({preventScroll: true});
        requestAnimationFrame(() => {
          if (details.isConnected && !details.open && !activeConsole) contentEl.scrollTop = top;
        });
      }
    });
    return details;
  };

  const createOperationMetadata = (method, path, operation) => {
    const badges = document.createElement("div");
    badges.className = "vext-docs-meta";
    if (operation.operationId) appendBadge(badges, "operationId: " + operation.operationId);
    appendBadge(badges, getOperationKind(operation, path) === "frontend-route" ? "page" : "http api");
    if (Array.isArray(operation.tags)) {
      for (const tag of operation.tags) appendBadge(badges, "tag: " + tag);
    }
    if (badges.childNodes.length === 0) return null;
    const details = document.createElement("details");
    details.className = "vext-docs-metadata";
    const summary = document.createElement("summary");
    labelUi(summary, "Metadata");
    details.appendChild(summary);
    details.appendChild(badges);
    return details;
  };

  const wrapControl = (labelText, control) => {
    const label = document.createElement("label");
    const span = document.createElement("span");
    labelUi(span, labelText);
    label.appendChild(span);
    label.appendChild(control);
    return label;
  };

  const createSecondaryButton = (label, onClick, localize = true) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vext-docs-secondary-button";
    if (localize) labelUi(button, label);
    else button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  };

  const getServerDefinitions = () => {
    const servers = state.spec && Array.isArray(state.spec.servers) ? state.spec.servers : [];
    return servers
      .filter((server) => server && server.url)
      .map((server) => ({
        ...server,
        url: text(server.url).trim(),
      }))
      .filter((server) => server.url);
  };

  const tryItOutConfig = () =>
    config && config.tryItOut && typeof config.tryItOut === "object"
      ? config.tryItOut
      : {};

  const shouldIncludeSameOriginServer = (servers) => {
    const mode = tryItOutConfig().sameOrigin === undefined ? "auto" : tryItOutConfig().sameOrigin;
    if (mode === true) return true;
    if (mode === false) return false;
    return servers.length === 0;
  };

  const isCustomServerEnabled = () => tryItOutConfig().customServer !== false;

  const customServerDefaultUrl = () => text(tryItOutConfig().customServerUrl).trim();

  const normalizeDefaultServerValue = (value, servers, options) => {
    const requested = text(value).trim();
    if (!requested) return "";
    if (requested === "same-origin") return SAME_ORIGIN_SERVER_VALUE;
    if (requested === "custom") return CUSTOM_SERVER_VALUE;
    if (requested === "first") return servers[0] ? servers[0].url : "";
    return options.some((option) => option.value === requested) ? requested : "";
  };

  const getServerOptions = () => {
    const servers = getServerDefinitions();
    const options = [];
    for (const server of servers) {
      const url = server.url;
      if (!url) continue;
      const description = server.description ? text(server.description) + " - " : "";
      if (!options.some((entry) => entry.value === url)) {
        options.push({ label: description + url, value: url });
      }
    }
    if (shouldIncludeSameOriginServer(servers) && !options.some((entry) => entry.value === SAME_ORIGIN_SERVER_VALUE)) {
      options.push({ label: "Same origin", value: SAME_ORIGIN_SERVER_VALUE });
    }
    if (isCustomServerEnabled()) {
      options.push({ label: "Custom server...", value: CUSTOM_SERVER_VALUE });
    }
    if (options.length === 0) {
      options.push({ label: "Same origin", value: SAME_ORIGIN_SERVER_VALUE });
    }
    return options;
  };

  const resolveInitialServerValue = () => {
    const servers = getServerDefinitions();
    const options = getServerOptions();
    const optionValues = options.map((option) => option.value);
    const configuredRaw = text(tryItOutConfig().defaultServer).trim();
    const configured = normalizeDefaultServerValue(configuredRaw, servers, options);
    if (configuredRaw && configured && optionValues.includes(configured)) return configured;
    if (configuredRaw && configured === SAME_ORIGIN_SERVER_VALUE && optionValues.includes(SAME_ORIGIN_SERVER_VALUE)) return SAME_ORIGIN_SERVER_VALUE;
    if (customServerDefaultUrl() && optionValues.includes(CUSTOM_SERVER_VALUE)) return CUSTOM_SERVER_VALUE;
    if (servers[0] && optionValues.includes(servers[0].url)) return servers[0].url;
    if (optionValues.includes(SAME_ORIGIN_SERVER_VALUE)) return SAME_ORIGIN_SERVER_VALUE;
    return optionValues[0] || SAME_ORIGIN_SERVER_VALUE;
  };

  const getServerDefinition = (url) =>
    getServerDefinitions().find((server) => server.url === url) || null;

  const normalizeCustomServerUrl = (value) => {
    const url = text(value).trim();
    if (!url) throw new Error("Custom server URL is required.");
    if (url.startsWith("//")) {
      throw new Error("Custom server URL must include http(s):// or start with /.");
    }
    if (!/^https?:\\/\\//iu.test(url) && !url.startsWith("/")) {
      throw new Error("Custom server URL must include http(s):// or start with /.");
    }
    let parsed;
    try {
      parsed = new URL(url, window.location.origin);
    } catch {
      throw new Error("Custom server URL is invalid.");
    }
    if (parsed.username || parsed.password) {
      throw new Error("Custom server URL must not include credentials.");
    }
    if (url.includes("://") && parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Custom server URL must use http or https.");
    }
    return url;
  };

  const resolveServerUrl = (serverUrl, variableInputs) => {
    const raw = text(serverUrl);
    if (!raw) return "";
    const server = getServerDefinition(raw);
    const variables = server && server.variables && typeof server.variables === "object"
      ? server.variables
      : {};
    return raw.replace(/\\{([^}]+)\\}/gu, (_match, name) => {
      const variable = variables[name] && typeof variables[name] === "object" ? variables[name] : {};
      const input = variableInputs.get(name);
      const value = input ? text(input.value).trim() : text(variable.default).trim();
      if (!value) {
        throw uiError("Server variable {0} requires a value.", name);
      }
      const allowed = Array.isArray(variable.enum) ? variable.enum.map((item) => text(item)) : [];
      if (allowed.length > 0 && !allowed.includes(value)) {
        throw uiError("Server variable {0} must be one of: {1}", name, allowed.join(", "));
      }
      return encodeURIComponent(value);
    });
  };

  const isAbsoluteUrl = (value) => /^https?:\\/\\//iu.test(text(value));

  const isCrossOriginUrl = (value) => {
    const raw = text(value).trim();
    if (!raw) return false;
    try {
      return new URL(raw, window.location.origin).origin !== window.location.origin;
    } catch {
      return false;
    }
  };

  const resolveDisplayUrl = (target) => {
    try {
      return new URL(target, window.location.origin).href;
    } catch {
      return target;
    }
  };

  const joinServerAndPath = (server, path) => {
    const base = text(server).trim();
    if (!base) return path;
    if (base.endsWith("/") && path.startsWith("/")) return base.slice(0, -1) + path;
    if (!base.endsWith("/") && !path.startsWith("/")) return base + "/" + path;
    return base + path;
  };

  const createKeyValueEditor = (titleText, initialRows, rawLabel, rawPlaceholder, emptyText) => {
    const section = document.createElement("div");
    section.className = "vext-docs-kv-section";
    const title = document.createElement("strong");
    labelUi(title, titleText);
    section.appendChild(title);

    const rowsWrap = document.createElement("div");
    rowsWrap.className = "vext-docs-kv-rows";
    section.appendChild(rowsWrap);

    const empty = document.createElement("p");
    empty.className = "vext-docs-kv-empty";
    labelUi(empty, emptyText || "No declared values. Add a row to send manual values.");
    section.appendChild(empty);

    const editor = {
      element: section,
      rows: [],
      rawInput: document.createElement("textarea"),
      onChange: null,
      refreshEmpty() {
        empty.hidden = this.rows.length > 0;
      },
      values() {
        return this.snapshot().filter((row) => row.key && row.enabled && row.provided);
      },
      valuesObject() {
        return Object.fromEntries(this.values().map(({key, value}) => [key, value]));
      },
      snapshot() {
        return this.rows.map((row) => ({
          ...row.definition,
          key: row.key.value.trim(),
          value: row.value.value,
          enabled: row.enabled.checked,
          provided: row.value.tagName === "SELECT" ? row.value.selectedIndex > 0 :
            Boolean(row.value.value || !row.definition.required || row.definition.provided),
        }));
      },
      restore(rows) {
        clear(rowsWrap);
        this.rows = [];
        const incoming = rows || [];
        const saved = new Map(incoming.map((row) => [row.key, row]));
        for (const row of initialRows) this.addRow({ ...row, ...saved.get(row.key) });
        for (const row of incoming) if (!initialRows.some((initial) => initial.key === row.key)) this.addRow(row);
        this.refreshEmpty();
      },
      removeKeys(matches) {
        for (const row of this.rows) {
          if (!matches(row.key.value.trim())) continue;
          row.enabled.checked = row.enabled.disabled;
          this.setValue(row, "", false);
        }
      },
      setValue(row, value = "", provided = false) {
        row.definition.provided = provided;
        row.value.value = value;
        if (row.value.tagName === "SELECT" && value === "" && provided) {
          const emptyChoice = Array.from(row.value.options).findIndex((option, index) => index > 0 && option.value === "");
          if (emptyChoice !== -1) row.value.selectedIndex = emptyChoice;
        }
      },
      addRow(definition) {
        const {key, value, required, schema, placeholder} = definition;
        const rowEl = document.createElement("div");
        rowEl.className = "vext-docs-kv-row";
        const enabled = document.createElement("input");
        enabled.type = "checkbox";
        enabled.checked = definition.enabled ?? (Boolean(required) || Boolean(value));
        enabled.disabled = Boolean(required);
        labelUi(enabled, key ? uiMessage("Include {0}", key) : "Include value", "aria-label");
        const keyInput = document.createElement("input");
        labelUi(keyInput, "name", "placeholder");
        keyInput.value = key || "";
        keyInput.readOnly = Boolean(schema);
        const choices = schema?.enum || (schema?.type === "boolean" ? [true, false] : null);
        const valueInput = choices ? document.createElement("select") : document.createElement("input");
        if (key) valueInput.setAttribute("aria-label", key);
        else labelUi(valueInput, "value", "aria-label");
        if (choices) {
          valueInput.appendChild(labelUi(new Option("", ""), "Not selected"));
          for (const choice of choices) valueInput.appendChild(new Option(String(choice), String(choice)));
        } else if (placeholder) valueInput.placeholder = placeholder;
        else labelUi(valueInput, "value", "placeholder");
        valueInput.required = Boolean(required);
        const row = { element: rowEl, key: keyInput, value: valueInput, enabled, definition: { ...definition } };
        this.setValue(row, value, definition.provided);
        const remove = createSecondaryButton("Remove", () => {
          rowEl.remove();
          editor.rows = editor.rows.filter((row) => row.element !== rowEl);
          editor.refreshEmpty();
          if (editor.onChange) editor.onChange();
        });
        const notify = () => {
          if (editor.onChange) editor.onChange();
        };
        keyInput.addEventListener("input", notify);
        valueInput.addEventListener("input", () => {
          row.definition.provided = Boolean(valueInput.value);
          if (!required) enabled.checked = choices ? valueInput.selectedIndex > 0 : valueInput.value !== "";
          notify();
        });
        enabled.addEventListener("change", notify);
        rowEl.appendChild(enabled);
        rowEl.appendChild(keyInput);
        rowEl.appendChild(valueInput);
        rowEl.appendChild(remove);
        rowsWrap.appendChild(rowEl);
        editor.rows.push(row);
        editor.refreshEmpty();
      },
    };

    const seedRows = Array.isArray(initialRows) && initialRows.length > 0 ? initialRows : [];
    for (const row of seedRows) editor.addRow(row);
    editor.refreshEmpty();

    const add = createSecondaryButton("Add row", () => {
      editor.addRow({ key: "", value: "" });
      if (editor.onChange) editor.onChange();
    });
    section.appendChild(add);

    const raw = document.createElement("details");
    const rawSummary = document.createElement("summary");
    labelUi(rawSummary, rawLabel);
    raw.appendChild(rawSummary);
    editor.rawInput.placeholder = rawPlaceholder || "";
    editor.rawInput.addEventListener("input", () => {
      if (editor.onChange) editor.onChange();
    });
    raw.appendChild(editor.rawInput);
    section.appendChild(raw);
    return editor;
  };

  const hasOwnHeader = (headers, key) => (
    Boolean(headers && Object.prototype.hasOwnProperty.call(headers, String(key || "").toLowerCase()))
  );

  const isAuthLikeHeader = (key, schemes = getSecuritySchemes()) => {
    const lower = String(key || "").toLowerCase();
    return lower === "authorization" ||
      lower === "cookie" ||
      lower === "set-cookie" ||
      lower.includes("token") ||
      lower.includes("secret") ||
      lower.includes("api-key") ||
      Object.values(schemes).some((scheme) => scheme?.type === "apiKey" &&
        scheme.in === "header" && text(scheme.name).toLowerCase() === lower);
  };

  const formatHeaderPreviewValue = (key, value, schemes) => {
    const raw = text(value);
    if (!raw || !isAuthLikeHeader(key, schemes)) return raw;
    return raw.toLowerCase().startsWith("bearer ") ? "Bearer ***" : "***";
  };

  const isAuthLikeQuery = (key) => /(?:^|[-_])(?:token|secret|key|signature|password)(?:$|[-_])/iu.test(key) ||
    Object.values(getSecuritySchemes()).some((scheme) => scheme?.type === "apiKey" && scheme.in === "query" && scheme.name === key);

  const stripRawHeaders = (raw, sensitive = isAuthLikeHeader) => {
    try {
      const clean = Object.fromEntries(Object.entries(parseHeaders(raw)).filter(([key]) => !sensitive(key)));
      return Object.keys(clean).length ? JSON.stringify(clean) : "";
    } catch {
      return "";
    }
  };

  const maskedUrl = (value) => {
    const url = new URL(value, window.location.href);
    url.username = "";
    url.password = "";
    url.hash = "";
    url.search = filterRawQuery(url.search, () => true, (part, key) =>
      isAuthLikeQuery(key) ? encodeURIComponent(key) + "=***" : part);
    return url.href;
  };

  const displayRequest = (request, secrets = requestSecrets(request)) => {
    const target = maskSecrets(maskedUrl(request.target), secrets);
    let body = request.body;
    if (typeof body === "string") body = maskSecrets(body, secrets);
    else if (body instanceof FormData) {
      const projected = new FormData();
      for (const [key, value] of body) {
        projected.append(key, typeof value !== "string" ? value :
          isAuthLikeQuery(key) ? "***" : maskSecrets(value, secrets));
      }
      body = projected;
    }
    return {
      ...request,
      target,
      displayUrl: target,
      headers: Object.fromEntries(Object.entries(request.headers || {}).map(([key, value]) =>
        [key, maskSecrets(formatHeaderPreviewValue(key, value), secrets)])),
      body,
    };
  };

  const formatEffectiveHeadersPreview = (request) => {
    if (!request) return translateUi("Fix request inputs to preview effective headers.");
    const headers = request.headers && typeof request.headers === "object" ? request.headers : {};
    const entries = Object.entries(headers).sort(([left], [right]) => left.localeCompare(right));
    if (entries.length === 0) return translateUi("(none)");
    const projected = displayRequest(request);
    return entries.map(([key]) => {
      const source = [];
      if (hasOwnHeader(request.manualHeaders, key)) {
        source.push(hasOwnHeader(request.authHeaders, key) ? "manual override" : "manual");
      } else if (hasOwnHeader(request.authHeaders, key)) {
        source.push("auto auth");
      } else if (request.autoContentTypeHeader && String(key).toLowerCase() === "content-type") {
        source.push("auto");
      }
      return key + ": " + projected.headers[key] + (source.length > 0 ? " (" + source.map(translateUi).join(", ") + ")" : "");
    }).join("\\n");
  };

  const createHeadersAuthStatus = (chosen, targetScope) => {
    const note = document.createElement("div");
    note.className = "vext-docs-auth-note";
    const title = document.createElement("strong");
    labelUi(title, "Auth and effective headers");
    note.appendChild(title);
    const list = document.createElement("ul");
    note.appendChild(list);
    const previewLabel = document.createElement("strong");
    labelUi(previewLabel, "Effective headers preview");
    note.appendChild(previewLabel);
    const previewHelp = document.createElement("p");
    labelUi(previewHelp, "Manual header rows or raw JSON override auto auth headers. Auth-like values are masked in this preview.");
    note.appendChild(previewHelp);
    const preview = document.createElement("pre");
    preview.className = "vext-docs-effective-headers";
    note.appendChild(preview);
    const render = (request) => {
      clear(list);
      const scope = request ? targetScope() : "";
      const slots = chosen();
      for (const line of describeAuthInjection(slots, scope)) {
        list.appendChild(labelUi(document.createElement("li"), line));
      }
      if (request) {
        const problem = authInputProblem(slots, request, new URL(request.target, location.href));
        if (problem) list.appendChild(labelUi(document.createElement("li"), problem));
      }
      labelUi(preview, () => formatEffectiveHeadersPreview(request));
    };
    return { element: note, render };
  };

  const getTryItOutHooks = () => {
    const name = config.tryItOut && config.tryItOut.hookGlobal ? config.tryItOut.hookGlobal : "VextDocsHooks";
    const hooks = window[name];
    return hooks && typeof hooks === "object" ? hooks : null;
  };

  const hasTryItOutHookRuntime = () => {
    const hooks = getTryItOutHooks();
    return Boolean(
      hooks &&
      (typeof hooks.beforeRequest === "function" || typeof hooks.afterResponse === "function")
    );
  };

  const hasTryItOutHookConfig = () =>
    Boolean(config.tryItOut && (config.tryItOut.hookScript || hasTryItOutHookRuntime()));

  const createHookNote = () => {
    const note = document.createElement("div");
    note.className = "vext-docs-hook-note";
    const title = document.createElement("strong");
    labelUi(title, "Request hook");
    note.appendChild(title);
    const body = document.createElement("p");
    const name = config.tryItOut && config.tryItOut.hookGlobal ? config.tryItOut.hookGlobal : "VextDocsHooks";
    labelUi(body, uiMessage("Browser-side hook global: window.{0}. Hook changes are reflected in diagnostics and sent request headers.", name));
    note.appendChild(body);
    return note;
  };

  const cloneRequest = (request) => {
    const copy = { ...request, headers: { ...(request.headers || {}) } };
    if (request.body instanceof FormData) {
      copy.body = new FormData();
      for (const [name, value] of request.body) copy.body.append(name, value);
    }
    return copy;
  };

  const applyHookRequestPatch = (request, patch) => {
    if (!patch || typeof patch !== "object") return request;
    const next = cloneRequest(request);
    if (typeof patch.method === "string") next.method = patch.method.toUpperCase();
    if (typeof patch.target === "string") next.target = patch.target;
    if (typeof patch.displayUrl === "string") next.displayUrl = patch.displayUrl;
    if (typeof patch.body === "string" && !(request.body instanceof FormData)) {
      next.body = patch.body;
      next.hasBody = true;
    }
    if (patch.headers && typeof patch.headers === "object") {
      next.headers = {
        ...next.headers,
        ...normalizeHeaders(patch.headers),
      };
    }
    return next;
  };

  const applyBeforeRequestHook = async (request, context, diagnostics, strict = false) => {
    const hooks = getTryItOutHooks();
    if (!hooks || typeof hooks.beforeRequest !== "function") return request;
    try {
      const result = await hooks.beforeRequest({
        request: cloneRequest(request),
        operation: context.operation,
        method: context.method,
        path: context.path,
        source: context.source,
      });
      if (result) {
        diagnostics.push("beforeRequest hook applied.");
      }
      return applyHookRequestPatch(request, result);
    } catch (error) {
      if (strict) throw new Error("The request hook failed.");
      diagnostics.push("beforeRequest hook failed.");
      return request;
    }
  };

  const applyAfterResponseHook = async (response, request, context, diagnostics) => {
    const hooks = getTryItOutHooks();
    if (!hooks || typeof hooks.afterResponse !== "function") return response;
    try {
      const result = await hooks.afterResponse({
        response: { ...response },
        request: cloneRequest(request),
        operation: context.operation,
        method: context.method,
        path: context.path,
        source: context.source,
      });
      if (result && typeof result === "object") {
        if (Array.isArray(result.diagnostics)) {
          diagnostics.push(...result.diagnostics.map((item) => text(item)));
        } else {
          diagnostics.push("afterResponse hook applied.");
        }
        if (result.response && typeof result.response === "object") {
          return { ...response, ...result.response };
        }
      }
      return response;
    } catch {
      diagnostics.push("afterResponse hook failed.");
      return response;
    }
  };

  const createCodeSamplesSection = (getRequest) => {
    const section = document.createElement("div");
    section.className = "vext-docs-code-samples";
    const blocks = new Map();
    const wraps = new Map();
    let wrapped = true;
    const sampleTabs = [];
    let active = "";
    let visible = false;
    const render = (key) => {
      const block = blocks.get(key);
      try { block.textContent = renderCodeSample(key, getRequest()); }
      catch { labelUi(block, "Fix request inputs to generate samples."); return ""; }
      block.removeAttribute("data-vext-docs-l10n");
      return block.textContent;
    };
    for (const [key, label] of [["curl", "cURL"], ["browserFetch", "Browser fetch"], ["nodeFetch", "Node fetch"], ["axios", "Axios"]]) {
      const sample = document.createElement("div");
      sample.className = "vext-docs-code-sample";
      const header = document.createElement("div");
      header.className = "vext-docs-code-sample-header";
      const pre = document.createElement("pre");
      const wrap = createWrapButton(pre, wrapped, (next) => {
        wrapped = next;
        for (const [sample, block] of blocks) {
          block.classList.toggle("vext-docs-no-wrap", !next);
          wraps.get(sample).setAttribute("aria-pressed", String(next));
        }
      });
      wraps.set(key, wrap);
      header.append(wrap, createCopyButton(uiMessage("Copy {0}", label), () => render(key)));
      sample.append(header, pre);
      sampleTabs.push({ id: key, label, content: sample });
      blocks.set(key, pre);
    }
    const refresh = () => { if (visible && active) render(active); };
    section.appendChild(createTabs(sampleTabs, "curl", "vext-docs-sample-tabs", (id) => {
      if (active && active !== id) {
        blocks.get(active).removeAttribute("data-vext-docs-l10n");
        blocks.get(active).textContent = "";
      }
      active = id;
      refresh();
    }).element);
    section.appendChild(labelUi(document.createElement("p"), "Running copied code sends a real request."));
    return { element: section, refresh, show: (show) => { visible = show; refresh(); } };
  };

  const createRequestHistorySection = (operationKey, currentScope, restore) => {
    const section = document.createElement("div");
    section.className = "vext-docs-history";
    const title = document.createElement("strong");
    labelUi(title, "Request history");
    const header = document.createElement("div");
    header.className = "vext-docs-history-header";
    header.appendChild(title);
    section.appendChild(header);
    const matches = (entry) => entry.operationKey === operationKey && entry.scope === currentScope();
    let cleared = [];
    const clearButton = createSecondaryButton("Clear history", () => {
      const entries = readRequestHistory();
      cleared = entries.filter(matches);
      writeRequestHistory(entries.filter((entry) => !matches(entry)));
      render();
    });
    const undo = createSecondaryButton("Undo clear", () => {
      writeRequestHistory([...readRequestHistory(), ...cleared.filter(matches)].sort((a, b) => b.time.localeCompare(a.time)));
      cleared = [];
      render();
    });
    header.append(clearButton, undo);
    const restoreNote = "Restores eligible inputs. Body text, raw inputs, headers and files are excluded.";
    const note = labelUi(document.createElement("small"), restoreNote);
    section.appendChild(note);
    const list = document.createElement("ul");
    list.className = "vext-docs-history-list";
    section.appendChild(list);

    const render = () => {
      clear(list);
      let items;
      try {
        items = readRequestHistory().filter(matches).slice(0, 20);
        undo.hidden = !cleared.some(matches);
      } catch {
        items = [];
        undo.hidden = true;
      }
      clearButton.disabled = items.length === 0;
      note.hidden = items.length === 0;
      if (items.length === 0) {
        const empty = document.createElement("li");
        labelUi(empty, "No history yet.");
        list.appendChild(empty);
        return;
      }
      for (const entry of items) {
        const li = document.createElement("li");
        const summary = document.createElement("p");
        const time = document.createElement("time");
        time.dateTime = entry.time;
        time.textContent = formatHistoryTime(entry.time);
        const status = document.createElement("strong");
        status.dataset.status = entry.status >= 200 && entry.status < 400 ? "success" : "error";
        status.textContent = entry.status;
        summary.append(time, " · ", status, " · " + entry.elapsed + "ms" + (entry.example ? " · " + entry.example : ""));
        const target = document.createElement("code");
        let path = text(entry.url);
        try { path = new URL(path).pathname; } catch { /* Keep an older entry readable. */ }
        target.textContent = entry.method + " " + path;
        const address = document.createElement("details");
        const fullUrl = document.createElement("code");
        fullUrl.textContent = entry.url;
        address.append(labelUi(document.createElement("summary"), "Full request URL"), fullUrl);
        li.append(summary, target, address);
        if (entry.input) li.appendChild(createSecondaryButton("Restore inputs", () => restore(entry.input)));
        else li.appendChild(labelUi(document.createElement("small"), "This entry has no safely restorable inputs."));
        list.appendChild(li);
      }
    };
    return { element: section, render };
  };

  const extractPathParams = (path) => {
    const names = [];
    const pattern = /\\{([^}]+)\\}|:([A-Za-z0-9_]+)/g;
    let match;
    while ((match = pattern.exec(path)) !== null) {
      names.push(match[1] || match[2]);
    }
    return names;
  };

  const getPathParamNames = (path, operation) => {
    const fromSpec = Array.isArray(operation.parameters)
      ? operation.parameters.filter((param) => param.in === "path").map((param) => param.name)
      : [];
    return [...new Set([...fromSpec, ...extractPathParams(path)])];
  };

  const getParameterRows = (operation, location) => {
    const params = Array.isArray(operation.parameters)
      ? operation.parameters.filter((param) => param.in === location)
      : [];
    const rows = params.map((param) => ({
      key: param.name,
      value: "",
      required: param.required === true,
      schema: param.schema || {},
      style: param.style,
      explode: param.explode,
      placeholder: text(param.example ?? param.schema?.example ?? param.schema?.default ?? ""),
    }));
    return rows;
  };

  const buildQueryPlaceholder = (operation) => {
    const queryParams = Array.isArray(operation.parameters)
      ? operation.parameters.filter((param) => param.in === "query")
      : [];
    if (queryParams.length === 0) return "page=1&limit=20";
    return queryParams
      .map((param) => param.name + "=" + encodeURIComponent(text(sampleFromSchema(param.schema))))
      .join("&");
  };

  const knownValueProblem = (value, schema, label, budget = { remaining: 300 }, depth = 0) => {
    if (budget.remaining-- <= 0 || depth > 12) return "";
    const field = resolveSchema(schema);
    if (!field || field.$ref || field.readOnly || value === null && field.nullable) return "";
    if (Object.hasOwn(field, "const") && !Object.is(value, field.const) ||
      Array.isArray(field.enum) && !field.enum.includes(value)) return uiMessage("Invalid value: {0}", label);
    if (field.type === "object" || field.properties && !field.type) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return uiMessage("Expected an object: {0}", label);
      for (const key of field.required || []) {
        if (!resolveSchema(field.properties?.[key])?.readOnly && !Object.hasOwn(value, key)) return uiMessage("Required field: {0}", label + "." + key);
      }
      for (const [key, item] of Object.entries(value)) {
        if (!Object.hasOwn(field.properties || {}, key)) continue;
        const error = knownValueProblem(item, field.properties[key], label + "." + key, budget, depth + 1);
        if (error) return error;
      }
    } else if (field.type === "array") {
      if (!Array.isArray(value) || value.length < field.minItems || value.length > field.maxItems) return uiMessage("Invalid array: {0}", label);
      for (let index = 0; index < value.length && budget.remaining > 0; index += 1) {
        const error = knownValueProblem(value[index], field.items, label + "[" + index + "]", budget, depth + 1);
        if (error) return error;
      }
    } else if (field.type === "string" && (typeof value !== "string" || value.length < field.minLength || value.length > field.maxLength) ||
      field.type === "boolean" && typeof value !== "boolean" ||
      field.type === "integer" && !Number.isInteger(value) ||
      (field.type === "number" || field.type === "integer") && (!Number.isFinite(value) || value < field.minimum || value > field.maximum)) {
      return uiMessage("Invalid {0}: {1}", field.type, label);
    }
    return "";
  };

  const bodyMediaType = (contentType) => String(contentType || "").split(";")[0].trim().toLowerCase();

  const isJsonBodyType = (contentType) => {
    const type = bodyMediaType(contentType);
    return type === "application/json" || type.endsWith("+json");
  };

  const supportedBodyType = (contentType) => isJsonBodyType(contentType) || bodyMediaType(contentType).startsWith("text/") || bodyMediaType(contentType) === "application/x-www-form-urlencoded";

  const buildBodyPlaceholder = (operation, contentType) => {
    const content = operation.requestBody && operation.requestBody.content || {};
    const entry = content[contentType || getRequestBodyContentType(operation)] || {};
    const example = entry.example !== undefined ? entry.example : sampleFromSchema(entry.schema);
    if (example === undefined) return "";
    if (isJsonBodyType(contentType)) return JSON.stringify(example, null, 2);
    if (bodyMediaType(contentType) === "application/x-www-form-urlencoded" && example && typeof example === "object") {
      const form = new URLSearchParams();
      for (const [key, value] of Object.entries(example)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          // Nested form encoding depends on the API contract; do not invent bracket/dot rules.
          if (item !== null && typeof item === "object") return "";
          form.append(key, item === null ? "" : String(item));
        }
      }
      return form.toString();
    }
    return typeof example === "string" ? example : JSON.stringify(example, null, 2);
  };

  const getRequestBodyContentType = (operation) => {
    const first = getFirstContentEntry(operation.requestBody && operation.requestBody.content);
    return first ? first.contentType : "application/json";
  };

  const sampleFromSchema = (value, refs = new Set(), budget = { remaining: 250 }, depth = 0) => {
    if (!value || depth > 8 || budget.remaining <= 0 || value.$ref && refs.has(value.$ref)) return undefined;
    const schema = resolveSchema(value, refs, budget);
    if (!schema || schema.$ref || schema.oneOf || schema.anyOf || schema.allOf) return undefined;
    const next = value.$ref ? new Set(refs).add(value.$ref) : refs;
    if (schema.example !== undefined) return schema.example;
    if (schema.const !== undefined) return schema.const;
    if (schema.default !== undefined) return schema.default;
    if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
    if (schema.type === "array") {
      const item = sampleFromSchema(schema.items, next, budget, depth + 1);
      return item === undefined ? undefined : [item];
    }
    if (schema.properties) {
      const entries = [];
      for (const [key, child] of Object.entries(schema.properties)) {
        if (child.readOnly) continue;
        const sample = sampleFromSchema(child, next, budget, depth + 1);
        if (sample === undefined) return undefined;
        entries.push([key, sample]);
      }
      return Object.fromEntries(entries);
    }
    if (schema.type === "integer" || schema.type === "number") return schema.minimum ?? 0;
    if (schema.type === "boolean") return false;
    return schema.type === "string" ? "string" : undefined;
  };

  const filterRawQuery = (raw, keep, replace = (part) => part) => text(raw).replace(/^\\?/u, "").split("&")
    .filter(Boolean).flatMap((part) => {
      const [key] = new URLSearchParams(part).keys();
      return key !== undefined && keep(key) ? [replace(part, key)] : [];
    }).join("&");

  const collectQueryParts = (rows, rawQuery, authQuery) => {
    const queryParts = [];
    const rawNames = new Set(new URLSearchParams(rawQuery).keys());
    const manualNames = new Set(rawNames);
    for (const row of rows || []) {
      if (!row.key || isAuthLikeQuery(row.key) && rawNames.has(row.key)) continue;
      manualNames.add(row.key);
      const values = row.schema?.type === "array" && (!row.style || row.style === "form")
        ? (Array.isArray(row.value) ? row.value : row.value.split(","))
        : [row.value];
      const encoded = values.map((value) => encodeURIComponent(text(value)));
      const key = encodeURIComponent(row.key) + "=";
      if (row.schema?.type === "array" && row.explode === false) queryParts.push(key + encoded.join(","));
      else for (const value of encoded) queryParts.push(key + value);
    }
    if (rawQuery) queryParts.push(rawQuery.replace(/^\\?/u, ""));
    for (const [name, value] of authQuery || []) {
      if (!manualNames.has(name)) queryParts.push(encodeURIComponent(name) + "=" + encodeURIComponent(value));
    }
    return queryParts;
  };

  const buildTryItOutUrl = (server, path, pathInputs, queryParts) => {
    let target = path;
    for (const input of pathInputs) {
      if (input.value === "") continue;
      const encoded = encodeURIComponent(input.value);
      target = target.split("/").map((segment) => segment === ":" + input.name
        ? encoded : segment.replaceAll("{" + input.name + "}", encoded)).join("/");
    }
    target = joinServerAndPath(server, target);
    const joined = queryParts.filter(Boolean).join("&");
    return joined ? target + (target.includes("?") ? "&" : "?") + joined : target;
  };

  const parseHeaders = (value) => {
    if (!value.trim()) return {};
    let parsed;
    try { parsed = JSON.parse(value); }
    catch { throw new Error("Invalid raw headers JSON."); }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Headers must be a JSON object.");
    }
    return parsed;
  };

  const normalizeHeaders = (headers) => {
    return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), text(value)]));
  };

  const encodeExampleBody = (media, value) => {
    if (isJsonBodyType(media)) return JSON.stringify(value, null, 2);
    if (typeof value === "string") return value;
    if (bodyMediaType(media) === "application/x-www-form-urlencoded" && value && typeof value === "object" && !Array.isArray(value)) {
      const form = new URLSearchParams();
      for (const [key, valueOrList] of Object.entries(value)) {
        for (const item of Array.isArray(valueOrList) ? valueOrList : [valueOrList]) {
          if (item && typeof item === "object") throw new Error("Cannot encode a nested form value.");
          form.append(key, text(item));
        }
      }
      return form.toString();
    }
    throw new Error("This media requires a text value.");
  };

  const formatResponseBody = (body, media) => {
    if (!isJsonBodyType(media) || body.length > 200000) return body;
    try {
      const pretty = JSON.stringify(JSON.parse(body), null, 2);
      // Only change whitespace between tokens. This preserves wide numbers,
      // duplicate keys and strings when JSON.parse cannot round-trip them.
      const significant = (value) => value.match(/"(?:[^"\\\\]|\\\\.)*"|[^\\s]/gu)?.join("");
      return significant(pretty) === significant(body) ? pretty : body;
    } catch {
      return body;
    }
  };

  const formatHeaderLines = (headers) => Object.entries(headers || {}).map(([key, value]) => key + ": " + text(value));

  const requestSecrets = (request) => {
    const values = Object.entries(request.headers).filter(([key]) => isAuthLikeHeader(key)).map(([, value]) => text(value));
    for (const [key, value] of new URL(request.target, location.href).searchParams) if (isAuthLikeQuery(key)) values.push(value);
    return [...new Set(values.flatMap((value) => [value, value.replace(/^Bearer /iu, "")]).filter(Boolean))].sort((a, b) => b.length - a.length);
  };

  const maskSecrets = (value, secrets) => secrets.reduce((current, secret) => {
    const encoded = encodeURIComponent(secret.toWellFormed());
    const form = new URLSearchParams([["", secret]]).toString().slice(1);
    return current.replaceAll(secret, "***").replaceAll(encoded, "***").replaceAll(form, "***");
  }, text(value));

  const safeHistoryInput = (snapshot, secrets) => ({
    operationKey: snapshot.operationKey,
    scope: snapshot.scope,
    pathValues: snapshot.pathValues.filter(({value}) => maskSecrets(value, secrets) === value),
    queryRows: snapshot.queryRows.filter(({key, enabled, provided}) => key && enabled && provided !== false).map(({key, value, enabled, provided}) => ({
      key,
      value: Array.isArray(value) ? value.join(",") : text(value),
      enabled,
      provided,
    })).filter(({ key, value }) => !isAuthLikeQuery(key) && maskSecrets(value, secrets) === value),
    contentType: snapshot.contentType,
    body: snapshot.body && typeof snapshot.body === "object"
      ? Object.fromEntries(Object.entries(snapshot.body).filter(([key, value]) =>
        !isAuthLikeQuery(key) && typeof value === "string" && value.length <= 256 && maskSecrets(value, secrets) === value))
      : "",
  });

  const formatHistoryTime = (value) => {
    try {
      return new Date(value).toLocaleTimeString();
    } catch {
      return text(value);
    }
  };

  const readRequestHistory = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(REQUEST_HISTORY_STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter((entry) => entry && typeof entry.scope === "string") : [];
    } catch {
      return [];
    }
  };

  const writeRequestHistory = (items) => {
    try {
      localStorage.setItem(REQUEST_HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 20)));
    } catch {
      // Ignore storage errors in locked-down browsers.
    }
  };

  const pushRequestHistory = (entry) => {
    const next = [entry, ...readRequestHistory()];
    writeRequestHistory(next);
  };

  const renderCodeSample = (key, request) => {
    let code = {curl: createCurlSample, browserFetch: createBrowserFetchSample, nodeFetch: createNodeFetchSample, axios: createAxiosSample}[key](request);
    if (key !== "curl" && request.body instanceof FormData) {
      const lines = ["const form = new FormData();"];
      let index = 0;
      for (const [name, value] of request.body) {
        const part = typeof value === "string" ? JSON.stringify(value) : "files[" + index++ + "]";
        lines.push("form.append(" + JSON.stringify(name) + ", " + part + ");");
      }
      if (index) lines.unshift("// Supply the selected File objects in files[].");
      code = lines.join("\\n") + "\\n" + code;
    }
    if (hasTryItOutHookConfig()) {
      code += "\\n\\n" + (key === "curl" ? "#" : "//") + " Note: a browser-side Vext Docs request hook may modify the runtime request.";
    }
    return code;
  };

  const bodyExpression = (body) => body instanceof FormData ? "form" : JSON.stringify(body);

  const jsonLiteral = (value) => JSON.stringify(value, null, 2);
  const shellArgument = (value) => "'" + text(value).replaceAll("'", "'" + '"' + "'" + '"' + "'") + "'";

  const createCurlSample = (request) => {
    const lines = ["curl --globoff -X " + request.method + " " + shellArgument(request.displayUrl || request.target)];
    for (const [key, value] of Object.entries(request.headers || {})) {
      lines.push("-H " + shellArgument(key + ": " + value));
    }
    if (request.body instanceof FormData) {
      for (const [name, value] of request.body) {
        const textPart = typeof value === "string";
        lines.push((textPart ? "--form-string " : "-F ") + shellArgument(name + "=" + (textPart ? value : "@/path/to/file")));
      }
    } else if (request.body) lines.push("--data-raw " + shellArgument(request.body));
    return lines.join(" \\\\\\n  ");
  };

  const createBrowserFetchSample = (request) => {
    const lines = ["await fetch(" + JSON.stringify(request.target) + ", {", "  method: " + JSON.stringify(request.method) + ","];
    if (Object.keys(request.headers || {}).length > 0) {
      lines.push("  headers: " + indentMultiline(jsonLiteral(request.headers), 2) + ",");
    }
    if (request.hasBody || request.body) lines.push("  body: " + bodyExpression(request.body) + ",");
    lines.push("});");
    return lines.join("\\n");
  };

  const createNodeFetchSample = (request) => {
    return [
      "// Node.js 20+ has global fetch.",
      "const response = await fetch(" + JSON.stringify(request.displayUrl || request.target) + ", {",
      "  method: " + JSON.stringify(request.method) + (Object.keys(request.headers || {}).length > 0 || request.body ? "," : ""),
      Object.keys(request.headers || {}).length > 0 ? "  headers: " + indentMultiline(jsonLiteral(request.headers), 2) + (request.body ? "," : "") : "",
      request.body ? "  body: " + bodyExpression(request.body, request.headers["content-type"]) + "," : "",
      "});",
      "const data = await response.text();",
    ].filter(Boolean).join("\\n");
  };

  const createAxiosSample = (request) => {
    const lines = ["// Axios example only; install axios in your project if you use it.", "await axios({", "  method: " + JSON.stringify(request.method.toLowerCase()) + ",", "  url: " + JSON.stringify(request.displayUrl || request.target) + ","];
    if (Object.keys(request.headers || {}).length > 0) {
      lines.push("  headers: " + indentMultiline(jsonLiteral(request.headers), 2) + ",");
    }
    if (request.body instanceof FormData) lines.push("  data: form,");
    else if (request.body) lines.push("  data: " + JSON.stringify(request.body) + ",");
    lines.push("});");
    return lines.join("\\n");
  };

  const indentMultiline = (value, spaces) => {
    const indent = " ".repeat(spaces);
    return text(value).split("\\n").map((line, index) => index === 0 ? line : indent + line).join("\\n");
  };

  const createCodeItem = (doc) => {
    const item = document.createElement("article");
    item.className = "vext-docs-code-item";
    item.id = codeAnchorId(doc);
    const crumb = document.createElement("nav");
    crumb.className = "vext-docs-code-crumb";
    labelUi(crumb, "Documentation sections", "aria-label");
    const overview = createSecondaryButton("Overview", () => {
      state.view = "overview";
      state.anchor = "";
      history.pushState(null, "", linkForAnchor(""));
      render();
      panelEl.querySelector("h2")?.focus({preventScroll: true});
    });
    const kind = VIEW_FILTERS.find(([value]) => doc.kind === value)?.[1] || doc.kind;
    crumb.appendChild(overview);
    const category = document.createElement("span");
    labelUi(category, () => " / " + translateUi(kind));
    crumb.appendChild(category);
    item.appendChild(crumb);

    const title = document.createElement("h2");
    title.className = "vext-docs-code-title";
    title.textContent = text(doc.title || doc.id);
    item.dataset.outlineLabel = codeTreePath(doc).leaf;
    item.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "vext-docs-meta";
    appendBadge(meta, text(doc.kind));
    if (doc.sourceFile) {
      const line = isDeclaredModel(doc) && doc.sourceLocation && doc.sourceLocation.line;
      appendBadge(meta, line ? doc.sourceFile + ":" + line : doc.sourceFile);
    }
    appendSourceLink(meta, doc);
    if (doc.sourceFile) meta.appendChild(createCopyButton("Copy source path", () => doc.sourceFile));
    meta.appendChild(createCopyButton("Copy link", () => linkForAnchor(item.id)));
    if (doc.deprecated) appendBadge(meta, "deprecated");
    item.appendChild(meta);

    if (doc.summary || doc.description) appendFormattedDescription(item, doc.description || doc.summary);

    appendModelDetails(item, doc);
    appendPluginDetails(item, doc);
    appendMiddlewareDetails(item, doc);
    appendJobDetails(item, doc);

    const hasExamples = Array.isArray(doc.examples) && doc.examples.some((example) => text(example).trim());
    const usage = !hasExamples && createUsageSnippet(doc);
    if (usage) {
      const section = document.createElement("div");
      section.className = "vext-docs-code-section";
      const label = document.createElement("strong");
      labelUi(label, "Usage");
      section.appendChild(label);
      const needsParameters = doc.kind === "service" && usage.endsWith(");");
      section.appendChild(labelUi(document.createElement("p"), needsParameters
        ? "Generated fragment. Supply the documented arguments." : "Generated reference."));
      section.appendChild(createCopyButton("Copy fragment", () => usage));
      section.appendChild(createBlock(usage));
      item.appendChild(section);
    }

    if (Array.isArray(doc.params) && doc.params.length > 0) {
      const section = document.createElement("div");
      section.className = "vext-docs-code-section";
      const label = document.createElement("strong");
      labelUi(label, "Parameters");
      section.appendChild(label);
      const table = createDataTable(
        ["Name", "Type", "Optional", "Description"],
        doc.params.map((param) => [
          param.name,
          param.type || "",
          param.optional ? "yes" : "no",
          param.description || "",
        ]),
      );
      if (table) section.appendChild(table);
      item.appendChild(section);
    }

    if (doc.returns && (doc.returns.type || doc.returns.description)) {
      const returns = document.createElement("p");
      returns.className = "vext-docs-code-section";
      labelUi(returns, uiMessage("Returns: {0}", [doc.returns.type, doc.returns.description].filter(Boolean).join(" - ")));
      item.appendChild(returns);
    }

    if (Array.isArray(doc.throws) && doc.throws.length > 0) {
      const throwsEl = document.createElement("p");
      throwsEl.className = "vext-docs-code-section";
      labelUi(throwsEl, uiMessage("Throws: {0}", doc.throws.map((entry) => [entry.type, entry.description].filter(Boolean).join(" - ")).join("; ")));
      item.appendChild(throwsEl);
    }

    if (hasExamples) {
      const section = document.createElement("div");
      section.className = "vext-docs-code-section";
      const label = document.createElement("strong");
      labelUi(label, "Documented examples");
      section.appendChild(label);
      for (const example of doc.examples) {
        if (!text(example).trim()) continue;
        section.append(createCopyButton("Copy example", () => example), createBlock(example));
      }
      item.appendChild(section);
    }

    const subsectionIds = new Map();
    for (const heading of codeSubsections(item)) {
      const key = uiBindings.get(heading)?.get("text") || heading.textContent;
      const id = sectionId("code-section", key);
      const count = (subsectionIds.get(id) || 0) + 1;
      subsectionIds.set(id, count);
      heading.id = item.id + "--section-" + id + (count === 1 ? "" : "-" + count);
    }
    return item;
  };

  const codeSubsections = (item) => item.querySelectorAll(":scope > .vext-docs-code-section > strong, :scope > .vext-docs-detail > h3");

  const createUsageSnippet = (doc) => {
    if (doc.kind === "job") {
      return "// Keep a defineJob export in the configured jobs directory.\\n// Vext starts scheduling after app readiness; no manual handler invocation.\\n// Validate discovery/configuration with a real application startup.";
    }
    if (doc.kind === "service") {
      const parsed = parseDocId(doc.id);
      const title = text(doc.title);
      const access = "app." + (title.startsWith("services.") ? title : "services." + parsed.scope + "." + parsed.member);
      const args = Array.isArray(doc.params) ? doc.params.map(({name}) => name) : [];
      return args.length && args.every((name) => /^[$A-Z_a-z][$\\w]*$/u.test(name))
        ? "await " + access + "(" + args.join(", ") + ");"
        : access + ";";
    }
    if (doc.kind === "utils" || doc.kind === "component") {
      const exportName = doc.exportName || parseDocId(doc.id).member;
      const source = text(doc.sourceFile).replace(/\\.(tsx|jsx|ts|js|mts|mjs|cts|cjs)$/u, "");
      if (!source) return exportName === "default" ? "" : exportName;
      const binding = exportName !== "default" ? "{ " + exportName + " }" :
        doc.kind === "component" ? "Component" : "value";
      return "import " + binding + " from " + JSON.stringify("./" + (source.startsWith("src/") ? source : "src/" + source)) + ";";
    }
    if (doc.kind === "model") {
      if (doc.model && doc.model.usage) return doc.model.usage;
      return "// Model reference: " + text(doc.title || doc.id) + "\\n// Use it from your project database/model layer or service contract.";
    }
    if (doc.kind === "plugin") {
      const name = doc.plugin && doc.plugin.name ? doc.plugin.name : parseDocId(doc.id).scope;
      const extensions = doc.plugin && Array.isArray(doc.plugin.extensions) ? doc.plugin.extensions : [];
      const calls = extensions.map((entry) => "app." + entry + ";").join("\\n");
      return "// Place this file under src/plugins; Vext loads it during bootstrap.\\n// Plugin name: " + name + (calls ? "\\n\\n" + calls : "");
    }
    if (doc.kind === "middleware") {
      if (doc.middleware && doc.middleware.usage) {
        return "// config/default.ts\\nmiddlewares: [\\"" + (doc.middleware.name || parseDocId(doc.id).scope) + "\\"],\\n\\n// route options\\n" + doc.middleware.usage;
      }
      return "// config/default.ts\\nmiddlewares: [\\"" + parseDocId(doc.id).scope + "\\"]";
    }
    if (doc.kind === "locale") {
      const source = text(doc.sourceFile || "");
      if (source.startsWith("frontend/locales/")) {
        return "import { useVextI18n } from \\"vextjs/frontend\\";\\n\\nconst i18n = useVextI18n();\\n// Read frontend messages from " + source + ".";
      }
      return "// Backend locale resource: " + source + "\\nreq.t(\\"your.message.key\\");\\napp.throw(\\"your.message.key\\");";
    }
    if (doc.kind === "config") {
      return "// Vext loads src/" + text(doc.sourceFile || "config/default.ts") + " for the selected config profile.\\n// Start with: vext start --config " + parseDocId(doc.id).scope;
    }
    if (doc.kind === "preload") {
      return "// Project preload file: " + text(doc.sourceFile || "src/preload") + "\\n// It runs before app bootstrap when configured by the Vext CLI preload pipeline.";
    }
    if (doc.kind === "style") {
      const source = text(doc.sourceFile || "").replace(/\\.(ts|js|mts|mjs|cts|cjs)$/u, "");
      const importPath = source ? "./src/" + source.replace(/^src\\//u, "") : "./src/frontend/styles";
      return "import \\"" + importPath + "\\";\\n// Use exported Vext JSCSS classes/vars from this style module.";
    }
    return "";
  };

  const parseDocId = (id) => {
    const parts = text(id).split("#");
    const rawScope = parts[0] || "";
    const scope = rawScope.replace(/^[^:]+:/u, "") || "default";
    return {
      scope,
      member: parts[1] || "default",
    };
  };

  const cachedOperations = new WeakMap();
  const flattenOperations = (spec) => {
    if (spec && cachedOperations.has(spec)) return cachedOperations.get(spec);
    const paths = spec && spec.paths && typeof spec.paths === "object" ? spec.paths : {};
    const operations = [];
    for (const [path, methods] of Object.entries(paths)) {
      if (!methods || typeof methods !== "object") continue;
      for (const [method, operation] of Object.entries(methods)) {
        if (!HTTP_METHODS.includes(method) || !operation || typeof operation !== "object") continue;
        const parameters = new Map();
        for (const parameter of [...(Array.isArray(methods.parameters) ? methods.parameters : []),
          ...(Array.isArray(operation.parameters) ? operation.parameters : [])]) {
          const resolved = parameter?.$ref ? resolveLocalRef(parameter.$ref) : parameter;
          if (!resolved?.name || !resolved.in) continue;
          const name = resolved.in === "header" ? String(resolved.name).toLowerCase() : resolved.name;
          parameters.set(resolved.in + ":" + name, resolved);
        }
        const op = {
          ...operation,
          parameters: [...parameters.values()],
          requestBody: operation.requestBody?.$ref ? resolveLocalRef(operation.requestBody.$ref) : operation.requestBody,
          responses: Object.fromEntries(Object.entries(operation.responses || {}).map(([status, response]) =>
            [status, response?.$ref ? resolveLocalRef(response.$ref) : response])),
        };
        operations.push({ method, path, operation: op, kind: getOperationKind(op, path) });
      }
    }
    if (spec && typeof spec === "object") cachedOperations.set(spec, operations);
    return operations;
  };

  const flattenCodeItems = (codeDocs, kind) => {
    const items = codeDocs && Array.isArray(codeDocs.items) ? codeDocs.items : [];
    return items.filter((item) => item.kind === kind);
  };

  const visibleOperations = (view) => {
    return flattenOperations(state.spec)
      .filter((item) => !view || item.kind === view)
      .filter((item) => matchesQuery([
        item.method,
        item.path,
        item.operation.summary,
        item.operation.description,
        item.operation.operationId,
        ...(Array.isArray(item.operation.tags) ? item.operation.tags : []),
      ], state.query));
  };

  const visibleCodeItems = (view) => {
    return flattenCodeItems(state.codeDocs, view).filter((item) => matchesQuery([
      item.id,
      item.title,
      item.summary,
      item.description,
      item.sourceFile,
      item.exportName,
      item.model && item.model.registryKey,
      item.model && item.model.collection,
      ...(isDeclaredModel(item) ? [
        item.model.name,
        item.model.storage?.name,
        item.model.fields?.map((field) => field.mappedName || "").join(" "),
      ] : []),
      item.model && Array.isArray(item.model.fields) ? item.model.fields.map((field) => field.name + " " + (field.type || "")).join(" ") : "",
      item.plugin && item.plugin.name,
      item.plugin && Array.isArray(item.plugin.dependencies) ? item.plugin.dependencies.join(" ") : "",
      item.plugin && Array.isArray(item.plugin.extensions) ? item.plugin.extensions.join(" ") : "",
      item.middleware && item.middleware.name,
      item.middleware && item.middleware.type,
      item.job && [item.job.name, item.job.inferredName, item.job.cron, item.job.leaseTtl, item.job.effectiveLeaseTtl, item.job.moduleShapeState, item.job.coordinationMode, item.job.timezone, item.job.effectiveTimezone, item.job.enabled, item.job.parseState, (item.job.parseNotes || []).join(" ")].join(" "),
      Array.isArray(item.tags) ? item.tags.join(" ") : "",
    ], state.query));
  };

  const operationResponseAnchor = (anchor) => anchor.match(/^(.*)-response-([0-9]{3}|[1-5]XX|default)$/iu);

  const operationsForAnchor = (anchor, operations = flattenOperations(state.spec)) => {
    if (!anchor) return [];
    const matches = ({method, path}, id) => {
      const legacy = legacyOperationAnchor(method, path);
      return legacy === id || id.startsWith(legacy + "~") && operationAnchorId(method, path, operations) === id;
    };
    const exact = operations.filter((item) => matches(item, anchor));
    if (exact.length) return exact;
    const response = operationResponseAnchor(anchor);
    return response ? operations.filter((item) => matches(item, response[1])) : [];
  };

  const viewForAnchor = (anchor) => {
    if (!anchor) return "";
    const operations = operationsForAnchor(anchor);
    if (operations.length > 0) return operations[0].kind;
    for (const item of state.codeDocs.items || []) {
      if (codeAnchorId(item) === codeMemberAnchor(anchor)) return item.kind;
    }
    return "";
  };

  const getOperationKind = (operation, path) => {
    if (operation && operation["x-vext-docs-kind"] === "frontend-route") return "frontend-route";
    if (operation && operation["x-vext-docs-kind"] === "backend-api") return "backend-api";
    const tags = Array.isArray(operation && operation.tags) ? operation.tags.map((tag) => String(tag).toLowerCase()) : [];
    if (tags.includes("frontend") || path.startsWith("/frontend")) return "frontend-route";
    return "backend-api";
  };

  const getOperationTags = (operation) => {
    return Array.isArray(operation && operation.tags) && operation.tags.length > 0
      ? operation.tags.map((tag) => text(tag))
      : ["Untagged"];
  };

  const matchesQuery = (values, query) => {
    if (!query.trim()) return true;
    return values.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  };

  const activeQuery = () => state.query.trim();

  const appendHighlightedText = (parent, className, value) => {
    const span = document.createElement("span");
    span.className = className;
    const label = text(value);
    const query = activeQuery();
    if (!query) {
      span.textContent = label;
      parent.appendChild(span);
      return span;
    }
    const lower = label.toLowerCase();
    const needle = query.toLowerCase();
    let cursor = 0;
    let index = lower.indexOf(needle);
    while (index >= 0) {
      if (index > cursor) span.appendChild(document.createTextNode(label.slice(cursor, index)));
      const mark = document.createElement("mark");
      mark.className = "vext-docs-mark";
      mark.textContent = label.slice(index, index + query.length);
      span.appendChild(mark);
      cursor = index + query.length;
      index = lower.indexOf(needle, cursor);
    }
    if (cursor < label.length) span.appendChild(document.createTextNode(label.slice(cursor)));
    parent.appendChild(span);
    return span;
  };

  const sectionId = (view, label) => {
    const slug = text(label).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return "vext-docs-" + view + "-" + (slug || "section");
  };

  const legacyOperationAnchor = (method, path) => sectionId("operation", method + "-" + path);
  const operationAnchorId = (method, path, operations = flattenOperations(state.spec)) => {
    const anchor = legacyOperationAnchor(method, path);
    if (!operations.some((item) => item.path !== path && legacyOperationAnchor(item.method, item.path) === anchor)) return anchor;
    const encodedPath = Array.from(new TextEncoder().encode(path), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return anchor + "~" + encodedPath;
  };
  const codeMemberAnchor = (anchor) => text(anchor).split("--section-")[0];
  const codeAnchorId = (doc) => {
    if (!isDeclaredModel(doc)) return sectionId("code", doc.id || doc.title || "item");
    const bytes = new TextEncoder().encode(doc.id);
    return "vext-docs-declared-model-" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  };

  const pathSegments = (path) => {
    const cleaned = text(path).replace(/^\\/+|\\/+$/g, "");
    return cleaned ? cleaned.split("/").filter(Boolean) : ["root"];
  };

  const isDynamicPathSegment = (segment) => {
    return /^\\{[^}]+\\}$/u.test(segment) || /^:[A-Za-z0-9_]+$/u.test(segment) || /^\\[[^\\]]+\\]$/u.test(segment);
  };

  const operationTreeSegments = (path) => {
    const segments = pathSegments(path);
    const treeSegments = [];
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      const dynamic = isDynamicPathSegment(segment);
      if (dynamic) {
        const hasStableTail = segments.slice(index + 1).some((tail) => !isDynamicPathSegment(tail));
        if (!hasStableTail) continue;
      }
      treeSegments.push({ label: segment, dynamic });
    }
    return treeSegments.length > 0 ? treeSegments : [{ label: "root", dynamic: false }];
  };

  const operationLeafLabel = (item) => {
    const summary = text(item.operation && item.operation.summary).trim();
    return summary || item.path;
  };

  const sortTreeNodes = (nodes) => {
    nodes.sort((a, b) => {
      if (a.anchorId && !b.anchorId) return 1;
      if (!a.anchorId && b.anchorId) return -1;
      return a.label.localeCompare(b.label);
    });
    for (const node of nodes) sortTreeNodes(node.children);
    return nodes;
  };

  const ensureTreeChild = (node, key, label, dynamic) => {
    let child = node.children.find((candidate) => candidate.key === key && !candidate.anchorId);
    if (!child) {
      child = { key, label, dynamic: Boolean(dynamic), count: 0, children: [], anchorId: "" };
      node.children.push(child);
    }
    return child;
  };

  const addTreeLeaf = (root, segments, leafLabel, anchorId, metadata) => {
    let node = root;
    node.count += 1;
    const normalizedSegments = segments.length > 0 ? segments : [];
    let key = root.key;
    for (const segment of normalizedSegments) {
      const label = typeof segment === "string" ? segment : segment.label;
      const dynamic = typeof segment === "string" ? false : segment.dynamic;
      key += "/" + label;
      node = ensureTreeChild(node, key, label, dynamic);
      node.count += 1;
    }
    node.children.push({
      key: key + "#" + anchorId,
      label: leafLabel,
      method: metadata && metadata.method ? metadata.method : "",
      fullLabel: metadata && metadata.fullLabel ? metadata.fullLabel : leafLabel,
      count: 1,
      children: [],
      anchorId,
    });
  };

  const flattenSingleOperationBranches = (nodes, insideDynamicBranch = false) => {
    const flattened = [];
    for (const node of nodes) {
      if (!node.anchorId) {
        node.children = flattenSingleOperationBranches(node.children, insideDynamicBranch || Boolean(node.dynamic));
        const branchChildren = node.children.filter((child) => !child.anchorId);
        const leafChildren = node.children.filter((child) => Boolean(child.anchorId));
        if (!insideDynamicBranch && !node.dynamic && branchChildren.length === 0 && leafChildren.length === 1) {
          const leaf = leafChildren[0];
          if (leaf.method && leaf.label === "/") {
            flattened.push({
              ...leaf,
              label: node.label === "root" ? "/" : node.label,
            });
          } else {
            flattened.push(leaf);
          }
          continue;
        }
      }
      flattened.push(node);
    }
    return flattened;
  };

  const buildOperationTree = (operations, view) => {
    const root = { key: view, label: view, count: 0, children: [], anchorId: "" };
    for (const item of operations) {
      addTreeLeaf(
        root,
        operationTreeSegments(item.path),
        operationLeafLabel(item),
        operationAnchorId(item.method, item.path),
        {
          method: item.method.toUpperCase(),
          fullLabel: item.method.toUpperCase() + " " + item.path,
        },
      );
    }
    root.children = flattenSingleOperationBranches(root.children);
    sortTreeNodes(root.children);
    return root.children;
  };

  const splitScope = (value) => text(value).split(".").map((part) => part.trim()).filter(Boolean);

  const stripExtension = (value) => text(value).replace(/\\.(ts|js|mts|mjs|cts|cjs)$/u, "");

  const codeLeafLabel = (item, fallback) => {
    const parsed = parseDocId(item.id);
    const member = item.exportName || parsed.member || "";
    const base = text(fallback || item.title || item.id);
    return member && member !== "default" ? base + "." + member : base;
  };

  const codeTreePath = (item) => {
    const parsed = parseDocId(item.id);
    if (item.kind === "service") {
      return {
        segments: splitScope(parsed.scope),
        leaf: parsed.member || item.exportName || text(item.title || item.id),
      };
    }
    if (item.kind === "utils") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^utils\\//u, "");
      const segments = source ? source.split("/").filter(Boolean) : [];
      return {
        segments,
        leaf: item.exportName || parsed.member || text(item.title || item.id),
      };
    }
    if (item.kind === "model") {
      if (isDeclaredModel(item)) return { segments: [item.model.sourceId], leaf: item.model.name };
      const modelName = parsed.scope || text(item.title || item.id).replace(/^models\\./u, "");
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^models\\//u, "");
      const parts = source ? source.split("/").filter(Boolean) : [];
      return {
        segments: parts.slice(0, -1),
        leaf: modelName,
      };
    }
    if (item.kind === "plugin") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^plugins\\//u, "");
      const parts = source ? source.split("/").filter(Boolean) : [];
      const pluginName = item.plugin && item.plugin.name ? item.plugin.name : parts[parts.length - 1] || parsed.scope;
      return {
        segments: parts.slice(0, -1),
        leaf: codeLeafLabel(item, pluginName),
      };
    }
    if (item.kind === "middleware") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^middlewares\\//u, "");
      const parts = source ? source.split("/").filter(Boolean) : [];
      const middlewareName = item.middleware && item.middleware.name ? item.middleware.name : parts[parts.length - 1] || parsed.scope;
      return {
        segments: parts.slice(0, -1),
        leaf: codeLeafLabel(item, middlewareName),
      };
    }
    if (item.kind === "component") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^frontend\\/components\\//u, "");
      const segments = source ? source.split("/").filter(Boolean) : [];
      return {
        segments,
        leaf: item.exportName || parsed.member || text(item.title || item.id),
      };
    }
    if (item.kind === "job") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^jobs\\//u, "");
      const parts = source ? source.split("/").filter(Boolean) : [];
      return {
        segments: parts.slice(0, -1),
        leaf: codeLeafLabel(item, parts[parts.length - 1] || parsed.scope || text(item.title || item.id)),
      };
    }
    if (item.kind === "locale") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "");
      const normalized = source.startsWith("frontend/locales/")
        ? source.replace(/^frontend\\/locales\\//u, "frontend/")
        : source.replace(/^locales\\//u, "");
      const parts = normalized ? normalized.split("/").filter(Boolean) : [];
      return {
        segments: parts.slice(0, -1),
        leaf: parts[parts.length - 1] || parsed.scope || text(item.title || item.id),
      };
    }
    if (item.kind === "config") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^config\\//u, "");
      const parts = source ? source.split("/").filter(Boolean) : [];
      return {
        segments: parts.slice(0, -1),
        leaf: parts[parts.length - 1] || parsed.scope || text(item.title || item.id),
      };
    }
    if (item.kind === "style") {
      const source = stripExtension(item.sourceFile || "").replace(/^src\\//u, "").replace(/^frontend\\/styles\\//u, "");
      const parts = source ? source.split("/").filter(Boolean) : [];
      return {
        segments: parts.slice(0, -1),
        leaf: parts[parts.length - 1] || parsed.scope || text(item.title || item.id),
      };
    }
    if (item.kind === "preload") {
      const source = stripExtension(item.sourceFile || "").replace(
        /^(?:src\\/)?preload\\//u,
        "",
      );
      const parts = source ? source.split("/").filter(Boolean) : [];
      return {
        segments: parts.slice(0, -1),
        leaf: parts[parts.length - 1] || parsed.scope || text(item.title || item.id),
      };
    }
    return {
      segments: [item.kind || "code"],
      leaf: item.exportName || parsed.member || text(item.title || item.id),
    };
  };

  const buildCodeTree = (items, view) => {
    const root = { key: view, label: view, count: 0, children: [], anchorId: "" };
    for (const item of items) {
      const path = codeTreePath(item);
      addTreeLeaf(root, path.segments, path.leaf, codeAnchorId(item));
    }
    sortTreeNodes(root.children);
    return root.children;
  };

  const renderOperations = (operations, selected, retainedArticle) => {
    const anchorIndex = operations.indexOf(selected);
    const anchor = state.anchor;
    const anchorStatus = [operationAnchorId(selected.method, selected.path), legacyOperationAnchor(selected.method, selected.path)].includes(anchor)
      ? undefined : operationResponseAnchor(anchor)?.[2];
    let renderedCount = Math.min(operations.length, OPERATION_RENDER_CHUNK_SIZE);
    if (anchorIndex >= renderedCount) {
      renderedCount = Math.min(operations.length, anchorIndex + 1);
    }

    const appendRange = (from, to) => {
      for (let index = from; index < to; index += 1) {
        const item = operations[index];
        if (retainedArticle && item === selected) continue;
        const article = createOperation(item.method, item.path, item.operation, item === selected ? anchorStatus : undefined);
        panelEl.insertBefore(article, retainedArticle && index < anchorIndex ? retainedArticle : null);
      }
    };

    const appendLoadMore = () => {
      if (renderedCount >= operations.length) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vext-docs-load-more";
      labelUi(button, uiMessage("Load {0} more operations", Math.min(OPERATION_RENDER_CHUNK_SIZE, operations.length - renderedCount)));
      button.addEventListener("click", () => {
        const from = renderedCount;
        renderedCount = Math.min(operations.length, renderedCount + OPERATION_RENDER_CHUNK_SIZE);
        button.remove();
        appendRange(from, renderedCount);
        appendLoadMore();
        renderOutline();
      });
      panelEl.appendChild(button);
    };

    appendRange(0, renderedCount);
    appendLoadMore();
  };

  const updateReadingMode = (button) => {
    if (!button) return;
    button.hidden = state.view !== "backend-api" && state.view !== "frontend-route";
    button.setAttribute("aria-pressed", String(state.continuous));
    labelUi(button, state.continuous ? "Single operation" : "Continuous reading");
  };

  const changeOperationReadingMode = () => {
    const operations = flattenOperations(state.spec).filter(({kind}) => kind === state.view);
    const [selected] = operationsForAnchor(state.anchor, operations);
    const id = selected && operationAnchorId(selected.method, selected.path);
    const article = id && document.getElementById(id);
    if (!article || article.parentElement !== panelEl) {
      render();
      return;
    }
    const top = article.getBoundingClientRect().top;
    // Keep the current article mounted, including the browser-owned file input.
    for (const console of operationConsoles()) {
      if (console.dataset.operation === id) continue;
      console.saveDraft?.();
      console.invalidate();
      console.open = false;
      syncConsolePlacement(console);
    }
    for (const child of Array.from(panelEl.children)) {
      if (child !== article) child.remove();
    }
    renderOperations(state.continuous ? operations : [selected], selected, article);
    renderOutline();
    // The preference panel restores this position when it closes.
    preferenceScroll += article.getBoundingClientRect().top - top;
  };

  const groupCodeItems = (items, view) => {
    const groups = new Map();
    for (const item of items) {
      const declared = isDeclaredModel(item);
      const label = declared ? item.model.sourceId : codeGroupLabel(item);
      const key = (declared ? "declared:" : "legacy:") + label;
      if (!groups.has(key)) groups.set(key, {
        id: declared ? "vext-docs-declared-source-" + label : sectionId(view, label),
        label,
        items: [],
      });
      groups.get(key).items.push(item);
    }
    return Array.from(groups.values());
  };

  const codeGroupLabel = (item) => {
    if (item.kind === "service") return "services." + parseDocId(item.id).scope;
    if (item.kind === "utils") return item.sourceFile || "utils";
    if (item.kind === "model") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "models" : "models";
    if (item.kind === "component") return item.sourceFile || "components";
    if (item.kind === "job") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "jobs" : "jobs";
    if (item.kind === "plugin") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "plugins" : "plugins";
    if (item.kind === "middleware") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "middlewares" : "middlewares";
    if (item.kind === "locale") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "locales" : "locales";
    if (item.kind === "config") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "config" : "config";
    if (item.kind === "style") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "styles" : "styles";
    if (item.kind === "preload") return item.sourceFile ? item.sourceFile.split("/").slice(0, -1).join("/") || "preload" : "preload";
    return item.kind || "code";
  };

  const scrollToAnchor = () => {
    if (!state.anchor) return;
    const match = operationsForAnchor(state.anchor);
    const anchor = match.length === 1 ? operationAnchorId(match[0].method, match[0].path) : state.anchor;
    const target = document.getElementById(anchor) || document.getElementById(codeMemberAnchor(anchor));
    if (target && (state.continuous || !target.matches(".vext-docs-operation"))) target.scrollIntoView({ block: "start" });
    else if (target) contentEl.scrollTop = 0;
  };

  const ensureElementId = (element, prefix) => {
    if (element.id) return element.id;
    const label = element.textContent || prefix;
    element.id = sectionId(prefix, label + "-" + Math.random().toString(36).slice(2));
    return element.id;
  };

  const renderCodeOutline = (groups) => {
    const active = codeMemberAnchor(state.anchor) || groups[0].querySelector("article")?.id;
    const addLink = (parent, target, label, level, current, tooltip) => {
      const module = level === "module";
      const link = document.createElement(module ? "button" : "a");
      link.className = "vext-docs-outline-link vext-docs-outline-" + level;
      if (module) link.type = "button";
      else link.href = linkForAnchor(target.id);
      if (tooltip) link.title = tooltip;
      labelUi(link, label);
      if (current) link.dataset.active = "";
      if (target.id === state.anchor) link.setAttribute("aria-current", "location");
      link.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        if (module) {
          target.scrollIntoView({block: "start"});
          return;
        }
        if (state.anchor !== target.id) history.pushState(null, "", link.href);
        state.anchor = target.id;
        renderNav();
        renderOutline();
        [...outlineEl.querySelectorAll("a")].find((candidate) => candidate.href === link.href)?.focus({preventScroll: true});
        scrollToAnchor();
      });
      parent.appendChild(link);
    };
    for (const group of groups) {
      const name = group.firstElementChild.textContent;
      addLink(outlineEl, group, name.split("/").at(-1), "module", false, name);
      for (const member of group.querySelectorAll(":scope > article")) {
        const isActive = member.id === active;
        addLink(outlineEl, member, member.dataset.outlineLabel, "member", isActive);
        if (!isActive) continue;
        for (const section of codeSubsections(member)) {
          const label = uiBindings.get(section)?.get("text") || section.textContent;
          addLink(outlineEl, section, label, "subsection", state.anchor === section.id);
        }
      }
    }
  };

  const renderOutline = () => {
    if (!outlineEl) return;
    clear(outlineEl);
    if (state.view === "overview" || state.loading ||
        (state.view === "backend-api" || state.view === "frontend-route") && !state.continuous) {
      outlineEl.hidden = true;
      return;
    }
    outlineEl.hidden = false;
    const title = document.createElement("p");
    title.className = "vext-docs-outline-title";
    labelUi(title, "On this page");
    outlineEl.appendChild(title);
    const groups = [...panelEl.querySelectorAll(":scope > .vext-docs-section:has(> article.vext-docs-code-item)")];
    if (groups.length) {
      renderCodeOutline(groups);
      return;
    }
    const active = operationsForAnchor(state.anchor);
    const scope = active.length === 1
      ? document.getElementById(operationAnchorId(active[0].method, active[0].path)) || panelEl
      : panelEl;
    const candidates = Array.from(scope.querySelectorAll(
      ".vext-docs-operation .vext-docs-path, .vext-docs-reader-bar > .vext-docs-tablist [role=tab], .vext-docs-detail h3, details.vext-docs-tryout > summary, .vext-docs-code-title, .vext-docs-code-section strong, .vext-docs-section-heading",
    ));
    const seen = new Set();
    for (const element of candidates) {
      const label = text(element.textContent).trim();
      if (!label || seen.has(label + element.tagName)) continue;
      const id = ensureElementId(element, "outline");
      seen.add(label + element.tagName);
      const link = document.createElement("a");
      link.className = "vext-docs-outline-link";
      link.href = "#" + id;
      const localized = uiBindings.get(element)?.get("text");
      if (localized) labelUi(link, localized);
      else link.textContent = label;
      link.addEventListener("click", (event) => {
        event.preventDefault();
        if (element.matches("[role=tab]")) element.click();
        element.scrollIntoView({ block: "start" });
      });
      outlineEl.appendChild(link);
    }
    outlineEl.hidden = outlineEl.childNodes.length === 1;
  };

  const appendNavText = (parent, className, value) => {
    const span = document.createElement("span");
    span.className = className;
    span.textContent = text(value);
    parent.appendChild(span);
    return span;
  };

  const appendNavToggle = (row, key, label, expanded, onToggle) => {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "vext-docs-nav-caret-button";
    toggle.dataset.navToggle = key;
    toggle.setAttribute("aria-expanded", String(expanded));
    labelUi(toggle, () => uiMessage("Toggle {0}", typeof label === "function" ? label() : label)(), "aria-label");
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      onToggle();
    });
    const caret = document.createElement("span");
    caret.className = "vext-docs-nav-caret";
    caret.setAttribute("aria-hidden", "true");
    toggle.appendChild(caret);
    row.appendChild(toggle);
  };

  const appendBranchContent = (row, node) => {
    appendHighlightedText(row, "vext-docs-nav-label" + (node.dynamic ? " vext-docs-nav-param" : ""), node.label);
    appendNavText(row, "vext-docs-nav-count", String(node.count));
  };

  const appendLeafContent = (button, node) => {
    if (node.method) {
      appendNavText(button, "vext-docs-nav-method", node.method).dataset.method = node.method.toLowerCase();
    } else {
      const spacer = document.createElement("span");
      spacer.className = "vext-docs-nav-leaf-spacer";
      spacer.setAttribute("aria-hidden", "true");
      button.appendChild(spacer);
    }
    appendHighlightedText(button, "vext-docs-nav-label", node.label);
  };

  const appendTopLevelNavContent = (button, group, hasTree) => {
    if (!hasTree) {
      const spacer = document.createElement("span");
      spacer.className = "vext-docs-nav-caret-spacer";
      spacer.setAttribute("aria-hidden", "true");
      button.appendChild(spacer);
    }
    labelUi(appendNavText(button, "vext-docs-nav-label", ""), group.label);
    appendNavText(button, "vext-docs-nav-count", String(group.count));
  };

  const renderNavTree = (nodes, parent, view, depth, activeAnchor, collapsedBranches) => {
    if (nodes.length === 0) return;
    const wrap = document.createElement("div");
    wrap.className = depth === 0 ? "vext-docs-nav-tree" : "vext-docs-nav-children";
    for (const node of nodes) {
      const isLeaf = Boolean(node.anchorId);
      const button = document.createElement("button");
      button.type = "button";
      button.className = isLeaf ? "vext-docs-nav-leaf vext-docs-nav-child" : "vext-docs-nav-branch";
      if (isLeaf && activeAnchor === node.anchorId) {
        button.setAttribute("aria-current", "location");
      }

      if (isLeaf) {
        const fullLabel = text(node.fullLabel || (node.method ? node.method + " " + node.label : node.label));
        button.title = fullLabel;
        button.setAttribute("aria-label", fullLabel);
        appendLeafContent(button, node);
        button.addEventListener("click", () => {
          if (state.view === view && activeAnchor === node.anchorId && (node.method || state.anchor === node.anchorId)) {
            closeMobileNavigation();
            scrollToAnchor();
            return;
          }
          state.view = view;
          state.anchor = node.anchorId;
          history.pushState(null, "", linkForAnchor(node.anchorId));
          closeMobileNavigation();
          render();
        });
      } else {
        const collapsedKey = view + ":" + node.key;
        const isCollapsed = collapsedBranches.has(collapsedKey);
        const row = document.createElement("div");
        row.className = "vext-docs-nav-branch";
        row.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
        row.title = node.label + " (" + node.count + ")";
        appendNavToggle(row, "branch:" + collapsedKey, node.label, !isCollapsed, () => {
          toggleNavItem(collapsedBranches, collapsedKey);
        });
        appendBranchContent(row, node);
        row.addEventListener("click", () => {
          if (isCollapsed) toggleNavItem(collapsedBranches, collapsedKey);
        });
        wrap.appendChild(row);
        if (!isCollapsed) {
          renderNavTree(node.children, wrap, view, depth + 1, activeAnchor, collapsedBranches);
        }
        continue;
      }
      wrap.appendChild(button);
    }
    parent.appendChild(wrap);
  };

  const toggleNavItem = (collapsed, key) => {
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    renderNav();
  };

  const renderNav = () => {
    const priorScroll = navEl.scrollTop;
    const focusedToggle = navEl.contains(document.activeElement) && document.activeElement.dataset.navToggle;
    clear(navEl);
    const operations = flattenOperations(state.spec);
    const matchesAnchor = operationsForAnchor(state.anchor, operations);
    const activeAnchor = matchesAnchor.length === 1
      ? operationAnchorId(matchesAnchor[0].method, matchesAnchor[0].path, operations) : codeMemberAnchor(state.anchor);
    const groups = [
      { view: "overview", label: "Overview", count: operations.length + (state.codeDocs.items || []).length },
      { view: "backend-api", label: "HTTP API", count: visibleOperations("backend-api").length },
      { view: "frontend-route", label: "Pages", count: visibleOperations("frontend-route").length },
      ...codeViews().filter(([view]) => !OPTIONAL_CODE_VIEWS.some(([kind]) => kind === view) ||
        flattenCodeItems(state.codeDocs, view).length > 0)
        .map(([view, label]) => ({ view, label, count: visibleCodeItems(view).length })),
    ];
    const filtered = Boolean(state.query.trim() || state.searchScope !== "all");
    const visibleGroups = groups.filter(({view,count}) => view === "overview" ||
      ((state.searchScope === "all" || state.searchScope === view) && (!filtered || count > 0)));
    const collapseGroups = filtered ? state.collapsedSearchGroups : state.collapsedGroups;
    const collapsedBranches = filtered ? state.collapsedSearchNav : state.collapsedNav;
    const visibleCategories = visibleGroups.filter(({view, count}) => view !== "overview" && count > 0);
    const matches = visibleCategories.reduce((sum, {count}) => sum + count, 0);
    const navCount = searchToolsEl.querySelector("[data-nav-count]");
    labelUi(navCount, filtered ? uiMessage("Matching {0} / {1} total", matches, groups[0].count) : () => String(matches));
    navCount.setAttribute("aria-live", "polite");
    const collapse = searchToolsEl.querySelector("[data-nav-collapse]");
    const collapseAll = visibleCategories.some(({view}) => !collapseGroups.has(view));
    collapse.disabled = !visibleCategories.length;
    collapse.setAttribute("aria-expanded", String(collapseAll));
    labelUi(collapse, collapseAll ? "Collapse all" : "Expand all");
    collapse.onclick = () => {
      for (const {view} of visibleCategories) {
        if (collapseAll) collapseGroups.add(view);
        else collapseGroups.delete(view);
      }
      if (collapseAll) collapseGroups.add("more");
      else collapseGroups.delete("more");
      renderNav();
    };
    if (filtered && !matches) {
      const empty = document.createElement("div");
      empty.className = "vext-docs-nav-empty";
      empty.append(labelUi(document.createElement("p"), "No matching documentation"),
        labelUi(document.createElement("small"), "Search filters the directory. The current document stays open."));
      const clearSearch = createSecondaryButton("Clear search", () => {
        state.query = "";
        resetFilteredNavigation();
        state.searchScope = "all";
        syncSearchInputs("", null);
        updateSearchFilterButtons();
        renderNav();
        searchEl.focus();
      });
      clearSearch.className = "vext-docs-nav-empty-clear";
      empty.appendChild(clearSearch);
      navEl.appendChild(empty);
      return;
    }
    const optional = visibleGroups.filter(({view}) => OPTIONAL_CODE_VIEWS.some(([kind]) => kind === view));
    let more = null;
    if (optional.length) {
      more = document.createElement("details");
      more.open = !collapseGroups.has("more");
      const summary = document.createElement("summary");
      labelUi(summary, "More documentation");
      more.appendChild(summary);
      more.addEventListener("toggle", () => {
        if (!more.isConnected) return;
        if (more.open) collapseGroups.delete("more");
        else collapseGroups.add("more");
      });
    }
    for (const group of visibleGroups) {
      const parent = optional.includes(group) ? more : navEl;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vext-docs-nav-button";
      const hasTree = group.view !== "overview" && group.count > 0;
      button.classList.toggle("is-empty", group.count === 0);
      const isCurrent = state.view === group.view;
      const isCollapsed = hasTree && collapseGroups.has(group.view);
      const isExpanded = hasTree && !isCollapsed;
      appendTopLevelNavContent(button, group, hasTree);
      let row = button;
      if (hasTree) {
        row = document.createElement("div");
        row.className = "vext-docs-nav-category";
        appendNavToggle(row, "category:" + group.view, () => translateUi(group.label), isExpanded, () => {
          toggleNavItem(collapseGroups, group.view);
        });
        row.appendChild(button);
      }
      if (isCurrent) button.setAttribute("aria-current", "page");
      button.addEventListener("click", () => {
        if (state.view === group.view) {
          if (hasTree && isCollapsed) toggleNavItem(collapseGroups, group.view);
          else closeMobileNavigation();
          return;
        }
        state.view = group.view;
        state.anchor = "";
        collapseGroups.delete(group.view);
        history.pushState(null, "", linkForAnchor(""));
        render();
        if (!hasTree || group.view === "overview") closeMobileNavigation();
      });
      parent.appendChild(row);

      if (isExpanded) renderNavTree(getNavTree(group.view), parent, group.view, 0, activeAnchor, collapsedBranches);
    }
    if (more && more.children.length > 1) navEl.appendChild(more);
    navEl.scrollTop = priorScroll;
    if (focusedToggle) {
      navEl.querySelector('[data-nav-toggle="' + CSS.escape(focusedToggle) + '"]')?.focus({preventScroll: true});
    }
  };

  const getNavTree = (view) => {
    if (view === "backend-api" || view === "frontend-route") {
      return buildOperationTree(visibleOperations(view), view);
    }
    if (view === "service" || view === "utils" || view === "model" || view === "component" || view === "job" || view === "plugin" || view === "middleware" || view === "locale" || view === "config" || view === "style" || view === "preload") {
      return buildCodeTree(visibleCodeItems(view), view);
    }
    return [];
  };

  const render = () => {
    for (const console of operationConsoles()) {
      console.saveDraft?.();
      console.invalidate();
    }
    clearDocumentPanel();
    panelEl.setAttribute("aria-busy", "false");
    if (rootEl) rootEl.setAttribute("data-vext-docs-view", state.view);
    panelEl.setAttribute("data-vext-docs-view", state.view);
    updateReadingMode(document.getElementById("vext-docs-reading-mode"));
    renderPreferenceTabs();
    updateSearchFilterButtons();
    renderNav();

    if (state.anchor && !viewForAnchor(state.anchor)) {
      renderEmpty("This documentation entry is unavailable.");
      return;
    }
    if (state.view === "overview") {
      const overview = document.createElement("div");
      overview.className = "vext-docs-code-item";
      const title = document.createElement("h2");
      title.className = "vext-docs-code-title";
      title.textContent = config.title || "Overview";
      overview.appendChild(title);
      const meta = document.createElement("div");
      meta.className = "vext-docs-meta";
      const operations = flattenOperations(state.spec);
      const currentSource = activeSource();
      if (currentSource && hasMultipleSources()) {
        labelUi(appendBadge(meta, ""), uiMessage("Source: {0}", currentSource.label));
      }
      labelUi(appendBadge(meta, ""), uiMessage("OpenAPI source: {0}", config.specPublicPath));
      labelUi(appendBadge(meta, ""), uiMessage("Asset: {0}", config.assetVersion || "dev"));
      labelUi(appendBadge(meta, ""), uiMessage("Access: {0}", config.accessMode || "off"));
      overview.appendChild(meta);
      const desc = document.createElement("p");
      desc.className = "vext-docs-code-desc";
      labelUi(desc, "Browse API operations and standard JSDoc entries generated from this Vext application.");
      overview.appendChild(desc);
      const cards = document.createElement("div");
      cards.className = "vext-docs-overview-grid";
      const createOverviewCard = (view, label, count) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "vext-docs-overview-card vext-docs-overview-button";
        card.classList.toggle("is-empty", count === 0);
        const strong = document.createElement("strong");
        strong.textContent = String(count);
        const span = document.createElement("span");
        span.className = "vext-docs-overview-label";
        labelUi(span, label);
        addControlIcon(span, "file");
        card.append(span, strong);
        card.addEventListener("click", () => {
          state.view = view;
          state.anchor = "";
          history.pushState(null, "", linkForAnchor(""));
          render();
        });
        cards.appendChild(card);
      };
      for (const [view, label] of VIEW_FILTERS.slice(1)) {
        const count = view === "backend-api" || view === "frontend-route"
          ? operations.filter((item) => item.kind === view).length
          : flattenCodeItems(state.codeDocs, view).length;
        createOverviewCard(view, label, count);
      }
      const optionalCount = OPTIONAL_CODE_VIEWS.reduce((total, [view]) => total + flattenCodeItems(state.codeDocs, view).length, 0);
      if (optionalCount) createOverviewCard("more", "More documentation", optionalCount);
      overview.appendChild(cards);
      renderProjectCommands(overview);
      panelEl.appendChild(overview);
      renderOutline();
      return;
    }

    if (state.view === "backend-api" || state.view === "frontend-route") {
      const operations = flattenOperations(state.spec).filter(({kind}) => kind === state.view);

      if (operations.length === 0) {
        renderEmpty(emptyCategoryMessage());
        return;
      }

      const matches = operationsForAnchor(state.anchor);
      if (matches.length > 1) {
        renderEmpty("Choose an operation for this link.");
        for (const item of matches) {
          panelEl.appendChild(createSecondaryButton(item.method.toUpperCase() + " " + item.path, () => {
            state.view = item.kind;
            state.anchor = operationAnchorId(item.method, item.path);
            history.pushState(null, "", linkForAnchor(state.anchor));
            render();
          }));
        }
        return;
      }
      const selected = matches[0] || operations[0];
      if (!state.anchor) {
        state.anchor = operationAnchorId(selected.method, selected.path);
        renderNav();
      }
      renderOperations(state.continuous ? operations : [selected], selected);
      renderOutline();
      window.requestAnimationFrame(scrollToAnchor);
      return;
    }

    const codeItems = state.view === "more"
      ? OPTIONAL_CODE_VIEWS.flatMap(([view]) => flattenCodeItems(state.codeDocs, view))
      : flattenCodeItems(state.codeDocs, state.view);

    if (codeItems.length === 0) {
      renderEmpty(emptyCategoryMessage());
      return;
    }

    if (!state.anchor && state.view !== "more") state.anchor = codeAnchorId(codeItems[0]);
    renderNav();
    for (const section of groupCodeItems(codeItems, state.view)) {
      const sectionEl = document.createElement("section");
      sectionEl.className = "vext-docs-section";
      sectionEl.id = section.id;
      const heading = document.createElement("h2");
      heading.className = "vext-docs-section-heading";
      heading.textContent = section.label;
      sectionEl.appendChild(heading);
      for (const item of section.items) sectionEl.appendChild(createCodeItem(item));
      panelEl.appendChild(sectionEl);
    }
    renderOutline();
    window.requestAnimationFrame(scrollToAnchor);
  };

  const emptyCategoryMessage = () => {
    const category = [...VIEW_FILTERS, ...OPTIONAL_CODE_VIEWS].find(([view]) => view === state.view)?.[1];
    return () => uiMessage("This source does not provide documentation for {0}.", translateUi(category || "More documentation"))();
  };

  const renderEmpty = (message) => {
    panelEl.setAttribute("aria-busy", "false");
    const empty = document.createElement("div");
    empty.className = "vext-docs-empty";
    labelUi(empty, message);
    panelEl.appendChild(empty);
    renderOutline();
  };

  const appendLoadingCard = (parent) => {
    const card = document.createElement("div");
    card.className = "vext-docs-loading-card";
    for (const className of ["vext-docs-loading-line is-short", "vext-docs-loading-line is-medium", "vext-docs-loading-line"]) {
      const line = document.createElement("div");
      line.className = className;
      card.appendChild(line);
    }
    parent.appendChild(card);
  };

  const renderNavLoading = () => {
    clear(navEl);
    const skeleton = document.createElement("div");
    skeleton.className = "vext-docs-nav-skeleton";
    skeleton.setAttribute("aria-hidden", "true");
    for (const className of [
      "vext-docs-nav-skeleton-line",
      "vext-docs-nav-skeleton-line",
      "vext-docs-nav-skeleton-line is-child",
      "vext-docs-nav-skeleton-line is-child",
      "vext-docs-nav-skeleton-line",
    ]) {
      const line = document.createElement("div");
      line.className = className;
      skeleton.appendChild(line);
    }
    navEl.appendChild(skeleton);
  };

  const renderLoadingState = () => {
    for (const console of operationConsoles()) console.invalidate();
    panelEl.setAttribute("aria-busy", "true");
    clearDocumentPanel();
    const loading = document.createElement("div");
    loading.className = "vext-docs-loading";
    loading.setAttribute("aria-hidden", "true");
    appendLoadingCard(loading);
    appendLoadingCard(loading);
    panelEl.appendChild(loading);
    renderNavLoading();
    renderOutline();
  };

  let config = readConfig();
  if (!config) {
    labelUi(statusEl, "Failed to read docs configuration.");
    return;
  }

  const fetchJson = (url, label) =>
    fetch(url, { headers: { Accept: "application/json" } }).then((response) => {
      if (!response.ok) {
        const message = () => translateUi(label) + " HTTP " + response.status;
        throw Object.assign(new Error(message()), {uiMessage: message});
      }
      return response.json();
    });

  const mergeRuntimeConfig = (runtimeConfig) => {
    if (!runtimeConfig || typeof runtimeConfig !== "object") return;
    config = {
      ...config,
      ...runtimeConfig,
      endpoints: {
        ...(config.endpoints || {}),
        ...(runtimeConfig.endpoints || {}),
      },
      ui: {
        ...(config.ui || {}),
        ...(runtimeConfig.ui || {}),
      },
    };
  };

  let runtimeConfigReady = false;
  let hookScriptFailed = false;
  const loadRuntimeConfig = () => {
    if (!config.endpoints || !config.endpoints.config) {
      return Promise.resolve();
    }
    return fetchJson(config.endpoints.config, "Docs config")
      .then((runtimeConfig) => {
        mergeRuntimeConfig(runtimeConfig);
        runtimeConfigReady = Boolean(runtimeConfig?.endpoints?.openapi && runtimeConfig?.ui);
      })
      .catch(() => {
        // The boot config is enough for legacy single-source pages.
      });
  };

  const loadTryItOutHookScript = () => {
    const src = config.tryItOut && config.tryItOut.hookScript ? text(config.tryItOut.hookScript).trim() : "";
    if (!src) return Promise.resolve();
    if (document.querySelector('script[data-vext-docs-hook="true"]')) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.dataset.vextDocsHook = "true";
      script.onload = () => resolve();
      script.onerror = () => {
        hookScriptFailed = true;
        labelUi(statusEl, "Docs hook script failed to load; Try it out will continue without hook changes.");
        resolve();
      };
      document.head.appendChild(script);
    });
  };

  const applyHashState = (hashState) => {
    if (!hashState) return;
    if (hashState.anchor) {
      state.anchor = hashState.anchor;
    }
    const hashView = viewForAnchor(hashState.anchor) || hashState.view;
    if (hashView) {
      state.view = hashView;
    }
  };

  const closeSpecPreview = () => {
    const panel = document.getElementById("vext-docs-spec-preview");
    if (!panel) return;
    clear(panel);
    panel.hidden = true;
    document.getElementById("vext-docs-active-spec")?.setAttribute("aria-expanded", "false");
  };

  const updateLoadedStatus = () => {
    const source = activeSource();
    const prefix = source && hasMultipleSources() ? source.label + " · " : "";
    labelUi(statusEl, () => prefix + (language === "zh-CN" ? "OpenAPI 来源 " : "OpenAPI source: ") + config.specPublicPath);
    statusEl.classList.add("vext-docs-status-ready");
    const link = document.getElementById("vext-docs-active-spec");
    if (link) {
      link.href = endpointUrl(config.endpoints.openapi);
      link.hidden = false;
    }
  };

  const loadDocsForActiveSource = (hashState) => {
    const sourceId = state.activeSourceId;
    const sequence = ++state.loadSequence;
    const isCurrent = () => sequence === state.loadSequence && sourceId === state.activeSourceId;
    state.loading = true;
    statusEl.classList.remove("vext-docs-status-ready");
    state.spec = null;
    closeSpecPreview();
    state.codeDocs = { items: [] };
    renderAuthControls();
    labelUi(statusEl, "Loading documentation...");
    const link = document.getElementById("vext-docs-active-spec");
    if (link) link.hidden = true;
    renderLoadingState();
    return Promise.all([
      fetchJson(endpointUrl(config.endpoints.openapi), "OpenAPI"),
      fetchJson(endpointUrl(config.endpoints.code), "Code docs"),
    ])
      .then(([spec, codeDocs]) => {
        if (!isCurrent()) return;
        state.loading = false;
        state.spec = spec;
        state.codeDocs = codeDocs || { items: [] };
        applyHashState(hashState);
        const visible = new Set(flattenOperations(state.spec).map(({method, path}) => operationIdentity(method, path)));
        for (const memory of [operationReading, operationDrafts]) {
          for (const key of memory.keys()) {
            if (JSON.parse(key)[0] === sourceId && !visible.has(key)) memory.delete(key);
          }
        }
        if (!state.anchor && state.view === "service" && !flattenCodeItems(state.codeDocs, "service").length) {
          state.view = codeViews().find(([view]) => flattenCodeItems(state.codeDocs, view).length > 0)?.[0] || state.view;
        }
        captureSourceState();
        updateLoadedStatus();
        renderAuthControls();
        renderSourceSwitcher();
        render();
        bindSearchInputs();
        window.requestAnimationFrame(scrollToAnchor);
      })
      .catch((error) => {
        if (!isCurrent()) return;
        clearDocumentPanel();
        panelEl.setAttribute("aria-busy", "false");
        labelUi(statusEl, "Failed to load documentation.");
        const errorEl = document.createElement("div");
        errorEl.className = "vext-docs-error";
        labelUi(errorEl, error?.uiMessage || "Could not read the current documentation.");
        panelEl.appendChild(errorEl);
        panelEl.appendChild(createSecondaryButton("Retry documentation", () => loadDocsForActiveSource(hashState)));
        renderOutline();
      });
  };

  const initializeSources = (hashState) => {
    state.sources = Array.isArray(config.sources) ? config.sources : [];
    const requestedSource = hashState.source
      ? state.sources.find((source) => source.id === hashState.source)
      : null;
    const defaultSource =
      requestedSource ||
      state.sources.find((source) => source.default) ||
      state.sources[0] ||
      null;
    state.activeSourceId = defaultSource ? defaultSource.id : "all";
    applySourceState(state.activeSourceId);
    if (hashState.source && !requestedSource) {
      state.anchor = hashState.anchor || "unavailable-source";
      return false;
    }
    if (hashState.view) {
      state.view = hashState.view;
    }
    return true;
  };

  let sourcesReady = false;
  setupSidebarResize();
  setupMobileNavigation();
  setupOutline();
  window.addEventListener("hashchange", () => {
    if (!sourcesReady) return;
    const next = parseHashState();
    if (next.source && next.source !== state.activeSourceId) {
      if (!state.sources.some(({id}) => id === next.source)) {
        ++state.loadSequence;
        state.loading = true;
    statusEl.classList.remove("vext-docs-status-ready");
        clearActiveAuth();
        state.spec = null;
        closeSpecPreview();
        const specLink = document.getElementById("vext-docs-active-spec");
        if (specLink) specLink.hidden = true;
        state.codeDocs = { items: [] };
        renderAuthControls();
        clearDocumentPanel();
        renderNavLoading();
        renderEmpty("This documentation entry is unavailable.");
        return;
      }
      captureSourceState();
      for (const console of operationConsoles()) console.saveDraft?.();
      clearActiveAuth();
      state.activeSourceId = next.source;
      applySourceState(next.source);
      renderSourceSwitcher();
      loadDocsForActiveSource(next);
      return;
    }
    if (state.loading) {
      loadDocsForActiveSource(next);
      return;
    }
    state.anchor = next.anchor;
    state.view = next.view || viewForAnchor(next.anchor) || "overview";
    render();
  });

  loadRuntimeConfig()
    .then(() => {
      return loadTryItOutHookScript();
    })
    .then(() => {
      const initialHashState = parseHashState();
      const sourceAvailable = initializeSources(initialHashState);
      setupUiControls();
      setupConsoleDock();
      sourcesReady = true;
      if (!sourceAvailable) {
        clearDocumentPanel();
        renderEmpty("This documentation entry is unavailable.");
        return;
      }
      return loadDocsForActiveSource(initialHashState);
    })
    .catch((error) => {
      clearDocumentPanel();
      labelUi(statusEl, "Failed to load documentation.");
      const errorEl = document.createElement("div");
      errorEl.className = "vext-docs-error";
      errorEl.textContent = error && error.message ? error.message : String(error);
      panelEl.appendChild(errorEl);
      renderOutline();
    });
})();
`;
