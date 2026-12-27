# Noteappen

An iPad web app that shows and transposes notes and chord sheets, with a shared library in Firebase.
Served by GitHub Pages from the branch `gh-pages` (this one). The owner writes in Norwegian (Bokmål).

- Sources are in `kilde/`. The files in the root are what the site serves; build them, do not edit them by hand:
  `python3 -I kilde/bygg.py`
- Settings for Firebase: `kilde/src/config.js`. The database rules: `kilde/src/firestore.rules`.
- The repository is public: never commit songs, PDFs, backup files or passwords.
- Readability comes first. The note view should look like the owner's MuseScore files.
- Push only when the owner asks: a push changes the live site.
