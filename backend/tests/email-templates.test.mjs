import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../supabase/templates/${name}.html`, import.meta.url), 'utf8');

for (const [name, link] of [
  // The app verifies the invitation when the password is saved, so opening the link does not consume it.
  ['invite', '{{ .RedirectTo }}#invite={{ .TokenHash }}'],
  ['recovery', '{{ .ConfirmationURL }}'],
]) {
  test(`${name} email has one working link and an image that mail clients can show`, () => {
    const html = read(name);
    assert.deepEqual([...html.matchAll(/href="([^"]*)"/g)].map(match => match[1]), [link]);
    const images = [...html.matchAll(/src="([^"]*)"/g)].map(match => new URL(match[1]));
    assert.equal(images.length, 1);
    assert.equal(images[0].protocol, 'https:');
    assert.match(images[0].pathname, /\.png$/);
    assert.ok(existsSync(new URL(`../../frontend/public${images[0].pathname}`, import.meta.url)));
  });
}
