/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test', '<rootDir>/src'], // src too, so coverage lists files no test imports
  // Seed scripts use ESM-style `.js` import suffixes; map them back to the .ts sources.
  moduleNameMapper: { '^(\.{1,2}/.*)\.js$': '$1' },
  collectCoverageFrom: ['src/**/*.ts'],
  coverageReporters: ['text-summary', 'text', 'json-summary', 'lcov'],
  // CI fails if coverage drops. Directory thresholds are aggregates; `global` then covers only what's left:
  // the Forge glue (src/index.ts, src/forge, src/actions/forge.ts), which is exercised on the dev site.
  coverageThreshold: {
    './src/engine/': { lines: 95 },
    './src/ingest/': { lines: 95 },
    './src/ledger/': { lines: 95 },
    './src/alerts/': { lines: 95 },
    './src/shared/': { lines: 95 },
    './src/actions/core.ts': { lines: 95 },
    global: { lines: 15 },
  },
  transform: { '^.+\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
};
