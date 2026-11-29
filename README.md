# Pinball

A quiet, typographic pinball game. One original table, three balls.
Built with plain HTML, CSS and JavaScript. No build step, no dependencies.

[Play Now](https://iamyvj.github.io/pinball)

The table is called **Meridian**: an observatory themed layout with bumpers, drop targets,
a spinner, a saucer, rollover lanes and slingshots. All art, layout, names and code are original.

## How to play

- Hold **Space** to pull the plunger, release to launch. A fuller pull launches harder.
- Keep the ball alive with the flippers. You have **3 balls**; the first 8 seconds of each ball are saved if it drains.
- **S T A R** lanes: light all four to raise the bonus multiplier (up to ×5). Flippers rotate the lit lanes.
- **Phases** (the four targets on the left): clear the bank for a bonus and a higher multiplier.
- **Orrery**: shoot the right-hand lane to spin it. **Comet**: the saucer holds the ball briefly and pays out.
- **Surveys** are the current goal shown mid-table. Complete them to rise through the ranks
  (Observer, Surveyor, Navigator, Astronomer). Reaching Astronomer, or 1,000,000 points, earns one extra ball.
- Nudge the table if you must, but nudge too often and it **tilts**.

## Controls

| Action | Keyboard | Touch |
| ------ | -------- | ----- |
| Flippers | Z / Left arrow, / / Right arrow | On-screen buttons, or tap either half of the table |
| Launch | Hold Space or Down, release | Hold the centre button, release |
| Nudge | Q left, E right, C up | n/a |
| Pause | P or Esc | Pause link |
| Mute | M | Sound link |

## Features

- Fixed-timestep physics with substeps (no tunnelling), moving flippers that transfer their motion to the ball.
- Light and dark themes (follows your system, with a manual toggle). Best score, theme and sound saved in `localStorage`.
- Responsive, crisp on high-DPI screens. Respects `prefers-reduced-motion`. Tiny synthesized sound effects.
- Auto-pauses when the tab loses focus.

Dev flag: `?debug` shows FPS and exposes `window.__pinball` for scripted tests.

## Tech

Plain HTML/CSS/JS on a `<canvas>`. Table geometry is data in [`table.js`](table.js); the engine is [`script.js`](script.js).
Fonts: Fraunces and IBM Plex Mono via Google Fonts.
[GoatCounter](https://www.goatcounter.com) provides a privacy-friendly pageview count; the game plays the same if it is blocked.

## License

[MIT](LICENSE)
