# build-a-software-factory

**Can your agent run the playbook? Software Factories.** A talk at the Thessaloniki AI Builders Meetup, 14 December 2026.

## The slides

The slides are in [reveal.js](https://revealjs.com/), one Markdown file per part of the talk in
[`slides/src/parts/`](slides/src/parts/).

```sh
cd slides
npm install
npm run dev      # open the URL it prints; press S for the speaker notes
npm run build    # a static site in slides/dist
```

Online: <https://alxb1t.github.io/build-a-software-factory/>, deployed by
[`.github/workflows/slides.yml`](.github/workflows/slides.yml) on every push that touches `slides/`.
