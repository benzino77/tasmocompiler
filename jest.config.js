const path = require('path');

module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/server/**/*.test.js'],
  collectCoverageFrom: ['server/**/*.js', '!server/**/__test__/**', '!server/**/__mocks__/**', '!server/tests/**', '!server/app.js'],
  verbose: true,
  collectCoverage: true,
  setupFiles: [path.resolve(__dirname, 'jestSetEnv.js')],
  coverageReporters: ['text', 'text-summary'], // html reporter can be added to generate webpage with summary
};
