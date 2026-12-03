# Tap Trainer — iPhone typing practice

A mobile web app for practicing typing on an iPhone-style keyboard that records
**exactly where every tap lands**, so you can see whether "I hit the right key
but it typed the one next to it" is your aim or the keyboard.

Live: https://jza103.github.io/iphone-typing-practice/

## Why a custom keyboard?

Web pages can't see where your finger touches the native iOS keyboard. So the
app draws its own keyboard, measured from an iPhone 11 dark-mode screenshot
(414 pt wide: 34.7 pt keys, 6 pt gaps, 45 pt rows, 11 pt row gaps, predictive
bar and emoji/mic row). Every tap logs its x/y, the key you needed and the key
that registered.

## Features

- **Practice**: sentences or row drills, live WPM / accuracy / misses. A wrong
  key doesn't advance, so each tap has a clear intended key. Accuracy counts
  each letter once: taps made while stuck on a letter don't count again (and
  aren't logged to the tap map, since you were aiming at the next letter).
- **Aim misses vs spelling slips**: a wrong tap that lands within one key width
  of the key you needed is an aim miss (red). One that lands further away, like
  "m" for the second "o" in "tommorrow", is a spelling slip (orange): the word
  still counts as missed and gets retyped, but the tap is left out of the tap
  map, aim offsets and weak letters.
- **Retype misses** (off, 1×, 2×, 3×, 5×): finish a word with a miss in it and
  that many copies are added right after it. A miss inside a copy adds one more.
- **Weak spots**: tracks the letters and words you miss. Anything missed more
  than 10% of the time in your recent tries (last 10 for a word, last 40
  first-try taps for a letter) is "weak": Sentences picks sentences containing
  weak spots more often and sometimes tacks a few weak words on the end, until
  you type them cleanly enough that they drop off. The Weak spots tab lists
  them, and you can practice just your weak words, just your weak letters, or
  tap one to practice only that.
- **Tap map → Last exercise**: shows only the taps from your most recent
  exercise (a run of prompts in one mode and hand). After a letter drill it
  shows only the drilled letters. "See tap map" at the end of a prompt opens
  this view.
- **Progress**: charts of speed (WPM), accuracy, aim misses vs spelling
  slips per 100 letters, average distance from key center, and weak-letter
  count, by day or by exercise, for the current hand or all hands. Built from
  the tap log, so existing history is included. Tap a chart for exact values,
  or open the table view.
- **Keyboard: iOS keyboard** (Practice tab): type the same prompts in a real
  text box with the phone's own keyboard. There's no tap map (a page can't see
  touches on the native keyboard), but each keystroke is logged separately
  (localStorage `typing-trainer.native.v1`) with the iOS Predictive setting you
  report and whether autocorrect was on in the box. A wrong letter is counted
  once and doesn't go in; predictions and autocorrect swaps are undone. A
  wrong letter touching the needed key is an aim miss, anything further a
  spelling slip. **Progress → Compare both** puts the two keyboards side by
  side (all-time table, split by iOS settings, most-missed letters, and
  speed/accuracy/aim-miss charts), so you can see whether iOS's predictive key
  resizing helps or hurts you.
- **Typing with: Left thumb / Both / Right thumb**: every tap is tagged with the
  mode you're in, and the tap map, aim offsets and weak spots are kept
  separately per mode, so practice adapts to how you're typing.
- **Prediction bar** toggle: the bar above the keys is part of this app's
  keyboard (mimicking iOS QuickType); turn it off and the keys move up.
- **Show my taps**: a dot flashes exactly where each touch landed — green for a
  hit, red for a miss with the key you needed outlined.
- **Tap map**: every tap drawn relative to the key you meant, keys tinted by
  miss rate, a marker for your average landing point per key, your overall aim
  bias ("6.9 pt right, 5.0 pt low"), your most common slips, and a per-key
  table. Tap a key to zoom in on it. Back up, restore or clear data.

Keys register on release at the release point and the gaps between keys belong
to the nearest key, like iOS. iOS additionally resizes hidden hit areas based
on the word it predicts, which this trainer deliberately doesn't do, so it
measures your raw aim.

Data stays in your browser's localStorage on that device.

## On your iPhone

Open the live link in Safari, then Share → **Add to Home Screen** for a
full-screen app with no Safari toolbar.

### Updates and your data

The app shows its build ("Build 14 · a1b2c3d · Dec 3, 5:21 AM") at the bottom
of Practice and Tap map. When a newer build is deployed, a blue "New version
available" banner appears (checked on launch, whenever you switch back to the
app, and every 5 minutes); tap it to reload. Updates never touch your data.

All history (taps, word stats, settings) lives in the browser's localStorage
on the phone. A Home Screen app has its own storage, separate from Safari's.
Nothing is uploaded. **Back up** on the Tap map saves everything to one JSON
file (on iPhone via the share sheet, e.g. Save to Files) and **Restore** merges
a backup back in without duplicating anything. Removing the
Home Screen icon deletes that storage.

## Develop

No build step or dependencies: plain HTML, CSS and ES modules.

```sh
npm start   # serves on http://localhost:8000
npm test    # node:test unit tests + a Playwright touch test if Playwright is installed
```

Pushes to `main` run the tests and deploy to GitHub Pages
(Settings → Pages → Source: **GitHub Actions**).
