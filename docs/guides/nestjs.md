# NestJS

[← Documentation home](/)

Use `createAuthorizeDecorator()` for per-route action checks and `createAuthGuard()` for global authentication. Both use sync [`evaluate()`](../reference/access-engine.md#methods) under the hood.

```typescript
import {
  createAuthorizeDecorator,
  createAuthGuard,
} from "@siremzam/sentinel/middleware/nestjs";

const Authorize = createAuthorizeDecorator<AppSchema>();

const AuthGuard = createAuthGuard<AppSchema>({
  engine,
  getSubject: (req) => req.user as Subject<AppSchema>,
  getTenantId: (req) => req.headers["x-tenant-id"] as string,
});

@Controller("invoices")
class InvoiceController {
  @Post(":id/approve")
  @Authorize("invoice:approve", "invoice")
  approve(@Param("id") id: string) {
    return { approved: true };
  }
}

app.useGlobalGuards(new AuthGuard());
```

No dependency on `@nestjs/common` metadata beyond what your app already uses. Metadata is stored in a WeakMap — no `reflect-metadata` requirement from Sentinel.

`createAuthGuard()` is sync and returns a plain class, so it cannot take injected services. For async conditions, an async subject or resource lookup, dependency injection, or your own exception, write your own guard on `authorize()` (next section).

## Your own guard with `authorize()`

`authorize()` is the framework-agnostic decision core: it resolves the subject and the resource context, runs `evaluateAsync()`, and reports the outcome. You own the guard class (so Nest injects whatever you need), the request lifecycle, and the exception a refusal becomes.

```typescript
import { authorize } from "@siremzam/sentinel";
import {
  createAuthorizeDecorator,
  getAuthorizeMetadata,
} from "@siremzam/sentinel/middleware/nestjs";

export const Authorize = createAuthorizeDecorator<AppSchema>();

@Injectable()
export class PolicyGuard implements CanActivate {
  constructor(
    private readonly engine: AccessEngine<AppSchema>,
    private readonly invoices: InvoiceRepository, // injected
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Handler first, then class: a method-level @Authorize wins.
    const meta = getAuthorizeMetadata<AppSchema>(context.getHandler(), context.getClass());
    if (!meta) return true;

    return authorize(context.switchToHttp().getRequest(), meta, {
      engine: this.engine,
      getSubject: (req) => req.user,
      getResourceContext: async (req) => {
        const invoice = await this.invoices.findById(req.params.id);
        if (!invoice) throw new NotFoundException();
        return invoice;
      },
      onDeny: (denial) => {
        if (denial.reason === "error" && denial.cause instanceof NotFoundException) {
          throw denial.cause;
        }
        throw new ForbiddenException("You cannot perform this action");
      },
    });
  }
}
```

`@Authorize` works on a method or on the whole controller. A method-level one overrides the class-level one, and a subclass of a decorated controller inherits its class-level rule.

### Behaviour

- **Fails closed.** An error from `getSubject`, `getResourceContext` or the engine is a refusal with `reason: "error"` and the original error in `cause`. An error never results in an allow.
- **A refusal is not always a 403.** `onDeny` receives a [`Denial`](../reference/types.md#denial) — a discriminated union: `"unauthenticated"`, `"denied"` (with `decision`), or `"error"` (with `cause`). Map a loader's `NotFoundException` to a 404 there, as above.
- **`@Authorize` is a method or class decorator.** On a getter or setter it throws at decoration time: an accessor is never a route handler, so the metadata would not be read. Stored metadata is frozen.
- **Decorator order matters.** Metadata is keyed on the method that exists when `@Authorize` runs. A decorator applied *above* it that wraps the method hides the metadata from the guard, and a route with no metadata is allowed. List `@Authorize` first (outermost), or pass `denyUnannotated: true` to `createAuthGuard()` so a missing annotation is a denial, and mark public routes explicitly.
- **Guard error handling differs from `authorize()`.** In the guard, an error from `getSubject` propagates (Nest answers 500) while one from `getResourceContext` or the engine is a 403; both deny. `authorize()` sends every error to `onDeny` as `reason: "error"`.
- **`onDeny`'s exception reaches the caller unchanged.** It is called after evaluation, not inside it, so it is never caught and reported as an evaluation error.
- **`onAllow` is a best-effort audit hook.** It may be async and is awaited, so a write completes and a rejection cannot go unhandled. A failure never changes the outcome, and is dropped unless you pass `onAllowError(error, decision)` to log it or raise an alert. Awaiting it adds latency to the request.
- **`onDeny` must throw.** If it returns, `authorize()` throws its own error rather than resolve, so a refused request is never let through.
- **Loaders may be sync or async.**

### The resource loader contract

A loader must tell "the resource exists but has nothing to read" apart from "the resource does not exist": return `{}` for the first, **throw** for the second.

Sentinel cannot make that distinction, because an empty context is a legitimate input for some decisions. If a loader returns `{}` for a missing record, a rule with no conditions (for example "admins may delete invoices") will allow the request.

---

## Related

- [Middleware reference](../reference/middleware.md)
- [Express guide](./express.md) — same getter pattern
- [Multitenancy](../concepts/multitenancy.md)
