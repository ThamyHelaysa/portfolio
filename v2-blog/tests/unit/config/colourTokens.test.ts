import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { contrastRatio, hexToRgb, oklabToRgb, rgbToHex, rgbToOklab } from "../../../scripts/covers/palette.ts";

// #261: the colour tokens' WCAG contrast, computed from the CSS as it ships.
// Ramps and the --term-* set live in term-palette.css, the site's semantic
// tokens in global.css, the books shell's copy in terminal.css.

type Theme = "pinky" | "dark";

/**
 * Reads the custom properties one theme block of a CSS file declares.
 *
 * @param file - Path from the project root.
 * @param theme - pinky reads the `:root, :host, html` block, dark the `html.dark` one.
 * @returns Property name → raw value.
 */
function block(file: string, theme: Theme): Record<string, string> {
  const css = readFileSync(file, "utf8").replace(/\s+/g, " ");
  const selector = theme === "dark" ? "html\\.dark" : ":root, :host, html";
  const body = new RegExp(`${selector} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

/**
 * Every token some CSS files give a theme, in cascade order: dark overrides pinky.
 *
 * @param theme - The theme.
 * @param files - Paths from the project root, in load order.
 * @returns Property name → raw value.
 */
function tokensOf(theme: Theme, ...files: string[]): Record<string, string> {
  const themes: Theme[] = theme === "dark" ? ["pinky", "dark"] : ["pinky"];
  return Object.assign({}, ...themes.flatMap((t) => files.map((file) => block(file, t))));
}

/**
 * Resolves a colour value to #rrggbb: var() chains, hex, white/black and
 * `color-mix(in oklab, A p%, B)` (the only mix the palette uses).
 *
 * @param value - A raw CSS value.
 * @param tokens - The theme's tokens.
 * @returns The colour as #rrggbb.
 */
function resolve(value: string, tokens: Record<string, string>): string {
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return resolve(tokens[ref[1]] ?? "", tokens);
  if (value === "white") return "#ffffff";
  if (value === "black") return "#000000";
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  const mix = /^color-mix\(in oklab, (.+) (\d+)%, (.+)\)$/.exec(value);
  if (!mix) throw new Error(`cannot resolve ${value}`);
  const [a, b] = [mix[1], mix[3]].map((part) => rgbToOklab(hexToRgb(resolve(part, tokens))));
  const p = Number(mix[2]) / 100;
  return rgbToHex(oklabToRgb([0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p)) as [number, number, number]));
}

/**
 * Contrast of two tokens in a theme, rounded to two decimals as the issue states it.
 *
 * @param theme - The theme.
 * @param fg - The text token.
 * @param bg - The background token.
 * @returns The WCAG ratio.
 */
function ratio(theme: Theme, fg: string, bg: string): number {
  const tokens = tokensOf(theme, "src/_includes/css/term-palette.css", "src/assets/styles/global.css");
  const value = contrastRatio(hexToRgb(resolve(`var(${fg})`, tokens)), hexToRgb(resolve(`var(${bg})`, tokens)));
  return Math.round(value * 100) / 100;
}

describe("colour tokens (#261)", () => {
  it("pinky, on pink-50: body 14.78, secondary 7.43, muted at least 4.5, links 5.83", () => {
    expect(ratio("pinky", "--color-text-primary", "--color-bg-default")).toBe(14.78);
    expect(ratio("pinky", "--color-text-secondary", "--color-bg-default")).toBe(7.43);
    expect(ratio("pinky", "--color-text-muted", "--color-bg-default")).toBeGreaterThanOrEqual(4.5);
    expect(ratio("pinky", "--color-accent-primary", "--color-bg-default")).toBe(5.83);
  });

  it("dark, on gray-900: body and secondary 7.1, links 7.31", () => {
    expect(ratio("dark", "--color-text-primary", "--color-bg-default")).toBe(7.1);
    expect(ratio("dark", "--color-text-secondary", "--color-bg-default")).toBe(7.1);
    expect(ratio("dark", "--color-accent-primary", "--color-bg-default")).toBe(7.31);
  });

  it("the books shell copies the site's colours, accent included, in both themes", () => {
    for (const theme of ["pinky", "dark"] as const) {
      const site = tokensOf(theme, "src/assets/styles/global.css");
      const books = tokensOf(theme, "src/_includes/css/terminal.css");
      expect(books["--color-accent-primary"], theme).toBeDefined();
      for (const [name, value] of Object.entries(books)) {
        if (name in site) expect(value, `${theme} ${name}`).toBe(site[name]);
      }
    }
  });

  it("the Terminal's text, accent and muted read at 4.5:1 on both its surfaces in dark", () => {
    for (const fg of ["--term-text", "--term-accent", "--term-muted"]) {
      for (const bg of ["--term-bg", "--term-surface"]) {
        expect(ratio("dark", fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
