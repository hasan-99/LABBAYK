import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/keyboard-reveal.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { revealMove, keyboardPad } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

// A phone 800 high: header to 92, the page from 92 down, the keyboard's top at 480.
// The page did not shrink enough: it still reaches 570, so 90 of it sits behind the keyboard.
const page = { scrollTop: 92, scrollHeight: 478, keyboardTop: 480 };
assert.equal(keyboardPad(page), 90 + 24, 'room for the hidden part of the page');
assert.equal(keyboardPad({ scrollTop: 92, scrollHeight: 388, keyboardTop: 480 }), 24, 'a page that already ends at the keyboard only gets the air');

// a field half behind the keyboard (the phone field in the address form) rises fully above it
const cut = revealMove({ ...page, fieldTop: 470, fieldHeight: 52 });
assert.equal(cut, 470 + 52 - (480 - 32));
assert.ok(470 - cut + 52 <= 480 - 32, 'after the move the whole field is above the keyboard with air under it');

// a field fully behind the keyboard
const hidden = revealMove({ ...page, fieldTop: 520, fieldHeight: 52 });
assert.equal(520 - hidden + 52, 480 - 32);

// a field already in clear view is left alone
assert.equal(revealMove({ ...page, fieldTop: 200, fieldHeight: 52 }), 0);
assert.equal(revealMove({ ...page, fieldTop: 392, fieldHeight: 52 }), 0, 'within the air margin: no nudge');

// the multi-line order field: only its first 150 need to show
const tall = revealMove({ ...page, fieldTop: 400, fieldHeight: 300 });
assert.equal(400 - tall + 150, 480 - 32);

// room for a confirm button under the field, but the top of the field never leaves the page
const withButton = revealMove({ ...page, fieldTop: 430, fieldHeight: 56, extra: 84 });
assert.equal(430 - withButton + 56 + 84, 480 - 32);
const tight = revealMove({ scrollTop: 300, scrollHeight: 270, keyboardTop: 480, fieldTop: 420, fieldHeight: 150, extra: 84 });
assert.equal(420 - tight, 300 + 12, 'stops when the field reaches the top of the page');

// a field that belongs to another page is ignored
assert.equal(revealMove({ ...page, fieldTop: 20, fieldHeight: 52 }), 0);
assert.equal(revealMove({ ...page, fieldTop: 1200, fieldHeight: 52 }), 0);

// when the page really ends at the keyboard, its own bottom is the limit
assert.equal(revealMove({ scrollTop: 92, scrollHeight: 300, keyboardTop: 480, fieldTop: 360, fieldHeight: 52 }), 360 + 52 - (392 - 32));

console.log('keyboard reveal: ok');
