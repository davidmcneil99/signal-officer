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

## Scores and the leaderboard

Every copy of the game keeps your ten best arcade games on the device. The website also has a leaderboard,
shared by everyone who plays there. Only arcade scores go on it: the campaign and the drill have no board.
The Android app, and a copy run from a folder, have no shared board. They show YOUR BEST GAMES instead.

**Signing.** After your first arcade game that scores, the website asks you to sign your report with a call
sign. You key it in morse, and an alphabet chart is on the card. Stop for 1.2 seconds to end a letter. RUB OUT
takes back a letter and SEND signs. TYPE INSTEAD gives an ordinary text box. A
keyed call sign is letters only. A typed one can also have digits and single spaces. Ten characters is the
most. The call sign is remembered on the device, and CHANGE CALL SIGN on the leaderboard changes it.

SKIP goes on without signing, and you are asked again after the next game that scores. What is sent is always
the best game kept on the device, so skipping does not lose it. A device that cannot store a call sign is
never asked for one.

**What is kept.** The board holds one row for each call sign: its best game. A row is the call sign, the
score, the wave reached, the units destroyed, the best streak, the version of the scoring rules and the time
it arrived. The game sends nothing else about you. As with any web request, the database's host (Google) still
sees your IP address and the ordinary browser headers. A score made without a connection waits on the device. It
is sent when the game is next opened, or the leaderboard is next looked at, with a connection.

### Setting up a board

The scores live in a Cloud Firestore database, in a Firebase project on the free plan. There are no accounts
and there is no server to run. You need Node.js and Python on your computer, and a terminal. "The top folder"
below is the one this README is in. To give your own copy a board:

1. In the [Firebase console](https://console.firebase.google.com/), make a project with a Firestore database in
   it. Note the project's id.
2. Install the Firebase command line tool, from any folder: `npm install -g firebase-tools`
3. Sign in with the Google account that owns the project, from any folder: `firebase login`. It opens a browser.
4. In `web/site.json`, put the project's id under `board`, as `project`. Leave `collection` as it is. Without a
   `board` entry the site has no shared board.
5. Publish the rules in `web/firestore.rules`. Go into the `web` folder (`cd web`) and run
   `firebase deploy --only firestore:rules --project <project-id>`. This replaces any rules the project has.
6. Go back to the top folder (`cd ..`) and check the board: `node web/check_board.mjs <project-id>`. It writes one
   row, reads it back and removes it.
7. In the top folder, build the site: `npm run build:site`

**One rules file serves two games.** This board shares its Firebase project with another game, Taller Than
Trees. A project has only one set of rules, and publishing replaces all of it. So `web/firestore.rules` holds
the rules of both games, and the same file belongs in both repositories. Never publish a file with only one
game's rules: the other game's board would stop working.

### What the board cannot do

- **It cannot tell a real score from a made-up one.** The rules refuse a score that is too high for its wave
  and units destroyed. They cannot prove that the game was played. Anyone who reads this code can send a score.
- **Call signs are public, and nobody checks them first.** Someone can sign with a rude word. The owner of the
  Firebase project can delete a row in the Firebase console.
- **A call sign belongs to whoever uses it.** Two players with the same one share a row.
- **Changing your call sign leaves the old row on the board.** Your best game is offered again under the new one.
- **Both games share one free daily allowance.** If it runs out, both boards go quiet until the next day. The
  free plan cannot run up a bill.
- **One name is reserved.** `ZZ PROBE` is the row that `web/check_board.mjs` uses. Anyone can write or remove
  it. The game never shows it in the table, but it is still counted. While it is there, "N call signs on the
  board" is one too many, and a place can be one lower than it should be.

## What is in here

| Path | What it is |
|---|---|
| `index.html`, `src/`, `lib/` | The game: plain JavaScript modules, drawn with Three.js (carried in `lib/`). |
| `docs/` | The website that GitHub Pages serves. It is built from the game by `web/build_site.py`; do not edit it by hand. |
| `web/` | The website builder, its icons and link-preview picture, the leaderboard's database rules, and tests of the built site and of the board. |
| `app/` | The Android app: a small shell that shows the same game full screen from files packed inside it, and its build script. |
| `tests/` | Tests of the morse keyer, the drill, the campaign rules, the leaderboard (`board`, `callsign`, `boardSheet`), its database rules (`rules`) and the built website. |

## Working on it

```
npm run serve          # the game at http://localhost:8377
npm test               # every test
npm run build:site     # rebuilds docs/
npm run test:site      # opens the built site on a phone-sized screen, online and offline; needs Playwright
npm run test:layout    # the strip at the top against the corner buttons, on touch screens of many sizes; needs Playwright
npm run test:board     # the leaderboard's rules and code, against a local Firestore emulator
npm run test:site:board  # the site test, and signs for scores by touch, against the same emulator
```

Run these in the top folder. The last two need the Firebase command line tool. The current firebase-tools needs
Java 25. They use a made-up project id, `demo-so`, and never touch the real board. `npm run test:site` blocks
every request to it. It takes the board's project id from `web/site.json`, so it works for a copy with its own.

The Android app is built with `python app/build_apk.py`, which needs the Android SDK build tools and a JDK.
The key that signs the app is not in this repository, so a build made elsewhere is signed with a new key and
cannot be installed over an existing copy of the app.

## Credits

- [Three.js](https://threejs.org/), MIT licence. The licence text travels with the game in `docs/licences/`.
