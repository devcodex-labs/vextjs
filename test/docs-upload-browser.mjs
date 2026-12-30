import assert from "node:assert/strict";

// Use the real generator hook so the document served to Chromium includes
// both text fields and binary parts without changing the server parser contract.
export async function writeUploadFixture(write) {
  await write(
    "src/plugins/upload-spec.mjs",
    `
    import { definePlugin } from "vextjs";
    export default definePlugin({ name: "upload-spec", setup(app) {
      app.hooks.on("openapi:afterGenerate", ({document}) => {
        const file = {type:"string", format:"binary"};
        for (const name of ["upload", "many"]) {
          const operation = document.paths["/internal/" + name]?.post;
          if (!operation) continue;
          operation.requestBody = {required:true,content:{
            "multipart/form-data":{schema:{type:"object",required:["scene","file"],
              properties:{scene:{type:"string"}, file:name==="many"?{type:"array",items:file}:file}}},
            "application/json":{schema:{type:"object"}}
          }};
        }
        for (const [name,type] of Object.entries({json:"application/json",text:"text/plain",form:"application/x-www-form-urlencoded"})) {
          const operation = document.paths["/internal/" + name]?.post;
          if (operation) operation.requestBody = {content:{[type]:{schema:{type:"string"}}}};
        }
        return {document};
      });
    }});
  `,
  );
  await write(
    "src/routes/internal.mjs",
    `
    import assert from "node:assert/strict";
    import { defineRoutes } from "vextjs";
    export default defineRoutes(app => {
      let uploads = 0;
      app.get("/count", {}, async (_,res) => res.json({uploads}));
      const receive = async (req,res) => {
          uploads++;
          const type = req.headers["content-type"];
          assert.ok(type.startsWith("multipart/form-data; boundary="));
          assert.equal(req.headers["x-probe"], "keep");
          const data = await new Request("http://localhost", {method:"POST",headers:{"content-type":type},body:await req._getRawBodyBuffer()}).formData();
          assert.equal(data.get("scene"), "avatar");
          assert.equal(req.files.length, req.path.endsWith("/many")?2:1);
          for (const [i,f] of req.files.entries()) {
            assert.equal(f.fieldname,"file");
            assert.equal(f.filename,"probe"+i+".bin");
            assert.equal(f.mimetype,"application/octet-stream");
            assert.deepEqual(f.buffer,Buffer.concat([Buffer.from("upload-private"),Buffer.from([0,255,i])]));
          }
          res.json({uploads,echo:"upload-private"});
      };
      app.post("/upload", {multipart:{enabled:true,files:{file:{required:true}}}}, receive);
      app.post("/many", {multipart:{enabled:true,files:{file:{required:true}}}}, receive);
      app.post("/json", {}, async (req,res) => {assert.equal(req.body.scene,"avatar");res.json({ok:true})});
      app.post("/text", {}, async (req,res) => {assert.equal(await req._getRawBody(),"sample text");res.json({ok:true})});
      app.post("/form", {}, async (req,res) => {assert.equal(req.body.scene,"a+b");res.json({ok:true})});
    });
  `,
  );
}

export async function probeDocsUpload(browser, base) {
  const page = await browser.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  let sent = 0;
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => {
    if (/\/internal\/(upload|many)$/.test(r.url())) sent++;
  });
  const count = async () =>
    (await (await page.request.get(base + "/internal/count")).json()).data
      .uploads;
  await page.addInitScript(() => {
    window.VextDocsHooks = {
      beforeRequest({ request }) {
        if (!(request.body instanceof FormData)) return;
        request.body.delete("file");
        if (request.target.endsWith("/many")) throw new Error("probe fallback");
        return { headers: { "Content-Type": "multipart/form-data" } };
      },
    };
  });
  await page.goto(base + "/docs");
  await page.getByRole("button", { name: /^\d+ HTTP API$/ }).click();
  async function open(name) {
    const panel = page
      .locator("article")
      .filter({ has: page.getByText("/internal/" + name, { exact: true }) })
      .locator(".vext-docs-tryout");
    await panel.getByText("Try it out", { exact: true }).click();
    return panel;
  }
  const tab = (panel, name) =>
    panel.getByRole("tab", { name, exact: true }).click();
  const click = (panel) =>
    panel.getByRole("button", { name: "Send", exact: true }).click();
  const success = async (panel, name) => {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === base + "/internal/" + name),
      click(panel),
    ]);
    assert.equal(response.status(), 200, await response.text());
    await panel
      .locator(".vext-docs-tryout-result")
      .filter({ hasText: "200 OK" })
      .waitFor();
  };
  for (const [i, name] of ["upload", "many"].entries()) {
    const panel = await open(name);
    await tab(panel, "Headers");
    await panel.getByText("Raw headers JSON fallback").click();
    await panel
      .locator("textarea:visible")
      .fill('{"X-Probe":"keep","Content-Type":"multipart/form-data"}');
    await tab(panel, "Body");
    const scene = panel.locator('input[name="scene"]');
    const file = panel.locator('input[type="file"]');
    assert.equal(await file.evaluate((el) => el.multiple), i === 1);
    await scene.fill("avatar");
    await click(panel);
    await panel
      .locator(".vext-docs-tryout-result")
      .filter({ hasText: "Required field: file" })
      .waitFor();
    await tab(panel, "Body");
    const chooser = page.waitForEvent("filechooser");
    await file.click();
    await (
      await chooser
    ).setFiles(
      Array.from({ length: i + 1 }, (_, j) => ({
        name: "probe" + j + ".bin",
        mimeType: "application/octet-stream",
        buffer: Buffer.concat([
          Buffer.from("upload-private"),
          Buffer.from([0, 255, j]),
        ]),
      })),
    );
    await scene.fill("");
    await click(panel);
    await panel
      .locator(".vext-docs-tryout-result")
      .filter({ hasText: "Required field: scene" })
      .waitFor();
    assert.equal(sent, i);
    assert.equal(await count(), i);
    await tab(panel, "Body");
    await scene.fill("avatar");
    await tab(panel, "Samples");
    assert.match(await panel.innerText(), /-F /);
    await success(panel, name);
    assert.equal(sent, i + 1);
    assert.equal(await count(), i + 1);
    const history = await page.evaluate(() =>
      localStorage.getItem("vext-docs-request-history"),
    );
    assert.ok(history && history.includes("avatar"));
    assert.doesNotMatch(history, /upload-private|probe[01]\.bin/);
    await tab(panel, "Body");
    await panel.getByLabel("Content type").selectOption("application/json");
    await tab(panel, "History");
    await panel.locator(".vext-docs-history-list button").first().click();
    await tab(panel, "Body");
    assert.equal(await file.evaluate((el) => el.files.length), 0);
    assert.equal(await scene.inputValue(), "avatar");
  }
  for (const [name, body] of Object.entries({
    count: null,
    json: '{"scene":"avatar"}',
    text: "sample text",
    form: "scene=a%2Bb",
  })) {
    const panel = await open(name);
    if (body !== null) {
      await tab(panel, "Body");
      await panel.getByLabel("Request body").fill(body);
    }
    await success(panel, name);
  }
  assert.deepEqual(errors, []);
  await page.close();
  return {
    case: "Docs uploads, required fields, history, GET, JSON, text and form",
    status: "PASS",
  };
}
