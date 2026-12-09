import { describe, it, expect } from "vitest";
import { AccessEngine } from "./engine.js";
import { allow } from "./policy-builder.js";
import {
  createAuthorizeDecorator,
  createAuthGuard,
  getAuthorizeMetadata,
} from "./middleware/nestjs.js";
import type { SchemaDefinition, Subject } from "./types.js";

interface TestSchema extends SchemaDefinition {
  roles: "admin" | "member" | "viewer";
  resources: "invoice" | "project";
  actions: "invoice:create" | "invoice:read" | "invoice:approve" | "project:read";
}

const schema: TestSchema = {} as TestSchema;

describe("NestJS integration", () => {
  describe("createAuthorizeDecorator", () => {
    const Authorize = createAuthorizeDecorator<TestSchema>();

    it("stores metadata on the decorated method", () => {
      class TestController {
        @Authorize("invoice:approve", "invoice")
        approve() {
          return "approved";
        }
      }

      const controller = new TestController();
      const meta = getAuthorizeMetadata(controller.approve);
      expect(meta).toEqual({
        action: "invoice:approve",
        resource: "invoice",
      });
    });

    it("stores metadata on a decorated class", () => {
      @Authorize("invoice:read", "invoice")
      class TestController {
        list() {
          return "list";
        }
      }

      expect(getAuthorizeMetadata(TestController)).toEqual({
        action: "invoice:read",
        resource: "invoice",
      });
    });

    it("a method-level decorator wins over the class-level one", () => {
      @Authorize("invoice:read", "invoice")
      class TestController {
        list() {
          return "list";
        }

        @Authorize("invoice:approve", "invoice")
        approve() {
          return "approved";
        }
      }

      const controller = new TestController();
      expect(getAuthorizeMetadata(controller.approve, TestController)?.action).toBe(
        "invoice:approve",
      );
      expect(getAuthorizeMetadata(controller.list, TestController)?.action).toBe(
        "invoice:read",
      );
    });

    it("a subclass inherits the class-level decorator of its base", () => {
      @Authorize("invoice:read", "invoice")
      class Base {
        list() {
          return "list";
        }
      }
      class Child extends Base {}
      class GrandChild extends Child {}

      expect(getAuthorizeMetadata(Child)?.action).toBe("invoice:read");
      expect(getAuthorizeMetadata(GrandChild)?.action).toBe("invoice:read");
      expect(getAuthorizeMetadata(new GrandChild().list, GrandChild)?.action).toBe(
        "invoice:read",
      );
    });

    it("a subclass's own decorator wins over its base's", () => {
      @Authorize("invoice:read", "invoice")
      class Base {}
      @Authorize("invoice:approve", "invoice")
      class Child extends Base {}

      expect(getAuthorizeMetadata(Child)?.action).toBe("invoice:approve");
      expect(getAuthorizeMetadata(Base)?.action).toBe("invoice:read");
    });

    it("an undecorated class and a plain function have no metadata", () => {
      class Plain {}
      expect(getAuthorizeMetadata(Plain, () => 1)).toBeUndefined();
    });

    it("leaves an accessor alone: there is no function to key metadata on", () => {
      class TestController {
        @Authorize("invoice:read", "invoice")
        get value() {
          return 1;
        }
      }

      expect(new TestController().value).toBe(1);
    });

    it("returns undefined for undecorated methods", () => {
      class TestController {
        list() {
          return "list";
        }
      }

      const controller = new TestController();
      expect(getAuthorizeMetadata(controller.list)).toBeUndefined();
    });
  });

  describe("createAuthGuard", () => {
    it("allows when subject has matching role", () => {
      const engine = new AccessEngine<TestSchema>({ schema });
      engine.addRule(
        allow<TestSchema>()
          .id("admin-all")
          .roles("admin")
          .anyAction()
          .anyResource()
          .build(),
      );

      const Authorize = createAuthorizeDecorator<TestSchema>();

      class TestController {
        @Authorize("invoice:approve", "invoice")
        approve() {
          return "approved";
        }
      }

      const controller = new TestController();

      const AuthGuard = createAuthGuard<TestSchema>({
        engine,
        getSubject: (req) => req["user"] as Subject<TestSchema>,
      });

      const guard = new AuthGuard();

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            user: { id: "u1", roles: [{ role: "admin" }] },
          }),
          getResponse: () => ({}),
        }),
        getHandler: () => controller.approve,
        getClass: () => TestController,
      };

      expect(guard.canActivate(mockContext as never)).toBe(true);
    });

    it("denies when subject lacks the role", () => {
      const engine = new AccessEngine<TestSchema>({ schema });
      engine.addRule(
        allow<TestSchema>()
          .id("admin-all")
          .roles("admin")
          .anyAction()
          .anyResource()
          .build(),
      );

      const Authorize = createAuthorizeDecorator<TestSchema>();

      class TestController {
        @Authorize("invoice:approve", "invoice")
        approve() {
          return "approved";
        }
      }

      const controller = new TestController();

      const AuthGuard = createAuthGuard<TestSchema>({
        engine,
        getSubject: (req) => req["user"] as Subject<TestSchema>,
      });

      const guard = new AuthGuard();

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({
            user: { id: "u2", roles: [{ role: "viewer" }] },
          }),
          getResponse: () => ({}),
        }),
        getHandler: () => controller.approve,
        getClass: () => TestController,
      };

      expect(guard.canActivate(mockContext as never)).toBe(false);
    });

    it("allows when no metadata is set (unprotected endpoint)", () => {
      const engine = new AccessEngine<TestSchema>({ schema });

      const AuthGuard = createAuthGuard<TestSchema>({
        engine,
        getSubject: (req) => req["user"] as Subject<TestSchema>,
      });

      const guard = new AuthGuard();

      class UnprotectedController {
        health() {
          return "ok";
        }
      }

      const controller = new UnprotectedController();

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({}),
          getResponse: () => ({}),
        }),
        getHandler: () => controller.health,
        getClass: () => UnprotectedController,
      };

      expect(guard.canActivate(mockContext as never)).toBe(true);
    });

    it("denies when subject is missing from request", () => {
      const engine = new AccessEngine<TestSchema>({ schema });
      engine.addRule(
        allow<TestSchema>().id("r1").roles("admin").anyAction().anyResource().build(),
      );

      const Authorize = createAuthorizeDecorator<TestSchema>();

      class TestController {
        @Authorize("invoice:read", "invoice")
        read() {
          return "data";
        }
      }

      const controller = new TestController();

      const AuthGuard = createAuthGuard<TestSchema>({
        engine,
        getSubject: () => undefined,
      });

      const guard = new AuthGuard();

      const mockContext = {
        switchToHttp: () => ({
          getRequest: () => ({}),
          getResponse: () => ({}),
        }),
        getHandler: () => controller.read,
        getClass: () => TestController,
      };

      expect(guard.canActivate(mockContext as never)).toBe(false);
    });
  });
});
