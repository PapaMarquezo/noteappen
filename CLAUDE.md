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
- Rehearsal marks and section names look alike everywhere: bold, with room round them, in a circle (a letter or a
  number) or in a box with rounded corners (a longer name). The key box has square corners.
- Keys are written short: `B♭`, `Gm` (no "dur" or "moll"). The key is shown on the chord sheet, not on the notes.
- The chords on the line are the ones to play. A chord lifted clearly over the line (with or without brackets or
  italics), and a second chord at the same place, is an alternative: it stands small over the chord on the sheet and
  never takes its place. A small move is only a nudge. An italic chord on the line, alone, is an ordinary chord.
- Chords written under the staff are alternatives, mostly for one of the repeats: they are transposed and shown under
  their bar on the chord sheet, together with the staff or system text that says what happens.
  Text style B for chord symbols («Harmony B») is drawn like style A.
- A verse number on its own («2.») belongs to the words under the music and is not on the chord sheet.
- The name of a setlist is a heading with its own «Endre navn» button, never a field that can be taken for search.
- A line of a chord sheet or of the notes does not leave one bar alone: the bars are shared between the lines.
- Chord names are the same on the chord sheet as in the notes. «Enkel» only changes a chord where that makes it
  easier to read. A chord in brackets above another is an alternative, and is on the chord sheet too.
- The chords of a line stand level, and ties and slurs stay at their notes.
- Notes that can fit one page, by drawing the lines closer and then shrinking a little, are not split over two.
- After a change to the service worker or `local.js`, check that a refresh still brings the new version.
- «Tekst» on the chord sheet shows how each verse begins, under the chords (all the words stand under the notes):
  off until asked for, kept for each song on the device. The verses are read in the order they are sung (repeats,
  endings, D.S., coda); verses printed below follow. The lines of chords stay as they are.
- A song from a newer MuseScore breaks its lines in the notes where it does in MuseScore, at the same size, and jazz
  chords are written as in the PDF: 7 and 9 in full size on the line, a large triangle.
- Every page says what it is for: the owner's own notes «Notert av MAS-B – kun til eget bruk», a PDF keeps its own
  line and adds «Kun til eget bruk». PDF export and printing are only for the signed-in owner.
- «Ny lenke» copies the library to a new code, compares, switches, and only then deletes the old one. It must never
  delete the only copy (`kilde/test/test_sky.py` tries it with a stand-in for Firebase).
- Every publish gets a number. Before the push: add it at the top of `VERSJONSLOGG.md` (in Norwegian, for players,
  not for programmers), then build; the foot of the first page takes the number from there. Something new gets a
  whole number (v.6), fixes and adjustments a decimal (v.5.1).
- «Fast lenke» is a code that holds no songs, only a pointer (`songs/peker`) that follows «Ny lenke». The owner makes
  it and closes it. A library or fixed link never goes into the repository.
- The layout is close to forScore: white groups that float on a grey desk, the page between them. Top left «Låter» and
  «Setlister», the title in the middle, top right Noter/Akkorder, the headphones («Avspilling») and ⋯ («Flere valg»).
  A tap in the middle of the page hides and shows the controls.
- Transposing is what the bottom row is for: − key + in the middle and big, «Tilbake til» to the left, the page
  buttons («Neste låt ›») to the right. Everything else is under ⋯. What belongs to editing stands on a line of its
  own while editing.
- Over a song the list is a panel from the side, and the song stays as it was behind it. With no song open the list
  is the page. Deleting the song that is open gives the whole list back, with «Angre».
- While it plays, a small bar (Stopp, tempo, bar and feel) stands where the transposing is. A tap on the page folds
  the playback box to that bar, so that every bar can be tapped; «Stopp» in the bar gives the page back.
- «Enkel»/«Vanlig» is kept for each song on the device.
- A file with the title of a song that is there asks «Erstatt», «Behold begge» or «Avbryt», and replacing can be
  undone, like removing a song or a setlist.
- «Del lenken» on a setlist gives the library link with `&liste=<id>`; a fixed link a reader has is not given up.
- A reader's address keeps the code, so the Home Screen app starts with it; a code that a pasted one has taken the
  place of does not come back from that address (`noteapp-avlost`).
- «Klar uten nett» only when both the app's files and the songs have been seen to be on the device.
- The picture of where to tap is shown once on a device.
- «Avspilling» only opens the panel: instruments, tempo and feel are chosen first, and nothing sounds before «Start».
  A tap on a bar marks where it starts (and jumps there when it is playing). The chords give piano, bass and drums, the
  notes give the melody (text sheets are not played). It plays what the sheet says (repeats, endings, D.S., coda) in the
  sounding key shown. The logic is in `kilde/src/spill.js` (`node kilde/test/test_spill.js`); the sounds in `lyd/` are
  made by `kilde/lyd/lag_lyder.py`.
- Feel: «Straight», «Swing» (ride cymbal) or «Shuffle», in 8ths or 16ths. It is read from the words of the notes (or swing
  set in the file), can be changed, and is kept for each song on the device. The engine plays straight: the feel is made
  in `spill.js`, also for the melody and the MIDI file. 6/8 and the like has no choice.
- The melody of a PDF is read from the top staff (`sungIn` in `kilde/notepdf/chart.js`): the upper voice, with ties and
  «8» signs. Where the lengths of a bar do not add up, the app says the rhythm is unsure.
- «Eksporter MIDI» (owner only, like the PDF) is `Spill.midiFile`: the song as played, in the sounding key and the chosen
  tempo. Markers are the section names, «Akkorder» is block chords with the bass lowest (Logic reads them into its
  chord track), «Melodi» the notes. Every bar starts on a bar line of the program.
- In the lists a swipe to the left brings «Slett» (in a setlist «Ta ut») in over the right end of the row; the title
  stays. It can always be undone. Readers cannot swipe. What moves in a list is seen to move (not with reduced
  motion), and dragging in a setlist scrolls the page near the top and bottom of the screen.
- Push only when the owner asks: a push changes the live site.
