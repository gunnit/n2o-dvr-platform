import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";

// Colours come from the theme tokens in src/app/globals.css, not from hex
// values typed into a class name: 1,239 of them had piled up by the layout
// audit of 18 Dec 2026, in 66 shades. The project's ESLint config flags a new
// one; this test keeps that rule from being dropped or mistyped.

const cwd = fileURLToPath(new URL("..", import.meta.url));
const eslint = new ESLint({ cwd });

async function hexFindings(source) {
  const [result] = await eslint.lintText(source, { filePath: "src/components/probe.tsx" });
  return result.messages.filter(
    (m) => m.ruleId === "no-restricted-syntax" && /theme token/.test(m.message),
  );
}

test("a hex colour typed into a class name is reported", async () => {
  const found = await hexFindings('export const a = "border border-[#e5edf5] text-sm";\n');
  assert.equal(found.length, 1);
});

test("it is reported inside a template literal too", async () => {
  const found = await hexFindings(
    "export const a = (on: boolean) => `rounded ${on ? \"x\" : \"y\"} hover:bg-[#F6F9FC]/60`;\n",
  );
  assert.equal(found.length, 1);
});

test("theme tokens and non-colour arbitrary values pass", async () => {
  const found = await hexFindings(
    'export const a = "border border-border bg-muted text-foreground w-[calc(100%-1px)] text-[13px]";\n',
  );
  assert.equal(found.length, 0);
});

test("a hex in ordinary prose or an id is not mistaken for a class", async () => {
  const found = await hexFindings(
    'export const a = "Vedi la segnalazione #1234 [#abc]";\nexport const b = "#003d74";\n',
  );
  assert.equal(found.length, 0);
});
