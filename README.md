# Virtual Titration Lab

An interactive browser-based acid–base titration simulator. Add NaOH and follow the solution pH, indicator color, liquid level, and titration curve as the experiment progresses.

## Features

- Titrate hydrochloric acid or acetic acid with sodium hydroxide
- Calculate pH using strong-acid equilibrium and a numerical weak-acid charge balance
- Compare phenolphthalein, methyl orange, and bromothymol blue
- Explore a 3D-styled burette and Erlenmeyer flask, including a top-down solution view
- Follow the pH–volume curve and the indicator transition range
- Practice with an equivalence-point challenge, unknown samples, and a drop-by-drop volume log
- Switch between light and dark themes and English, Romanian, or Russian interface text

## Run locally

Open `index.html` in a modern browser. The app uses Chart.js from a CDN when available and falls back to a native canvas renderer if the library cannot load.

## Project files

- `index.html` — application structure
- `styles.css` — responsive layout, themes, and animations
- `app.js` — chemistry calculations and interactions

## Chemistry model

Calculations assume 25 °C and `Kw = 1 × 10⁻¹⁴`. Acetic acid uses `Ka = 1.8 × 10⁻⁵`.
