import { describe, it, expect, vi } from "vitest";
import { AccessEngine } from "./engine.js";
import { allow } from "./policy-builder.js";
import { authorize } from "./authorize.js";
import type { AuthorizeOptions, Denial } from "./authorize.js";
import type { SchemaDefinition, Subject } from "./types.js";

interface TestSchema extends SchemaDefinition {
  roles: "admin" | "member";
  resources: "invoice";
  actions: "invoice:approve" | "invoice:delete" | "invoice:read";
}

type Req = { user?: Subject<TestSchema>; params?: { id: string } };

const admin: Subject<TestSchema> = { id: "a", roles: [{ role: "admin" }] };
const member: Subject<TestSchema> = { id: "m", roles: [{ role: "member" }] };
const meta = { action: "invoice:approve", resource: "invoice" } as const;

class Refused extends Error {
  constructor(readonly denial: Denial<TestSchema>) {
    super(denial.reason);
  }
}

function setup(overrides: Partial<AuthorizeOptions<TestSchema, Req>> = {}) {
  const engine = new AccessEngine<TestSchema>({ schema: {} as TestSchema });
  engine.addRule(
    allow<TestSchema>().id("admin-all").roles("admin").anyAction().anyResource().build(),
  );
  engine.addRule(
    allow<TestSchema>()
      .id("member-own")
      .roles("member")
      .actions("invoice:read")
      .on("invoice")
      .when((ctx) => ctx.resourceContext["ownerId"] === ctx.subject.id)
      .build(),
  );
  const options: AuthorizeOptions<TestSchema, Req> = {
    engine,
    getSubject: (req) => req.user,
    onDeny: (denial) => {
      throw new Refused(denial);
    },
    ...overrides,
  };
  return { engine, options };
}

async function refusal(promise: Promise<unknown>): Promise<Denial<TestSchema>> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof Refused) return err.denial;
    throw err;
  }
  throw new Error("expected a refusal");
}

describe("authorize", () => {
  it("resolves true for an allowed request", async () => {
    const { options } = setup();
    await expect(authorize({ user: admin }, meta, options)).resolves.toBe(true);
  });

  it("accepts sync and async loaders", async () => {
    const sync = setup({ getResourceContext: () => ({}) });
    const async_ = setup({
      getSubject: async (req) => req.user,
      getResourceContext: async () => ({}),
    });
    await expect(authorize({ user: admin }, meta, sync.options)).resolves.toBe(true);
    await expect(authorize({ user: admin }, meta, async_.options)).resolves.toBe(true);
  });

  it("evaluates async conditions", async () => {
    const { engine, options } = setup();
    engine.addRule(
      allow<TestSchema>()
        .id("member-async")
        .roles("member")
        .actions("invoice:delete")
        .on("invoice")
        .when(async () => true)
        .build(),
    );
    await expect(
      authorize({ user: member }, { action: "invoice:delete", resource: "invoice" }, options),
    ).resolves.toBe(true);
  });

  describe("refusals", () => {
    it("reports unauthenticated when there is no subject", async () => {
      const { options } = setup();
      expect(await refusal(authorize({}, meta, options))).toEqual({
        reason: "unauthenticated",
      });
    });

    it("reports denied with the engine decision", async () => {
      const { options } = setup();
      const denial = await refusal(authorize({ user: member }, meta, options));
      expect(denial.reason).toBe("denied");
      if (denial.reason !== "denied") throw new Error("expected denied");
      expect(denial.decision.allowed).toBe(false);
    });

    it("reports error with the original cause when the subject loader throws", async () => {
      const boom = new Error("subject lookup failed");
      const { options } = setup({
        getSubject: () => {
          throw boom;
        },
      });
      const denial = await refusal(authorize({}, meta, options));
      expect(denial.reason).toBe("error");
      if (denial.reason !== "error") throw new Error("expected error");
      expect(denial.cause).toBe(boom);
    });

    it("reports error with the original cause when the resource loader rejects", async () => {
      const notFound = new Error("not found");
      const { options } = setup({ getResourceContext: () => Promise.reject(notFound) });
      const denial = await refusal(authorize({ user: admin }, meta, options));
      expect(denial).toMatchObject({ reason: "error", cause: notFound });
    });

    it("treats an engine failure as a denial, not only a loader failure", async () => {
      const { engine, options } = setup();
      vi.spyOn(engine, "evaluateAsync").mockRejectedValue(new Error("engine"));
      const denial = await refusal(authorize({ user: admin }, meta, options));
      expect(denial.reason).toBe("error");
    });

    it("never allows when a loader fails, whatever the rules say", async () => {
      const { options } = setup({
        getResourceContext: () => {
          throw new Error("db down");
        },
      });
      // admin-all would allow this request if the loader had succeeded
      await expect(authorize({ user: admin }, meta, options)).rejects.toBeInstanceOf(Refused);
    });

    it("lets a loader's own exception be chosen by onDeny", async () => {
      class NotFound extends Error {}
      const { options } = setup({
        getResourceContext: () => {
          throw new NotFound("invoice not found");
        },
        onDeny: (denial) => {
          if (denial.reason === "error" && denial.cause instanceof NotFound) throw denial.cause;
          throw new Refused(denial);
        },
      });
      await expect(authorize({ user: admin }, meta, options)).rejects.toBeInstanceOf(NotFound);
    });

    it("refuses to resolve when onDeny returns instead of throwing", async () => {
      const { options } = setup({ onDeny: (() => undefined) as never });
      await expect(authorize({}, meta, options)).rejects.toThrow(/onDeny must throw/);
      await expect(authorize({ user: member }, meta, options)).rejects.toThrow(
        /onDeny must throw/,
      );
    });

    it("does not swallow or re-wrap what onDeny throws", async () => {
      const mine = new Error("mine");
      const { options } = setup({
        onDeny: () => {
          throw mine;
        },
      });
      await expect(authorize({}, meta, options)).rejects.toBe(mine);
      await expect(authorize({ user: member }, meta, options)).rejects.toBe(mine);
    });
  });

  describe("resource context", () => {
    it("passes the request and meta to the loader and feeds conditions", async () => {
      const loader = vi.fn(async (req: Req) => ({ ownerId: req.params?.id }));
      const { options } = setup({ getResourceContext: loader });
      const readMeta = { action: "invoice:read", resource: "invoice" } as const;

      await expect(
        authorize({ user: member, params: { id: "m" } }, readMeta, options),
      ).resolves.toBe(true);
      expect(loader).toHaveBeenCalledWith({ user: member, params: { id: "m" } }, readMeta);

      const denial = await refusal(
        authorize({ user: member, params: { id: "someone-else" } }, readMeta, options),
      );
      expect(denial.reason).toBe("denied");
    });

    it("treats an empty context as a valid input: an unconditional rule allows it", async () => {
      const { options } = setup({ getResourceContext: () => ({}) });
      await expect(authorize({ user: admin }, meta, options)).resolves.toBe(true);
    });

    it("passes the tenant id to the engine", async () => {
      const { engine, options } = setup({ getTenantId: () => "acme" });
      const spy = vi.spyOn(engine, "evaluateAsync");
      await authorize({ user: admin }, meta, options);
      expect(spy).toHaveBeenCalledWith(admin, "invoice:approve", "invoice", {}, "acme");
    });
  });

  describe("onAllow", () => {
    it("is called with the decision and awaited", async () => {
      const seen: string[] = [];
      const { options } = setup({
        onAllow: async (decision) => {
          await Promise.resolve();
          seen.push(decision.action);
        },
      });
      await authorize({ user: admin }, meta, options);
      expect(seen).toEqual(["invoice:approve"]);
    });

    it("never changes the outcome when it throws or rejects", async () => {
      const sync = setup({
        onAllow: () => {
          throw new Error("audit down");
        },
      });
      const async_ = setup({ onAllow: () => Promise.reject(new Error("audit down")) });
      await expect(authorize({ user: admin }, meta, sync.options)).resolves.toBe(true);
      await expect(authorize({ user: admin }, meta, async_.options)).resolves.toBe(true);
    });

    it("reports an onAllow failure to onAllowError without changing the outcome", async () => {
      const failure = new Error("audit down");
      const onAllowError = vi.fn();
      const { options } = setup({
        onAllow: () => Promise.reject(failure),
        onAllowError,
      });
      await expect(authorize({ user: admin }, meta, options)).resolves.toBe(true);
      expect(onAllowError).toHaveBeenCalledTimes(1);
      expect(onAllowError.mock.calls[0]![0]).toBe(failure);
      expect(onAllowError.mock.calls[0]![1].allowed).toBe(true);
    });

    it("ignores a throwing onAllowError", async () => {
      const { options } = setup({
        onAllow: () => {
          throw new Error("audit down");
        },
        onAllowError: () => {
          throw new Error("logger down");
        },
      });
      await expect(authorize({ user: admin }, meta, options)).resolves.toBe(true);
    });

    it("is not called for a refusal", async () => {
      const onAllow = vi.fn();
      const { options } = setup({ onAllow });
      await refusal(authorize({ user: member }, meta, options));
      await refusal(authorize({}, meta, options));
      expect(onAllow).not.toHaveBeenCalled();
    });
  });
});
