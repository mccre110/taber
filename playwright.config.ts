import { defineConfig, devices } from '@playwright/test';
import path from 'path';

/**
 * Playwright configuration for cross-browser E2E testing
 * Supports both Chromium and Firefox for testing the extension
 */
export default defineConfig({
  testDir: './e2e/playwright',
  
  // Maximum time one test can run
  timeout: 30000,
  
  // Test timeout for expect() assertions
  expect: {
    timeout: 5000,
  },
  
  // Run tests in files in parallel
  fullyParallel: false,
  
  // Fail the build on CI if you accidentally left test.only in the source code
  forbidOnly: !!process.env.CI,
  
  // Retry on CI only
  retries: process.env.CI ? 2 : 0,
  
  // Opt out of parallel tests on CI
  workers: process.env.CI ? 1 : undefined,
  
  // Reporter to use
  reporter: [
    ['html'],
    ['list'],
  ],
  
  // Shared settings for all the projects below
  use: {
    // Base URL to use in actions like `await page.goto('/')`
    baseURL: 'http://localhost:3000',
    
    // Collect trace when retrying the failed test
    trace: 'on-first-retry',
    
    // Screenshot on failure
    screenshot: 'only-on-failure',
  },
  
  // Configure projects for major browsers
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Path to the unpacked extension for Chromium
        // Note: This will be set in individual tests or setup
      },
    },
    
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // Firefox extension support
        // Note: Firefox extensions need to be loaded differently
      },
    },
  ],
  
  // Output folder for test artifacts
  outputDir: 'test-results/',
});

