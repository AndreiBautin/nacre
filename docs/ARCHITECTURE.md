# Architecture

Core rules hold versioned project schemas, anchored particle invariants, and
history. Application commands connect those rules to platform GPU, file, and
storage adapters. UI dispatches commands; adapters do not import the UI.
ESLint rejects forbidden core imports and direct ambient services.

Initial startup trace: index.html loads src/main.ts. Vite compiles the strict
TypeScript entry. src/platform/config.ts parses public environment values
totally, falling back with warnings. The studio trace will be updated as the
renderer and project commands are implemented.
