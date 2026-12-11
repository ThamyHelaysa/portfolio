---
title: "Making the oldest brand findable"
permalink: /work/interfocus/
description: "Interfocus had the most established name in its market and little visibility. I redesigned and built its website as the first step of a repositioning, with search and speed as goals from the brief."
case:
  index: "02"
  client: "Interfocus"
  year: "2024"
  role: "Design, front-end, motion and copy"
  scope:
    - Website redesign
    - SEO
    - Next.js
    - Framer Motion
  numbers:
    - "Lighthouse 45 → 90+"
    - "SEO 100"
    - "A former client back in ~3 months"
  live: "https://www.interfocus.com.br/"
  fullPost: ""
---


Interfocus makes software for internet service providers. It was the oldest and most established brand in its market, and it had little visibility outside its client base. The company decided to reposition itself, and the website was the first step.

I designed and built the new site. I also wrote the copy, chose the photographs and directed them, and made every animation. A photographer took the pictures.

## The brief

The brief was about position in the market, more than about looks. I studied the competitors and how they presented themselves. The site had to make a well-known name visible to people searching for what Interfocus sells.

I was also leading a brand redesign at the time, and the company later paused it. The site has its own visual language, separate from both the old brand and the paused new one.

## Search as a goal

The search goal came before the design. The brand had to show up at the top of Google for the keywords of its sector.

I used a paid SEO platform to export the data as CSV files:

- keyword gaps between Interfocus and its competitors;
- the most searched terms in the sector;
- the keywords where competitors ranked most often;
- the traffic channels that brought visitors to each site.

That data shaped the page structure and the copy. Each section answers a search that people in the sector make. The page title now names what the company sells: "Sistema para Provedores de Internet". The archived 2024 page had only the company name as its title.

## Speed as a goal

Speed was a goal from the brief too, and it drove the technical choices:

- **Next.js with server-side rendering**, so the first view arrives ready.
- **Images in good resolution, sized for each device**, with lazy loading below the fold.
- **Animation with Framer Motion and CSS only.** I added no other motion library, and each animation has a purpose.

The old site ran on Bootstrap 2 and jQuery, with 15 stylesheets and several plugins. Its HTML declared no language. The new site declares `pt-BR` and loads two font families. Lighthouse went from 45 on the old site to over 90 on the new one.

## The design system, for context

Before the site, I built the front-end of the Interfocus design system. I turned the Figma components into React and used an SVG sprite for the company's large set of custom icons. About 20 applications use it. The website has its own look and uses none of those components.

## Outcomes

- **Launched in mid-2024.**
- **PageSpeed (desktop, December 2026):** Performance 96, Accessibility 90, Best Practices 96, SEO 100.
- **A former client came back through the contact form about three months after launch.** The message arrived in the company inbox, and it went on to the right team.

## Reflection

Search and speed were in the brief from the start, so every choice had to serve them. The site was the first public step of the repositioning, and three months later it brought a client back.
