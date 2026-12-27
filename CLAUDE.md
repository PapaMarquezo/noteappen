# Noteappen

An iPad web app that shows and transposes notes and chord sheets, with a shared library in Firebase.
Served by GitHub Pages from the branch `gh-pages` (this one). The owner writes in Norwegian (Bokmål).

- Sources are in `kilde/`. The files in the root are what the site serves; build them, do not edit them by hand:
  `python3 -I kilde/bygg.py`
- Settings for Firebase: `kilde/src/config.js`. The database rules: `kilde/src/firestore.rules`.
- The repository is public: never commit songs, PDFs, backup files or passwords.
- Readability comes first. The note view should look like the owner's MuseScore files.
- Feedback on one song applies to all of them: find what is wrong in general, fix it as a rule (never by hand for
  that song), and add a check in `kilde/test/` so it does not come back.
- Chord sheet: takes about as much of the page as the notes of the same song do. A bar with many chords may be
  wider than the others. Header (circled verse figures included), key box, tempo and time signature match the notes.
- A− and A+ make the signs of the chord sheet smaller or larger. The bars per line follow, and it may take more
  pages. The size is kept for each song on the device; «Auto» is the size that puts the song best on one page.
- Rehearsal marks and section names look alike everywhere: bold, in a circle (a letter or a number) or in a shape
  with fully round ends (a longer name). Never like the key box, which is squarer with rounded corners.
- Keys are written short: `B♭`, `Gm` (no "dur" or "moll").
- Chord names are the same on the chord sheet as in the notes. «Enkel» only changes a chord where that makes it
  easier to read. A chord in brackets above another is an alternative, and is on the chord sheet too.
- The chords of a line stand level, and ties and slurs stay at their notes.
- Notes that can fit one page, by drawing the lines closer and then shrinking a little, are not split over two.
- After a change to the service worker or `local.js`, check that a refresh still brings the new version.
- Push only when the owner asks: a push changes the live site.
