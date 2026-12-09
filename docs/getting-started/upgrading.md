# Upgrading

[← Documentation home](/) · [Installation](./installation.md)

This guide covers version-to-version changes. For migrating from other libraries, see [Comparisons](/comparisons/feature-matrix).

---

## 1.1 → next

**Additive.** [`authorize()`](/guides/nestjs) is a framework-agnostic decision core (async loaders, `evaluateAsync()`, `onDeny` / `onAllow`) for a guard you write yourself. Nest `createAuthorizeDecorator()` now works on a class as well as a method.

`Denial` is a **discriminated union**, not a flat object: `decision` exists only when `reason` is `"denied"`, `cause` only when `reason` is `"error"`. Narrow on `reason` instead of optional fields.

`@Authorize` on a getter or setter now **throws** at decoration time. Previously it was a silent no-op that left the route unprotected; accessors are never route handlers. Method and class targets are unchanged. Metadata returned by `getAuthorizeMetadata()` is frozen.

→ [NestJS](/guides/nestjs) · [Types](/reference/types)

---

## 1.0 → 1.1

**No code changes required.** `RuleBuilder.actions()` now accepts wildcard patterns (`invoice:*`, `*:read`) without a cast. Existing `"invoice:*" as Schema["actions"]` still typechecks. `evaluate()` / `permitted()` still take concrete schema actions.

→ [Wildcard actions](/guides/wildcards)

---

## 0.4 → 1.0

**Breaking:** the `asyncConditions` engine option has been removed.

Runtime async detection already handles async conditions — use `evaluateAsync()`, `explainAsync()`, or `permittedAsync()` when rules contain promise-returning conditions.

**Before (0.4.x):**

```typescript
const engine = new AccessEngine<MySchema>({
  schema: {} as MySchema,
  asyncConditions: true,
});

await engine.evaluateAsync(user, "invoice:approve", "invoice");
```

**After (1.0.0):**

```typescript
const engine = new AccessEngine<MySchema>({
  schema: {} as MySchema,
});

await engine.evaluateAsync(user, "invoice:approve", "invoice");
```

If you call sync methods (`evaluate`, `explain`, `permitted`) against async conditions, the engine throws with a message pointing to the async API — no opt-in flag required.

→ [AccessEngine reference](/reference/access-engine) · [Async conditions](/guides/async-conditions)

---

## 0.3 → 0.4

**Behavior change:** async conditions no longer fail silently when used with sync APIs.

- `evaluateAsync()` and `explainAsync()` work without the `asyncConditions` flag
- Calling `evaluate()` on async conditions throws a clear error (or use `*Async` methods)
- The `asyncConditions` option was deprecated in 0.4.0 and removed in 1.0.0

**Migration:**

1. Replace `engine.evaluate(...)` with `engine.evaluateAsync(...)` wherever conditions return promises
2. Remove `asyncConditions: true` from engine options (required before 1.0.0)

---

## Related pages

- [API stability policy](/introduction/api-stability)
- [CHANGELOG](https://github.com/vegtelenseg/sentinel/blob/main/CHANGELOG.md)
