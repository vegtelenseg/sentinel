# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] - 2026-12-09

### Added

- `authorize()`: a framework-agnostic decision core, exported from the package root alongside the `AuthorizeMeta`, `AuthorizeOptions` and `Denial` types (async subject and resource loaders, `evaluateAsync`, fail closed, `onDeny` and `onAllow` hooks) for writing your own guard with dependency injection and your own exceptions. `createAuthGuard` is unchanged (#33)
- `createAuthorizeDecorator()` now returns `ClassDecorator & MethodDecorator`; a method-level decorator overrides the class-level one, and a subclass inherits its base class's decorator (#33)
- `getAuthorizeMetadata<S>()` accepts a schema type parameter and returns `AuthorizeMeta<S>`, so its result can be passed straight to `authorize()` (#33)
- `authorize()` option `onAllowError(error, decision)` reports a failed `onAllow` audit hook; the outcome is unchanged
- `createAuthGuard()` option `denyUnannotated` (default `false`) denies requests whose handler and controller have no `@Authorize` metadata

### Changed

- `@Authorize` stores frozen metadata, and now **throws at decoration time** on a getter or setter. Before, that was a silent no-op that left the route unprotected; an accessor is never a Nest route handler. Decorating a method or class is unchanged.

## [1.1.0] - 2026-09-11

### Added

- `ActionPattern` / `ActionWildcard`: `RuleBuilder.actions()` accepts `invoice:*` and `*:verb` without a cast. `PolicyRule` and `evaluate()` action types are unchanged (#13)

## [1.0.1] - 2026-09-11

### Added

- Compile-time public API tests (`npm run typecheck:api`) encoding 1.0 inference (#12)
- GitHub issue templates for documentation and CI/tooling; issue-first contribution process
- Dependabot (npm + GitHub Actions) and CodeQL
- Node 24 on the CI test matrix

### Changed

- `AGENTS.md` now matches the shipped 1.0 API (`cacheSize`, `RoleHierarchy.define`, `engine.can()`) (#11)
- CI pins Actions to commit SHAs, cancels stale PR runs, and limits docs deploys to docs-related paths (#14)

## [1.0.0] - 2026-05-22

### Breaking

- Removed deprecated `asyncConditions` engine option — async conditions are detected at runtime; use `evaluateAsync()`, `explainAsync()`, or `permittedAsync()` when rules contain promise-returning conditions

### Added

- API stability policy ([docs/introduction/api-stability.md](./docs/introduction/api-stability.md))
- Upgrading guide ([docs/getting-started/upgrading.md](./docs/getting-started/upgrading.md))
- Express and Fastify middleware test suites (12 tests)
- Example policy tests in `examples/express-multi-tenant/policies.test.ts`
- GitHub issue templates for bugs and feature requests
- Coverage thresholds in Vitest config (85% lines/branches, 90% functions)
- Non-blocking benchmark job in CI

### Changed

- SECURITY.md supported versions updated for 1.x and 0.4.x
- CONTRIBUTING.md release checklist added
- README links to API stability and upgrading docs

## [0.4.3] - 2026-05-21

### Changed

- Documentation hub: removed redundant meta prose about doc structure

## [0.4.2] - 2026-05-21

### Added

- Documentation site under `docs/` — introduction, concepts, guides, patterns, comparisons, and API reference
- VitePress build with local search, sidebar navigation, and home page
- GitHub Pages deployment workflow (`.github/workflows/docs.yml`) — published at [vegtelenseg.github.io/sentinel](https://vegtelenseg.github.io/sentinel/)
- `npm run docs:dev`, `docs:build`, and `docs:preview` scripts
- README badges for documentation and docs deploy status

### Changed

- README reworked as a landing page linking to the full docs site
- `package.json` `homepage` set to the documentation URL (was playground-only)

## [0.4.1] - 2026-03-23

### Changed

- README and CHANGELOG in published package now match 0.4.0 release notes (docs were updated after initial 0.4.0 publish)

## [0.4.0] - 2026-03-23

### Added

- Runtime detection for async conditions — `evaluate()` and `explain()` throw a clear error when they encounter an async condition, guiding you to use `evaluateAsync()` or `explainAsync()` instead of failing silently
- `evaluateAsync()` and `explainAsync()` now work without the `asyncConditions` flag — no opt-in required

### Deprecated

- `asyncConditions` engine option — will be removed in v2. Async conditions are now detected automatically; use the `*Async` methods when you have async conditions.

### Fixed

- Silent deny when async conditions were used with sync APIs without the `asyncConditions` flag — now throws with a helpful error message

## [0.3.3] - 2026-03-01

### Added

- Hono middleware (`@siremzam/sentinel/middleware/hono`) with `honoGuard()` factory
- Tests for Hono middleware (6 tests: allow, deny, 401, custom onDenied, tenantId/resourceContext, engine error)

## [0.3.2] - 2026-03-01

### Added

- README rewrite: badges, table of contents, "What's New" callout, prominent playground link
- "How Evaluation Works" section with step-by-step algorithm walkthrough
- Concepts glossary for authorization newcomers (collapsible)
- "Patterns & Recipes" section with 6 real-world scenarios (ownership, time-gated access, feature flags, async quota checks, broad deny overrides, IP-based restrictions)
- "Testing Your Policies" section showing `explain()` in vitest
- Migration guide from CASL, Casbin, and accesscontrol
- "When NOT to Use This" section with honest boundary-setting
- Performance section with real benchmark numbers
- Standalone example (`examples/standalone/`) — single-file, no HTTP server

### Changed

- Features restructured into Core / Observability / Integration / Performance tiers
- Server Mode section expanded with polyglot use-case framing
- `{} as MySchema` pattern explained in Quick Start
- `schema` option description updated in API Reference

## [0.3.1] - 2026-02-28

### Added

- CommonJS build output alongside ESM for wider compatibility
- ESLint flat config with typescript-eslint
- Automated npm publish workflow with provenance
- `.npmrc` with `access=public` for scoped package

### Fixed

- `"require"` and `"default"` conditions added to all package.json exports
- CI now runs lint checks
- Coverage results uploaded as CI artifacts

### Changed

- Build tool switched from tsc to tsup for dual ESM/CJS output

## [0.3.0] - 2026-02-27

### Added

- Benchmark suite (`benchmarks/run.ts`) covering 100, 1,000, and 10,000 rule scenarios
- Comparison table vs Casbin, accesscontrol, and CASL in README
- Security policy (SECURITY.md)
- Contributing guide (CONTRIBUTING.md)
- GitHub Actions CI workflow
- Minimal example app (`examples/express-multi-tenant`)

### Changed

- README rewritten for clarity: quick start, comparison, security section, philosophy
- Package version bumped to 0.3.0 for first public release

## [0.2.0] - 2026-01-24

### Added

- `createPolicyFactory<S>()` — schema-bound `allow()` and `deny()` without generic noise
- `engine.permitted()` and `engine.permittedAsync()` — "what can this user do?" for UI rendering
- `engine.explain()` and `engine.explainAsync()` — full evaluation trace for debugging
- `toAuditEntry()` — converts Decision to serialization-safe AuditEntry
- `onConditionError` callback — surfaces silent condition failures
- `strictTenancy` mode — throws if tenantId omitted for tenant-scoped subjects
- Pre-compiled wildcard action regexes at `addRule()` time
- Server authentication hook (`authenticate` callback)
- Server body size limit (`maxBodyBytes`, default 1 MB)
- Import validation for `effect` field in `importRules()`

### Fixed

- Cache only stores evaluations of unconditional rules (prevents stale cache with resourceContext)
- Rules frozen with `Object.freeze` on add (prevents post-insertion mutation)

## [0.1.0] - 2026-01-06

### Added

- Core `AccessEngine` with synchronous and asynchronous evaluation
- Fluent `RuleBuilder` with `.roles()`, `.actions()`, `.on()`, `.when()`, `.priority()`
- `RoleHierarchy` with cycle detection
- LRU evaluation cache (conditional rules excluded)
- JSON policy serialization with `ConditionRegistry`
- HTTP authorization server (`createAuthServer`) on Node built-in `http`
- Express, Fastify, and NestJS middleware
- Fluent check API: `engine.can(user).perform(action).on(resource)`
- `onDecision` observability hook
- Multi-tenant role resolution
- Wildcard action patterns (`invoice:*`, `*:read`)
- Zero runtime dependencies
