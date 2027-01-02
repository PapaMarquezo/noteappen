# Noteappen

An iPad web app that shows and transposes notes and chord sheets, with a shared library in Firebase.
Served by GitHub Pages from the branch `gh-pages` (this one). The owner writes in Norwegian (Bokmål).

- Sources are in `kilde/`. The files in the root are what the site serves; build them, do not edit them by hand:
  `python3 -I kilde/bygg.py`
- Settings for Firebase: `kilde/src/config.js`. The database rules: `kilde/src/firestore.rules`.
- The repository is public: never commit songs, PDFs, backup files or passwords. The one exception is the example songs
  of the test address: old and free tunes written out in `kilde/demo/lag_demo.py`, none of the owner's songs.
- Readability comes first. The note view should look like the owner's MuseScore files.
- Things that do the same look the same everywhere in the app (the keys of a chord in the chart editor and in the
  correcting, the choice of key in a setlist and under a song). Change one, and look at the others.
- Feedback on one song applies to all of them: find what is wrong in general, fix it as a rule (never by hand for
  that song), and add a check in `kilde/test/` so it does not come back.
- Chord sheet: takes about as much of the page as the notes of the same song do. A bar with many chords may be
  wider than the others. Header (circled verse figures included), key box, tempo and time signature match the notes.
- A− and A+ make the signs of the chord sheet smaller or larger. The bars per line follow, and it may take more
  pages. The size is kept for each song on the device; «Auto» is the size that puts the song best on one page. On a
  phone (narrower than 600 px) «Auto» takes larger signs, and A− and A+ count from there; a PDF is not made for the phone.
- Fonts: the sheet is in the notes' own text font, Edwin. Everything else is sans, with a zero without a slash, also
  the keys in the lists and under the sheet, the tempo, and the chord keys of the editor. Both fonts are added by
  `bygg.py` from `kilde/fonter/`.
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
- The chords of a line stand level, and ties and slurs stay at their notes. A chord over a slur of low notes is not
  moved out of the slur's way (`calmSlurs`), or the engine lifts the slur high; only where the chord names have room.
- Notes that can fit one page, by drawing the lines closer and then shrinking a little, are not split over two.
- After a change to the service worker or `local.js`, check that a refresh still brings the new version.
- On a first visit the songs come first, then the engine, and the app's files are stored after that (`noteapp-warm`).
  Nothing large is started before the list is read. The first screen says «Henter låtene …» meanwhile.
- The chord sheet has no words of the song under the chords: all the words stand under the notes. A «Tekst» switch
  that showed how each verse begins was removed (v.16.4): scores write words in too many ways for it to be right.
- A song from a newer MuseScore breaks its lines in the notes where it does in MuseScore, at the same size, and jazz
  chords are written as in the PDF: 7 and 9 in full size on the line, a large triangle.
- Every page says what it is for: the notes of the owner's library «Notert av MAS-B – kun til eget bruk» (without a
  library, as at the test address, only «Kun til eget bruk»), a PDF keeps its own
  line and adds «Kun til eget bruk». A chart made in the app says what stands in «Notert av (valgfritt)», and with
  that empty only «Kun til eget bruk»; older charts in the library keep MAS-B. PDF export and printing are only for the signed-in owner.
- «Ny lenke» copies the library to a new code, compares, switches, and only then deletes the old one. It must never
  delete the only copy (`kilde/test/test_sky.py` tries it with a stand-in for Firebase).
- Every publish gets a number. Before the push: add it at the top of `VERSJONSLOGG.md` (in Norwegian, for players,
  not for programmers), then build; the foot of the first page takes the number from there. Something new gets a
  whole number (v.6), fixes and adjustments a decimal (v.5.1).
- «Fast lenke» is a code that holds no songs, only a pointer (`songs/peker`) that follows «Ny lenke». The owner makes
  it and closes it. A library or fixed link never goes into the repository.
- What is chosen looks the same everywhere: on/off is light blue with a blue ring (`--tint`), one of several is a white
  tile in a grey track, and filled blue is kept for the one main action (Start/Stopp, +, Del). The sheet is black on
  white.
- Dark mode follows the iPad, or «Utseende» (Auto|Lyst|Mørkt) under «Innstillinger» (`noteapp-tema`; `data-tema` on
  `<html>` is set in the head, before anything is drawn). Every color is a CSS variable with a light and a dark value:
  never write a new color straight into a rule or into `skjema.js`. The sheet keeps the light values and is only dimmed
  (`brightness(.907)`), also in the chart editor and on the first screen. PDF and print are not touched. Ivory paper was
  tried and turned down (too yellow); a layer laid over the sheet also tinted the keys that lie over it.
- The Home Screen icon is a whole note on one line, dark on ivory (`kilde/ikoner/lag_ikon.py`; the PNGs it makes are
  copied by hand to `icons/` in the root). An iPad keeps an old icon until the app is added to the Home Screen again
  (take a backup first).
- The layout is close to forScore, but the app is not a copy of it: the owner wants it to have its own face (beat
  numbers that count, the tempo written as over the notes). White groups float on a grey desk, the page between them.
  Top left «Låter» and «Setlister», the title in the middle, top right Noter/Akkorder, the headphones («Avspilling»)
  and ⋯ («Flere valg»). A tap in the middle of the page (half its width; a quarter at each side turns, measured on the sheet and
  not the window, and beside the sheet turns too: `sheetSpan`) hides and
  shows the controls. The note icon opens the songs and the list icon the setlists; the same icon closes. What is
  added, is added with the round «+» at the bottom of the panel. From inside a setlist the list icon goes to all of
  them first, and the next tap back to the song.
- A new setlist goes straight to its name. Every search field has ✕; a tap outside while searching ends the search
  only. «Legg til i setliste» shows composer and letters like the library. A list keeps its place through «Angre».
- One window at a time: «⋯» and the headphones put an open list away first (as a tap outside would), and the lists
  close the menu. The list slides out the way it slides in, and the menu and the playing box fade in (not with reduced
  motion). A list that is on its way out takes no taps.
- Opening the lists does not stop what sounds; only another song does (`openSong`), and the metronome goes on into it
  with its tempo and time signature. An open playback box folds to the small bar.
- With the controls hidden the sheet has the whole screen: white all round, no desk, shadow or gap. The empty margins
  of the page are left outside the screen (`measure`, `filled`), so the signs are as large as they can be with nothing
  cut off. A page higher than the screen allows is still seen whole (landscape), with white at the sides.
- Transposing is what the bottom row is for: − key + in the middle and big, «Tilbake til» to the left, two arrows
  to the right (blue when one goes to another song of the setlist). Everything else is under ⋯. While the chords are
  corrected this row is gone.
- «Toneart» (the key in the middle) opens the same choice as the key button of a setlist: the twelve keys as tiles, ★
  on the song's own. The owner has «Dur|Moll» over the tiles there, and nowhere else.
- There is one place for settings: «Innstillinger» at the bottom of «⋯» (instrument, note names, backup, the shared
  library, «Klar uten nett», version). «⋯» is always there, for readers too. Think about how often a thing is used
  before it gets a place on the screen: «Klar uten nett» is only said for a few seconds under the title.
- The lists are a panel from the side, under the top buttons, and the song (or the first screen) stays as it was
  behind it. A change made from an open list (a key, a title) leaves the panel where it is: it is not closed and
  opened again, which would slide it in once more (`openSong(…, stay)`). Deleting the song that is open
  leaves the panel, with the first screen behind, and «Angre» puts the song
  back on the screen too.
- While it plays, a small bar (Stopp, tempo, key, bar and feel) stands where the transposing is. A tap on the page folds
  the playback box to that bar, so that every bar can be tapped. A bar tapped as the start stands in it as
  «Fra takt N ✕» (the pickup: «Fra opptakten»), and a second tap on the same bar clears it too.
- A tempo tapped, typed or set with − and + is the new 100 % (`noteapp-tempo-egen`); the percentages are of it.
  «Originaltempo», shown when the tempo is not the song's, puts it back.
- Only «Stopp», «Avslutt» and Esc stop what sounds. «Avslutt» stands in the playback box and in the small bar, and
  stops and closes, for the playing and the metronome alike; Esc does the same. It is a word, not a ✕. The headphones bring the box up (also from the small bar); an open box folds to the
  bar while it plays or counts, and closes when it is silent. The metronome is the same.
- «Enkel»/«Vanlig» is kept for each song on the device.
- One file added opens that song. Several at once, or one with a warning, leave the list.
- A file with the title of a song that is there, also from another kind of file (MuseScore and PDF), asks «Erstatt»,
  «Behold begge» or «Avbryt» («Hopp over» when several files are added), and replacing can be undone, like removing a
  song or a setlist. Changes made to chords only follow to the same kind of file.
- For an E♭ instrument what is read lies above what sounds (a sixth up, not a third down), in notes and PDF.
- A new key is placed up or down by what sits best on the staff (`wayTo`: fewest ledger lines), for E♭ as above. The
  octave buttons move from there, and playback and MIDI follow what the sheet shows (`moved`).
- The crash cymbal is on the last chord or note of the piece, not on the first beat of the last bar.
- A chord is dragged to another place also while correcting: moved, and dropped on another it takes its place, as one
  change for «Angre». It is taken by its name, anywhere in its place in the bar (not when zoomed in, where one finger
  moves the sheet), or in the «Velg slag» row, as in the chart editor. A carried chord is not dragged.
- «Tap tempo» counts when the finger or pencil touches (`pointerdown`), not on the click: Safari loses quick taps with
  a pencil. A click without a pointer (keyboard) still counts.
- No tap highlight anywhere (`-webkit-tap-highlight-color`); a focus ring only for the keyboard (`:focus-visible`).
  A button is instead pale while it is held (`:active`), and never stays so.
- The first chord of a bar can be dragged in the chart editor too: the chord from the bar before is then written on
  beat 1. In the very first bar there is none, and beat 1 keeps its chord (`moveChord`, `soundingInto`).
- «Del lenken» on a setlist gives the library link with `&liste=<id>`; a fixed link a reader has is not given up.
- A reader's address keeps the code, so the Home Screen app starts with it; a code that a pasted one has taken the
  place of does not come back from that address (`noteapp-avlost`).
- «Klar uten nett» only when both the app's files and the songs have been seen to be on the device.
- The app opens in the note view. Until a song has been opened there is a first screen where the sheet will be (where
  to tap, a name under each button at the top, instrument, the newest setlist), with no button to get past it. Later
  the song that was open last comes back (`noteapp-last`). «⋯» → «Slik bruker du appen» lays the first screen over
  the song again. No sheet is ever needed to reach the buttons.
- The headphones open the panel and close it (there is no ✕; see above), and nothing sounds before «Start». It has two tabs,
  «Avspilling» and «Metronom»; the last one used comes back. In «Avspilling»: Start (which says the bar it begins at),
  tempo with 25–100 %, then the instruments as chips («Klikk» is one of them), then feel as one line that opens, then
  count-in.
  A tap on a bar marks where it starts (and jumps there when it is playing). The chords give piano, bass and drums, the
  notes give the melody (text sheets are not played). It plays what the sheet says (repeats, endings, D.S., coda) in the
  sounding key shown. A «1.» ending that is shorter than the way to its repeat sign (with «2.» right after the sign)
  counts all the way to the sign (`longEndings`), in playing and in MIDI. The logic is in `kilde/src/spill.js` (`node kilde/test/test_spill.js`); the sounds in `lyd/` are
  made by `kilde/lyd/lag_lyder.py`, except the piano: a sampled grand (Salamander, CC BY 3.0) in `kilde/lyd/`, made by
  `lag_piano.py` and laid into `lyd/` by `bygg.py`.
- Feel: «Straight», «Swing» (ride cymbal) or «Shuffle», in 8ths or 16ths. It is read from the words of the notes (or swing
  set in the file), can be changed, and is kept for each song on the device. The engine plays straight: the feel is made
  in `spill.js`, also for the melody and the MIDI file. 6/8 and the like has no choice.
- The metronome on 8ths or 16ths has «Straight · Swing · Shuffle» under the subdivisions. It is the song's own feel
  (the same choice as in «Avspilling», like the tempo). Not in 6/8 and the like.
- A new feel or key while it plays comes in on the next beat (`swap` in `spill.js`): nothing starts over.
- The engine must not stop its clock: breath marks, caesuras and the pause of a section break are taken out of the
  copy it plays (`engineTune`), or the melody comes after the chords.
- The melody of a PDF is read from the top staff (`sungIn` in `kilde/notepdf/chart.js`): the upper voice, with ties and
  «8» signs. Where the lengths of a bar do not add up, the app says the rhythm is unsure.
- «Eksporter MIDI» (owner only, like the PDF) is `Spill.midiFile`: the song as played, in the sounding key and the chosen
  tempo. Markers are the section names, «Akkorder» is block chords with the bass lowest (Logic reads them into its
  chord track), «Melodi» the notes. Every bar starts on a bar line of the program.
- In the lists a swipe to the left, holding a row or a right click brings «Info» and «Slett» (in a setlist «Øverst»,
  «Info» and «Fjern») in over the right end of the row; the title stays. They are tiles like the rest of the app: a
  small picture over the name, rounded, with air between; only what removes is light red. Whole setlists are removed the same way. It can always
  be undone. Readers cannot do it. No other buttons stand in the rows but the handle and the key. What moves in a list is seen to move (not with reduced motion), nothing is coloured
  afterwards, and dragging in a setlist scrolls the list near its top and bottom. The tiles begin at the edge of their
  box, with a soft fade left of them, and under a list stands «Sveip eller hold inne for flere valg.». A drag on a list
  or on the dimmed page never moves the sheet behind (also when the list is too short to scroll).
  While a row is swiped open, the next tap outside it only closes it: nothing under the finger is chosen.
  Dragging a list must not stop taps from a pencil: `preventDefault` on `touchmove` only when the finger has moved.
- A deleted song is taken out of every setlist, and «Angre» puts it back in the same places. A setlist never shows
  «Slettet låt»: old ones are swept away when the whole library has been read (never from the cache alone).
- The «Metronom» tab is the metronome by itself: it goes until it is stopped. The small bar shows the beats of the bar
  as dots, never numbers (the first ringed, the one that sounds filled; 6/8 has two); the box itself shows none. The
  time signature is the one of the bar you start at. «Tap tempo her» is a large field, and the tempo can be typed. The
  tempo controls look like «Tempo og feel» in the chart editor.
  «Klikk» among the instruments is the click along with the playing (it swings with the feel). The subdivisions are
  drawn as notes, never written as «8-deler», which is the word for the feel: the notes that fill one beat (1, 2 and 4;
  in 6/8 a dotted quarter, 3 and 6). The click is made in `spill.js` and goes past the limiter, so that the first beat
  is heard as the first. A sheet that cannot be played has the metronome alone, with its time signature chosen by hand
  (kept for each sheet on the device). Tempo can be set as 25, 50, 75 or 100 % of the song's; 25 % gives a metronome on
  quarters the eighths.
- «Tilbakestill tonearter» (only when a key differs) puts a setlist back: for the owner the key of each song, for a
  reader the keys of the setlist. It can be undone.
- A finished file (PDF, MIDI) gives «Del …» and «Last ned» beside the button that made it («Del …» only where the file
  is really passed on: Chrome and Edge only download a MIDI or MusicXML file, so there it is not shown); a tap elsewhere
  takes them away. There is no «Lukk». The backup is downloaded at once, and «Sist lastet ned d.m.» stands under its
  button (kept on the device).
- The library shows title, composer under it, and key; a setlist shows title and key. A list opens at the song that is
  on the screen. «Auto» stands to the left of A−, so that A− and A+ never move.
- Letters: the library is always A–Å with a header for each letter (double a sorts under A, «Aa» is not «Å»), and a
  strip of letters stands along the side when there is more than a screenful. A setlist has it only in «A–Å».
- A setlist is «Manuell» (the order for playing, dragged with the handles) or «A–Å» (kept on the device; the order
  itself is never changed by it), and has its own search. Next song and «n av m» follow the order shown.
- The key of a song in a setlist is a button with an arrow (plain text for readers). The picker has the twelve keys of
  its mode, with ★ on the song's own, and changes only that setlist.
- «Om låta» (the «i» by the title, «Info» in the hold/swipe/right-click menu; owner only): title, composer, which
  setlists it is in, «Slett låta». A new title or composer is written on the sheet too, and «Erstatt» keeps it.
- Correcting the chords of an imported song is set up like the chart editor, with the same keyboard, words and places.
  On a wide screen (900 px or more, landscape) the keys stand in the panel of the chart editor, in the same place and as
  wide, for as long as one is correcting (the first chord is chosen at once), and the sheet moves to the left of them.
  A phone lying down does the same (the keys with the whole height, the title gone meanwhile).
  Nothing stands under the sheet, and Esc ends the correcting. A rest is not added there: the notes come from the file.
- One thing at a time: «Rediger akkorder» closes the playing and the metronome, and the headphones are gone until the
  correcting is done. «Ferdig» stands at the top right, where «⋯» stands otherwise, and ends the correcting in one tap;
  the keys never cover it. «Fjern», «Fra fila» and «Endringer» are tiles with picture and name at the foot of the keys.
- While correcting, two fingers make the sheet alone larger (`zoom`): the keys and buttons stand still, one finger
  moves the sheet, the sheet follows the chosen chord, and «Ferdig», a page turn or a turn of the screen ends the zoom.
- A chord that is tapped or stepped to sounds, when the sound is on, in the correcting as in the chart editor.
- Over the keys of the correcting is the «Velg slag» row: every eighth of the bar (and whatever else the file has a
  chord on), the whole beats grey. A tap chooses the place. The fields on the sheet stand on whole beats only, and
  there are no 16-deler here. It says «Slag 2», never the number of the bar.
- «Endringer» looks like the keys and stands where they stand; «Tilbake» goes back to them. No line is left after its
  «Angre». «Fjern alle endringer» (light red) takes them all, and can be undone.
- «Flere …» is a small window, the same in the chart editor and in the correcting: «Skriv akkord» and endings only
  (`SUFFIXES`), no whole chord names.
- The keys of a computer write chords in both (`Skjema.keyed`): the letters and the ending, a space one beat on, shift+space
  one chord back, tab to the next bar, backspace takes it away, Ctrl/Cmd+Z undoes. What is typed stands in its beat cell, red if unknown.
- When the
  keyboard of the iPad comes up, one line with the field and «Bruk» stands right over it, and the chosen chord is moved
  up if the line would cover it (`typingLine`).
- Where a chord can stand while correcting is a grey field on the staff for every whole beat (the chosen one blue):
  the same height on every line, never moved by what is printed. The whole height of the bar takes the tap.
- «Start», and the first chord after a pause, take a new AudioContext.
- An iPad can leave the sound engine (AudioContext) dead after the app has been in the background. It is replaced by a
  new one at the next tap, and a start that sees the clock stand still takes a new one too (`wake`, `clockRuns`).
- A file with chord symbols has notes and chords, also when its staff has only rests.
- All text in the app is short and precise: say what a thing is or does. No explanatory sentences, and no bar numbers
  in menus or messages (the sheet has none).
- A chart written in the app («Nytt akkordskjema») is kept as `chart` on the song, with a MuseScore file and MusicXML
  made from it. The editor and the model are in `kilde/src/skjema.js` (`node kilde/test/test_skjema.js`, and `charts`
  in `test_app.py`).
  - Chords are counted from the key in force: a new key in the form moves them. «Moduler …» never moves what is written,
    except in a repeat («Gjenta: Vers»), which is then written out in the new key.
  - Never double sharps or flats; E♯, H♯, C♭ and F♭ only where the key has them. The list of keys is the same in major
    and minor (C/Am).
  - A chord keeps the letter it was written with (`s`, `bs`: steps from the tonic), so that F♯ in C stays F♯ and not
    G♭, also after transposing. ♭, ♯, Dur|Moll and «/ bass» change the chosen chord.
  - The composer is written in the form and on the sheet, and left blank it stays blank.
  - A tie never goes into another chord. A bar put in, taken out, emptied or moved leaves the other bars as they were:
    where a tie no longer meets its bar, that bar keeps the chord as its own (`keepTied`, `grow`). Only taking the tie or
    its chord away takes the chord along.
  - In the written rhythm a dotted note has air after it, in the editor (`noteRoom`) and on the sheet (`setPage`).
  - A bar is as wide as its chords need: rather two bars on a line than smaller text (hm7♭5, a7♭9, g7sus4 and
    gadd9/H may share a bar).
  - A draft is saved after every tap; «Ferdig» saves the song. A new chart goes into the open setlist after the song
    on the screen, and never takes the id of a song that «Angre» may still bring back.
- Ordinary chord sheets look like the charts: four bars a line and large chords when there is room. «Stil»
  (Standard|Jazz) under «⋯» follows the file until it is switched, and is kept for each song on the device.
  Where four bars a line does not work out (A− and A+), the bars of a part are shared evenly over the lines (`pairUp`).
- The feel is written «Swing 8ths», «Shuffle 16ths»; «Straight» is not written on the sheet.
- Test address: `python3 -I kilde/bygg.py --test` builds only `test/`, a copy of the app with its own storage on the
  device and no connection to any library (`kilde/src/test-config.js`). To publish the test address alone, commit
  `kilde/`, `test/`, the docs and nothing built in the root (`git checkout HEAD -- index.html local.js skjema.js sw.js LISENSER.txt`, and remove new files in `fonts/`).
- The test address has example songs, a chart and two setlists from the first visit (`kilde/src/demo.js`), once: what
  is deleted stays deleted. A new feature that needs something to be tried on gets it there.
- «Egne akkordskjemaer» is a setlist the app keeps for the owner: it is made from the charts there are, new ones go to
  the bottom, and deleted by the owner it stays away until a new chart is made.
- The five buttons under the chord keys have a small picture and a short name: «Ny del», «Flytt», «Takten»,
  «Toneart», «Taktart».
- «Flytt» moves bars by dragging, and a whole part by dragging its name (a part with no name has a «≡» handle); the
  parts draw together into blocks and make way while one is held. A tap on the name gives «Nytt navn …», «Gjenta
  nederst» and «Slett del». «Avbryt» and «Ferdig» at the top are gone meanwhile; «Ferdig» stands at the foot. Every
  bar keeps its key and time signature when it moves. «Ny del» and «+» never write over a bar that is written.
- «Taktart» changes the time signature «Herfra» (until the next change; from the first bar it is the song's) or «Bare
  denne takta», with the usual ones as buttons and any other with − and +. A change that leaves no room for the chords
  of a bar is refused. Playback, MIDI and MusicXML follow. In the model `bar.meter` is a change from that bar,
  `bar.own` the one bar's, and `bar._m` what is in force (derived, never saved).
- «Velg slag» is always there above the chord keys. A tap on an empty beat and then a chord puts it there; a chord is
  dragged to another beat (also a 16th) and lands where it is dropped, in the place of a chord that stands there
  («Angre»); the others stay. «✕ Fjern» takes it out without moving the others. The first chord is always on the first
  beat. A bar takes a chord on every place it has (8 in 4/4, 16 with «16-deler»): a bar with six chords or more gets the whole line,
  and only then are its names smaller, never overlapping or off the sheet. «16-deler» is off until asked for (a bar that has them shows them), and the rhythm
  under the chords, the playing and the export follow.
- The speaker button over the chord keys sounds the chosen chord on the piano, at concert pitch: off until
  asked for, kept on the device (`noteapp-akkordlyd`).
- «Takten» opens where «Ny del» and «Toneart» do, by the keys, not by the bar.
- «Fermate» is under «Takten»: it is rarely used and has no key of its own. It stands on the chosen chord and
  does not go along with a tie.
- «Som forrige» and «Angre» are grey when there is nothing to do, and a tap says why.
- The round «+» stands at the chosen bar, on the foot of its bar line, and adds a bar right after it; it never covers a
  chord. Nothing to add before an empty bar, so it is not shown there.
- The keys are the seven chords of the key and «Annen tone» as the eighth, four across, in the chart editor and the
  correcting alike: in C `C F G Am / Dm Em Hm7♭5`, in A minor `Am Dm E G / C F Hm7♭5` (`pads` in `skjema.js`,
  `DIATONIC` in `app/index.html`). No chord from outside the key has a key of its own.
- From the top, on every device: where (text, sound, «16-deler», the beats), which chord, the endings, what else can
  stand on the beat (Pause, N.C., «Som forrige», «Angre», four of the same width), and last the form.
- The keyboard of the chart editor and of «Rediger akkorder» is the same one to look at: same measures and same places.
  The measures are in one table (`measures` and `screen` in `skjema.js`), which the correcting takes as CSS variables
  (`sizeKeys`, `--k-…`): change a size there, never in the CSS of the one. While correcting, the places of Pause and
  «Som forrige» are empty, and ‹ › stand by the sound button, where the editor has «16-deler». `same_keys` in
  `test_app.py` compares the two on six screen sizes. Show both when one of them is sketched.
- The places of a bar («Velg slag») look the same in both: only the chosen one is blue (dashed when empty), never the
  length of its chord (tried and turned down, as were a ruler of heights, dark filled cells and a line under). Whole
  beats are grey, 8ths white with an edge, 16ths white and lower, all on the same bottom line. The count is not bold.
- One editing at a time: opening the chart editor ends the correcting (`editChart`).
- A letter in a ring or a box stands in the middle of it: Edwin sets its capitals high in the line, so the letter is
  in a span of its own with `text-box:trim-both cap alphabetic` (`data-cap`).
- A phone (narrower than 600 px or lower than 500 px) has the same things in the same order at their own size: only
  the sheet is made smaller (`fit` in `skjema.js`), never the keys or menus. Lying down, the keys stand beside the
  sheet with the whole height, and the new chart form stands in two columns. Chord keys are at least 44 px high.
- Under the seven chords stands one row: «Dur | m», 7, maj7, sus4, 6, add9, «/ bass» and «Flere …» (on a wide screen
  two lines). «Dur | m» is one of two, like other choices of one; ♭ and ♯ are in «Annen tone».
  A key with no chord to work on is grey. A minor chord stays minor when 7, maj7, 9 and the like are chosen.
  A long chord name is made smaller to fit its key, never wider than it.
- On an empty beat that is chosen, the keys for endings are grey and change nothing; «Flere …» has only the field,
  and what is typed goes on that beat.
- «Annen tone» turns the keys into the black and white keys of a piano, with ♭|♯ and «Tilbake». Another tone keeps the
  ending of the chord.
- A chart with no title is «Ny låt», «Ny låt 2» …; the composer is marked «(valgfritt)».
- Brackets round chords are `open`/`close` on a chord (one alone is allowed, so a run can go over bar lines): «( foran»
  and «) etter» at the foot of «Flere …», and ( and ) on a computer, the same in the chart editor and the correcting.
  They only change what is shown. MusicXML has no sign for them, and the engine writes none in the export.
- While editing on a touch screen a swipe always scrolls. A chord or a bar comes up only after the finger has held
  still a moment (`LIFT`, 200 ms); mouse and pencil drag at once. The keys stand at the foot or docked at the side,
  never at the top: the sheet gets room under it (`scrollRoom`) and scrolls to the chosen chord.
- What one usually wants is the large button to the right; what deletes is small red text to the left («Slett låta»,
  «Fjern alle endringer»). What cannot be undone and reaches others asks first («Steng den faste lenken»).
- A chart made in the app has a small grid after its title in the lists (`GRID`).
- «Avbryt» leaves at once when nothing is changed, and asks first otherwise.
- «Eksporter MusicXML» (owner only) replaces the MuseScore file. Endings need both ends in the file (`scoreFrom`), or
  the engine drops them.
- «2 per takt» (by «16-deler»): the chords go on the first beat and halfway through, bar after bar. Every tap is one
  chord and nothing is guessed (two of the same are two; merging them was tried and turned down: Dm Dm7 could not be
  written). Space on a computer goes half a bar. Grey where a bar cannot be shared so (3/4, 9/8, 5/4). Kept with the
  chart (`two`); not a change to «Avbryt».
- «2 per takt» works from the bar one stands in: a bar with one chord is split by the tap and waits for its second.
  While it waits nothing goes on top of the bar after («Som forrige», or the button turned off again).
- What the sheet shows says where the next chord lands: the bar is drawn in two with a blue dashed field in the half
  that gets it (`splitIn`; in the dashed bar after, that half is tinted), one at a time. While a bar waits for its second chord no empty bar and no «+» stand after it.
- The blue dashed field alone marks a chord that is not there yet, on the sheet and in the beat row of both keyboards,
  with no sign in it («?», a small ring and «–» on the sheet were tried and turned down). An empty whole beat says «–».
- The arrow right of the last «og» goes to beat 1 of the next bar (`goNext`): it is how a bar gets one chord with «2 per
  takt». Grey in an empty bar at the end. «Rediger akkorder» leaves its place empty, so that the beats match.
- ♭ or ♯ chosen under «Annen tone» is kept for the song: with the chart (`sign`), and on the device for the correcting
  (`noteapp-fortegn`).
- The signs of the jazz look are chosen under «Innstillinger» (`noteapp-tegn`): △|maj7, ø|m7♭5, °|dim, from the start △,
  m7♭5 and °. Only what is shown changes (`signed`, `qText`): the keys, the chart and the notes alike, never the files.
- Space starts and stops only while the playback box or the metronome shows; otherwise it turns the page.
- Test as little as gives a safe result. For the test address: `python3 -I kilde/test/bare.py <groups>` (the quick
  logic tests and the groups of `test_app.py` that touch what changed; `--liste` names them) and a look at the test
  copy. All of `test_app.py` before a publish to the live app, and when something many parts share has changed (how the
  sheet is drawn, what is stored, the library).
- Push only when the owner asks: a push changes the live site.
