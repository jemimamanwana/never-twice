/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  // Seed scripts use ESM-style `.js` import suffixes; map them back to the .ts sources.
  moduleNameMapper: { '^(\.{1,2}/.*)\.js$': '$1' },
  transform: { '^.+\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
};
