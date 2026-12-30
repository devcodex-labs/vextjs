import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer, get } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";

export const pageJson = {
  accept: "application/vnd.vext.page+json;v=1",
  "vext-navigation": "1",
};

const pages = [
  "cookie-http",
  "cookie-browser",
  "cookie-mixed",
  "invalid-json",
  "invalid-html",
  "filtered-json",
];

export const routes = `import { defineRoutes } from "vextjs";
const counts = {};
const calls = (key) => counts[key] ??= { handler:0, caught:0, returned:0, sent:0 };
export default defineRoutes(app => {
  app.hooks.on("response:before", ({headers}) => {
    const key = Object.entries(headers).find(([name]) => name.toLowerCase() === "x-probe-key")?.[1];
    if (typeof key !== "string") return;
    const cookies = Object.entries(headers).find(([name]) => name.toLowerCase() === "set-cookie")?.[1];
    const n = ++calls(key).sent;
    return {headers: {
      "X-Probe-Cookies": encodeURIComponent(JSON.stringify(cookies === undefined ? [] : [].concat(cookies))),
      "X-Probe-Sends": String(n),
      ...(key.startsWith("cookie") ? {"Set-Cookie":"hook=kept; Path=/"} : {}),
    }};
  });
  app.get("/state", (_req,res) => res.rawJson(counts));
  app.get("/echo", (req,res) => res.rawJson({cookie:req.headers.cookie ?? ""}));
  ${pages
    .filter((name) => name.startsWith("cookie"))
    .map(
      (name) => `
    app.get("/${name}", (_req,res) => {
      const state = calls("${name}");
      state.handler++;
      res.setHeader("X-Probe-Key","${name}");
      res.cookie("early","kept",{path:"/"});
      res.render("${name}", {}, {ssr:false,headers:{"Set-Cookie":["preview=on; Path=/","render=kept; Path=/"]}});
      try { res.cookie("bad name","no"); } catch { state.caught++; }
      res.cookie("late","kept",{path:"/"});
      ${
        name === "cookie-mixed"
          ? `
        res.setHeader("Set-Cookie",["replacement=kept; Path=/"]);
        res.cookie("after","kept",{path:"/"});
      `
          : ""
      }
      res.clearCookie("preview",{path:"/"});
      state.returned++;
    });
  `,
    )
    .join("\n")}
  ${["invalid-json", "invalid-html", "filtered-json"]
    .map(
      (name) => `
    app.get("/${name}", (req,res) => {
      const state = calls("${name}");
      state.handler++;
      res.setHeader("X-Probe-Key","${name}");
      const bad = "snowman " + String.fromCharCode(9731);
      const headers = ${name === "filtered-json" ? '{"Content-Type":bad,"Content-Length":bad,Location:bad,"X-Probe-Valid":"kept"}' : 'req.query.good ? {"X-Probe-Valid":"kept"} : {"X-Probe-Invalid":bad}'};
      try {
        res.render("${name}", {seed:"probe-page"}, {ssr:false,headers});
        state.returned++;
      } catch {
        state.caught++;
        res.rawJson({result:"synchronous-render-fallback"},422);
      }
    });
  `,
    )
    .join("\n")}
});`;

export async function startFixture(framework, adapter = "native") {
  assert.ok(["native", "fastify", "hono", "koa", "express"].includes(adapter));
  const directory = await mkdtemp(path.join(tmpdir(), "vext-render-headers-"));
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  let child, done;
  let output = "";
  const stop = async () => {
    if (child?.exitCode === null && child.signalCode === null)
      child.kill("SIGTERM");
    try {
      return await done;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };
  try {
    for (const dir of [
      "node_modules",
      "src/config",
      "src/routes",
      "src/frontend/pages",
    ])
      await mkdir(path.join(directory, dir), { recursive: true });
    for (const name of ["vextjs", "react", "react-dom", "react-refresh"])
      await symlink(
        name === "vextjs"
          ? framework
          : path.join(framework, "node_modules", name),
        path.join(directory, "node_modules", name),
        "junction",
      );
    await writeFile(
      path.join(directory, "package.json"),
      '{"name":"dev-render-headers","type":"module"}',
    );
    await writeFile(
      path.join(directory, "src/config/default.js"),
      `export default { adapter:"${adapter}",port:${port},host:"127.0.0.1",frontend:{enabled:true,render:{streaming:"auto"}}, dev:{errorOverlay:{enabled:false}} };`,
    );
    await writeFile(path.join(directory, "src/routes/index.js"), routes);
    await writeFile(
      path.join(directory, "src/frontend/pages/_document.html"),
      '<!doctype html><html><head>{vext.styles}</head><body><small id="fixture-template">document template</small>{vext.root}{vext.data}{vext.entry}</body></html>',
    );
    for (const name of [...pages, "error/default"])
      if (name.includes("/")) {
        await mkdir(path.join(directory, "src/frontend/pages/error"));
        await writeFile(
          path.join(directory, "src/frontend/pages/error/default.jsx"),
          "export default function Page(){return <p>fixture error page</p>}",
        );
      } else {
        await writeFile(
          path.join(directory, "src/frontend/pages", name + ".jsx"),
          `export default function Page(){return <p data-fixture-page="${name}">fixture ${name}</p>}`,
        );
      }
    child = spawn(
      process.execPath,
      [
        path.join(framework, "dist/cli/index.js"),
        "dev",
        "--port-conflict",
        "error",
      ],
      { cwd: directory, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    done = once(child, "close");
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        output += chunk.toString();
      });
    const deadline = Date.now() + 45_000;
    while (
      !/\[vext dev\] ready(?: on | \()/u.test(output) &&
      child.exitCode === null &&
      Date.now() < deadline
    )
      await delay(50);
    assert.match(output, /\[vext dev\] ready(?: on | \()/u);
  } catch (error) {
    await stop();
    throw new Error(output, { cause: error });
  }
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    stop,
    output: () => output,
    async targets() {
      const manifest = JSON.parse(
        await readFile(
          path.join(directory, ".vext/client/render-manifest.json"),
          "utf8",
        ),
      );
      return (manifest.routeAssets?.routes ?? [])
        .map((route) => route.page)
        .sort();
    },
  };
}

export async function request(base, route, headers = { accept: "text/html" }) {
  const response = await new Promise((resolve, reject) => {
    get(
      base + route,
      { headers, signal: AbortSignal.timeout(12_000) },
      resolve,
    ).on("error", reject);
  });
  const raw = response.rawHeaders;
  const setCookie = raw.filter(
    (_, i) => i % 2 && raw[i - 1].toLowerCase() === "set-cookie",
  );
  const observed = response.headers["x-probe-cookies"];
  return {
    route,
    requestHeaders: headers,
    status: response.statusCode,
    raw,
    setCookie,
    hookInput:
      observed === undefined ? null : JSON.parse(decodeURIComponent(observed)),
    sends: response.headers["x-probe-sends"],
    body: await text(response),
  };
}

export async function* collect(fixture) {
  for (const [route, headers] of [
    ["cookie-http", undefined],
    ["cookie-mixed", undefined],
    ["invalid-json", pageJson],
    ["invalid-html?good=1", undefined],
    ["filtered-json", pageJson],
  ]) {
    for (const phase of ["first", "repeat"]) {
      // Explicit success between requests materializes a target when the invalid request was rejected in place.
      if (phase === "repeat" && route === "invalid-json")
        yield {
          phase: "warm-up",
          ...(await checked(route + "?good=1", headers)),
        };
      yield { phase, ...(await checked(route, headers)) };
    }
  }

  async function checked(route, headers) {
    const targetsBefore = await fixture.targets();
    const observed = await request(fixture.base, "/" + route, headers);
    const targetsAfter = await fixture.targets();
    const state = JSON.parse(
      (await request(fixture.base, "/state", { accept: "application/json" }))
        .body,
    );
    return {
      targetsBefore,
      targetsAfter,
      state: state[route.split("?")[0]],
      ...observed,
    };
  }
}
