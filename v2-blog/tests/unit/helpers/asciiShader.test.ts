import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { ASCII_RULES_GLSL } from "../../../src/_helpers/asciiShader.ts";

const IMPORT = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g;

/** Every package (bare specifier) a module reaches through its relative imports. */
function packagesReachedFrom(file: string, seen = new Set<string>(), packages = new Set<string>()): Set<string> {
  if (seen.has(file)) return packages;
  seen.add(file);
  for (const [, from, bare] of readFileSync(file, "utf8").matchAll(IMPORT)) {
    const specifier = from ?? bare;
    if (specifier.startsWith(".")) packagesReachedFrom(resolve(dirname(file), specifier), seen, packages);
    else packages.add(specifier);
  }
  return packages;
}

describe("shared ASCII shader rules", () => {
  it.each(["src/_helpers/asciiShader.ts", "src/_helpers/webgl.ts"])("%s pulls in neither three.js nor Lit", (file) => {
    const heavy = [...packagesReachedFrom(resolve(file))].filter((name) => /^(three|lit|@lit)(\/|$)/.test(name));
    expect(heavy).toEqual([]);
  });

  it("can tell when a module does pull in three.js or Lit", () => {
    expect(packagesReachedFrom(resolve("src/components/book-3d-scene.ts"))).toContain("three");
    expect(packagesReachedFrom(resolve("src/components/book-3d.ts"))).toContain("lit");
  });

  it("samples no textures (each caller samples in its own GLSL dialect)", () => {
    expect(ASCII_RULES_GLSL).not.toMatch(/\btexture(2D)?\s*\(|sampler/);
  });
});
