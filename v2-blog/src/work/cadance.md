---
title: "A language, not a library"
permalink: /work/cadence/
description: "Three products, six themes, and one 'primary' shipping in three different teals. This is how we stopped choosing between Figma and code and gave every layer an owner and a check."
case:
  index: "01"
  client: "Stretto (via CI&T)"
  year: "2026"
  role: "Senior UX Engineer as design system owner"
  scope: "Tokens - Components - Figma <> code - AI agents"
  numbers:
    - "6 themes"
    - "139 contract slots"
    - "19 components"
    - "248 interaction tests"
  fullPost: ""
tags:
    - tokens
    - components
    - figma
    - AI/LLM
---

Around April 2026, the design system had three primary colors. Not three brands with three primaries; that part is on purpose. But one brand, one "primary", three slightly different teals scattered throughout different resources: one in the legacy CSS, one in the Figma variables, one in the MUI theme. All three were shipping.

<!-- page -->

Fixing it meant changing how we worked, and how we used AI, for the products already on the system, the ones coming, and one that had already left. I looked at what the community was doing and narrowed it down to two approaches: Figma as the single source of truth (with Code Connect, MCP and plugins), or code as the source, documented in Storybook.

Neither approach was wrong, but they weren't solving the same problem, and treating them as rivals was the mistake. Figma is how a designer describes what the product should do; code is how an engineer describes where it runs.

So I didn't discard either. Instead, I connected them, and made the connection explicit enough for AI to follow without drifting from either side. With the system layered, intent on one side and engineering on the other, connected and checked, designers and engineers can both fail faster: a mistake shows up in one layer and gets caught before it spreads.

<!-- page -->

## Lots of sources, none agreeing

Cadence is the design system at Stretto. Three products ship their own theme on it, in light and dark; others should be on it and aren't, or drifted away while solving their problems on their own. In March 2026 it had almost no governance: nobody could say where anything lived, most documentation was in Storybook, and the Figma side was barely used. Finding or building with anything in it was a pain.

Anyone looking to work with the DS would find its components, tokens and documents in three separate places:

- **Figma** had semantic color tokens that code mostly didn't use.
- **Code** had hundreds of variables, some pointing at raw palettes or using hardcoded values.
- **A prototyping tool** that rebuilt its own version of the system from our source, with token files that were hard to maintain. (It has since been retired.)

Each one, though different, wasn't intrinsically wrong; they were connected in the wrong way.

<!-- page -->

## Connect them all we must

Picking code or Figma wasn't the answer, because code is only one way to materialize intent, and in Stretto's case some products had already picked a different one. I'm an advocate for design systems that aren't bound to how they're implemented. So I separated what the brand owns from what the code owns, and tied them together, so products on different stacks can speak the company's brand language without rewriting themselves.

I stopped asking _"what's the source of truth?"_ and started asking _"how does one system serve many products without drifting, and stay readable enough that AI doesn't hallucinate the basics?"_ The answer was four layers, each with one owner and one check:

<!-- page -->

| Layer | Owner | How it's checked |
|---|---|---|
| Brand (token values, contrast) | Figma / design | the build refuses to emit; contrast gate |
| Anatomy (variants, parts) | Figma component | property mirror in CI |
| API (names, props, defaults) | mapping and schema | review gate |
| Mechanics (keyboard, focus, ARIA)¹ | the engine + the platform | interaction tests |

¹ Focus, keyboard and ARIA aren't design decisions to refine; they're standards to follow. So they live in the engineering layer, and each implementation follows them in its own way: React today, something else tomorrow.

Brand, anatomy and API are the language every product shares. Mechanics stay with each implementation. A fourth product, with no theme of its own, proves it: it uses none of our components and still ships the Stretto brand through the contract's Chakra connector, with the same accessibility gate and versioned tokens as everyone else.

**We provide the language. You own the brand.**

<!-- page -->

## How it's done
 
**Brand.** Figma owns the values, out loud. Our plan can't read variables over the API, so the designer exports them and the export is committed verbatim. Generators turn it into a contract of **139 slots** for every theme, and legacy variables became pointers to that contract. When a value changes in Figma, a legacy component nobody has touched in ages repaints too. That's how one brand ended up with one teal. Contrast is checked inside the same build: a new or worse failing pair stops it.

**Anatomy.** All our checks read code; none read Figma. So we mirrored the property definitions of **53 Figma components** into the repo, and a CI check, with no token and no network, compares them with the code mappings and schemas. If Figma adds, removes or renames a variant, the check says who has to move. Its first run found a DatePicker property Figma had replaced, which had made every DatePicker snippet wrong. From "can the API even read this?" to a gate in CI took two days.

**API.** Every `/next` component ships as a bundle: the component, its variants, a Zod schema, stories, docs, tests and its Figma mapping. **19 so far.** Names come from Figma; props, values and defaults come from a decision a person approved.

**Mechanics.** Behavior comes from the engine (Base UI) and the platform, and it's covered by **248 interaction tests in CI**. The schema carries accessibility rules too: an icon-only Button without a label fails validation.

**The bridge.** Code Connect and an MCP server I built on top of Cadence are how AI sees all four layers at once: the new components through Code Connect, and the legacy ones that don't have a `/next` version yet through the MCP.

<!-- page -->

## People and agents

Agents propose, people decide, CI enforces. A decision only exists once a person ratifies it. CI fails any change where a property the Figma mirror declares doesn't exist in the component.. The checks are what make agent output trustworthy, not the prompt.

## Trial by fire

On December 2, I took a single screen, dense with nested components, that a designer had prototyped in Claude and exported to Figma, and asked an agent to build it. It read the design through Figma's MCP server and Code Connect, and through the MCP server I built on Cadence, which also handed it the legacy components. It rebuilt the screen using only Cadence components.

It flagged three gaps, mostly missing documentation on Figma components, and left them as comments. Each comment came to me first; I kept the real gaps and passed those to the designer. It was a test and the first of several. The AI didn't fix itself, but it told each layer where the system had failed it, and each owner fixed their part.

<!-- page -->

## Outcomes

- **One primary per brand**, everywhere: legacy, Figma and the new components.
- **Six themes** from a single contract, with a contrast check that blocks any new or worse failing pair.
- **53 Figma components** mirrored and checked in CI; the first run caught a silent bug that had made every DatePicker snippet wrong.
- **A fourth product on Chakra** ships the brand through the contract, without our components.
- **Names move both ways:** in two days, the designer closed eight gaps on the Figma side; code closed four by shipping props Figma added.

## What's still open

Visual parity is checked by eye on pull requests; Chromatic only runs on merges to main, within the free plan's snapshot limit. Figma changes are caught at the next manual refresh, not when they happen. Twelve contrast pairs are still waiting on design. This list should get shorter.

Adoption is a migration, not a switch: one product runs a very old legacy version, one is still being designed, and one is moving from legacy components to `/next`.

<!-- page -->

## Reflection

A design system that only works through its own components is a library. One that products can speak without them, and that people and agents can both read, is a language. The question that got us there wasn't technical: who owns this? Once each layer had an owner and a check, the machinery was mostly bookkeeping, and the agents had something to follow besides guesses.

That's what I mean by building what AI needs to know about your design system.

<!-- [Read the full story →](fullPost) once the long post is out. -->
