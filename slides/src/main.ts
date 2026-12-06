import Reveal from "reveal.js";
import Markdown from "reveal.js/plugin/markdown";
import Notes from "reveal.js/plugin/notes";
import "reveal.js/reset.css";
import "reveal.js/reveal.css";
import "reveal.js/theme/moon.css";
import "./style.css";
import { renderDiagram, type DiagramConfig } from "./diagram";
import { oneTask } from "./diagrams/one-task";
import { sdlc } from "./diagrams/sdlc";

// Each part of the talk is one Markdown file in src/parts, read in file-name order.
// Inside a file, a line of `---` starts a new slide and `Note:` starts the speaker notes.
const parts = import.meta.glob<string>("./parts/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

// A slide shows a diagram with a line `<!-- diagram: <file> <mode> -->`: the SVG in src/diagrams, and a mode,
// "build" to step through it or a role mode from the diagram's config.
const diagramSources = import.meta.glob<string>("./diagrams/*.svg", { query: "?raw", import: "default", eager: true });
const diagramConfigs: Record<string, DiagramConfig> = { "sdlc-base": sdlc, "one-task": oneTask };

function withDiagrams(markdown: string): string {
  return markdown.replace(/<!-- diagram: ([\w-]+) ([\w-]+) -->/g, (_, name: string, mode: string) => {
    const source = diagramSources[`./diagrams/${name}.svg`];
    const config = diagramConfigs[name];
    if (!source || !config) throw new Error(`No diagram named ${name}`);
    const svg = renderDiagram(source, config, mode).replace(/\r?\n/g, " ");
    return `<div class="diagram mode-${mode}">${svg}</div>`;
  });
}

const slides = document.querySelector<HTMLElement>(".reveal .slides");
if (!slides) throw new Error("index.html has no .reveal .slides element");

for (const path of Object.keys(parts).sort()) {
  const section = document.createElement("section");
  section.setAttribute("data-markdown", "");
  section.setAttribute("data-separator", "\\r?\\n---\\r?\\n");
  section.setAttribute("data-separator-notes", "^Note:");
  const template = document.createElement("textarea");
  template.setAttribute("data-template", "");
  template.textContent = withDiagrams(parts[path]);
  section.append(template);
  slides.append(section);
}

Reveal.initialize({
  hash: true,
  slideNumber: "c/t",
  plugins: [Markdown, Notes],
});
