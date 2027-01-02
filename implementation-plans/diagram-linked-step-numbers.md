# Linked step numbers in the Diagram

## Goal

"Repeat steps 6-9 behind" names steps by number. Add a step before them and the
words go wrong, one callout and one instruction at a time. A step number written
in an instruction or in a callout should follow its steps: insert, delete, move
or undo, and the words say the right numbers.

Zach chose option A of the four designs on 2026-12-26: **the author types what
they type today**, "steps 6-9", and the number links itself.

## Approach

### What the author sees

- **Typing links.** A number after "step" or "steps" (in any of the app's nine
  languages, or in Arabic), typed after `#`, or alone in a callout, is linked as
  it is typed.
  Two make a range with a dash, an arrow, "..." or a word such as "to" between
  them. "Fold 2 flaps", "In this step 2 flaps", "Repeat the step 3 times" and a
  step that does not exist stay plain. So does every number already in a file.
- **The field shows what was typed until the caret leaves the number**: more
  digits lengthen it, Backspace takes one of them, and its `#` is there. The
  diagram has it linked, without the `#`, from the next pause in the typing, a
  save, or a change to the steps. So a pause never changes what typing does.
- **A linked number is tinted in its field**, nowhere else. Pages, pictures and
  exports print plain words.
- **A list of steps** opens from the field's Step number button, from `#`, or
  from a press on a linked number, a finger's included. One click picks a step,
  a second makes it a range, with a dash between its numbers (6–9) where the
  author had not typed something else. The range a second click would make shows
  in the list alone; the text changes with the click. What is selected in the
  field is replaced, as by typing. Unlink, at the list's foot and after its last
  step for the arrow keys, leaves the number as plain text.
- **Backspace takes a linked number whole** once the caret has left it, and
  typing into one lets it go.
- **When every step it named is deleted** the number reads "?": tinted as a
  warning, with a line under the field, a chip on the step's card and a line in
  the export window.

### Arabic

A diagram can be written in Arabic (`diagram-arabic-text.md`), though the app is
not. Its words are read as the other languages' are, with what is its own:

- **The digits stay the ones typed.** 6 and ٦ are both in use, and Persian has
  ۶. A number that moves is written in the digits it was in, and one picked from
  the list in those of the number nearest it. They are read from the text, so
  the file says nothing of them. A number that mixes two kinds is not linked.
- **A word is typed in several ways**: with its vowel marks or without, and often
  without the hamza of an alef or the dots of its last letter. Each counts.
- **Small words are written against the next one**: "to the step" is one word,
  and "6 and 7" is "6 و7". A number picked after that "and" gets no space.
- **Brackets round a number** are common, "(6-9)", and "(6) و(7)".
- **What says which step stands after the word.** "The previous steps 6-9" is
  read; after "the previous step" a number is another, as it is in the other
  languages.

The forms were taken from how Arabic Wikipedia and Wikibooks name steps, and are
the cases of `stepReferences.test.ts`. No one who reads Arabic has checked them.

### The rules when steps change

A range follows its two ends.

| What happens to 6-9 | It reads |
| --- | --- |
| a step added before it | 7-10 |
| a step added inside it | 6-10 |
| a step added just after it | 6-9 |
| an end or a middle deleted | 6-8 |
| an end or a middle dragged out | 6-8 |
| a step dragged in | 6-10 |
| its steps rearranged within it | 6-9 |
| all four deleted | ? |

A single number follows its step wherever it goes.

An edit says which step it dragged. A file an older build reordered does not,
nor does a callout copied before a drag and pasted after it. There the order the
steps were in is kept with the links, and the ones dragged are taken to be the
fewest that leave all the others in order (`movedBetween`).

### How it is kept

- **The words stay plain text with the numbers in them.** Everything that
  prints, searches, names or exports text goes on reading `step.text` and
  `annotation.text`, and an older build shows the numbers as last saved.
- **The links stand beside the text**, on the document (`stepLinks`), by the id
  of the step whose instruction or the mark whose text they are in. A field on
  the step itself would make every older build lock the step as a newer one's;
  an unknown field of the document is carried by them and written back.
- **Each entry keeps the text its links were placed in.** Where the text has
  changed since — an edit that knows nothing of links, or an older build — the
  links follow the change as they follow typing, so no path can leave one
  pointing at the wrong words.
- **One rule, as every edit lands** (`settleStepLinks`, in the store's
  `beforeCommit`): links follow their steps' new order and the numbers are
  written into the text, in the edit's own undo step. No verb has to remember.
- **A file names every step of a range**, not only its ends, **and the order of
  all the steps**, so a range still finds its place after an older build deleted
  one of them or dragged it away:

  ```json
  "stepLinks": {
    "order": ["s1", "s2", "s3"],
    "texts": { "s3": { "text": "Repeat steps 1-2", "links": [{ "at": [13, 16], "steps": ["s1", "s2"] }] } }
  }
  ```

- **What a newer build wrote is carried as it came**: an entry with a field this
  build has no name for, and the links of a step or a mark this build cannot
  read, whose words nothing here may change.
- Copies keep their links: a duplicated step, and a callout pasted in the same
  diagram, with its numbers as the steps stand by then. In another diagram,
  where those steps are not, the words are plain.
- A label's field still takes 80 characters. Its text is kept up to 100, so a
  number that grows as steps are added never cuts the last word.

### Modules

- `diagram/stepLinks/stepLinkText.ts` — a text and its links: renumbering,
  refitting a range, following an edit.
- `diagram/stepLinks/stepReferences.ts` — finding a step number in words, by
  language; `arabicStepWords.ts` has the Arabic ones, and `stepDigits.ts` the
  digits.
- `diagram/stepLinks/stepLinkTyping.ts` — what typing does to them.
- `diagram/stepLinks/stepLinks.ts` — a document's links: read, set, copied and
  settled.
- `diagram/document/stepLinksFile.ts` — the file's `stepLinks`.
- `diagram/stepLinks/useStepLinkField.ts` — a field's draft and its list. What
  lands and what the field shows are two texts while a number is being typed
  (`components/ui/fieldRows/usePendingText.ts`).
- `diagram/stepLinks/useStepsWithBrokenLinks.ts` — which cards say a linked step
  was deleted.
- `components/diagram/DiagramStepLinkField.tsx` — the field and its button, for
  the Step pane, the Layers pane (`DiagramMarkTextRow.tsx`) and the step card.
- `components/diagram/DiagramStepLinkList.tsx` — the list of steps, its pictures
  the ones Copy view from lists (`DiagramStepThumbnail.tsx`).
- `components/ui/fieldRows/TextFieldBox.tsx` — the text field's look without
  its typing, with stretches of its text tinted: behind the field stand the same
  words, laid out by the same rules and unseen, each tint under its own. So the
  field and those words share one rule for type and padding
  (`TextField.module.css`), on touch too, where the many-line field had been
  left below the 16px that keeps iOS from zooming.

## Affected Areas

- `apps/web/src/diagram/` (document, file, store hooks), the diagram slice and
  the clipboard
- The Step pane, the Layers pane, the Steps view's cards, the export window
- `apps/web/src/analytics/` and `docs/analytics.md`: `diagram step link changed`
- The nine locales

Not here: Fold's own Repeat steps pulled into the Diagram stay plain text. They
could arrive linked, as a change of its own.

## Checklist

- [x] Rules and words, with tests
- [x] The document's links, the file, copies and the store's rule, with tests
- [x] The field, its button and its list, with tests
- [x] The card's chip and the export window's line
- [x] Analytics, documentation and nine locales
- [x] Tried in the app, light and dark, and with touch (iPad Safari included)
- [x] A file saved with links opened, edited and saved by the build before this
- [x] Lint, typecheck and unit tests
- [x] Two reviews' findings: more words between two numbers, files an older build
      reordered, links in a newer build's steps and marks, typing that goes on
      after a pause, a selection replaced from the list, and the list in a short
      window
- [x] Arabic, in both its digits, typed in Chromium and WebKit
