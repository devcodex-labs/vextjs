# Dev Workflow

## Table of Contents

- [`vext dev`](#vext-dev)
- [Frontend Rebuild](#frontend-rebuild)
- [React Fast Refresh](#react-fast-refresh)
- [CSS Updates](#css-updates)
- [Render Refresh](#render-refresh)
- [Leak Scan Diagnostics](#leak-scan-diagnostics)
- [When a Full Reload Happens](#when-a-full-reload-happens)

## `vext dev`

In an application that completed [Full-Stack Quick Start](./getting-started) with `frontend.enabled`, `vext dev` starts the backend runtime and frontend development pipeline. Frontend output defaults to `.vext/client/`; use the configured directory when outDir is customized. Run this command in the application root. The framework source repository's npm script with the same name has a different purpose.

```bash
npm run dev
```

In dev mode Vext watches:

- `src/frontend/**`
- `public/**`
- route and service files that affect render data
- config files that affect frontend settings

## Frontend Rebuild

With the generated browser entry and default build settings, Vext starts the backend and registers pages without compiling ordinary pages. An API request can run without preparing a page. The first HTML render or page-data request for a page and layout may wait for browser and server output. Later requests reuse the compiled output and still run the application's usual render and cache logic.

Explicitly configured public static pages are prepared at startup. A custom browser entry, external asset base URL, disabled splitting, or incompatible output naming uses the existing full frontend build. The explicit `render.fallback: "error"` strategy also uses that path so the caller can catch synchronous SSR errors. In development, a page's bundling errors and asset budget can surface when that page is first requested. Strict TypeScript preflight keeps its existing blocking behavior. Production builds still validate the full application and emit the complete frontend output.

Frontend-only changes can update prepared pages without restarting the backend process.

During development, the first-load JavaScript budget includes the shared runtime and dependencies downloaded by that page and layout. Deleting the source of a public static page or editing its route withdraws its direct HTML and page data while the change is checked. The build-mode sitemap can temporarily be unavailable during this check. Public pages with unaffected sources and route files remain available.

| Change                    | Expected action                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| page/component/layout     | update affected prepared pages; an unvisited page is registered for future requests          |
| `.module.css`             | update prepared pages that use the stylesheet and its class mappings                         |
| JSCSS style file          | refresh the shared style extraction and dependent output                                     |
| `public/**`               | update the published files                                                                   |
| `src/frontend/locales/**` | update affected prepared pages; open pages receive new data on navigation or another request |

These rules apply to default directories; custom locations follow the resolved project configuration. Backend source such as `src/routes/**` and `src/services/**` uses soft reload, while initialization files such as configuration and plugins use cold restart. Server `src/locales/**` also differs from frontend locales. See [Hot Reload](/guide/hot-reload) for the complete classification.

Once a page has been prepared, Vext also watches its resolved dependencies inside the project, including dependencies outside the frontend directory. A file used by both the backend and a prepared page can update both. Imports from installed packages and files outside the project do not extend the dev watch scope.

## React Fast Refresh

React pages, layouts, and shared components use Fast Refresh when the module is refresh-safe.

When a tab reconnects, it checks the current version of its page and layout. It can catch up even if another page changed while it was disconnected. During frontend-only updates, recently replaced hashed assets may stay available for up to 60 seconds within the dev asset limits. Deleting a source or changing backend routes can end this grace period sooner.

Changing the document template reloads an affected open tab once, including on reconnect when the JavaScript and stylesheet URLs stayed the same.

Fast Refresh can fall back to a full browser reload when:

- module shape or export changes prevent React from retaining state
- the file changes document/runtime-critical behavior
- a new entry fails to load or the refresh runtime fails
- React cannot preserve component state safely

## CSS Updates

CSS-only updates should not restart the backend. Vext updates stylesheet links or rebuilds CSS assets depending on the source file type.

Plain CSS, CSS Modules, and JSCSS work in SSR pages; global CSS supplies base styles and tokens. CSS Modules share class and composes mappings between SSR and browser builds. Verify actual styles after a production build; see [CSS Modules](./styles-and-assets#css-modules).

The full-build development path can send a direct style event for a batch of `.css`, `.pcss`, or `.postcss` files. The on-demand path updates the affected page and its asset list, including its server output when class mappings change. A TypeScript JSCSS change may also trigger a page update or a full reload.

## Render Refresh

When backend route/service code changes data used by `res.render()`, Vext can notify the browser after backend soft reload.

```ts
export default {
  frontend: {
    enabled: true,
    dev: {
      renderRefresh: "prompt",
    },
  },
};
```

| Value      | Behavior                                                                            |
| ---------- | ----------------------------------------------------------------------------------- |
| `"prompt"` | Default overlay shows a refresh prompt; with overlay disabled, browser console does |
| `"auto"`   | Refresh automatically                                                               |
| `"off"`    | Do not publish a render-reload event or notify the browser proactively              |

Use `"prompt"` for admin or form-heavy pages where automatic reload might interrupt work.

## Leak Scan Diagnostics

`frontend.build.diagnostics.leakScan` is enabled by default. It blocks browser bundles from importing server-only modules.

Example mistake:

```tsx
import { db } from "../../services/db";
```

This import snippet illustrates a mistake. A Leak Scan hit fails the build; a full reload does not recover it. Move the service call back into `src/routes/**` and pass data through `res.render()`. See [Diagnostics and Leak Scan](./diagnostics-and-leak-scan) for coverage and limits.

## When a Full Reload Happens

A full browser reload is normal when Vext cannot safely preserve state.

Common triggers:

- a non-CSS rebuild with `hot: true` and `fastRefresh` disabled
- a new entry import or refresh execution fails
- route/service code changes render data and `renderRefresh="auto"`

After `_document.html` or a configuration boundary changes, perform a full refresh deliberately to inspect the new document and runtime. A component update cannot replace the whole HTML document; configuration may also cold-restart the backend. `hot: false` removes browser SSE/Refresh integration and requires manual refresh, rather than causing an automatic full reload every time.

If every component change causes full reload, check `frontend.dev.hot`, `frontend.dev.fastRefresh`, and whether the component imports server-only code. Set `frontend.dev.overlay: false` to keep SSE refresh behavior while suppressing browser overlay prompts.

## Verify One Change

Open a page with default hydration. Confirm Console has no errors and the `/__vext/dev/events` SSE connection works. Change visible component text and observe frontend rebuild and page update. For a CSS-only change, inspect the style update while the backend process stays running. Then change props supplied by a route and, after soft reload, manually refresh when prompted to confirm new data. Fix compilation errors before proceeding; an old page still displaying does not prove the new build succeeded.

A `hydration: "none"` page has no browser runtime to consume refresh notifications and must be refreshed manually. State retention is conditional and cannot replace output verification. Stop the development service afterward.
