# build-a-software-factory

**Can your agent run the playbook? Software Factories.** A talk at the Thessaloniki AI Builders Meetup, 14 December 2026.

[![The title slide: Can your agent run the playbook? Software Factories](docs/images/slides.jpg)](https://alxb1t.github.io/build-a-software-factory/)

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

## The demo app

**Thessaloniki Bites**, a street food delivery menu in Next.js, in [`app/`](app/): the app the factory works on.
Its bugs and features are the [issues](https://github.com/alxb1t/build-a-software-factory/issues).

![Thessaloniki Bites: the menu page](docs/images/app.jpg)

```sh
cd app
npm install
npm run dev      # open the URL it prints
npm test
```

The dish photos are from [Pexels](https://www.pexels.com), credited in
[`app/public/photos/CREDITS.md`](app/public/photos/CREDITS.md).
