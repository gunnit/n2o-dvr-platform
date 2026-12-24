import { defineConfig, globalIgnores } from "eslint/config";
// eslint-config-next stays at 16.3.0 while `next` is 16.4.6, on purpose. The 16.4
// config brings eslint-plugin-react-hooks 7.1, which reports 54 errors in code
// that predates it (48 of them react-hooks/set-state-in-effect). Move the two
// together with that clean-up, not before.
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// A colour utility with a hand-typed hex: `text-[#64748d]`, `hover:bg-[#F6F9FC]/60`.
const HEX_COLOUR_CLASS = "-\\[#[0-9a-fA-F]{3,8}\\]";
const HEX_COLOUR_MESSAGE =
  "Use a theme token (src/app/globals.css @theme), e.g. text-muted-foreground or border-border, instead of a hex colour typed into the class name.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Colours come from the theme tokens. 1,239 hand-typed hex classes in 66
    // shades had piled up by the layout audit of 18 Dec 2026; the last of
    // them were moved to tokens with that work, and this keeps new ones out.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: `Literal[value=/${HEX_COLOUR_CLASS}/]`, message: HEX_COLOUR_MESSAGE },
        {
          selector: `TemplateElement[value.raw=/${HEX_COLOUR_CLASS}/]`,
          message: HEX_COLOUR_MESSAGE,
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
