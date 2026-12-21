import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tailwind-merge reads any `text-*` class it does not know as a colour. The two
// size names the app adds in globals.css (@theme `--text-13`, `--text-figure`)
// have to be declared here, or `cn("text-13", "text-foreground")` drops one of
// the two. Add a name here whenever a `--text-*` size is added to the theme.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["13", "figure"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
