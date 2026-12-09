---
title: "A language, not a library"
permalink: /work/cadence/
description: "Cadence lived in three places that disagreed, with almost no governance. We stopped choosing between Figma and code and gave every layer an owner and a check."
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
---

<<<<<<< HEAD
Cadence is the design system at Stretto. In March 2026, it lived in three places that disagreed, and it had almost no governance. Nobody could say where anything lived. Products that should have used it didn't, or drifted away while they solved their problems on their own.

Fixing it meant changing how we worked and how we used AI. The change had to serve the products already on the system, the ones coming, and one that had already left. I looked at what the community was doing and narrowed the options to two approaches. One treats Figma as the single source of truth, with Code Connect, MCP and plugins. The other treats code as the source and documents it in Storybook.

Both approaches work, and they solve different problems, but treating them as rivals was the mistake. A designer uses Figma to describe what the product should do. An engineer uses code to describe where it runs.
=======
Around April 2026, the design system had three primary colors. Not three brands with three primaries; that part is on purpose. But one brand, one "primary", three slightly different teals scattered throughout different resources: one in the legacy CSS, one in the Figma variables, one in the MUI theme. All three were shipping.

<!-- page -->

Fixing it meant changing how we worked, and how we used AI, for the products already on the system, the ones coming, and one that had already left. I looked at what the community was doing and narrowed it down to two approaches: Figma as the single source of truth (with Code Connect, MCP and plugins), or code as the source, documented in Storybook.
>>>>>>> feat/v2-book-layout

So I kept both and connected them. I made the connection explicit enough for AI to stay consistent with both sides. Now the design system has layers, with intent on one side, engineering on the other and checks between them. Designers and engineers can both fail faster, because a check catches a mistake in its own layer before it spreads.

<!-- page -->

## Three sources that disagreed

Anyone who worked with the system found its components, tokens and documents in three separate places:

- **Figma** had semantic color tokens that code mostly didn't use, and the team barely opened it.
- **Code** had hundreds of variables. Some pointed at raw palette values, and some were hardcoded. Most documentation lived in Storybook.
- **A prototyping tool** rebuilt its own version of the system from our source, with token files that were hard to maintain. The team has since retired it.

Each source was reasonable on its own. The connections between them were wrong, so finding anything, or building with it, was a pain.

<!-- page -->

## Connect them all we must

Code is only one way to materialize intent, and some Stretto products had already picked a different one. That ruled out picking either code or Figma. I advocate for design systems that stay independent of their implementation. So I separated what the brand owns from what the code owns and tied the two together. Products on different stacks can now use the company's brand language without a rewrite.

I stopped asking _"what's the source of truth?"_ and started asking _"how does one system serve many products without drifting, and stay readable enough that AI doesn't hallucinate the basics?"_ The answer was four layers. Each layer has one owner and one check:

<!-- page -->

| Layer | Owner | How it's checked |
|---|---|---|
| Brand (token values, contrast) | Figma / design | the build refuses to emit; contrast gate |
| Anatomy (variants, parts) | Figma component | property mirror in CI |
| API (names, props, defaults) | mapping and schema | review gate |
| Mechanics (keyboard, focus, ARIA)¹ | the engine + the platform | interaction tests |

¹ Focus, keyboard and ARIA follow published standards, so they leave little for design to decide. They live in the engineering layer, where each implementation applies them in its own way. Today that implementation is React, and later it can be another stack.

Brand, anatomy and API are the language every product shares. Mechanics stay with each implementation. A fourth product shows that this works. It has no theme of its own and uses none of our components. It still ships the Stretto brand through the contract's Chakra connector, with the same accessibility gate and versioned tokens as the other products.

**We provide the language. You own the brand.**

<!-- page -->

## How it's done
 
**Brand.** Figma owns the token values. The designer exports them, and generators turn the export into a contract of **139 slots** per theme that legacy variables also point to. When a value changes in Figma, even legacy components repaint, which is how each brand ended up with one primary color value everywhere. The same build stops on any new or worse contrast failure.

**Anatomy.** We mirror the property definitions of **53 Figma components** in the repo. A CI check compares them with the code mappings and schemas, so when Figma adds, removes or renames a variant, the check says who has to move.

**API.** Each of the **19** `/next` components has a map and a schema. The map lines up every Figma property with what Base UI provides, with a legacy equivalent, or with a hand-built prop. The schema holds the real TypeScript props. I make the calls the map can't, such as Button rendering a link through `render` in place of `asChild`.

**Mechanics.** Base UI and the platform provide the behavior, and CI runs **248 interaction tests** against it. The schema also rejects an icon-only Button without a label.

**The bridge.** AI reads all four layers through Code Connect for the new components, and through an MCP server I built on Cadence, which also serves the legacy ones.

<!-- page -->

## People and agents

Agents propose changes, people make the decisions, and CI enforces them. A decision only exists once a person ratifies it. CI fails a change when the component lacks a property that the Figma mirror declares. Only the checks make agent output trustworthy.

## Trial by fire

On December 2, I gave an agent a single screen to build. A designer had prototyped it in Claude and exported it to Figma, and it was dense with nested components. The agent read the design through Figma's MCP server and Code Connect. It also used the MCP server I built on Cadence, which gave it the legacy components. It rebuilt the screen using only Cadence components.

The agent flagged three gaps as comments. Most of them were missing documentation on Figma components. Each comment came to me first, and I passed the real gaps to the designer. It was a test, and the first of several. The AI did not fix itself. It reported where the system had failed it in each layer, and each owner fixed their part.

<!-- page -->

## Outcomes

- **One primary per brand** in legacy CSS, Figma and the new components.
- **Six themes** from a single contract, with a contrast check that blocks any new or worse failing pair.
- **53 Figma components** mirrored and checked in CI. The first run caught a silent bug that had made every DatePicker snippet wrong.
- **A fourth product on Chakra** ships the brand through the contract, without our components.
- **Names moved both ways.** In two days, the designer closed eight gaps on the Figma side, and code closed four by shipping props that Figma added.

## What's still open

Reviewers check visual parity by eye on pull requests. Chromatic only runs on merges to main, within the free plan's snapshot limit. The mirror only catches Figma changes at the next manual refresh. Twelve contrast pairs are still waiting on design. This list should get shorter.

Adoption happens as a gradual migration. One product runs a very old legacy version, one is still in design, and one is moving from legacy components to `/next`.

<!-- page -->

## Reflection

A design system that only works through its own components is a library. One that products can speak without those components, and that people and agents can both read, is a language. We got there by asking who owns each part, which is an organizational question more than a technical one. Once each layer had an owner and a check, the machinery was mostly bookkeeping, and the agents had something to follow besides guesses.

That's what I mean by building what AI needs to know about your design system.

_Note: This case covers the decisions and shows few code examples. I left the more detailed engineering decisions out on purpose. A longer post with the code, scripts and checks behind each layer is in progress._

<!-- [Read the full story →](fullPost) once the long post is out. -->
