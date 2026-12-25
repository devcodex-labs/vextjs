import { describe, expect, it } from "vitest";

import { checkVirtualTypeProbe } from "../helpers/source-type-check.mjs";

function compileTypeProbe(signal: AbortSignal, source: string) {
  return checkVirtualTypeProbe(
    process.cwd(),
    "test/unit/adapter-type-probe.ts",
    source,
    signal,
  );
}

// Source compilation has a separate budget from runtime behavior tests.
const compileBudget = { timeout: 60_000 };

describe("VextAdapter public type", compileBudget, () => {
  it("accepts the documented custom adapter shape and rejects the stale shape", async ({
    signal,
  }) => {
    const diagnostics = await compileTypeProbe(
      signal,
      `
import type { VextAdapter, VextApp } from "../../src/index.js";

function documentedCustomAdapter(): (app: VextApp) => VextAdapter {
  return (app) => ({
    name: "my-custom",
    registerMiddleware(middleware) {
      void app;
      void middleware;
    },
    registerRoute(method, path, chain, options) {
      void method;
      void path;
      void chain;
      void options;
    },
    registerErrorHandler(handler) {
      void handler;
    },
    registerNotFound(handler) {
      void handler;
    },
    async listen(port, host = "0.0.0.0", options) {
      void options;
      return {
        close: async () => undefined,
        port,
        host,
      };
    },
    buildHandler() {
      return (req, res) => {
        void req;
        res.statusCode = 501;
        res.end();
      };
    },
  });
}

const currentAdapter = documentedCustomAdapter()({} as VextApp);
const currentObjectAdapter: VextAdapter = currentAdapter;

const staleAdapter = {
  name: "stale-custom",
  // @ts-expect-error stale adapters use removed members.
  createServer() {},
  registerMiddleware() {},
  registerRoute() {},
  registerErrorHandler() {},
  registerNotFoundHandler() {},
  registerOpenAPIRoutes() {},
  async listen(port: number, host = "0.0.0.0") {
    return {
      close: async () => undefined,
      port,
      host,
    };
  },
} satisfies VextAdapter;

void currentObjectAdapter;
void staleAdapter;
`,
    );

    expect(diagnostics).toEqual([]);
  });
});

describe("VextRequest and VextResponse public types", compileBudget, () => {
  it("accepts documented request/response fields and rejects Web ReadableStream responses", async ({
    signal,
  }) => {
    const diagnostics = await compileTypeProbe(
      signal,
      `
import { Readable } from "node:stream";
import type {
  VextPublicResponse,
  VextRequest,
  VextResponse,
  VextRenderErrorOptions,
  VextRenderOptions,
} from "../../src/index.js";

async function documentedHandler(req: VextRequest, res: VextResponse) {
  const renderOptions: VextRenderOptions = {
    status: 200,
    headers: { "x-page": "dashboard" },
    head: { title: "Dashboard" },
  };
  const renderErrorOptions: VextRenderErrorOptions = {
    message: "Not Found",
  };
  const page = req.valid<{ page: number }>("query").page;
  const sessionId = req.session?.id;
  const authRoles = req.auth.roles;
  const csrf = req.csrfToken();
  const cookieValue = req.cookie("sid") ?? req.cookies.sid;
  const files = req.files ?? [];
  const rawText = await req._getRawBody();
  const rawBuffer = await req._getRawBodyBuffer();

  req.onClose(() => {
    void req.requestId;
  });

  res
    .status(201)
    .setHeader("x-route", req.route)
    .cookie("theme", "dark", { httpOnly: true, sameSite: "lax" })
    .clearCookie("legacy", { path: "/" });

  res.json({
    page,
    sessionId,
    authRoles,
    csrf,
    cookieValue,
    fileCount: files.length,
    rawText,
    rawLength: rawBuffer.length,
  });

  res.render("dashboard", { requestId: req.requestId }, renderOptions);
  res.renderError(404, renderErrorOptions);
  res.stream(Readable.from(["ok"]), "text/plain");
  res.download(Readable.from(["ok"]), "report.txt", "text/plain");

  const publicRes: VextPublicResponse = res;
  publicRes.text("ok");
  // @ts-expect-error rawJson is intentionally omitted from the public response type.
  publicRes.rawJson({ ok: false }, 500);
}

const webStream = new ReadableStream();
declare const response: VextResponse;
// @ts-expect-error VextResponse.stream expects a NodeJS.ReadableStream, not a Web ReadableStream.
response.stream(webStream, "text/plain");
// @ts-expect-error VextResponse.download expects a NodeJS.ReadableStream, not a Web ReadableStream.
response.download(webStream, "report.txt", "text/plain");

void documentedHandler;
`,
    );

    expect(diagnostics).toEqual([]);
  });
});
