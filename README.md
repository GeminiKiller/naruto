# Naruto Jutsu

Make a hand sign at your camera and cast the jutsu. Clones of you step out of
the smoke, a water dragon circles you, or you vanish from your room and land
somewhere else. It runs in the browser, on phones and computers, and the video
never leaves your device.

## Run it

Open **https://geminikiller.github.io/naruto/**, press **Start camera** and allow
the camera. The first start downloads about 18 MB. Your browser keeps a copy for
next time.

To run it from your own computer instead, choose **Code → Download ZIP** on
GitHub, unzip it, and double-click `index.html` to open it in Chrome or Edge.

GitHub Pages publishes the link from the branch chosen under **Settings →
Pages**. A push to that branch updates the page about a minute later.

## The jutsu

Hold a sign until the ring around your hand is full.

| Jutsu | Sign | What happens |
|---|---|---|
| **Shadow clone** 影分身の術 | Cross two fingers of each hand | Six clones of you appear and copy your moves a moment later. They cast some jutsu with you, see below |
| **Great fireball** 豪火球の術 | Two fingers of each hand, leaning in until the tips touch | You breathe fire for as long as you hold the sign, up to seven seconds |
| **Flying thunder god** 飛雷神の術 | Two fingers up | You vanish, your empty room stays behind, and you land in the next place |
| **Rasengan** 螺旋丸 | Open palm, either hand | It spins in your hand, and grows if you hold it |
| **Chidori** 千鳥 | Index and little finger up, the others folded | Lightning follows your hand |
| **Sharingan** 写輪眼 | Thumb and index make a ring, the others up | Your own eyes turn red. Make the ring again for the Mangekyo, and once more for the Rinnegan |
| **Nine-tails cloak** 九尾の衣 | Raise a fist | Chakra boils up around you and grows nine tails |
| **Water dragon** 水龍弾の術 | Three fingers up | The room floods, and a dragon circles you before it crashes into the camera |
| **Substitution** 変わり身の術 | Thumbs up | You turn out to be a log. Move while it stands there, and you step out of the smoke somewhere else |

**Clones cast with you.** While they are out, cast the fireball, Rasengan, Chidori,
Sharingan or water dragon, and every clone does the same a moment later. They stay
until you are done, for 25 seconds at most. The other jutsu are yours alone.

The two signs that take both hands also have a version for one: **two fingers
held sideways** for the clones, and **one finger up** for the fireball. The old
fireball sign, both hands clasped with the index fingers up, still works too.

You can also click a jutsu, or use the keyboard:

| Key | Action |
|---|---|
| `1` to `9` | Cast a jutsu |
| `0` | Teleport home |
| `T` | Open the seal trainer |
| `H` | Hide the panels, so only the picture is left |
| `M` | Sound on or off |
| `Esc` | Back |

## On a phone

The camera fills the screen, and the signs are on cards along the bottom. Swipe
to see all nine, or tap a card to cast it without the sign. Every jutsu works
with one hand, so the other one can hold the phone.

- The button with two round arrows switches to the back camera, so you can film
  someone else.
- For teleporting and substitution, lean the phone against something. The app
  has to know what is behind you, and it starts over when the phone moves.

## Teleporting

Each teleport takes you to the next place: the village rooftops, a bamboo grove,
a valley of waterfalls, a snowy shrine, and then home. Click a door under the
picture to go straight to one. On a phone the doors appear once you have left
your room. Every jutsu works there too.

**Step out of view for a second after you start.** The app then sees what is
behind you, so your room is truly empty when you vanish, and your clones get
cleaner outlines. If you skip this, it guesses the part it has not seen.

## Train your own seals

The signs above work without training. To add any of the twelve zodiac seals:

1. Press **Train seals** and pick one.
2. Press **Record**, make the seal while it counts down, and hold it.
3. Choose what it casts.

Record a seal again from another angle to make it surer. Your seals are saved in
this browser. **Save to a file** makes a copy that you can open on another
device. Seals you trained with the first version of this app are carried over.

## If something is off

- **A sign is not recognised.** Keep your whole hand in the picture, with the
  palm or the back of it towards the camera, and hold still for a moment. For a
  sign with two hands, hold them in front of your chest so both stay visible.
- **The wrong jutsu comes.** Fold the fingers that should be down all the way.
- **Boar does not train.** The hand tracker usually cannot see two fists pressed
  together. Use another seal.
- **The first Sharingan takes a moment.** The app fetches an eye tracker of 4 MB
  after the start, in the background.
- **It is slow.** Check that graphics acceleration is on in your browser's
  settings. The app also lowers its picture size by itself when it falls behind.
  If that is not enough, fewer clones cast with you.
- **Too much flashing.** Teleports flash and Chidori flickers. Turn on "reduce
  motion" in your system settings to tone them down.

## Files

| File | What it does |
|---|---|
| `index.html`, `css/` | The page. The fonts are included |
| `js/app.js` | Camera, main loop, panels and trainer |
| `js/vision.js` | Loads and runs the hand, person and eye models |
| `js/seals.js` | Turns hand positions into signs, built in and trained |
| `js/cutout.js` | Cuts you out of the picture and remembers the empty room |
| `js/effects.js` | Clones, fire, teleport, Rasengan and Chidori |
| `js/jutsu.js` | Sharingan, nine-tails cloak, water dragon and substitution |
| `js/places.js` | The four places you can teleport to |
| `js/sound.js` | All sounds, made in the browser with Web Audio |
| `js/seal-art.js` | The drawings of the hand signs |
| `assets/` | The Rasengan and Chidori footage |

There is no build step. Edit a file and reload the page. When you publish a
change, raise the `?v=` number in `index.html`, so nobody gets a mix of old and
new files.

## Credits

- Hand, person and eye tracking: [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision),
  Apache 2.0. It stays on version 0.10.21 because newer releases send usage
  statistics to Google.
- Fonts: Dela Gothic One and M PLUS 1p, SIL Open Font License (`css/OFL.txt`).
