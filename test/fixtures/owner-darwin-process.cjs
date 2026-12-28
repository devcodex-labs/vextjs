const fs = require("node:fs");
const { createServer } = require("node:net");
const os = require("node:os");
const { once } = require("node:events");

const [bundle, username, operation, project, key] = process.argv.slice(2);
const user = { ...os.userInfo(), username };
os.userInfo = () => user;
Object.defineProperty(process, "platform", { value: "darwin" });
const owner = require(bundle);
const stop = () => once(process, "message");
process.on("disconnect", () => process.exit(0));

function pauseAt(method, file, before = false) {
  const original = fs[method];
  fs[method] = (first, second) => {
    const hit = method === "linkSync" ? second === file : first === file;
    function pause() {
      process.send("paused");
      process.kill(process.pid, "SIGSTOP");
    }
    if (hit && before) pause();
    const result = original(first, second);
    if (hit && !before) pause();
    return result;
  };
}

async function run() {
  if (operation === "registry") {
    await owner.withOwnerRegistry(async () => {
      const done = stop();
      process.send("ready");
      await done;
    });
  } else if (operation === "project") {
    const lease = await owner.acquireProjectOwner(project, "dev");
    await lease.reserveOutputs(["dist"]);
    const done = stop();
    process.send("ready");
    await done;
    await lease.release();
  } else if (operation === "legacy") {
    const server = createServer();
    server.listen(owner.ownerEndpointPath(key));
    await once(server, "listening");
    const done = stop();
    process.send("ready");
    await done;
    server.close();
  } else {
    if (operation === "interrupt")
      pauseAt("unlinkSync", owner.ownerEndpointPath(key));
    if (operation === "before-link")
      pauseAt("linkSync", owner.ownerEndpointPath(key), true);
    const lease = await owner.listenOwnerEndpoint(key, () => "active");
    const done = stop();
    process.send("ready");
    await done;
    await lease.close();
  }
}

run()
  .catch((error) =>
    process.send({
      code: error.code,
      message: String(error),
    }),
  )
  .finally(() => process.disconnect());
