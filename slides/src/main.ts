import Reveal from "reveal.js";
import Markdown from "reveal.js/plugin/markdown";
import Notes from "reveal.js/plugin/notes";
import "reveal.js/reset.css";
import "reveal.js/reveal.css";
import "reveal.js/theme/moon.css";
import "./style.css";

// Each part of the talk is one Markdown file in src/parts, read in file-name order.
// Inside a file, a line of `---` starts a new slide and `Note:` starts the speaker notes.
const parts = import.meta.glob<string>("./parts/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

const slides = document.querySelector<HTMLElement>(".reveal .slides");
if (!slides) throw new Error("index.html has no .reveal .slides element");

for (const path of Object.keys(parts).sort()) {
  const section = document.createElement("section");
  section.setAttribute("data-markdown", "");
  section.setAttribute("data-separator", "\\r?\\n---\\r?\\n");
  section.setAttribute("data-separator-notes", "^Note:");
  const template = document.createElement("textarea");
  template.setAttribute("data-template", "");
  template.textContent = parts[path];
  section.append(template);
  slides.append(section);
}

Reveal.initialize({
  hash: true,
  slideNumber: "c/t",
  plugins: [Markdown, Notes],
});
