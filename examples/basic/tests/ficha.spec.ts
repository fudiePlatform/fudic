/**
 * A page that arrives with its form filled, on a real build: the server paints the values, so they
 * are there with no JavaScript, and the browser starts from them.
 */

import { expect, test, type Page } from '@playwright/test';

const values = async (page: Page) => [
  await page.getByLabel('Nombre').inputValue(),
  await page.getByLabel('Email').inputValue(),
  await page.getByLabel('Edad').inputValue(),
  await page.getByLabel('Activo').isChecked(),
];

for (const [way, path] of [['load returns the form', '/usuarios/3'], ['the page gives it the data', '/usuarios/3/datos']] as const) {
  test(`${way}: filled without JavaScript`, async ({ browser }) => {
    const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
    await page.goto(path);
    expect(await values(page)).toEqual(['Marta', 'marta@fudic.dev', '29', true]);
  });

  test(`${way}: saved, it goes back to the list, and the change is there`, async ({ page }) => {
    await page.goto(path);
    await page.getByLabel('Nombre').fill('Marta R.');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await page.waitForURL('**/usuarios');
    await expect(page.getByRole('cell', { name: 'Marta R.' })).toBeVisible();

    await page.goto(path);
    await page.getByLabel('Nombre').fill('Marta');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await page.waitForURL('**/usuarios');
  });

  test(`${way}: cancelled, nothing changes`, async ({ page }) => {
    await page.goto(path);
    await page.getByLabel('Nombre').fill('Otra');
    await page.getByRole('link', { name: 'Cancelar' }).click();
    await page.waitForURL('**/usuarios');
    await expect(page.getByRole('cell', { name: 'Marta', exact: true })).toBeVisible();
  });
}
