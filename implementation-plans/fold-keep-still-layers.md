# Fold: Collapse and Import CP keep the layers that did not move

## Goal

A Collapse or an Import CP lands a crease pattern, and a crease pattern often stacks in several ways. Fold listed them as its
search found them and opened on the first, which often restacked paper the step never touched. Into 3D it offered only one,
the first its search found, without looking at the step before.

Now both start from the order that leaves the layers that did not move as they were. A flat Collapse lists only the orders
that do, so most of them have one and are added without a question. This is change 1 of `fold-next-features.md`.

Measured on the 62 designs of the external corpus that were folded on in December 2026: each of their new Collapses and Import
CPs was asked for again, as the app asks for it, and compared with the order that was kept after checking the step against
its tutorial.

| | Before | Now |
| --- | ---: | ---: |
| Flat Collapse with several orders (59): the first is right | 11 | 48 |
| The first changes more than 1% of the picture | 32 | 3 |
| Orders listed, median | 25 | 1 |
| Collapse into 3D (23): the one offered is right | 13 | 22 |
| Import CP into 3D (25): the one offered is right | 4 | 21 |
| Into 3D (48): the one offered changes more than 1% of the picture | 8 | 1 |
| Slowest to open | 0.7 s | 0.4 s |

All of them land. The 122 saved models of the corpus that its scripts can open replay to the same states, as a landed
Collapse or Import CP stores its whole order.

## Approach

### The rule (`crates/oristudio-fold/src/import/keep.rs`)

Paper that **moved as one** keeps its layers: any two of its faces that lie on one another lie as they did. It moved as one when
it is joined, face to face, across creases that

- have both faces moved the same way since the state before, so the step neither folded nor opened them;
- and were not turned round. A flap taken from the front of the model to the back lands where it was, and only its hinge's
  letter says that it moved.

Layers that moved the same way but are **not joined** by such creases may have passed one another, so no order is left out for
swapping them. Usually they did not, so of the orders left, the one that keeps the most of them comes first. When no order
keeps the paper that moved as one, every order is listed, and again the one that keeps the most comes first.

That second half puts the right order first in six more of the 59 flat Collapses, two of them with 12,288 and 6,144 orders
to choose from. In one it puts another first that looks the same.

In 3D the rule is the same, with poses for the motions and sides for the order. A crease that is open part way joins its faces
when it is open as it was. The state before and the one after may each be flat or 3D. The search there looks for one order,
not for all of them, so it first asks for everything that moved the same way, joined or not, and when no order keeps all of
that, for what moved as one alone.

### What each step does with it

- **Flat Collapse** lists the orders that keep the layers (`keepOrder` of `collapse_open`), or every order when none does. The
  answer's `others` says that there are more. Several left: the window's Choose layer order pages through those.
- **Flat Import CP** lists every order, as before, with the nearest first, so the Layer order dialog opens on it.
- **Collapse into 3D** has one order to offer. It tries the layers kept, then the same Collapse folded flat, then nothing stacked,
  then Edit's search. Keeping comes before the flat twin, which was the first until now, because the twin's own order is only
  the first of several.
- **Import CP into 3D** takes an order the file or Edit's figure carries first, then the layers kept, then as before. When the
  layers can be kept in more than one way it says so, in the words it has for an order its search found.

The 3D search takes the layers to keep as seeds (`Fold3dOrderEnumerator::keeping`), so it looks only at orders that have them.
A try to keep them may spend a fifth of the time that is left, so a search without them has most of its ten seconds.

### The window

**Edit layer order…** is in Collapse's own window too: an icon beside the Hold still pin, in the row of Cancel and Collapse. It
wears the layer order's mark, as Adjust order does, and its name is its tooltip. It opens the Layer order dialog on the order
on screen, with the orders that were left out. Apply adds the step, as it does from the review; Cancel changes nothing. It is
always there, greyed while there is no other order to choose, so nothing moves.

A row of its own above the three, with the words, was tried first. It pushed the line that says whether the creases fold out of
the window at 1440 × 900, and `fold-collapse-hold-still.md` had already ruled a new row out (D1). Where the labels are too long
for one row, as in German and Russian, Collapse goes below the others.

The status keeps its words: "Folds flat." for one order, "Folds flat, 4 layer orders." for several.

Only a Collapse has the button, as decided in `fold-order-constraints.md`: it chooses its whole order.

### Analytics

`layer order dialog opened` with `surface` `fold_collapse` now also comes from the window. `fold order resolved` gains `via`
`window`: how often people go through a Collapse's other orders before they add it. `order_count_bucket` of a Collapse's `fold
step added` counts the orders listed (`docs/analytics.md`).

### Known limits

- The rule says nothing of the layers a step moves, or of those that lie on one another for the first time: how they lie is
  still a choice. The steps in the table whose picture still differs by more than 1%, three flat and one into 3D, are all
  of that kind.
- A 3D landing offers one order and no other. Choosing among them is 3D layer order editing, which Fold does not have yet.
- Draw pattern (#853) uses the same call and gets the same rule.

## Affected Areas

- `crates/oristudio-fold/src/import/{keep.rs (new), hold.rs, mod.rs, spatial.rs}`, `collapse.rs`, `complete.rs`, `spatial/search.rs`,
  `union_find.rs` (new)
- `crates/oristudio-cp/src/folding3d/order.rs`: a search that holds a given relation
- `crates/oristudio-fold-wasm/src/io/{imports.rs, wire.rs, bindings.rs}`
- `apps/web/src/fold/creaseCollapse/`, `fold/tools/foldToolWindow.ts`, `fold/insert/foldInsertWindow.ts`,
  `fold/canvas/useFoldCanvasVerbs.ts`, `fold/io/foldImportFlow.ts`, `fold/engine/foldEngineIo{Calls,Wire}.ts`
- `apps/web/src/components/fold/FoldToolWindow.tsx`, `components/fold/canvas/FoldCanvas.tsx`
- `apps/web/src/analytics/trackFold.ts`, `docs/analytics.md`

## Checklist

- [x] The rule on flat paper and in 3D, with its tests
- [x] The 3D search holds a given relation
- [x] Collapse and Import CP use it; the answers say what was left out
- [x] Edit layer order… in Collapse's window, and while a step is inserted
- [x] Analytics and docs
- [x] Compared on the external corpus, before and after; every saved model replays the same
- [x] Checked in the app, at desktop and phone width
