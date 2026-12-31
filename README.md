# Signal Officer

A war-room game played on one telegraph key. You sit at a map table as the signal officer of a port under
attack and tap out short orders in morse code. The dots and dashes are always shown; what they spell is only
revealed in English as you finish each letter. Ground, sea and air forces all answer to the same key.

**Play it:** https://davidmcneil99.github.io/signal-officer/

![The map table](docs/og.jpg)

## Playing

**On a phone.** Open the link and turn the phone sideways. The whole screen is the telegraph key: a short
tap is a dot, a longer press is a dash. The brass DROP button under your left thumb lets go of a target.
For full screen, use the browser's "Add to Home screen": the game then opens like an app, and after the first
visit it works without a connection.

**On a PC.** `Space`, `Enter` or a mouse click is the key. `Esc` drops a target, `P` pauses, `M` mutes,
and in the campaign `1` `2` `3` choose the sheet on the desk.

There are three ways in from the title card:

- **Signals drill** teaches the key to someone who has never used morse.
- **Arcade** is the short game: copy the tag on each enemy and the matching guns fire. Hold the port.
- **Campaign** is the long game: request troops on the order form, send them along the road map, shoot from
  the battle map, and take the four gateways. Every order is still keyed in morse. Both sides field the same
  five kinds of unit, painted tin flats on the map: infantry, tanks, A.A. guns, bombers and boats. Each is
  strong against some and weak against others, and the order form shows which. The port's battery can fire
  one barrage at a time. There are four levels: Recruit, Reserve, Regular and Veteran.

## What is in here

| Path | What it is |
|---|---|
| `index.html`, `src/`, `lib/` | The game: plain JavaScript modules, drawn with Three.js (carried in `lib/`). |
| `docs/` | The website that GitHub Pages serves. It is built from the game by `web/build_site.py`; do not edit it by hand. |
| `web/` | The website builder, its icons and link-preview picture, and a test that opens the built site on a phone-sized screen, online and offline. |
| `app/` | The Android app: a small shell that shows the same game full screen from files packed inside it, and its build script. |
| `tests/` | Tests of the morse keyer, the drill, the campaign rules and the built website. |

## Working on it

```
npm run serve          # the game at http://localhost:8377
npm test               # every test
npm run build:site     # rebuilds docs/
npm run test:site      # opens the built site on a phone-sized screen, online and offline; needs Playwright
```

The Android app is built with `python app/build_apk.py`, which needs the Android SDK build tools and a JDK.
The key that signs the app is not in this repository, so a build made elsewhere is signed with a new key and
cannot be installed over an existing copy of the app.

## Credits

- [Three.js](https://threejs.org/), MIT licence. The licence text travels with the game in `docs/licences/`.
