/**
 * The components of `@fudic/ui` in a real browser, on the pages that show them: what a keyboard
 * does, where the focus goes, what a screen reader is told, and axe over each page in light and
 * dark, in every state a component has. A component of the library is not done without its block
 * here.
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// axe is a script the policy of the pages does not list. The policy itself is static-pages.spec's.
test.use({ bypassCSP: true });

const PAGES = ['', 'design', 'textarea', 'search', 'search/results?q=shoes', 'code', 'select', 'number', 'date', 'slider', 'color', 'file', 'checkbox', 'radio', 'cards', 'segmented', 'rating', 'fieldset', 'button', 'submit', 'reset', 'link-button', 'spinner', 'progress', 'switch', 'text-field', 'error', 'summary', 'icon', 'dialog'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function audit(page: Page): Promise<void> {
  // The components that come up with the page are up: a wide block of code takes the focus then.
  await page.waitForLoadState('networkidle');
  // And it is painted: until then WebKit may answer that <body> has no background yet, and axe takes it for white.
  await page.screenshot();
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')}${coloursOf(n.any[0]?.data)}`).join(' | ')}`)).toEqual([]);
}

/** What axe saw of a text without contrast: its colour, the one behind it and how far apart they are. */
function coloursOf(data: { fgColor?: string; bgColor?: string; contrastRatio?: number } | null | undefined): string {
  return data?.fgColor === undefined ? '' : ` (${data.fgColor} on ${data.bgColor}, ${data.contrastRatio})`;
}

/** Tab until `target` has the focus; a page has more links before it than anyone wants to count. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate((el) => (el.getRootNode() as Document | ShadowRoot).activeElement === el)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('the keyboard never reaches it');
}

/** Whether the focused element draws an outline of its own. */
const outlined = (target: Locator): Promise<boolean> =>
  target.evaluate((el) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(el);
    return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2;
  });

for (const scheme of ['light', 'dark'] as const) {
  for (const path of PAGES) {
    test(`axe finds nothing on /components/${path}, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const missing: string[] = [];
      page.on('response', (response) => {
        if (response.status() >= 400) missing.push(`${response.status()} ${response.url()}`);
      });
      await page.goto(`/components/${path}`);
      await audit(page);
      // Nor does the page ask for anything that is not there.
      expect(missing).toEqual([]);
    });
  }
}

test('no page scrolls sideways at 320 pixels (WCAG 1.4.10)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of PAGES) {
    await page.goto(`/components/${path}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
});

test('the tables of a component never scroll by themselves, so the keyboard does not stop in them', async ({ page }) => {
  for (const width of [320, 700, 1280]) {
    await page.setViewportSize({ width, height: 640 });
    for (const path of PAGES) {
      await page.goto(`/components/${path}`);
      const wrong = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.contract-table')].filter((box) => box.scrollWidth > box.clientWidth || box.tabIndex >= 0).length,
      );
      expect(wrong, `${path} at ${width}`).toBe(0);
    }
  }
});

test.describe('the menu of the site', () => {
  test('on a phone a button opens it, Escape closes it, and the focus goes back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/');
    const button = page.locator('.site-header').getByRole('button', { name: 'Menu' });
    const links = page.getByRole('navigation', { name: 'Main' });
    await expect(links).toBeHidden();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tabTo(page, button);
    await page.keyboard.press('Enter');
    await expect(links).toBeVisible();
    await audit(page);
    await page.keyboard.press('Escape');
    await expect(links).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('on a wide screen the links are in the header, and there is no button', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/components/');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.locator('.menu-button')).toBeHidden();
  });
});

test.describe('fud-button', () => {
  test('is reached with Tab, shows the focus, and is big enough for a finger', async ({ page }) => {
    await page.goto('/components/button');
    const save = page.getByRole('button', { name: 'Save' });
    await tabTo(page, save);
    expect(await outlined(save)).toBe(true);
    expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });

  test('disabled, Tab skips it', async ({ page }) => {
    await page.goto('/components/button');
    await expect(page.getByRole('button', { name: 'Not yet' })).toBeDisabled();
    await tabTo(page, page.getByRole('button', { name: 'Delete' }));
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Not yet' })).not.toBeFocused();
  });
});

test.describe('fud-submit and fud-reset', () => {
  const example = (page: Page): Locator => page.locator('fud-reset-example');

  test('Enter in a field sends the form, once it is valid', async ({ page }) => {
    await page.goto('/components/reset');
    const name = example(page).getByRole('textbox', { name: 'Name' });
    await example(page).getByRole('textbox', { name: 'Email' }).press('Enter');
    // The browser stops it: the name is required, and it is where the focus goes.
    await expect(name).toBeFocused();
    await expect(example(page).getByText('Sent.')).toHaveCount(0);
    await name.fill('Ana');
    await name.press('Enter');
    await expect(example(page).getByText('Sent.')).toBeVisible();
  });

  test('an Enter before the code of the button arrives is not lost, and sends once', async ({ page }) => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = (): void => {};
    const wanted = new Promise<void>((resolve) => {
      asked = resolve;
    });
    await page.route(/\/fud-submit\.js/u, async (route) => {
      asked();
      await held;
      await route.continue();
    });
    await page.goto('/components/reset');
    await wanted;
    const name = example(page).getByRole('textbox', { name: 'Name' });
    await name.fill('Ana');
    await name.press('Enter');
    await expect(example(page).getByText('Sent.')).toHaveCount(0);
    release();
    await expect(example(page).getByText('Sent.')).toBeVisible();
  });

  test('each one is pressed with the keyboard, and does its own', async ({ page }) => {
    await page.goto('/components/reset');
    const name = example(page).getByRole('textbox', { name: 'Name' });
    await name.fill('Ana');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(example(page).getByRole('button', { name: 'Send' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(example(page).getByText('Sent.')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(example(page).getByRole('button', { name: 'Clear' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(example(page).getByText('The form is empty.')).toBeVisible();
    await expect(name).toHaveValue('');
  });
});

test.describe('fud-link-button', () => {
  test('it is a link, in the language of the page, and Enter follows it', async ({ page }) => {
    await page.goto('/components/es/link-button');
    const link = page.locator('fud-link-button-example').getByRole('link', { name: 'El icono' });
    await expect(link).toHaveAttribute('href', '/components/es/icon');
    // In WebKit, Tab goes past the links of any page unless its user asks for them.
    if (test.info().project.name === 'webkit') await link.focus();
    else await tabTo(page, link);
    expect(await outlined(link)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/components\/es\/icon$/u);
  });
});

test.describe('fud-switch', () => {
  test('Space changes it, its name stays, and so does pressing its label', async ({ page }) => {
    await page.goto('/components/switch');
    const control = page.getByRole('switch', { name: 'Weekly summary' });
    await expect(control).not.toBeChecked();
    await tabTo(page, control);
    expect(await outlined(control)).toBe(true);
    await page.keyboard.press('Space');
    await expect(control).toBeChecked();
    await page.locator('demo-switch').getByText('Weekly summary').click();
    await expect(control).not.toBeChecked();
  });

  test('what the server refuses is told in its switch and in the summary, whose link goes to it, and goes away once it is right', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/switch');
    await page.waitForLoadState('networkidle');
    const alerts = page.getByRole('switch', { name: 'Security alerts' });
    const why = page.locator('demo-switch fud-switch').getByText('Your team needs them on.');
    const summary = page.locator('demo-switch fud-summary');
    const link = summary.getByRole('link', { name: 'Your team needs them on.' });
    const save = page.getByRole('button', { name: 'Save' });
    const saved = page.locator('demo-switch').getByText('Your settings are saved.');
    await save.click();
    await expect(saved).toBeVisible();
    await alerts.click();
    const at = (await save.boundingBox())!.y;
    await save.click();
    await expect(why).toBeVisible();
    await expect(saved).toHaveCount(0);
    await expect(alerts).toHaveAttribute('aria-invalid', 'true');
    await expect(alerts).toBeFocused();
    expect((await save.boundingBox())!.y).toBeCloseTo(at, 1);
    await audit(page);
    // Pressed again, it is still there: leaving the field does not take away what the server said.
    for (let press = 0; press < 3; press += 1) {
      await link.click();
      await expect(alerts).toBeFocused();
    }
    await page.keyboard.press('Space');
    await expect(why).toHaveCount(0);
    await expect(summary.getByRole('listitem')).toHaveCount(0);
    await expect(saved).toHaveCount(0);
    await expect(alerts).not.toHaveAttribute('aria-invalid');
    await save.click();
    await expect(saved).toBeVisible();
  });
});

test.describe('fud-summary', () => {
  test('it lists what is wrong under the button, takes to each field, and once sent the form is empty and says so', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/summary');
    await page.waitForLoadState('networkidle');
    const demo = page.locator('demo-summary');
    const book = page.getByRole('button', { name: 'Book' });
    const [name, email, day] = ['Name', 'Email', 'Day'].map((label) => page.getByRole('textbox', { name: label })) as [Locator, Locator, Locator];
    const wrong = demo.locator('fud-summary').getByRole('listitem');
    const at = (await book.boundingBox())!.y + (await page.evaluate(() => scrollY));
    await book.click();
    await expect(wrong).toHaveText(['Write your name.', 'Write your email.', 'Say which day you are coming.']);
    await expect(name).toBeFocused();
    expect((await book.boundingBox())!.y + (await page.evaluate(() => scrollY))).toBeCloseTo(at, 1);
    await audit(page);
    await wrong.nth(2).getByRole('link').click();
    await expect(day).toBeFocused();
    await name.fill('Ana');
    await email.fill('ana@example.com');
    await day.fill('Saturday');
    await book.click();
    await expect(wrong).toHaveText(['We are full that day. Choose another one.']);
    await expect(wrong.getByRole('link')).toHaveCount(0);
    await day.fill('Monday');
    await book.click();
    await expect(demo).toContainText('Your visit is booked.');
    for (const field of [name, email, day]) await expect(field).toHaveValue('');
    await expect(wrong).toHaveCount(0);
  });
});

test('the functions of the demos refuse a call that comes from another site', async ({ page, request }) => {
  await page.goto('/components/switch');
  const sending = page.waitForRequest((sent) => sent.url().endsWith('/saveSettings'));
  await page.getByRole('button', { name: 'Save' }).click();
  const sent = await sending;
  // The call of the page, made again: as it was, without what only a page of the site can put, and from another site.
  const { 'x-fudic-csrf': mark, ...headers } = sent.headers();
  const again = async (extra: Record<string, string>): Promise<number> =>
    (await request.put(sent.url(), { headers: { ...headers, ...extra }, data: sent.postDataBuffer()! })).status();
  expect(await again({ 'x-fudic-csrf': mark! })).toBe(204);
  expect(await again({})).toBe(403);
  expect(await again({ 'x-fudic-csrf': mark!, 'sec-fetch-site': 'cross-site' })).toBe(403);
});

test('a call the server refuses, that nobody waits for, takes the page to the one of errors', async ({ page }) => {
  await page.route(/\/_fudic\/fn\//u, async (route) => {
    const { 'x-fudic-csrf': _mark, ...headers } = route.request().headers();
    await route.continue({ headers });
  });
  await page.goto('/components/switch');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/_fudic\/error\/403/u);

  await page.goto('/components/text-field');
  await page.waitForLoadState('networkidle');
  await page.getByRole('textbox', { name: 'Email' }).fill('ana@example.com');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(/\/_fudic\/error\/403/u);
});

test.describe('fud-text-field', () => {
  /**
   * What the browser takes as the description of `field`. It is given as elements, because the
   * host's come from another tree, and then the attribute is empty: Playwright reads only that.
   */
  const described = (field: Locator): Promise<string> =>
    field.evaluate((el) =>
      ((el as unknown as { ariaDescribedByElements: readonly Element[] | null }).ariaDescribedByElements ?? [])
        .map((by) => by.textContent!.trim())
        .filter((text) => text !== '')
        .join(' '),
    );

  test('its label names it, and its help describes it', async ({ page }) => {
    await page.goto('/components/text-field');
    const field = page.getByRole('textbox', { name: 'Email' });
    await expect.poll(() => described(field)).toBe('We only write to confirm your account.');
    await expect(field).toHaveAttribute('autocomplete', 'email');
    await page.locator('fud-text-field label').first().click();
    await expect(field).toBeFocused();
  });

  test('a wrong value is told: invalid, with the help and then the error, and it goes away when fixed', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/text-field');
    const field = page.getByRole('textbox', { name: 'Email' });
    // Its error is told on leaving it, which only a field that is already up hears.
    await page.waitForLoadState('networkidle');
    await field.fill('not an email');
    await field.blur();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect
      .poll(() => described(field))
      .toBe('We only write to confirm your account. That does not look like an email.');
    await audit(page);
    await field.fill('ana@example.com');
    await expect(field).not.toHaveAttribute('aria-invalid');
    await expect.poll(() => described(field)).toBe('We only write to confirm your account.');
  });
});

test.describe('fud-text-field, in a form without fudic', () => {
  test('empty, it stops the form with its message under it and no bubble, and the focus on the first wrong field', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/text-field');
    await page.getByRole('button', { name: 'Book' }).click();
    const name = page.getByRole('textbox', { name: 'Name' });
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('fud-text-field[name="name"] #said')).toBeVisible();
    await audit(page);
  });

  test('Enter sends what is written, and what the server says shows in the field', async ({ page }) => {
    await page.goto('/components/text-field');
    const name = page.getByRole('textbox', { name: 'Name' });
    await name.fill('Ana');
    await name.press('Enter');
    await expect(page.locator('fud-text-field[name="name"]')).toContainText('Ana has already booked.');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await name.fill('Eva');
    await name.press('Enter');
    await expect(page.locator('demo-text-field form').nth(1).locator('p[role="status"]')).toHaveText('Booked by Eva, for 20 €');
    await expect(name).not.toHaveAttribute('aria-invalid');
  });
});

test.describe('fud-text-field, with what the server says', () => {
  // The browser speaks Spanish and the page English: every message is of the page.
  test.use({ locale: 'es-ES' });

  test('one error at a time, in the language of the page, with the focus on it, and gone when it is edited', async ({ page }) => {
    await page.goto('/components/text-field');
    await page.waitForLoadState('networkidle');
    const host = page.locator('fud-text-field[name="name"]');
    const name = page.getByRole('textbox', { name: 'Name' });
    const book = page.getByRole('button', { name: 'Book' });
    const tall = await host.evaluate((el) => el.offsetHeight);
    const says = async (text: string) => {
      await expect.poll(() => host.evaluate((el) => [...el.shadowRoot!.querySelectorAll('fud-error')].map((e) => e.textContent).join(''))).toBe(text);
      expect(await host.evaluate((el) => el.offsetHeight)).toBe(tall);
    };

    await name.fill('Ana');
    await book.click();
    await says('Ana has already booked.');
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute('aria-invalid', 'true');

    await name.fill('');
    await says('');
    await expect(name).not.toHaveAttribute('aria-invalid');
    await book.click();
    await says('Fill in this field.');
    await expect(name).toBeFocused();

    // The same answer to the same name is said again.
    await name.fill('Ana');
    await says('');
    await book.click();
    await says('Ana has already booked.');

    await name.fill('Luis');
    await book.click();
    await says('');
    await expect(page.getByText('Booked by Luis, for 20 €')).toBeVisible();
  });

  test('Enter in another field takes the focus to the one that is wrong', async ({ page }) => {
    await page.goto('/components/text-field');
    await page.waitForLoadState('networkidle');
    await page.getByRole('textbox', { name: 'Name' }).fill('Ana');
    await page.getByRole('textbox', { name: 'Price' }).press('Enter');
    await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused();
  });

  test('what the server says of no field shows in the summary, and goes away once it is right', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/text-field');
    await page.waitForLoadState('networkidle');
    const form = page.locator('demo-text-field form').nth(0);
    await page.getByRole('textbox', { name: 'Email' }).fill('taken@example.com');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expect(form.locator('fud-summary')).toContainText('That email already has an account.');
    await audit(page);
    await page.getByRole('textbox', { name: 'Email' }).fill('ana@example.com');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await expect(form).toContainText('You are signed up.');
    await expect(form.locator('fud-summary').getByRole('listitem')).toHaveCount(0);
  });

  test('what each form answers stays under it', async ({ page }) => {
    await page.goto('/components/text-field');
    await page.waitForLoadState('networkidle');
    await page.getByRole('textbox', { name: 'Email' }).fill('ana@example.com');
    await page.getByRole('button', { name: 'Sign up' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Luis');
    await page.getByRole('button', { name: 'Book' }).click();
    await expect(page.locator('demo-text-field form').nth(0)).toContainText('You are signed up.');
    await expect(page.locator('demo-text-field form').nth(1)).toContainText('Booked by Luis, for 20 €');
    // It is of what was sent: with something else written, it is not there beside an error.
    await page.getByRole('textbox', { name: 'Name' }).fill('');
    await page.getByRole('button', { name: 'Book' }).click();
    await expect(page.locator('demo-text-field form').nth(1)).toContainText('Fill in this field.');
    await expect(page.locator('demo-text-field form').nth(1)).not.toContainText('Booked by');
    await expect(page.locator('demo-text-field form').nth(0)).toContainText('You are signed up.');
  });
});

test('no field is up until somebody touches it, and each one is told whole before that', async ({ page }) => {
  // Pages where no field has its label outside: one of those is up from the start, and its class with it.
  for (const [path, tag, name] of [
    ['radio', 'fud-radio', 'Shipping'],
    ['cards', 'fud-cards', 'Plan'],
    ['rating', 'fud-rating', 'The service'],
  ] as const) {
    await page.goto(`/components/${path}`);
    await page.waitForLoadState('networkidle');
    const cold = () => page.evaluate((it) => customElements.get(it) === undefined, tag);
    expect(await cold()).toBe(true);
    // Its name and its help are in the HTML: a screen reader needs none of its code.
    const group = page.getByRole('radiogroup', { name });
    await expect(group).toHaveAccessibleDescription(/\S/u);
    await group.getByRole('radio').first().focus();
    await expect.poll(cold).toBe(false);
  }
});

test('a form sent with fields nobody has touched is checked whole, and not sent', async ({ page }) => {
  await page.goto('/components/text-field');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Book' }).click();
  await expect(page.locator('fud-text-field[name="name"]')).toContainText('Fill in this field.');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await expect(page).toHaveURL(/\/components\/text-field$/u);
});

for (const [lang, path, label, keep, empty, short] of [
  ['en', '/components/textarea', 'Notes', 'Keep', 'Fill in this field.', 'It is too short. The minimum is 10.'],
  ['es', '/components/es/textarea', 'Notas', 'Guardar', 'Rellena este campo.', 'Es demasiado corto. El mínimo es 10.'],
] as const) {
  test.describe(`the messages of a field, ${lang}`, () => {
    // The browser speaks another language: what is read is the page's.
    test.use({ locale: 'fr-FR' });
    test('are in the language of the page', async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const field = page.getByRole('textbox', { name: label, exact: true });
      const host = page.locator('fud-textarea[name="notes"]');
      await page.getByRole('button', { name: keep }).click();
      await expect(host).toContainText(empty);
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await field.pressSequentially('abc');
      await page.getByRole('button', { name: keep }).click();
      await expect(host).toContainText(short);
    });
  });
}

test.describe('fud-textarea', () => {
  test('it is told what it is for, grows with what is written, and Enter does not send', async ({ page }) => {
    await page.goto('/components/textarea');
    const message = page.getByRole('textbox', { name: 'Message' });
    await expect(message).toHaveAccessibleDescription('Between 10 and 500 characters.');
    await tabTo(page, message);
    const empty = await message.evaluate((el) => el.offsetHeight);
    await page.keyboard.type('One');
    for (const line of ['Two', 'Three', 'Four', 'Five']) {
      await page.keyboard.press('Enter');
      await page.keyboard.type(line);
    }
    await expect(message).toHaveValue('One\nTwo\nThree\nFour\nFive');
    expect(await message.evaluate((el) => el.offsetHeight)).toBeGreaterThan(empty);
    // All of it is seen: there is nothing to scroll inside.
    expect(await message.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect(page.locator('demo-textarea').getByText('Your message is on its way.')).toHaveCount(0);
  });

  test('the counter follows what is written, says it near the end, and stops nobody', async ({ page }) => {
    await page.goto('/components/textarea');
    const host = page.locator('demo-textarea fud-textarea').first();
    const count = host.locator('data');
    // The server has painted it, before the field is up.
    await expect(count).toHaveText('0 / 500');
    // Told apart from the text of the field: it is not read on every key.
    await expect(count).toHaveAttribute('aria-hidden', 'true');
    const message = page.getByRole('textbox', { name: 'Message' });
    await message.focus();
    await expect(count).toHaveText('0 / 500');
    await message.fill('x'.repeat(100));
    await expect(count).toHaveText('100 / 500');
    await expect(host.getByRole('status')).toBeEmpty();
    await message.fill('x'.repeat(510));
    await expect(count).toHaveText('510 / 500');
    await expect(host.getByRole('status')).toHaveText('510 of 500 characters');
    await expect(message).toHaveValue('x'.repeat(510));
    await audit(page);
  });

  test('a long word breaks, and the page is no wider', async ({ page }) => {
    await page.goto('/components/textarea');
    await page.getByRole('textbox', { name: 'Message' }).fill('x'.repeat(400));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test('empty, each form stops with its message and the focus on the field, and nothing for axe', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/textarea');
    await page.waitForLoadState('networkidle');
    const message = page.getByRole('textbox', { name: 'Message' });
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(message).toBeFocused();
    await expect(message).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('demo-textarea fud-textarea').first()).toContainText('Write your message.');
    const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
    await page.getByRole('button', { name: 'Keep' }).click();
    await expect(notes).toBeFocused();
    await expect(page.locator('fud-textarea[name="notes"]')).toContainText('Fill in this field.');
    await notes.fill('Short');
    await expect(page.locator('fud-textarea[name="notes"]')).toContainText('It is too short. The minimum is 10.');
    await audit(page);
    await notes.fill('Long enough now');
    await page.getByRole('button', { name: 'Keep' }).click();
    await expect(page.getByText('Kept: 15 characters.')).toBeVisible();
  });

  test('what the server says shows in the summary, and once sent the field is empty', async ({ page }) => {
    await page.goto('/components/textarea');
    await page.waitForLoadState('networkidle');
    const message = page.getByRole('textbox', { name: 'Message' });
    const send = page.getByRole('button', { name: 'Send' });
    await message.fill('Are you closed today?');
    await send.click();
    await expect(page.locator('demo-textarea fud-summary')).toContainText('We are closed today.');
    await message.fill('The door is broken.');
    await send.click();
    await expect(page.locator('demo-textarea').getByText('Your message is on its way.')).toBeVisible();
    await expect(message).toHaveValue('');
  });
});

test.describe('fud-checkbox', () => {
  const days = (page: Page) => page.getByRole('group', { name: 'Days we can call you' });

  test('the one that stands for several is neither on nor off, with nobody touching it, and moves them', async ({ page }) => {
    await page.goto('/components/checkbox');
    const all = days(page).getByRole('checkbox', { name: 'All the days' });
    await expect.poll(() => all.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
    await days(page).getByText('All the days').click();
    for (const box of await days(page).getByRole('checkbox').all()) await expect(box).toBeChecked();
    expect(await all.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(false);
    await days(page).getByRole('checkbox', { name: 'Tuesday' }).uncheck();
    await expect.poll(() => all.evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
    await page.getByRole('button', { name: 'Keep' }).click();
    await expect(page.locator('demo-checkbox').getByText('Kept: monday, wednesday.')).toBeVisible();
  });

  test('what has to be accepted stops the form until it is', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/checkbox');
    await page.waitForLoadState('networkidle');
    const terms = page.getByRole('checkbox', { name: 'I accept the terms' });
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(terms).toBeFocused();
    await expect(terms).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('demo-checkbox fud-checkbox').first()).toContainText('Accept the terms to go on.');
    await audit(page);
    await tabTo(page, terms);
    await page.keyboard.press('Space');
    await expect(page.locator('demo-checkbox fud-checkbox').first()).not.toContainText('Accept the terms to go on.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('demo-checkbox').getByText('Your order is on its way.')).toBeVisible();
  });
});

// What the browser gives a group of radios of its own, given by a component that holds them.
for (const [path, first, words, thanks] of [
  ['radio', /^At home/, 'Choose how you want to get it.', 'Your order is on its way.'],
  ['cards', /^Basic/, 'Choose a plan.', 'Your plan is on.'],
  ['rating', '1 of 5', 'Give the food a mark.', 'Thank you for your opinion.'],
] as const) {
  test(`fud-${path} stops its form until one is chosen, with the keyboard alone`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/components/${path}`);
    await page.waitForLoadState('networkidle');
    const form = page.locator('.live form').first();
    const group = form.getByRole('radiogroup');
    const one = group.getByRole('radio', { name: first });
    await form.getByRole('button', { name: 'Send' }).click();
    await expect(one).toBeFocused();
    await expect(group).toHaveAttribute('aria-invalid', 'true');
    await expect(group).toContainText(words);
    await audit(page);
    await page.keyboard.press('Space');
    await expect(one).toBeChecked();
    await expect(group).not.toContainText(words);
    await page.keyboard.press('ArrowDown');
    await expect(one).not.toBeChecked();
    await form.getByRole('button', { name: 'Send' }).click();
    await expect(form.getByText(thanks)).toBeVisible();
  });
}

test('fud-segmented changes the page, and in a form it sends the one chosen', async ({ page }) => {
  await page.goto('/components/segmented');
  const live = page.locator('.live');
  await live.getByRole('radio', { name: 'Month' }).click();
  await expect(live.getByText('Your appointments of this month.')).toBeVisible();
  await live.getByRole('radio', { name: 'L', exact: true }).click();
  await live.getByRole('button', { name: 'Keep' }).click();
  await expect(live.getByText('Kept: l.')).toBeVisible();
});

test('fud-rating only to show is an image, and the mark can be taken back', async ({ page }) => {
  await page.goto('/components/rating');
  const live = page.locator('.live');
  await expect(live.getByRole('img', { name: '4.3 of 5' })).toBeVisible();
  const form = live.locator('form').last();
  await form.getByRole('radio', { name: 'No rating' }).click();
  await form.getByRole('button', { name: 'Keep' }).click();
  await expect(form.getByText('Kept: -.')).toBeVisible();
});

test('fud-fieldset names its fields, and says what is wrong with all of them', async ({ page }) => {
  await page.goto('/components/fieldset');
  const days = page.getByRole('group', { name: 'Days you are in' });
  const form = page.locator('.live form');
  await form.getByRole('button', { name: 'Keep' }).click();
  await expect(days.getByText('Choose one day at least.')).toBeVisible();
  // Its fields are the page's, and the group shows them: they are looked for where they are written.
  await form.getByRole('checkbox', { name: 'Monday' }).click();
  await form.getByRole('button', { name: 'Keep' }).click();
  await expect(form.getByText('Kept: monday.')).toBeVisible();
});

test('a label of the page is the only one of its field, and pressing it reaches it', async ({ page }) => {
  for (const [path, id] of [['text-field', 'phone'], ['textarea', 'delivery'], ['search', 'order-code'], ['switch', 'news'], ['checkbox', 'call']]) {
    await page.goto(`/components/${path}`);
    await page.waitForLoadState('networkidle');
    const field = page.locator(`#${id}`).locator('input, textarea');
    await expect(page.locator(`#${id}`).locator('label')).toHaveCount(0);
    await page.locator(`label[for="${id}"]`).click();
    const box = path === 'switch' || path === 'checkbox';
    if (box) await expect(field).toBeChecked();
    // WebKit gives no focus to a box that is pressed, with fudic or without it.
    if (!box || test.info().project.name !== 'webkit') await expect(field).toBeFocused();
  }
});

test('a rule of the page reaches the button inside the one that sends and the one that resets', async ({ page }) => {
  for (const path of ['submit', 'reset']) {
    await page.goto(`/components/${path}`);
    const tag = `fud-${path}`;
    // The style is put where the component is: a part is reached from the tree that holds it.
    await page.locator(tag).first().evaluate((el, name) => {
      const style = document.createElement('style');
      style.textContent = `${name}::part(button) { border-radius: 1px }`;
      (el.getRootNode() as ShadowRoot).append(style);
    }, tag);
    await expect(page.locator(tag).first().getByRole('button')).toHaveCSS('border-radius', '1px');
  }
});

test('what is written in fud-text-field before its code comes stays, and so it does when it is painted again', async ({ page }) => {
  await page.route(/\/ui\/h\//u, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await page.goto('/components/text-field');
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('Ana');
  await page.waitForLoadState('networkidle');
  await expect(name).toHaveValue('Ana');
  await page.getByRole('button', { name: 'Book' }).click();
  await expect(page.locator('fud-text-field[name="name"]')).toContainText('Ana has already booked.');
  await expect(name).toHaveValue('Ana');
});

test('the eye that Edge draws in a password is not there', async ({ page }) => {
  test.skip(test.info().project.name !== 'edge', 'only Edge draws it');
  await page.goto('/components/text-field');
  // Its style cannot be read, so this asks for the rule: a browser drops the one it does not take.
  const rules = await page
    .locator('demo-password fud-text-field')
    .evaluate((el) => el.shadowRoot!.adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)));
  expect(rules.filter((rule) => rule.includes('::-ms-reveal') && rule.includes('display: none'))).toHaveLength(1);
});

test('a password is shown and hidden with the keyboard, and what is written stays', async ({ page }) => {
  await page.goto('/components/text-field');
  const field = page.locator('demo-password input');
  await field.fill('secret');
  await field.press('Tab');
  await expect(page.getByRole('button', { name: 'Show password' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field).toHaveAttribute('type', 'text');
  const hide = page.getByRole('button', { name: 'Hide password' });
  await expect(hide).toBeFocused();
  await expect(field).toHaveValue('secret');
  await audit(page);
  await hide.press('Enter');
  await expect(field).toHaveAttribute('type', 'password');
  await expect(field).toHaveValue('secret');
});

test.describe('fud-text-field, with its label outside', () => {
  test('the label names it and takes the focus into it', async ({ page }) => {
    await page.goto('/components/text-field');
    const phone = page.locator('#phone input');
    await expect
      .poll(() => phone.evaluate((el) => ((el as unknown as { ariaLabelledByElements: readonly Element[] | null }).ariaLabelledByElements ?? []).map((by) => by.textContent)))
      .toEqual(['Phone (optional)']);
    await page.locator('label[for="phone"]').click();
    await expect(phone).toBeFocused();
  });
});

test.describe('fud-error', () => {
  test('its field is described by it, and with no message there is nothing', async ({ page }) => {
    await page.goto('/components/error');
    const day = page.getByLabel('Day of the visit');
    await expect(day).toHaveAccessibleDescription('Choose a date after today.');
    await day.fill('2999-01-01');
    // Where a date is written as text, as in the WebKit of Playwright, it is chosen on leaving it.
    await day.blur();
    await expect(day).toHaveAccessibleDescription('');
    await expect(page.locator('fud-error')).toBeHidden();
  });

  // What listens, and what brings the components up: the date is chosen before one or the other is in.
  for (const piece of ['hydrate', 'start']) {
    test(`a date chosen before core/${piece} arrives is heard`, async ({ page }) => {
      let release = (): void => undefined;
      const chosen = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(`**/core/${piece}.js`, async (route) => {
        await chosen;
        await route.continue();
      });
      await page.goto('/components/error', { waitUntil: 'commit' });
      const day = page.getByLabel('Day of the visit');
      await day.fill('2999-01-01');
      // Where a date is written as text, as in the WebKit of Playwright, it is chosen on leaving it.
      await day.blur();
      release();
      await expect(day).toHaveAccessibleDescription('');
      await expect(page.locator('fud-error')).toBeHidden();
    });
  }
});

test.describe('a gesture before the runtime arrives', () => {
  /** The page with `core/<piece>` on its way until the answer is called. */
  const held = async (page: Page, piece: string, url: string): Promise<() => void> => {
    let release = (): void => undefined;
    const arrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/core/${piece}.js`, async (route) => {
      await arrived;
      await route.continue();
    });
    await page.goto(url, { waitUntil: 'commit' });
    return release;
  };

  for (const piece of ['hydrate', 'start']) {
    test(`a button pressed before core/${piece} arrives is pressed once`, async ({ page }) => {
      const release = await held(page, piece, '/components/text-field');
      const show = page.getByRole('button', { name: /show/iu }).first();
      await show.click();
      release();
      // Pressed twice, it would be back where it was.
      await expect(page.getByRole('button', { name: /hide/iu }).first()).toBeVisible();
      await expect(page.locator('input[type=password]')).toHaveCount(0);
    });

    test(`a box ticked before core/${piece} arrives is ticked once`, async ({ page }) => {
      const release = await held(page, piece, '/components/checkbox');
      const box = page.getByRole('checkbox', { name: 'I accept the terms' });
      const before = await box.isChecked();
      await box.click();
      release();
      await expect(box).toBeChecked({ checked: !before });
      await page.waitForTimeout(300);
      await expect(box).toBeChecked({ checked: !before });
    });
  }

  test('a link works though the runtime never arrives', async ({ page }) => {
    await page.route('**/core/hydrate.js', () => undefined);
    await page.goto('/components/error', { waitUntil: 'commit' });
    // Inside a component, `ui-nav`, that will not come up.
    await page.locator('ui-nav a[href="/components/button"]').click();
    await expect(page).toHaveURL(/\/components\/button/u);
  });
});

test.describe('fud-icon', () => {
  test('with a label it is an image with that name, and without one nobody hears it', async ({ page }) => {
    await page.goto('/components/icon');
    const example = page.locator('fud-icon-example');
    await expect(example.getByRole('img', { name: 'In stock' })).toBeVisible();
    // Every other one is out of what a screen reader reads, with all it has inside.
    await expect(example.locator('fud-icon:not([aria-hidden="true"])')).toHaveCount(1);
  });
});

test.describe('fud-spinner', () => {
  /** The properties that move in the ring: what the graphics card draws by itself, or the page has work to do. */
  const moving = (page: Page): Promise<string[]> =>
    page.locator('fud-spinner').first().evaluate((el) =>
      el.shadowRoot!.querySelector('.ring')!.getAnimations().flatMap((one) =>
        (one.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame).filter((name) => ['transform', 'opacity', 'rotate'].includes(name))),
      ),
    );

  test('with a label it is told as a progress bar, and the others are not heard', async ({ page }) => {
    await page.goto('/components/spinner');
    const example = page.locator('fud-spinner-example');
    await expect(example.getByRole('progressbar', { name: 'Loading' })).toBeVisible();
    await expect(example.getByRole('progressbar')).toHaveCount(1);
  });

  test('it turns, and with less motion it fades instead', async ({ page }) => {
    await page.goto('/components/spinner');
    expect(new Set(await moving(page))).toEqual(new Set(['transform']));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(new Set(await moving(page))).toEqual(new Set(['opacity']));
  });
});

test.describe('fud-progress', () => {
  test('the bar goes on with each month, nothing moves under it, and its end is said', async ({ page }) => {
    await page.goto('/components/progress');
    const demo = page.locator('demo-progress');
    const bar = demo.getByRole('progressbar', { name: 'Report of the first six months' });
    const button = demo.getByRole('button', { name: 'Prepare the report' });
    await expect(bar).toHaveAttribute('value', '0');
    const before = await button.boundingBox();
    await button.click();
    await expect(bar).toHaveAttribute('value', '0.5');
    await expect(demo.getByText('50%', { exact: true })).toBeVisible();
    expect(await button.boundingBox()).toEqual(before);
    await expect(demo.getByText('The report is ready.')).toBeVisible();
    await expect(bar).toHaveAttribute('value', '1');
  });

  test('in Spanish its percentage is written as in Spanish', async ({ page }) => {
    await page.goto('/components/es/progress');
    await expect(page.locator('demo-progress fud-progress').first().locator('.value')).toHaveText(/^\s*0\s%\s*$/u);
  });
});

test.describe('fud-file', () => {
  /** An image a browser opens, of one pixel. */
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const photo = (name: string) => ({ name, mimeType: 'image/png', buffer: PIXEL });

  test('the photos are sent, the list is emptied, and the next ones are there', async ({ page }) => {
    await page.goto('/components/file');
    const demo = page.locator('demo-file');
    const field = demo.locator('input[type="file"]');
    await field.setInputFiles([photo('kitchen.png'), photo('roof.png')]);
    await expect(demo.locator('canvas[data-drawn]')).toHaveCount(2);
    await demo.getByRole('button', { name: 'Send' }).click();
    await expect(demo.getByRole('progressbar', { name: 'kitchen.png, going up' })).toBeVisible();
    await expect(demo.getByText('Photos received: 2.')).toBeVisible();
    await expect(demo.getByRole('listitem')).toHaveCount(0);
    await field.setInputFiles([photo('door.png')]);
    await expect(demo.locator('canvas[data-drawn]')).toHaveCount(1);
    await demo.getByRole('button', { name: 'Take out door.png' }).click();
    await expect(field).toBeFocused();
  });

  test('it knows the limits of its form, that the page does not repeat', async ({ page }) => {
    await page.goto('/components/file');
    const field = page.locator('demo-file input[type="file"]');
    await expect(field).toHaveAttribute('accept', 'image/*');
    await expect(field).toHaveJSProperty('required', true);
    await field.setInputFiles(Array.from({ length: 10 }, (_, at) => photo(`${at}.png`)));
    await expect(page.locator('demo-file').getByText('There are 2 too many: the limit is 8.')).toHaveCount(2);
    await page.locator('demo-file').getByRole('button', { name: 'Take out 0.png' }).click();
    await expect(page.locator('demo-file').getByText('There is 1 too many: the limit is 8.')).toHaveCount(1);
  });

  test('one that is not an image says it, in Spanish too, and is not sent', async ({ page }) => {
    await page.goto('/components/es/file');
    const demo = page.locator('demo-file');
    await demo.locator('input[type="file"]').setInputFiles({ name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
    await expect(demo.getByText('Este tipo de fichero no va aquí.')).toBeVisible();
    await demo.getByRole('button', { name: 'Enviar' }).click();
    await expect(demo.getByText('Aquí solo van imágenes.')).toBeVisible();
    await expect(demo.getByRole('listitem')).toHaveCount(1);
  });
});

test.describe('fud-dialog', () => {
  /** What the example says of the answer: the code of the page has a status of its own. */
  const answer = (page: Page): Locator => page.locator('fud-dialog-example p[role="status"]');

  const opened = async (page: Page): Promise<Locator> => {
    await page.goto('/components/dialog');
    const trigger = page.getByRole('button', { name: 'Delete…' });
    await tabTo(page, trigger);
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('alertdialog', { name: 'Delete the project?' });
    await expect(dialog).toBeVisible();
    return dialog;
  };

  /** Whether the focus is inside the dialog, through every shadow root on the way. */
  const focusInside = (page: Page): Promise<boolean> =>
    page.evaluate(() => {
      const path: Element[] = [];
      for (let at = document.activeElement; at !== null; at = at.shadowRoot?.activeElement ?? null) path.push(at);
      const host = document.querySelector('fud-dialog-example')!.shadowRoot!.querySelector('fud-dialog')!;
      const dialog = host.shadowRoot!.querySelector('dialog')!;
      return path.some((el) => dialog.contains(el) || (el.parentElement === host && el.slot === 'actions'));
    });

  test('Enter opens it with the focus inside, Escape closes it, and the focus goes back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const dialog = await opened(page);
    expect(await focusInside(page)).toBe(true);
    await audit(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Delete…' })).toBeFocused();
    await expect(answer(page)).toHaveText('Nothing was deleted.');
  });

  test('the answer is reached with Tab, closes it, and is told', async ({ page }) => {
    const dialog = await opened(page);
    await tabTo(page, dialog.getByRole('button', { name: 'Close' }));
    await tabTo(page, page.getByRole('button', { name: 'Delete', exact: true }));
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(answer(page)).toHaveText('Deleted.');
  });

  test('the cross closes it, and answers nothing', async ({ page }) => {
    const dialog = await opened(page);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(answer(page)).toHaveText('Nothing was deleted.');
  });

  test('the sheet has nothing for axe, and a press outside closes it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/dialog');
    await page.getByRole('button', { name: 'Open it there' }).click();
    const sheet = page.getByRole('dialog', { name: 'Share' });
    await expect(sheet).toBeVisible();
    await audit(page);
    await page.mouse.click(5, 5);
    await expect(sheet).toBeHidden();
  });

  test('a form inside: the focus on its first field, and Enter sends it and closes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/components/dialog');
    await page.getByRole('button', { name: 'Invite…' }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Invite someone' });
    const email = page.getByRole('textbox', { name: 'Email' });
    await expect(email).toBeFocused();
    await audit(page);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(dialog).toBeVisible();
    await expect(email).toBeFocused();
    // The server says no: it stays open, and tells it.
    await email.fill('ana@example.com');
    await email.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Ana is already in the project.');
    await audit(page);
    // Closed without sending, it opens clean.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Invite…' }).press('Enter');
    await expect(email).toHaveValue('');
    await expect(page.locator('fud-dialog-example .problem')).toBeEmpty();
    await email.fill('bob@example.com');
    await email.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(answer(page)).toHaveText('Invited: bob@example.com');
  });
});

test.describe('the fields that hold a value of their own', () => {
  const said = (page: Page, demo: string, at = 0): Locator => page.locator(`${demo} form`).nth(at).locator('p[role=status]');
  const send = async (page: Page, demo: string, button: string): Promise<void> => page.locator(demo).getByRole('button', { name: button, exact: true }).click();
  const open = async (page: Page, path: string): Promise<void> => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/components/${path}`);
    await page.waitForLoadState('networkidle');
  };

  test('fud-select stops its form until one is chosen, and sends it', async ({ page }) => {
    await open(page, 'select');
    const country = page.getByRole('combobox', { name: 'Country' });
    await send(page, 'demo-select', 'Save');
    await expect(country).toHaveAttribute('aria-invalid', 'true');
    await expect(country).toBeFocused();
    await audit(page);
    await country.selectOption('pt');
    await send(page, 'demo-select', 'Save');
    await expect(said(page, 'demo-select')).toHaveText('Saved: pt, at 16:00.');
    await send(page, 'demo-select', 'Keep');
    await expect(said(page, 'demo-select', 1)).toHaveText('Kept: en.');
  });

  test('fud-number sends numbers, and says its limit', async ({ page }) => {
    await open(page, 'number');
    const guests = page.getByRole('spinbutton', { name: 'Guests' });
    await guests.fill('12');
    await send(page, 'demo-number', 'Book');
    await expect(guests).toHaveAttribute('aria-invalid', 'true');
    await audit(page);
    await guests.fill('4');
    await page.getByRole('button', { name: 'More: Paid in advance' }).click();
    await send(page, 'demo-number', 'Book');
    await expect(said(page, 'demo-number')).toHaveText(/^Booked for 4, with 0?\.5 € in advance\.$/u);
    await send(page, 'demo-number', 'Keep');
    await expect(said(page, 'demo-number', 2)).toHaveText('Kept: 2.');
  });

  test("fud-number as a stepper is a basket, and its button goes off at the limit", async ({ page }) => {
    await open(page, "number");
    const bread = page.getByRole("spinbutton", { name: "Bread, 3 €" });
    const less = page.locator("demo-number fud-number .step").filter({ has: page.locator("fud-button") });
    await page.getByRole("button", { name: "Less: Bread, 3 €" }).click();
    await page.getByRole("button", { name: "Less: Bread, 3 €" }).click();
    await expect(bread).toHaveValue("0");
    await expect(less.and(page.locator("[inert]"))).toHaveCount(1);
    await audit(page);
    await page.getByRole("button", { name: "More: Cheese, 7 €" }).click();
    await send(page, "demo-number", "Order");
    await expect(said(page, "demo-number", 1)).toHaveText("Ordered: 2 things, 14 €.");
  });

  test("fud-cards with several sends the list, and puts the rest off once there are enough", async ({ page }) => {
    await open(page, "cards");
    await send(page, "demo-cards", "Add");
    await expect(page.getByRole("checkbox", { name: /^Breakfast/u })).toBeFocused();
    await audit(page);
    for (const name of ["Breakfast", "Parking", "A cot"]) await page.getByRole("checkbox", { name: new RegExp(`^${name}`, "u") }).check();
    await expect(page.getByRole("checkbox", { name: /^Leave later/u })).toBeDisabled();
    await send(page, "demo-cards", "Add");
    await expect(said(page, "demo-cards", 1)).toHaveText("Added: breakfast, parking, cot.");
  });

  test('fud-date sends a date, and the server answers with it', async ({ page }) => {
    await open(page, 'date');
    const form = page.locator('demo-date form').first();
    const input = (at: number): Locator => form.locator('fud-date').nth(at).locator('input');
    await send(page, 'demo-date', 'Book');
    await expect(input(0)).toHaveAttribute('aria-invalid', 'true');
    await audit(page);
    await input(0).fill('2027-01-15');
    await input(1).fill('18:30');
    await input(2).fill('2027-01-14T09:15');
    await input(3).fill('2027-02');
    await send(page, 'demo-date', 'Book');
    await expect(said(page, 'demo-date')).toHaveText('Booked: January 15, 2027, at 18:30.');
    await send(page, 'demo-date', 'Keep');
    await expect(said(page, 'demo-date', 1)).toHaveText('Kept: 1990-05-17.');
  });

  test('fud-slider sends what is seen, moved or not', async ({ page }) => {
    await open(page, 'slider');
    await send(page, 'demo-slider', 'Search');
    await expect(said(page, 'demo-slider')).toHaveText('Rooms up to 20 km, from 20 to 80 €.');
    const from = page.getByRole('slider', { name: 'From: Price' });
    await from.press('ArrowRight');
    await expect(from).toHaveAttribute('aria-valuetext', '25 €');
    const distance = page.getByRole('slider', { name: 'Distance' });
    await distance.press('Home');
    await send(page, 'demo-slider', 'Search');
    await expect(distance).toHaveAttribute('aria-invalid', 'true');
    await audit(page);
    await distance.press('End');
    await send(page, 'demo-slider', 'Search');
    await expect(said(page, 'demo-slider')).toHaveText('Rooms up to 50 km, from 25 to 80 €.');
    await send(page, 'demo-slider', 'Keep');
    await expect(said(page, 'demo-slider', 1)).toHaveText('Kept: from 10 to 14.');
  });

  test('fud-color takes a code written in any way, and refuses what is no colour', async ({ page }) => {
    await open(page, 'color');
    const buttons = page.getByRole('textbox', { name: 'Colour of the buttons', exact: true });
    await buttons.fill('red');
    await send(page, 'demo-color', 'Save');
    await expect(buttons).toHaveAttribute('aria-invalid', 'true');
    await audit(page);
    await buttons.fill('0F8');
    await send(page, 'demo-color', 'Save');
    await expect(said(page, 'demo-color')).toHaveText('Saved: #00ff88.');
    await send(page, 'demo-color', 'Keep');
    await expect(said(page, 'demo-color', 1)).toHaveText('Kept: #141413.');
  });
});

test.describe('fud-search', () => {
  const demo = (page: Page): Locator => page.locator('demo-search');

  test('the list follows what is written, says how many there are, and the cross brings them all back', async ({ page }) => {
    await page.goto('/components/search');
    const field = page.getByRole('searchbox', { name: 'Product', exact: true });
    const status = demo(page).locator('p[role=status]').first();
    await expect(status).toHaveText('8 products');
    await field.pressSequentially('shoes');
    await expect(status).toHaveText('2 products');
    await expect(demo(page).getByRole('listitem')).toHaveText(['Running shoes', 'Red shoes']);
    await audit(page);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await expect(status).toHaveText('8 products');
    await field.fill('zzz');
    await expect(status).toHaveText('0 products');
    await expect(demo(page).getByRole('listitem')).toHaveText(['No product matches. Try another word.']);
  });

  test('while the server thinks, a spinner takes the place of the magnifier, and the list stays', async ({ page }) => {
    let answer = (): void => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(/findProducts/u, async (route) => {
      await answered;
      await route.continue();
    });
    await page.goto('/components/search');
    const search = demo(page).locator('fud-search').first();
    await search.getByRole('searchbox').pressSequentially('boots');
    await expect(search.locator('fud-spinner')).toBeVisible();
    await expect(search.getByRole('progressbar', { name: 'Searching' })).toBeVisible();
    await expect(search.locator('fud-icon').first()).toBeHidden();
    await expect(demo(page).getByRole('listitem')).toHaveCount(8);
    answer();
    await expect(demo(page).getByRole('listitem')).toHaveText(['Hiking boots']);
    await expect(search.locator('fud-spinner')).toHaveCount(0);
  });

  test('in a form of fudic it is asked for, and Enter sends it', async ({ page }) => {
    await page.goto('/components/search');
    const field = page.getByRole('searchbox', { name: 'Name of the product' });
    await demo(page).getByRole('button', { name: 'Count' }).click();
    await expect(field).toBeFocused();
    await expect(demo(page).locator('form fud-search')).toContainText('Write what you are looking for.');
    await audit(page);
    await field.fill('red');
    await field.press('Enter');
    await expect(demo(page).locator('form p[role=status]')).toHaveText('1 product found.');
  });

  test('the search of a site goes to its results, in the language of the page', async ({ page }) => {
    for (const [lang, name, said] of [['', 'The whole shop', 'You searched for'], ['es/', 'Toda la tienda', 'Has buscado']] as const) {
      await page.goto(`/components/${lang}search`);
      const field = page.getByRole('search', { name }).getByRole('searchbox');
      await field.fill('red shoes');
      await field.press('Enter');
      await expect(page).toHaveURL(new RegExp(`/components/${lang}search/results\\?q=red(\\+|%20)shoes$`, 'u'));
      await expect(page.getByRole('main')).toContainText(said);
      await expect(page.getByRole('main').getByRole('listitem')).toHaveText(['Red shoes']);
    }
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the search of a site works the same', async ({ page }) => {
      await page.goto('/components/search');
      const field = page.locator('demo-search fud-search input[name=q]');
      await field.fill('socks');
      await field.press('Enter');
      await expect(page).toHaveURL(/\/components\/search\/results\?q=socks$/u);
      await expect(page.locator('main li')).toHaveText(['Wool socks']);
    });
  });
});

test.describe('fud-code', () => {
  const first = (page: Page): Locator => page.locator('demo-code .part').first();
  const box = (page: Page, at: number): Locator => page.getByRole('group', { name: 'Code' }).getByRole('textbox').nth(at);
  /** With the mouse itself: in WebKit, Playwright takes a field this deep for one that is covered. */
  const press = async (page: Page, target: Locator): Promise<void> => {
    await target.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await target.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
  };

  test('written key by key, the server is asked with the last one, and says it is right', async ({ page }) => {
    await page.goto('/components/code');
    await press(page, box(page, 0));
    await page.keyboard.type('471100');
    await expect(first(page).locator('p[role=status]')).toHaveText('The code is right.');
    await audit(page);
  });

  test('a wrong one is told in its field, and goes away when it is put right', async ({ page }) => {
    await page.goto('/components/code');
    await page.waitForLoadState('networkidle');
    await press(page, box(page, 0));
    await page.keyboard.insertText('999-999');
    await expect(first(page).locator('fud-code')).toContainText('That is not the code.');
    await expect(first(page).locator('p[role=status]')).toHaveText('');
    await audit(page);
    // The same one again: it is told again.
    await press(page, box(page, 5));
    await page.keyboard.press('9');
    await expect(first(page).locator('fud-code')).toContainText('That is not the code.');
    await press(page, box(page, 0));
    await page.keyboard.insertText('471 100');
    await expect(first(page).locator('fud-code')).not.toContainText('That is not the code.');
    await expect(first(page).locator('p[role=status]')).toHaveText('The code is right.');
  });

  test('a code pasted before the runtime arrives is not lost', async ({ page }) => {
    let release = (): void => undefined;
    const arrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/core/start.js', async (route) => {
      await arrived;
      await route.continue();
    });
    await page.goto('/components/code', { waitUntil: 'commit' });
    await press(page, box(page, 0));
    await page.keyboard.insertText('471100');
    release();
    await expect(first(page).locator('p[role=status]')).toHaveText('The code is right.');
    await expect(box(page, 5)).toHaveValue('0');
  });

  test('in a form of fudic, empty it stops it and says it, the server refuses a wrong one, and letters are capitals', async ({ page }) => {
    await page.goto('/components/code');
    const form = page.locator('demo-code form');
    const voucher = page.getByRole('group', { name: 'Voucher' }).getByRole('textbox');
    await form.getByRole('button', { name: 'Redeem' }).click();
    await expect(form.locator('fud-code')).toContainText('Write the voucher.');
    await expect(voucher.first()).toBeFocused();
    await page.keyboard.type('aaaaa');
    await form.getByRole('button', { name: 'Redeem' }).click();
    await expect(form.locator('fud-code')).toContainText('There is no voucher like that.');
    await audit(page);
    await press(page, voucher.first());
    await page.keyboard.insertText('k7-qx2');
    await expect(voucher.nth(4)).toHaveValue('2');
    await expect(voucher.first()).toHaveValue('K');
    await form.getByRole('button', { name: 'Redeem' }).click();
    await expect(form.locator('p[role=status]')).toHaveText('Your voucher is redeemed.');
  });
});
