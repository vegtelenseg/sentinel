import type { AccessEngine } from "./engine.js";
import type {
  Decision,
  InferAction,
  InferResource,
  ResourceContext,
  SchemaDefinition,
  Subject,
} from "./types.js";

type MaybePromise<T> = T | Promise<T>;

export interface AuthorizeMeta<S extends SchemaDefinition> {
  action: InferAction<S>;
  resource: InferResource<S>;
}

/**
 * Why a request was refused. Narrow on `reason`:
 * `"denied"` always has `decision`; `"error"` always has `cause`.
 */
export type Denial<S extends SchemaDefinition> =
  | { reason: "unauthenticated" }
  | { reason: "denied"; decision: Decision<S> }
  | { reason: "error"; cause: unknown };

export interface AuthorizeOptions<S extends SchemaDefinition, Req> {
  engine: AccessEngine<S>;
  getSubject: (req: Req) => MaybePromise<Subject<S> | undefined>;
  /**
   * Load what the rules' conditions read. Return an empty object when the
   * resource exists but has nothing to read; throw when it does not exist.
   * An empty context is a valid input, so a rule with no conditions allows it.
   */
  getResourceContext?: (
    req: Req,
    meta: AuthorizeMeta<S>,
  ) => MaybePromise<ResourceContext>;
  getTenantId?: (req: Req) => string | undefined;
  /**
   * Called on every refusal. It must throw; what it throws reaches the caller
   * unchanged. Failing closed means an error is never an allow, not that every
   * error has to become a 403: map a loader's NotFound to a 404 here.
   */
  onDeny: (denial: Denial<S>) => never;
  /**
   * Best-effort audit hook. It is awaited so an async write completes and a
   * rejection cannot go unhandled, and a failure never changes the outcome.
   * Awaiting it adds latency to the request.
   */
  onAllow?: (decision: Decision<S>) => MaybePromise<void>;
  /**
   * Called when `onAllow` throws or rejects, so a broken audit sink is visible
   * (log it, bump a metric). It never changes the outcome, and if it throws too
   * that is ignored as well.
   */
  onAllowError?: (error: unknown, decision: Decision<S>) => void;
}

type Outcome<S extends SchemaDefinition> =
  | { ok: true; decision: Decision<S> }
  | { ok: false; denial: Denial<S> };

/**
 * Decide one request: resolve the subject and resource context, evaluate the
 * policy, and report the outcome. Framework-agnostic; the caller owns the
 * request lifecycle and the exception that a refusal becomes.
 *
 * Resolves `true` when allowed. Otherwise `onDeny` throws.
 */
export async function authorize<S extends SchemaDefinition, Req>(
  req: Req,
  meta: AuthorizeMeta<S>,
  options: AuthorizeOptions<S, Req>,
): Promise<true> {
  const outcome = await evaluateRequest(req, meta, options);

  // onDeny stays outside the try in evaluateRequest, or the consumer's own
  // exception would be caught there and reported as an evaluation error.
  if (!outcome.ok) {
    options.onDeny(outcome.denial);
    // The type says `never`, but a JS caller or a cast can return. Resolving
    // here would let `await authorize(...)` carry on with a refused request.
    throw new Error("authorize: onDeny must throw; refusing the request");
  }

  try {
    await options.onAllow?.(outcome.decision);
  } catch (error) {
    // Auditing must not reverse an authorization decision.
    try {
      options.onAllowError?.(error, outcome.decision);
    } catch {
      // Neither may the reporting of an audit failure.
    }
  }
  return true;
}

async function evaluateRequest<S extends SchemaDefinition, Req>(
  req: Req,
  meta: AuthorizeMeta<S>,
  options: AuthorizeOptions<S, Req>,
): Promise<Outcome<S>> {
  try {
    const subject = await options.getSubject(req);
    if (!subject) return { ok: false, denial: { reason: "unauthenticated" } };

    const resourceContext = (await options.getResourceContext?.(req, meta)) ?? {};
    const decision = await options.engine.evaluateAsync(
      subject,
      meta.action,
      meta.resource,
      resourceContext,
      options.getTenantId?.(req),
    );
    return decision.allowed
      ? { ok: true, decision }
      : { ok: false, denial: { reason: "denied", decision } };
  } catch (cause) {
    return { ok: false, denial: { reason: "error", cause } };
  }
}
