import { test, expect } from '@playwright/test';

// Minimal smoke check only (Phase 0, 0.2): the built app loads under its
// /kaio/ base path, has the Kaio title, and renders something visible.
// Deliberately no PIN/flow assertions yet — those come with later milestones.
test('app shell loads', async ({ page }) => {
  const response = await page.goto('./');
  expect(response?.ok()).toBeTruthy();
  await expect(page).toHaveTitle(/Kaio/);
  await expect(page.locator('#root')).toBeVisible();
  await expect(page.locator('#root')).not.toBeEmpty();
});
