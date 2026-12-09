import type { AccessEngine } from "../engine.js";
import type { AuthorizeMeta } from "../authorize.js";
import type { SchemaDefinition, InferAction, InferResource, Subject, ResourceContext } from "../types.js";

/**
 * NestJS-compatible guard and decorator factory.
 *
 * Since we don't want a hard dependency on @nestjs/common or reflect-metadata,
 * this module uses a WeakMap to store metadata and provides factory functions
 * that produce NestJS-shaped guards and decorators.
 */

// ---------------------------------------------------------------------------
// Minimal NestJS interfaces (avoids @nestjs/common dependency)
// ---------------------------------------------------------------------------

interface ExecutionContext {
  switchToHttp(): {
    getRequest(): Record<string, unknown>;
    getResponse(): Record<string, unknown>;
  };
  getHandler(): (...args: unknown[]) => unknown;
  getClass(): new (...args: unknown[]) => unknown;
}

interface CanActivate {
  canActivate(context: ExecutionContext): boolean | Promise<boolean>;
}

// ---------------------------------------------------------------------------
// Metadata storage (no reflect-metadata needed)
// ---------------------------------------------------------------------------

export interface AuthorizeMetadata {
  action: string;
  resource: string;
}

const metadataStore = new WeakMap<object, AuthorizeMetadata>();

/**
 * Retrieve stored authorization metadata. Targets are checked in order, so
 * pass the handler before the class: a method-level decorator wins.
 *
 * A class target also inherits from its base classes, so a subclass of a
 * decorated controller stays protected. Without that, "no metadata" would read
 * as "allow" for every subclass.
 */
export function getAuthorizeMetadata<
  S extends SchemaDefinition = SchemaDefinition,
>(...targets: object[]): AuthorizeMeta<S> | undefined {
  for (const target of targets) {
    for (
      let current: object | null = target;
      current && current !== Function.prototype && current !== Object.prototype;
      current = Object.getPrototypeOf(current) as object | null
    ) {
      const meta = metadataStore.get(current);
      if (meta) return meta as AuthorizeMeta<S>;
    }
  }
  return undefined;
}

/**
 * Creates a decorator that stores frozen authorization metadata on a method
 * or a whole controller class. A method-level decorator wins over the
 * class-level one: `getAuthorizeMetadata(handler, cls)` checks the handler first.
 * Applying it to a getter or setter throws: an accessor is never a route
 * handler, so the metadata would never be read and the route would look
 * protected when it is not.
 *
 * Metadata is keyed on the function that exists when the decorator runs. A
 * decorator applied *above* `@Authorize` that replaces the method with a
 * wrapper hides the metadata from the guard. Put `@Authorize` outermost
 * (listed first), or set `denyUnannotated` on the guard to fail closed.
 *
 * Usage in a NestJS controller:
 * ```ts
 * const Authorize = createAuthorizeDecorator<MySchema>();
 *
 * @Controller("invoices")
 * @Authorize("invoice:read", "invoice")
 * class InvoiceController {
 *   @Post(":id/approve")
 *   @Authorize("invoice:approve", "invoice")
 *   approve(@Param("id") id: string) { ... }
 * }
 * ```
 */
export function createAuthorizeDecorator<S extends SchemaDefinition>() {
  return function Authorize(
    action: InferAction<S>,
    resource: InferResource<S>,
  ): ClassDecorator & MethodDecorator {
    const metadata: AuthorizeMetadata = Object.freeze({
      action: action as string,
      resource: resource as string,
    });
    const decorator = (
      target: object,
      _propertyKey?: string | symbol,
      descriptor?: PropertyDescriptor,
    ) => {
      if (descriptor) {
        if (typeof descriptor.value !== "function") {
          throw new Error(
            "@Authorize can only decorate a method or a class. A getter or setter is never a route handler, so its metadata would not be read and the route would be unprotected.",
          );
        }
        metadataStore.set(descriptor.value as object, metadata);
        return descriptor;
      }
      metadataStore.set(target, metadata);
      return undefined;
    };
    return decorator as ClassDecorator & MethodDecorator;
  };
}

// ---------------------------------------------------------------------------
// Guard factory
// ---------------------------------------------------------------------------

export interface NestGuardOptions<S extends SchemaDefinition> {
  engine: AccessEngine<S>;
  getSubject: (request: Record<string, unknown>) => Subject<S> | undefined;
  getResourceContext?: (request: Record<string, unknown>) => ResourceContext;
  getTenantId?: (request: Record<string, unknown>) => string | undefined;
  /**
   * Deny a request whose handler and controller carry no `@Authorize`
   * metadata. Default `false`: unannotated routes (health checks, public
   * pages) are allowed, which is also what happens when a wrapping decorator
   * hides the metadata. Set `true` on a global guard to make that fail closed,
   * and mark public routes explicitly.
   */
  denyUnannotated?: boolean;
}

/**
 * Creates a NestJS CanActivate guard class.
 *
 * Error handling differs from `authorize()`: an error thrown by `getSubject`
 * propagates (Nest answers 500), while one from `getResourceContext` or the
 * engine is a refusal (403). Both deny the request. `authorize()` routes every
 * error to `onDeny` as `reason: "error"`.
 *
 * Usage:
 * ```ts
 * const AuthGuard = createAuthGuard({
 *   engine,
 *   getSubject: (req) => req.user as Subject<MySchema>,
 * });
 *
 * // Use as a global guard:
 * app.useGlobalGuards(new AuthGuard());
 * ```
 */
export function createAuthGuard<S extends SchemaDefinition>(
  options: NestGuardOptions<S>,
): new () => CanActivate {
  const { engine, getSubject, getResourceContext, getTenantId, denyUnannotated } =
    options;

  class AccessControlGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const handler = context.getHandler();
      const cls = context.getClass();
      const metadata = getAuthorizeMetadata(handler, cls);

      if (!metadata) return !denyUnannotated;

      const request = context.switchToHttp().getRequest();
      const subject = getSubject(request);
      if (!subject) return false;

      try {
        const resourceContext = getResourceContext?.(request) ?? {};
        const tenantId = getTenantId?.(request);

        const decision = engine.evaluate(
          subject,
          metadata.action as Parameters<typeof engine.evaluate>[1],
          metadata.resource as Parameters<typeof engine.evaluate>[2],
          resourceContext,
          tenantId,
        );

        return decision.allowed;
      } catch {
        return false;
      }
    }
  }

  return AccessControlGuard;
}
