import { typewriter } from "../_helpers/typewriter.ts";

// Home title (#224). Must load before user-fake-id.js: it defers that element's
// reveal, which has to happen before the element upgrades.
document.querySelectorAll<HTMLElement>("[data-typewriter]").forEach((title) => void typewriter(title));
