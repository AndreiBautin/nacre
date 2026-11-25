# Testing

Run npm run verify: typecheck, lint, format:check, test, build.
Use npm run test:watch while developing and test:coverage for inspection.
CI and .githooks/pre-push execute the same gate. The documented emergency
escape is git push --no-verify; it does not authorize deploying unchecked code.

Prioritize silent failures: unbounded allocations, malformed imports, frozen
anchor drift, save round trips, and history correctness. Browser QA must
exercise actual GPU rendering and interaction on the user's machine.

## Deliberately not tested

Do not unit-test CSS styling or mirror every handler. Judge the rendered
materials, surface quality, and usability through real browser inspection.
Hardware performance is measured locally, not asserted as a universal CI
number. Scientific CFD accuracy is outside this artistic simulator's scope.
