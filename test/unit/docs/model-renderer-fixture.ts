import { runInNewContext } from "node:vm";
import { VEXT_DOCS_APP_JS } from "../../../src/lib/docs/renderers/vext-assets.js";
import type { CodeDocsItem } from "../../../src/lib/docs/types.js";

export class DocsElement {
  children: DocsElement[] = [];
  textContent = "";
  className = "";
  id = "";
  classList = {
    add: (name: string) => {
      this.className = [this.className, name].filter(Boolean).join(" ");
    },
  };
  dataset: Record<string, string> = {};

  constructor(readonly tagName: string) {}

  appendChild(child: DocsElement) {
    this.children.push(child);
    return child;
  }

  querySelectorAll(selector: string) {
    return selector.split(", ").flatMap((branch) => {
      const [, className, tag] = branch.split(" > ");
      return this.children
        .filter((child) =>
          child.className.split(" ").includes(className!.slice(1)),
        )
        .flatMap((child) =>
          child.children.filter((heading) => heading.tagName === tag),
        );
    });
  }

  setAttribute() {}
  addEventListener() {}

  get text(): string {
    return [this.textContent, ...this.children.map((child) => child.text)].join(
      "\n",
    );
  }
}

// Exercise the served renderer's functions before it attaches listeners or fetches.
export function modelRenderer() {
  const boot = "  let sourcesReady = false;";
  const config = { endpoints: { source: "/_vext/docs/source" } };
  const window = { location: new URL("http://localhost/docs") };
  const context = {
    window,
    URL,
    URLSearchParams,
    TextEncoder,
    document: {
      documentElement: { lang: "en" },
      createElement: (tag: string) => new DocsElement(tag),
      getElementById: (id: string) =>
        id === "vext-docs-config"
          ? { textContent: JSON.stringify(config) }
          : null,
      querySelector: () => null,
    },
  };
  if (!VEXT_DOCS_APP_JS.includes(boot))
    throw new Error("Docs boot marker changed");
  return runInNewContext(
    VEXT_DOCS_APP_JS.replace(
      boot,
      `  return { codeAnchorId, codeTreePath, groupCodeItems, linkForAnchor,
        parseHashState, sourceLinkHref, createUsageSnippet, visibleCodeItems, createCodeItem, state, window };`,
    ),
    context,
  ) as {
    codeAnchorId(item: CodeDocsItem): string;
    codeTreePath(item: CodeDocsItem): { segments: string[]; leaf: string };
    groupCodeItems(items: CodeDocsItem[], view: string): { id: string }[];
    linkForAnchor(anchor: string): string;
    parseHashState(): { anchor: string; source?: string };
    sourceLinkHref(item: CodeDocsItem): string;
    createUsageSnippet(item: CodeDocsItem): string;
    visibleCodeItems(view: string): CodeDocsItem[];
    createCodeItem(item: CodeDocsItem): DocsElement;
    window: typeof window;
    state: {
      sources: { id: string }[];
      activeSourceId: string;
      view: string;
      codeDocs: { items: CodeDocsItem[] };
      query: string;
    };
  };
}
