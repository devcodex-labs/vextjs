import { once } from "node:events";
import { createServer } from "node:net";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import * as configs from "../../src/lib/config-loader.js";
import { DevCompiler } from "../../src/lib/dev/compiler.js";
import { devBootstrap } from "../../src/lib/dev/dev-bootstrap.js";
import * as frontend from "../../src/lib/dev/frontend-client-build.js";
import * as manifests from "../../src/lib/dev/route-manifest.js";
import * as middlewares from "../../src/lib/middleware-loader.js";
import * as plugins from "../../src/lib/plugin-loader.js";
import * as routes from "../../src/lib/router-loader.js";

it.each(["config", "plugins", "routes", "frontend"])(
  "respects startup cancellation before new work after %s",
  async (stage) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "vext-start-cancel-"));
    const controller = new AbortController();
    const reason = new Error("controlled startup cancellation");
    const stop = () => controller.abort(reason);
    try {
      const write = async (key: string, text: string) => {
        const file = path.join(root, key);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, text);
      };
      const socket = createServer().listen(0, "127.0.0.1");
      await once(socket, "listening");
      const address = socket.address();
      await new Promise<void>((resolve) => socket.close(() => resolve()));
      if (!address || typeof address === "string")
        throw new Error("Missing port");
      await write("package.json", '{"type":"module"}');
      await write(
        "src/config/default.js",
        `export default { host: '127.0.0.1', port: ${address.port}, adapter: 'native' };`,
      );
      await write(
        "src/plugins/probe.js",
        "export default {name:'probe', setup(){}};",
      );
      const build = vi.spyOn(DevCompiler.prototype, "start");
      const load = vi.spyOn(middlewares, "loadMiddlewares");
      const publish = vi.spyOn(manifests, "writeDevRouteManifest");
      if (stage === "frontend") {
        vi.spyOn(frontend, "buildDevFrontendClient").mockImplementationOnce(
          async (_root, _config, _active, _guard, signal) => {
            expect(signal).toBe(controller.signal);
            stop();
            signal!.throwIfAborted();
            throw new Error("startup build missed shutdown");
          },
        );
      } else if (stage === "config") {
        const original = configs.loadRawConfig;
        vi.spyOn(configs, "loadRawConfig").mockImplementationOnce(
          async (...args) => {
            const config = await original(...args);
            stop();
            return config;
          },
        );
      } else {
        vi.spyOn(plugins, "loadApplicationPlugins").mockImplementationOnce(
          async () => {
            if (stage === "plugins") stop();
          },
        );
        vi.spyOn(routes, "loadRoutes").mockImplementationOnce(async () => {
          if (stage === "routes") stop();
        });
      }
      await expect(
        devBootstrap({
          projectRoot: root,
          skipIpc: true,
          shutdownSignal: controller.signal,
        }),
      ).rejects.toBe(reason);
      expect(build).toHaveBeenCalledTimes(stage === "config" ? 0 : 1);
      if (stage === "frontend") {
        expect(publish).toHaveBeenCalledOnce();
        return;
      }
      expect(load).toHaveBeenCalledTimes(stage === "routes" ? 1 : 0);
      expect(publish).not.toHaveBeenCalled();
      expect(existsSync(path.join(root, ".vext/manifest/routes.json"))).toBe(
        false,
      );
    } finally {
      vi.restoreAllMocks();
      await rm(root, { recursive: true, force: true });
    }
  },
);
