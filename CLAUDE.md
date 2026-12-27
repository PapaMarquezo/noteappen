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
- Chord sheet: a long song (32 bars or more) fills the page. A short one does not need to.
- After a change to the service worker or `local.js`, check that a refresh still brings the new version.
- Push only when the owner asks: a push changes the live site.
