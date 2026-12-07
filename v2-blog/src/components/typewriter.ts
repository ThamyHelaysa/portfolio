import { typewriter } from "../_helpers/typewriter.ts";

// Types every `[data-typewriter]` in document order (#224). Must load before
// user-fake-id.js: it defers that element's reveal, which has to happen before
// the element upgrades.
void typewriter([...document.querySelectorAll<HTMLElement>("[data-typewriter]")]);
