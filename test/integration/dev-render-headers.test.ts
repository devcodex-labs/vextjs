import { describe, expect, it } from "vitest";
import {
  collect,
  request,
  startFixture,
} from "../helpers/dev-render-headers.mjs";

const expiry =
  "preview=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT";

describe("built dev render response headers", () => {
  it.each(["native", "fastify", "hono", "koa", "express"])(
    "preserves buffered header order and synchronous page envelope errors with %s",
    async (adapter) => {
      const fixture = await startFixture(process.cwd(), adapter);
      try {
        const rows = new Map();
        for await (const row of collect(fixture))
          rows.set(row.route + ":" + row.phase, row);
        const cookieHeader = [
          "early=kept; Path=/",
          "preview=on; Path=/",
          "render=kept; Path=/",
        ];
        for (const [index, phase] of ["first", "repeat"].entries()) {
          for (const route of ["cookie-http", "cookie-mixed"]) {
            const row = rows.get("/" + route + ":" + phase);
            expect(row.status).toBe(200);
            expect(row.targetsBefore.includes(route)).toBe(index > 0);
            expect(row.targetsAfter).toContain(route);
            expect(row.hookInput).toEqual(cookieHeader);
            expect(row.setCookie).toEqual(
              route === "cookie-http"
                ? [
                    ...cookieHeader,
                    "hook=kept; Path=/",
                    "late=kept; Path=/",
                    expiry,
                  ]
                : ["replacement=kept; Path=/", "after=kept; Path=/", expiry],
            );
            expect(row.state).toEqual({
              handler: index + 1,
              sent: index + 1,
              caught: index + 1,
              returned: index + 1,
            });
          }
          const invalid = rows.get("/invalid-json:" + phase);
          expect(invalid.status).toBe(422);
          expect(JSON.parse(invalid.body)).toEqual({
            result: "synchronous-render-fallback",
          });
          expect(invalid.targetsBefore.includes("invalid-json")).toBe(
            index > 0,
          );
          expect(invalid.targetsAfter).toEqual(invalid.targetsBefore);
          expect(invalid.state).toEqual({
            handler: index === 0 ? 1 : 3,
            sent: index === 0 ? 1 : 3,
            caught: index + 1,
            returned: index,
          });
          for (const route of ["/filtered-json", "/invalid-html?good=1"]) {
            const row = rows.get(route + ":" + phase);
            expect(row.status).toBe(200);
            expect(row.raw).toContain("kept");
            expect(row.state.sent).toBe(index + 1);
          }
          const filtered = rows.get("/filtered-json:" + phase);
          expect(filtered.targetsBefore.includes("filtered-json")).toBe(
            index > 0,
          );
          expect(filtered.state.caught).toBe(0);
          expect(
            filtered.raw.map((name: string) => name.toLowerCase()),
          ).not.toContain("location");
          expect(JSON.parse(filtered.body).result.kind).toBe("page");
        }
        const warmed = rows.get("/invalid-json?good=1:warm-up");
        expect(warmed.status).toBe(200);
        expect(warmed.targetsBefore).not.toContain("invalid-json");
        expect(warmed.targetsAfter).toContain("invalid-json");
        const state = await request(fixture.base, "/state", {
          accept: "application/json",
        });
        expect(JSON.parse(state.body)["invalid-json"].sent).toBe(3);
      } finally {
        const [code, signal] = await fixture.stop();
        if (process.platform === "win32")
          expect(code === 0 || signal === "SIGTERM").toBe(true);
        else expect([code, signal], fixture.output()).toEqual([0, null]);
      }
    },
    90_000,
  );
});
