import { it, vi, expect } from "vitest";
import { rotationVerifier } from "./rotation";
import { sourceModuleRequest } from "./transport";
import type { IdentitySession } from "../auth-client";
vi.mock("./transport", () => ({ sourceModuleRequest: vi.fn() }));
for (const git of [true, false])
  it("verifies only saved credentials " + (git ? "Git" : "model"), async () => {
    const owner_service = git ? "praxis-control" : "praxis-llm-gateway";
    const routes = new Map([
      [git ? "/code/repositories" : "/models/connections", { module: { owner_service } }],
    ]) as unknown as Parameters<typeof rotationVerifier>[1];
    const send = vi.mocked(sourceModuleRequest).mockReset();
    const ctrl = new AbortController();
    const verify = rotationVerifier(
      {} as IdentitySession,
      routes,
      new Set([git ? "code.repository_connections.manage" : "model.connection.manage"]),
      ctrl.signal,
    );
    const run = () => verify(git ? "git" : "model", "conn", "secret", "grant", ctrl.signal);
    send.mockResolvedValueOnce(
      Response.json(
        git
          ? { active: false }
          : {
              items: [
                {
                  connection_key: "conn",
                  credential_secret_id: "other",
                  credential_grant_id: "grant",
                  status: "active",
                  connection_revision: "v1",
                },
              ],
            },
      ),
    );
    await expect(run()).rejects.toThrow("changed");
    expect(send).toHaveBeenCalledTimes(1);
    send.mockResolvedValueOnce(
      Response.json(
        git
          ? { active: true, revision: "rev" }
          : {
              items: [
                {
                  connection_key: "conn",
                  credential_secret_id: "secret",
                  credential_grant_id: "grant",
                  status: "active",
                  connection_revision: "v1",
                },
              ],
            },
      ),
    );
    send.mockResolvedValueOnce(Response.json(git ? { items: [], more: false } : { models: ["example"] }));
    await run();
    expect(JSON.parse(String(send.mock.calls[2][2].init?.body))).toEqual(
      git
        ? { connection_id: "conn", expected_secret: "secret", expected_grant: "grant", revision: "rev", page: 1 }
        : { connection_key: "conn", connection_revision: "v1" },
    );
  });
