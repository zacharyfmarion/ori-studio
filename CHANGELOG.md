# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.14.0] - 2026-12-17

Steps inserted part way through a Fold sequence, Collapses that draw new creases and fold short of flat, 3D models turned about the table in Fold and the Diagram's Pose, pins and pulls on Pose's Simulated steps, Diagram steps selected and moved together, and a Shade tool in Annotate.

Earlier versions open these locked: Fold's 3D turns made with Rotate, and every Collapse step made in this version, each with the steps after it. They keep Annotate's shades without drawing them, and show a custom paper size as A4 and a one-column grid as two columns. A Simulated Diagram step pinned or pulled in Pose keeps its picture in earlier versions, but their Pose folds it from flat; orbiting, Done or saving there drops the pins and the pull, and so does leaving Pose on a step whose picture must be redrawn anyway.

### Added

- Add a step part way through a Fold sequence: click an earlier card and fold there, such as a forgotten precrease, and the later steps fold again on top of it. If later steps fold differently or no longer fold, the window says which. **Insert anyway** keeps the new step, with the later steps as they now fold, and deletes the first step that no longer folds and every step after it; Undo brings them back. Folding at an earlier step no longer starts a new branch.
- Draw new creases with Fold's Collapse: set **Crease** to **New** and click where each one starts and ends, on the folded figure or the crease pattern, as a **Valley**, **Mountain** or **Auxiliary** line. With **Crease through all layers**, a line creases every layer under it, with the letter each layer's facing needs. Collapse now starts on the flat sheet too, and Undo and Redo step through its own edits while it holds any.
- Collapse short of flat with Collapse's **Fold angle** row: the creases you set or draw fold to its angle, and below 180° the Collapse lands in 3D, with a ✕ where a vertex can't fold part way.
- Choose the paper a Collapse holds still with the **Hold still** pin in its window's footer: click the paper that stays put on either pane. By default a Collapse now holds the side with the most paper, as Rabbit ear does; Collapse steps saved before land as they did.
- Turn a 3D model in Fold about the table's three axes. With Rotate on a 3D step, drag its rings to tilt front/back, tilt left/right or spin, with Shift snapping to 15°, or type the angles in its window; **Set upright** stands the model on the table as you see it, and Apply adds the turn as one step. A faint floor now shows where the table lies under a 3D model.
- Turn a 3D step's model in the Diagram's Pose with **Turn Model** on its toolbar: drag the rings as in Fold's Rotate, or type in the Step pane's **Tilt front/back**, **Tilt left/right** and **Spin** fields. Pose shows Fold's floor under the model, and **View From Above** has left its toolbar; the view cube's Top looks down and keeps the pose.
- Pin and pull the paper of a Simulated Diagram step in Pose with Simulate's **Orbit**, **Pin** and **Pull** tools (O, P and U), on a rail at the stage's corner, with **Clear pins** and **Spring back** in the tool window. Each change is one undo step, and the step keeps its pins and pose when it is saved, reopened or duplicated.
- Give a Diagram step another step's view with **Copy view from** in the Step pane's Pose section: choose **Previous step** or any other step and press **Apply**. The view is matched by the paper the two steps share, across any turn over or rotation between them, and the chosen step's layer spread comes with it; a 3D step keeps its own zoom.
- Select several Diagram steps in the Steps view with ⌘-click and Shift-click, then duplicate, delete, move them to a **Position**, reset their layout or refresh their pictures at once, from the Step pane or their right-click menu. Drag a step or a selection to reorder, one undo step per drop. A **Start a New Page Here** now stays where it was when steps are moved or deleted.
- Shade an area in Annotate with the new **Shade** tool (G): click its corners, then the first corner again or double-click. A shade lies under every other mark, in an **Auto** tone that suits the paper's colours, or a colour you pick with **Shade Color** or its **Color** row in Layers.
- Locate a line by Axiom 2 with Annotate's **Line** tool: set **Locate line** to **Axiom 2**, click the point to move and where it lands, then put the crease's ends down along the line that folds one onto the other. Under **Spread layers**, the line is found on the folded paper.
- Put Diagram step numbers **Before text**, in bold at the start of each caption, or keep them **Hidden**, with the Page pane's **Step numbers** row, on flow and grid pages.
- Print a Diagram on paper of any size: the Page pane's Size list ends in **Custom**, with **Width (mm)** and **Height (mm)** rows, 100 to 1000 mm a side. **Columns** now goes down to 1, and a larger sheet offers as many rows and columns as it has room for.
- Set **Aux line width** in Edit's View pane, and hide aux lines in Edit with the **Aux lines** switch; both apply to every project. The Eraser now lights up what a click or a box will take, hidden aux lines included.

### Improved

- Place each step number on a flow page 4 mm from the top left of what its step draws, with **Step numbers** set to **By drawing**, as new diagrams are. At the corner of its box, a number sat anywhere from almost touching the drawing to more than 20 mm from it. Diagrams saved before keep **At corner** until you switch them.
- Print the steps of a flow diagram that show the same paper at the same size, and an enlarged step at **Fill** about as large as the plain steps on either side of it. An arrow reaching past the paper shrank its step and the steps around it, and Fill grew a close-up until it filled its room. Saved pages keep their sizes until they are re-packed.
- Draw aux lines under the creases in Edit, Fold's crease pattern pane and the Layer order dialog, at three quarters of **Line width** until **Aux line width** is set, so a dense aux grid no longer hides the mountain and valley lines.
- Commit, undo and redo in Fold without a long freeze on sequences with many Import CP steps: on a 346-step sequence each took about 6.8 s in Chrome, and now takes about 0.2 s. The Diagram's check of steps linked to Fold is faster too.
- Copy and move lines on a large crease pattern in Edit without the wait: copying a 1,340-line selection of a 144,000-line pattern took about 3 s, and now takes 0.15 s.
- When a Fold Collapse can't fold flat, mark the vertices it touches as Edit's foldability check does, in Edit's shapes and on both panes, and say in the window how many there are. Only the first was marked, with a red dot.
- Run the Diagram title block's words across its whole width when **Model** and **Crease pattern** are both **None**; they stopped short of an empty square. With only **Crease pattern** at **None**, the title band runs the block's width and the model stands over its end, edged in white.
- Find the Diagram Page pane's settings grouped by what they cover, with the title block in a section of its own, and **Han characters** shown only when some text on the page needs it. The Style list ends in **New style…**, which opens Settings ▸ Paper, in the Diagram and in Fold.
- Show each row's tooltip in the viewport toolbar's menus, as right-click menus do. In Fold's 3D view menu, **Reset view**'s tooltip says where it will turn.
- Step Fold's Rotate **Exact angle** by 1° with its arrows and − and +, or by 15° with Shift. It stepped by 15°.

### Fixed

- In Fold, swivel where the creases meet at the end of a folded edge, where the edge stops and other paper carries on, with **Edge onto line** or **Valley and mountain**, including a valley and mountain drawn on one line. Each was refused.
- In Fold, squash a flap whose lower wall has paper folded under it along the spine. The squash read that paper into the upper wall and refused the fold with "The moving layers would pass through layers in their way".
- In Fold's 3D view menu, **Face this paper** turns to look straight at the paper in the middle of the view. Picked from the menu, it looked for paper where the pointer left the picture, often bare table, and did nothing. P still faces the paper under the pointer.
- In Fold's crease pattern pane, draw a precrease or pinch mark as an aux line on the step that makes it. It showed as a bold mountain or valley line until the next step.
- In the Diagram's Pose, save a flat step shown in **Perspective 3D** after pressing a view cube face or rolling with a Shift-drag. It failed with "The picture couldn't be captured", and every later move failed until Pose was reopened.
- In the Diagram's Pose, keep a Simulated step's picture when its saved shape can no longer be put back, as when an earlier version saved it. Pose folded the step from flat without a word, and leaving Pose saved that over the picture; Pose now shows the picture as it is, with **Fold Again**.
- On **Facing pages (print)**, run the ribbon off the outer edge of every right page that has a page after it. A right page could end its ribbon by the spine, so in print it went nowhere and the next page's started from nothing. A saved page changes when it is re-packed.
- Fit an enlarged Diagram step's box and selection to what it draws once it has marks. Any mark made it measure as its whole window.
- Keep a Diagram enlarge arrow off the pictures on a flow page. The page could lift it onto a picture it stood clear of.
- In the Diagram's Pages view, frame the new sheet after changing the paper size or orientation. The view could stay framed on the sheet before, with the new page running under the sidebar.
- In Edit, an Eraser click takes only a line of its **Filter**'s type again. It took the line under the cursor whatever the Filter said.
- In Edit, erase what is under a right-click that wobbles a pixel before its release. It erased a box a pixel wide instead, which could take nothing beside a line, or every line at a crossing.

## [0.13.0] - 2026-12-08

The compound folds and Repeat on 3D models in Fold, diagrams that run down stacked PDF pages, Diagram steps that start where the step before left the paper, and larger crease pattern PNGs.

Earlier versions open these locked: Fold swivels read with the valley on the layer behind, and Import CP steps landed from the back. They keep arrows drawn with **Constant Arrowhead Size** without drawing them, and show a Diagram step refreshed in this version as **Out of date**.

### Added

- Use the compound folds on 3D models in Fold. Reverse, Crimp, Squash, Petal, Rabbit ear, Swivel, Tuck, Pleat, Open sink, Closed sink and Unsink work on a panel of paper standing off the table, upright or lying beside a standing flap: the first pick sets the panel and the side you fold it from. Import CP lands on a standing panel too, and offers **Front up** and **Back up** where the panel is seen edge-on. Adjust order and Collapse still need a flat step.
- Repeat on 3D models in Fold. A range can start on, pass through or end on 3D steps, and be repeated onto a 3D model: raise one wing to 90° and repeat it across the centre line, or raise one wall of a box and repeat it onto the others. On the 3D pane, Repeat draws its axes on the paper, and Locate line draws your own there. In the Diagram, a Repeat on 3D paper is a 3D picture captioned "Repeat on the other side."
- Run a diagram down stacked PDF pages. New diagrams use **Stacked pages (PDF)**: the ribbon leaves the foot of a page on the side its last row reads toward, and the next page takes it up at the same place on its top edge. **Facing pages (print)** in the Page inspector lays out spreads as before, and diagrams saved before keep it.
- Turn a Diagram step to any angle with the Step pane's **Rotation** slider. It stops where one of the model's long edges stands straight, its readout takes a typed angle, and the arrow keys turn it a degree, or 15° with Shift. The Pages view's inspector has it too.
- Keep a short arrow's head full size with **Constant Arrowhead Size**, a switch in the Diagram's Layers pane for valley, mountain, fold-and-unfold and pleat arrows. Heads shrank with the arrow, so every arrow under about 11 mm at print size drew a smaller one. The switch is on for every arrow drawn from now on; arrows already saved keep the head they had.
- Export a crease pattern PNG at up to 4× with the new **Resolution** row, which names each size in pixels: up to 4096 × 4096 px for a plain pattern. A PNG still saves at 1024 px unless you pick a larger size. **Line width** and **Point size** step by a quarter, so lines can be thinner than 1.
- Read a swivel's valley on the layer behind in Fold, as a diagram draws it: the front layer's hinge, and the valley where it shows past the front layer's edge. Where the two lines can be read either way, a **Valley on** row offers **Front layer** and **Layer behind**, and the tool starts on the layer your picks lie on. Picked as drawn, the swivel creased the front layer and landed a different fold.
- On the website, a page about making origami diagrams, with the boat, box and crane to print as PDFs and the getting-started video.

### Improved

- Start a Diagram step where the step before left the paper. **Link Pattern…**, **Show as Folded** and **Import steps** take the pose that keeps the most paper where the step before showed it, after any Turn Over and Rotate between them, so a diagram imported one crease pattern per step no longer needs every step turned by hand. Refresh, Relink and Pose keep a step's own pose.
- Orbit, zoom and pan a large 3D model in Fold about four times as fast in Chrome, and five times in Safari and the macOS app, with every picture the same.
- On a 3D model in Fold, snap a located line's next pick to any face that meets the points already picked, not only the first pick's face. After a line is refused, click another point to replace the last pick and try again; Esc still clears them all.
- Start Fold's Rotate at an eighth turn clockwise, 45°. An angle you choose still carries to the next rotation.
- Show an X-ray window inside a Diagram close-up that takes it in, enlarged with the rest: in Annotate, on step cards, in the Pages view and in every export. A close-up showed the top layer the X-ray peeled away.
- Round the ribbon's turn toward a page break while it is still under a page's last picture, in the Pages view and the PDF.
- Place Turn Over and Rotate between steps on different pages on the longer part of the ribbon: before or after a stacked page break, either side of the spine, or at the edges when turning to the next spread.

### Fixed

- In Fold, make folds that were refused with "Too close to a point": through points a crease pattern lines up only nearly, and between points close together on complex models. A fold that is still refused says why, as "Points not quite in line" or "Points too close together".
- In Fold, squash a flap of several plies about a drawn **Line** hinge, such as a corner flap doubled by a later fold through every layer. It was refused with "The flap is held elsewhere".
- In Fold, petal-fold a flap whose top layer is wrapped round the paper under it, as after squashing that doubled corner. It was refused with "This fold cannot be made".
- In Fold's Import CP, land the pattern seen from the back when **Back** is chosen in the Layer order dialog's Side control. Apply always landed the front.
- In Fold, solve the layers of a 3D model whichever face is held. Holding a face that shows the back of the paper could cut the model into different pieces and refuse its layers.
- Stop Diagram steps linked to an Edit sheet reading **Out of date** when the drawing is unchanged. Drawing a line and deleting it again, or **Delete Extra Vertices**, cut the sheet's lines differently, and that alone made the step stale.
- In the macOS app, paste into a text field with ⌘V, and copy, cut, select all, undo and redo there with their shortcuts. They did nothing, or with crease lines copied, ⌘V pasted the lines into the pattern.
- Show the Linux AppImage's window on Wayland. It opened blank on some systems, such as Fedora's KDE.

## [0.12.2] - 2026-12-03

Valley and Mountain folds to any angle in Fold, a choice of the face every fold holds still, precreases through only the layers you pick, and a Solve Fold Angles mode that adds a crease.

Earlier versions open these locked: Fold's 3D steps, precreases through chosen layers and Import CP steps that hold a picked face, each with the steps after it, and Diagram steps linked to a crease pattern in this version.

### Added

- Fold to any angle in Fold. A Valley or Mountain fold has a **Fold angle**: drag its slider or type an angle, and short of 180° the folded pane turns 3D, with the paper that stays lying flat as a floor. Drag to orbit, ⌘-drag or middle-drag to pan, and press P to face the paper under the pointer. On a 3D model, pick on the paper or the crease pattern and fold again at any angle, fold along a crease that is already there, or click a standing fold's crease to give it a new angle. Turn over, Rotate, Precrease, Divide line, Unfold to step and Import CP work on 3D steps; the compound folds, Adjust order and Repeat are greyed out there for now.
- Send a 3D step from Fold to Edit, where it opens as a 3D figure in Fold's layer order, and bring it back as the same 3D state with **Import CP › From Edit**. **Export FOLD** writes 3D steps as 3D frames, and a `.fold` file with fold angles imports as a 3D state. In the Diagram, **Import › From Fold** adds 3D steps as 3D pictures that Pose can turn; they don't draw a fold line or arrow yet.
- Choose the face a fold holds still. Every fold keeps one face where the crease pattern draws it, front toward you, and folds the rest around it. In Edit, click **Hold still** on a folded figure's toolbar or menu, or **Pick** in the **Held face** row of its Pose section, then click a face on the crease pattern or on the figure. The face is saved with its sheet, and every fold of the sheet holds it: Edit's figures, Export and Share, and the Diagram steps linked to it, which offer Refresh. The layer order on screen stays as it is.
- Pick the held face in the Layer order dialog with the **Hold still** pin on its crease pattern pane: point at a face to preview the figure held by it, and click to hold it. The pin is in Edit's dialog, in a Diagram step's, where the face is held for that step alone, and in Fold's **Import CP** where the pattern lands on the flat sheet. A Diagram step's Pose section has a **Held face** row too, with **Pick** and **Reset**.
- Precrease only the layers you pick, in Fold. The Precrease tool's **Layers** section now picks layers: a row, a flap's chip, or a click on the folded paper. Layers joined by a fold the line crosses crease together, and the section says why. The Diagram marks only the creased layers, and the step reads "…, creasing only the 2 layers shown." On a 3D model each pick still creases its whole flap.
- Add a crease at a vertex with **Add crease and adjust one fold**, a new mode of Edit's **Solve Fold Angles**. Pick an interior vertex, then the crease whose fold may change: the tool previews the new crease and both folds, steps through the answers, and Apply makes both edits as one undo step.

### Improved

- Hold the face under the middle of the paper still in a new fold in Edit and the Diagram, or the face beside it where the middle lies on a crease. Folds held the pattern's face 1, wherever it happened to be, so figures came out turned or seen from the back. Figures and Diagram steps saved before keep the face they had.
- Show the whole **Locate line** list in Fold's tool window, without a scroll.
- Stop the Diagram's **Pages** view and its PDF and SVG export naming each enlarged step that prints on the page after the area it enlarges. Printed diagrams do that all the time, and the page break the notice suggested left a gap at the foot of the page. **Start a New Page Here** still keeps the two together.

### Fixed

- In Edit, fold a crease pattern in 3D without paper passing through paper where a crease is left unfolded, at 0°. The layer order could put a layer over one side of such a crease and under the other.
- Split Fold's crease marks where they cross on **Send to Edit**: partial precreases, and the aux lines Import CP or Collapse brings in, now meet creases and each other at a vertex, as if drawn in Edit. They arrived whole, crossing other lines with no vertex there.
- In Fold's Import CP, read a mountain or valley crease that a `.fold` file folds to 0° as a precrease, as Edit reads it. It was folded by its letter.
- In the Diagram's Annotate, dot a line set **Behind** in **In the folds** from its end when that end is snapped to a point. It was drawn plain; only a line placed freely was dotted.
- In the Diagram's **Pages** view, show the crease patterns in the Step pane's picker in their own colours after **Add step**. Every line was drawn in black.
- In the Linux app, open the line type lists of **Eraser**, **Delete line type** and **Replace line type**, and the measure tools' units, without the list closing at once or running off the screen.

## [0.12.1] - 2026-12-02

Not released. In the tagged build, Fold's Pleat tool crashed the Fold panel
once it previewed a pleat, so it was withdrawn before it was offered as an
update. Everything intended for it shipped in 0.12.2.

## [0.12.0] - 2026-12-02

Not released. In the tagged build, clicking a crease with Fold's Collapse
tool crashed the Fold panel, so it was withdrawn before it was offered as an
update. Everything intended for it shipped in 0.12.2.

## [0.11.0] - 2026-11-29

Collapse and Adjust order steps in Fold, Import CP of many step files at once, OBJ export of a folded model with its layers spread, and Fold steps that come into the Diagram spread, with their marks, and merged where one fold is made in several places.

Folded Diagram steps captured or refreshed in this version, and Fold's Adjust order and Collapse steps, open locked in earlier versions.

### Added

- Collapse a step along creases it already has, with the new **Collapse** tool in Fold (Shift+D). Click creases on either pane to set each one to **Valley**, **Mountain** or **Open**, and the fold lands live on the folded pane; with several layer orders, Enter steps through them. A Collapse stores only the creases it changes, so it follows edits to earlier steps, where an Import CP step keeps a fixed crease pattern.
- Change only which layers lie in front with the new **Adjust order** tool in Fold (Shift+T), as when a flap is tucked under another layer without a fold. It opens the Layer order dialog on the step's paper and adds a step that keeps every crease. In the Diagram the step reads "Rearrange the layers."
- Import several crease patterns into Fold at once: drop them on the Fold workspace or on the Import CP dialog, or pick several in its file chooser. Each file becomes the step after the one before, in the order of the numbers in their names, so `step-2` comes before `step-10`. A file that can't be imported pauses the batch with **Skip this file**, and the whole batch is one undo step.
- Export a folded model as **OBJ**, for Blender or any 3D tool, from a folded figure's **Export…** in Edit. The dialog sets **Spread layers** and **Amount** and previews the paper in 3D, and the file's layers are lifted apart as the preview draws them. A figure reopened from a saved project is folded again for the export.
- Use a crease pattern from a file in the Diagram's title block: the Page pane's Crease pattern menu ends with **Upload a CP or FOLD file…** (`.cp`, `.fold`, `.ori`, `.orh`).
- End a Fold Repeat before the step on screen with **End with**, beside **Start with**. A flap can be repeated across several axes in turn, as in a blintz: fold it, repeat it across one axis, then repeat the same steps across another.

### Improved

- Bring Fold steps into the Diagram spread. From Fold… and Send to Diagram give a step that Fold shows unspread the Diagram's default spread, and From Fold…'s cards now show each step as Add will make it, with its fold lines and arrows.
- Merge one fold made in several places into one Diagram step when importing from Fold. A fold made on both sides reads "Valley fold on both sides.", and one made at four corners "Valley fold in all 4 places." **Split** takes a merged card apart, **Join** merges a card with the next one, and **Merge symmetric steps** switches every mirrored group at once. Turned copies, such as a star's arms, are offered with Join rather than merged.
- Draw an Axiom 6 fold in the Diagram with circles at its two points and where they land, each arrow joining its own pair, captioned "Valley fold the points onto the two indicated lines." A fold along a line that is already creased keeps the usual arrow.
- Add a layer order constraint with a plain click: once a subject is picked, a click on a face adds the constraint as soon as it fits. Shift+click picks several faces for one constraint. Escape now clears the constraint being built and no longer closes the Layer order dialog.
- Shade 3D creases in every small picture of a crease pattern, as Edit's canvas draws them: the Diagram's pattern picker, step cards and References cards, Fold's Import CP list, the Simulate and References rails, the Export dialog's thumbnails and the Layer order dialog. A Diagram step linked before keeps its creases at full ink until it is linked again.
- Simulate a crease pattern with aux lines as though they weren't there. The aux lines are drawn on the paper and fold with it, where they cut the paper into thin triangles that crumpled as it folded. This covers Simulate, inline simulation windows and the Diagram's Simulated steps. A FOLD file from Origami Simulator, whose aux lines are facets, still bends along them, and **Bend along auxiliary creases** in Simulate's Creases section switches this for each document.
- Drag the model or the Layer reveal in the Diagram's Pose about twice as smoothly on large models: a 940-face model went from about 20 frames a second to 50 or more, in Chrome and in Safari. Fold's folded pane and Edit's spread figures share the speedup.
- In Fold's Reverse fold and Crimp tools, the **Opening** stepper lists only openings that land, the most even first, so the first one offered is usually the one a diagram draws. A flap the fold can't land without can't be left out, and the Layers section stays when a fold is refused.
- Squash more flaps at one vertex: at either end of the flap, with walls that don't nest inside each other, or with a top layer that runs on past the hinge.
- Tuck a strip into a pocket where a side flap lies over the pocket's layer at one end and folds into the strip at its hinge. The Valley and Mountain tools offer it as one more layer order.
- In Fold, Axiom 3 offers only folds that lay one picked crease or edge onto the other, and offers first the fold that brings the two picked pieces together. Axioms 5 and 6 order their folds the same way.
- In Fold, snap to a hidden fold where it reaches the side of the folded stack, as for "fold the flaps over, aligning them with the other edges" after a pleat folded behind.

### Fixed

- Fold a crease pattern in Edit that stopped at the wireframe with "Layer order couldn't be determined", with nothing drawn in X-ray or Paper. Whether it folded depended on rounding, so moving or re-exporting the pattern sometimes made it fold. A figure saved at the wireframe needs **Refold folded model**.
- Keep the crease pattern editable after File ▸ Open fails on a file Ori Studio can't read, such as a picture or a broken `.cp` or `.fold`. Edits, Simulate and References stopped working until the page was reloaded.
- Open the Layer order dialog on a fold whose crease is a mountain along part of a join and a valley along the rest. The dialog failed with an internal error; it now says the creases admit no layer order.
- Mark a folded Diagram step out of date when an aux line on its sheet is added or moved, and offer Refresh Picture. A step linked before offers Refresh when its pattern has aux lines.
- Peel layers in a Diagram X-ray window on a step spread by Default, where it peeled nothing, and draw the creases of the faces the window reveals. An Enlarged step's frame on a Default spread lands on the top layer, not the one under it. An X-rayed step captured before offers Refresh to add its creases.
- In a Diagram step folded in 3D, keep an aux line on a buried layer under the paper over it. It was drawn on top, as a stub across the face.
- Save exactly what Pose shows when you press Done on a Simulated Diagram step, and show the same shape when Pose opens again. A model still settling, a shape reached by moving the fold away and back, or Done during Play saved the wrong shape or nothing. A shape saved before it settled opens held, with **Resume simulation**.
- Draw only mountain and valley folds and the paper's edge in the Diagram's title block. Precreases and aux lines were drawn in its crease pattern and on the finished model.
- In Fold, with Spread layers off, keep a buried edge hidden under a woven layer order. A flap tucked into a pocket could show its folded edges through the layers over it as thin lines.
- Rabbit ear a folded corner in Fold without turning the whole sheet over: the tool now keeps the larger part of the paper still.
- Repeat a precrease in Fold across its perpendicular, such as a diagonal across a center line, which was refused. A Repeat can also be repeated across another axis; it was refused.
- In Fold, after clicking a rail button, Enter adds the step a shortcut such as Shift+R started. It pressed the button instead, in Chrome, Edge and the Windows app.
- Stop warning "Edge with paper on both sides" on a crease pattern's outer edges where its creases are drawn over aux lines. A stray aux line could also hide a real cut from the same check.

## [0.10.0] - 2026-11-19

Layer spread for 3D folded figures, a swivel on both sides of a model in one step, many more tutorial folds made directly in Fold, and a Default spread that keeps the paper its true size and reaches large models.

### Added

- Spread the layers of a 3D folded figure. In Edit, turn on **Spread layers** in the Spread section of Properties for a folded model shown in 3D; in the Diagram, a step shown folded in 3D has **Spread layers** and **Amount** in Pose. The layers lift apart along the folded shape while the paper stays joined at its creases, and each layer is drawn in front of or behind its neighbours as the layer order says, from whichever side you turn the model. It works in the Paper look.
- Swivel both sides of a model in one step, as tutorials often draw it: fold a strip up and squash the corner out on each side. In the Swivel tool's **Valley and mountain**, once a swivel's crease runs on to another folded edge, click **Swivel there too** and pick the second swivel's lines at the other end; the two fold together. Earlier versions open a project with such a step but keep the step locked.

### Improved

- Swivel more of the folds tutorials draw, which had to be imported as crease patterns. The Swivel tool now starts on **Valley and mountain**, the creases tutorials draw, and still keeps your choice from fold to fold. It swivels a thick, already-folded flap: every layer hinged to the moving paper is creased or carried along, and folds nested in the folded edge open with it. It also turns a flap out or in about the corner where its two hinges end. When **Edge onto line** can't make a swivel, its notice says why and switches to Valley and mountain in one click.
- Squash more pockets: a flap whose walls are several layers each, with **Opens under** and **Opens over** to choose how deep it opens; two pockets that share their lower layer, together in one click, as on a blintzed preliminary base; and a closed pocket opened deeper than its first flap, such as a paper hat pressed flat into a square. Earlier versions keep a squash opened at a chosen depth locked.
- Reverse fold a point whose walls are several layers each, such as a corner folded in half three times. Petal fold a squashed flap, as on the frog base, including one whose lower layer runs on past the hinge. An open sink now rides over paper folded into its pocket.
- Tuck a corner into a pocket against paper already inside it, or behind its own layers past layers that cross the fold. The Valley and Mountain tools' layer order now offers both landings.
- Import CP and **Collapse from CP** onto any sheet Fold starts from: a regular hexagon or pentagon, or any convex sheet of 3 to 8 sides. They worked only on squares and rectangles.
- Show the valley and mountain folds of a Fold step that imports a crease pattern (Import CP or a Collapse) as line marks in the Diagram, as rabbit ears, squashes and swivels already did. The step came in as the precreased sheet with every crease grey. The marks can be edited, and Refresh brings back the step's own marks and keeps yours.
- Draw a Diagram valley or mountain line laid along a crease or an edge as a dashed line. The line under it showed through the gaps between the dashes, so the fold read as solid; now the stretch it covers is left out, on the Annotate canvas, step cards, pages, print and PDF. Export Picture… and Pose still draw the whole picture.
- Keep lifted paper its true size in a Default spread: a lifted flap now draws back toward its hinge instead of stretching. The **Layer reveal** pad also reaches no reveal at its centre, since the paper now opens without one.
- Spread large, deeply layered models by Default, where they were refused with "Spread resource limit exceeded". A 940-face model folded 86 layers deep now spreads in about 5 seconds.

### Fixed

- Add a folded step to the Diagram for a model whose layers can't be spread by Default. The capture failed with "The picture couldn't be captured"; the step now shows its layers unspread and says so, with Affine and Depth still on offer. In Edit, Export and Share, **Spread layers** stays on with the note "These layers couldn't be spread", where Edit held **Spread by** and Export and Share turned the spread off.
- Show the nearer layer in a Default spread where the layer order doesn't relate two layers. A layer from deep in one stack could be drawn over the top of the stack beside it.
- Draw the creases of lower layers on their own paper in a Default spread. Where lower layers showed through, their precreases drew as stray lines running out of the paper. A picture captured before keeps its lines until it is posed again.
- Draw the fold lines of a Diagram step shown as Simulated cleanly on the page. They went thin and shifted sideways piece by piece, kinked where creases crossed them, and broke into gaps where creases met, though Pose's live simulation drew them cleanly. Simulated steps already in a diagram are redrawn the same way; a line an earlier capture left out comes back when the step is posed again.
- In Fold, snap to a crease mark's end where it crosses a fold under the top layer. The folded view offered nothing to snap to there.
- Swap a pleat's ends in Fold: **Swap** now moves the end beyond the mountain line. It was refused for every pleat.
- In Fold, offer **Precrease the hinge first** on a refused petal fold only where precreasing the hinge lets the fold land, and precrease it through every layer. The button was offered where it didn't help, and it precreased only the top flap.

## [0.9.0] - 2026-11-01

A new Default layer spread that keeps the paper joined at its creases, in Fold and the Diagram, and spread and layer order for Edit's folded figures and in the Export and Share dialogs.

### Added

- Spread a flat fold's layers with the new **Default** spread in Fold and the Diagram. It lifts the layers apart while the paper stays joined at its creases, so the figure still reads as one sheet. Drag the **Layer reveal** pad, or use the arrow keys, to choose which way the layers open. In the Diagram's Pose, **Perspective 3D** shows the same spread from any angle. A new Diagram picture of a flat fold starts spread at 7%; in Fold, spread starts off, and Default starts at 7% when you turn it on. Saved files keep their Off, Affine or Depth choice, with Default offered beside them.
- Spread a folded figure's layers in Edit, from the new **Spread** section of Properties: Spread layers, Spread by (Default, Affine or Depth), Amount and the reveal pad. X-ray draws the spread see-through. The spread is saved with the project and kept through copies and refolds, and a figure's own **Export…** writes it as the canvas draws it.
- Choose the layer order and the spread of a folded figure when you export or share it. **Export crease pattern** and **Share** have **Edit Layer Order…**, which opens the Layer order dialog, and the same spread rows, and the exported file matches the preview. An order chosen there is used for the export only and does not change the project.

### Improved

- Set a spread's Amount in whole percents in every spread row, in Edit, Fold, the Diagram, Export and Share. Its readout keeps one width, so the slider no longer moves under the pointer while you drag.
- Draw Fold's paper and the Diagram's Pose in the background, so the canvas keeps responding while a large fold redraws. Changing the spread or the view in Fold no longer replays the fold sequence.

## [0.8.0] - 2026-10-30

A Layer order dialog that chooses how a flat folded figure's layers stack, in Edit, the Diagram, Pose and Fold, and empty Diagram steps that offer a pattern and an Import menu straight away.

### Added

- Choose how a flat folded figure's layers stack in the new **Layer order** dialog. Pick faces on the crease pattern or on the folded figure, and build constraints as sentences, such as "D in front of H, K" or "A behind B". The dialog previews each constraint before you add it, says which constraints clash and why, counts the layer orders that fit, and steps through them with ‹ ›. ⌘Z and ⇧⌘Z undo and redo every change in it. View the figure from the front, the back or the side, with X-ray and Rotate Left and Right. A large figure can take up to a minute to open, with Cancel while it works.
- Open Layer order wherever a flat fold appears. In Edit, open it from a folded figure's toolbar, context menu or Properties, or fold a selected sheet straight into it with **Fold with layer order…** (Shift+G). In the Diagram, a step's Layer order row edits its order, and ‹ › steps through the solutions that fit its constraints. Pose has **Edit order…** and ‹ › on its toolbar, and Fold's **Import CP** chooses its order in the dialog. A project keeps the constraints and the order they chose; a figure without constraints folds and saves exactly as before.

### Improved

- Fill an empty Diagram step in fewer clicks. Its Step pane shows the pattern picker at once, two patterns to a row, starting on **Folded**. The empty diagram and an empty step's card both have an **Import** menu (From File, From References, From Fold), and an import into an empty step fills that step instead of adding a new one after it.

### Fixed

- In Fold, **Send to Edit** sends the step you have selected. It sent the last step's crease pattern, and a broken step after the selected one turned the button off.
- Draw arrowheads in the Fold workspace at a readable size. They were about 5 pixels across with the Diagram's pens.
- Undo a fold made from the selection toolbar. Undo did nothing, or undid the step before it and took the new figure with it.
- Undo a Delete or a Refold of a folded figure and get back a figure that still folds. It came back as "invalid folded figure handle", or drew another figure's fold.
- Keep File ▸ New, Open and Import from replacing the document while a dialog is open. A file opened from the Finder while a dialog is up now asks you to close the dialog first.
- On Linux, pick a `.oriconfig` file in **Import Oriedita Shortcuts**: the file chooser listed only folders. Image and import choosers also show files with upper-case extensions, such as `IMG_0412.JPG`.

## [0.7.1] - 2026-10-25

Drawing on the Diagram's Annotate canvas lands under the pointer in the Mac app and Safari.

### Fixed

- In the Mac app and Safari, draw on the Diagram's Annotate canvas where you press. A line started away from the pointer: above and to the left at the usual fit zoom, below and to the right when zoomed in, and off the picture at high zoom. How far a press reached to pick or snap to a mark also grew and shrank with the zoom. Chrome and the Windows app were not affected.

## [0.7.0] - 2026-10-25

A new Fold workspace that folds a sheet step by step and sends the steps to the Diagram, rotations by any angle in the Diagram, and large crease patterns that delete, select, undo and simulate without stalls.

### Added

- Fold a sheet step by step in the new **Fold** workspace, the way you would by hand. Locate a line with the Huzita–Justin axioms, a free line or an existing crease, or mark equal parts or a ratio with **Divide line**. Then fold through the layers you pick (the top flap by default): valley, mountain, precrease (the whole line, a segment or a pinch), inside and outside reverse, crimp, pleat, squash, petal, rabbit ear, swivel, open and closed sink and unsink; turn the paper over or rotate it. Every step keeps its flat folded form, crease pattern and layer order. The step strip branches, with undo and redo; unfold the last step or go back to any step; **Repeat on the other side** replays a run of steps across the sheet's symmetry axis. **Import CP** starts from a crease pattern file, a sample, or Edit's sheet or folded figure. A project that holds Fold steps needs Ori Studio 0.7.0 or later; earlier versions ask for an update instead of opening it.
- Send Fold steps to the Diagram as illustrated steps, or pick them in the Diagram's **From Fold** browser. Send a step to Edit, export it as FOLD with a frame per step, or export step pictures.
- Rotate by any angle in the Diagram. A turn between steps and a rotate mark offer **Custom** beside 1/8, 1/4 and 1/2 of a turn, with an angle from 0.1° to 359.9°, such as 135°.

### Improved

- Delete creases from a very large crease pattern in under a second. On a project of 489,093 creases in 204 sheets (measured in the web app), deleting 20 selected sheets took 30 seconds and Select All then Delete nearly three minutes, and nothing else on the canvas responded until it finished.
- Select, undo and redo in very large crease patterns faster, with less memory. On the same project, selecting a sheet takes about a third of a second where it took two thirds, and Undo or Redo of an edit about half a second where it took two and a half. Each edit kept a full copy of the pattern for undo; the browser tab ran out of memory after 39 edits, and now holds the full 100 steps of history.
- Play and scrub a simulation of a very large crease pattern smoothly. On the same project, Play ran at 3–4 frames a second and reached about 30% folded in 10 seconds; it now runs at full frame rate and folds completely in that time. Opening Simulate from the selection toolbar is ready in under 4 seconds, where it kept the app busy for minutes after it appeared.

### Fixed

- Open the paper export dialog and select large parts of a large crease pattern without a crash. The dialog could crash while drawing the page, and a large selection could crash the selection toolbar and take the canvas down with it, most often in the Windows app.
- Reflect a selection over a line without creating broken creases when both points of the axis are the same point. Two angle-restricted crease tools had the same problem with a one-point pick. References now skips broken creases already in a pattern, instead of refusing to open.
- Say "The search timed out." when an ExplOri search runs out of time while its results download, instead of reporting an unknown error.
- Stop showing "Something went wrong in the background" for harmless browser notices, which caused most of these messages.
- On the web, keep a tab opened before an update working. A feature first used after the update, such as **Export all steps**, could fail to load until the page was reloaded.

## [0.6.2] - 2026-10-20

Diagram steps imported from Defox projects and from batches of crease patterns and pictures, an example crane to start from, a redesigned Layers pane, very large crease patterns that open, select and simulate in seconds instead of minutes, and external links that open from the desktop app.

### Added

- Import steps into a diagram with **File ▸ Import Diagram Steps…**, the empty Diagram's **Import…** button, or by dropping files or a folder on the Diagram. Bring in a batch of crease patterns and pictures (SVG, PNG, JPEG or WebP), or a **Defox** project. Each crease pattern is folded into a step and added to Edit beside what is already there, in a grid whose columns and gap you choose; one that doesn't fold keeps its crease pattern as the step's picture. A Defox project keeps each saved view as Defox drew it, symbols included, linked to its crease pattern. **Finish import now** stops folding and keeps the remaining crease patterns as previews, and one Undo takes the whole import back out of both Edit and the Diagram.
- Open an example from an empty Diagram: under **New to diagrams?**, **Open the example crane** opens a 28-step crane diagram with its crease pattern and title block, and **Watch the walkthrough** links to a video tour.

### Improved

- Open and work in very large crease patterns in seconds instead of minutes. On a project of 489,093 creases in 204 sheets (measured in the web app), opening takes under 6 seconds where it took 29; selecting a sheet brings up its toolbar in under a second where it took 68; Simulate opens on the sheet in under 3 seconds where it took 85; and the toolbar's Save to image and inline simulation take under a second where they took 13 and 15. Export PNG… and Export SVG… of the whole canvas run about four times faster, with identical results.
- Move through large diagrams without stalls. The Steps and Pages views draw only what is near the view, and the Pages view pans and zooms a cached picture of each page, sharpened once the zoom settles; exports are still drawn from the vectors. Scrolling a 205-step, 23-page diagram no longer stalls for seconds at a time.
- Read a crease pattern's sheets the same way in Edit, Diagram, Simulate and References: a sheet is the area inside a closed outer border, and a border line drawn inside it belongs to the sheet instead of splitting it. A sheet with such a wall now gets the selection toolbar and is planned in References instead of refused. Simulate and References list only closed sheets, and Simulate's list counts each sheet's creases, as References does. A Diagram step linked to one half of a walled sheet now reads as missing; relink it to the whole sheet.
- Lay out the Diagram's **Layers** pane, in the Pages view and in Annotate, as one-line rows with Delete at the end of each, under a header that says what the list holds ("Page 1 · 7 steps"). The inspector sits below in its own scrolling region; drag the divider to resize it, or double-click it to reset. In the Pages view a step's inspector also sets its picture and its instruction. A mark drawn more than once is numbered ("Circle 2"), and a hand-placed step is marked with a dot instead of a MOVED badge.
- Join an auxiliary line left in pieces with **Delete Extra Vertices**. A vertex where two collinear auxiliary lines meet and nothing else does is now removed, while one that a crease ends on stays. Creases are treated exactly as before.

### Fixed

- In the desktop app, open external links in your web browser: the toolbar's Discord button, the About dialog's links, Open in ExplOri, Visit DEFOX, the design attribution bars, the error screen's Report an issue, and the Linux update card's download link. They did nothing, and the start screen's Discord and GitHub buttons replaced the app's own window with the website. On the web, those two buttons now open a new tab instead of leaving the app.
- Fold a sheet in Simulate and in inline simulations when a crease ends part-way along a border side that isn't split there. The sheet was read as one bare face and stayed flat. Exporting, saving to an image or sharing such a sheet from the selection toolbar now also keeps auxiliary lines that end the same way; they were left out.
- Draw auxiliary lines under a flat folded figure's edges in exports and Diagram pictures. Their grey ends were painted over the black outline.
- Save a project without a second copy of its crease pattern. A project that wasn't imported from a FOLD file gained a duplicate of its pattern the first time it was saved after reopening. A file already saved with the copy keeps it.
- Keep memory in check over a long editing session. Crease edits, selections and grid changes each kept a full copy of the pattern in the undo history with no limit; the history now keeps the last 100, as it already did for annotations and folded figures.

## [0.6.1] - 2026-10-20

Not released. In the tagged build, a step added in the Diagram's Steps view
stretched to the full height of the pane in Safari and the desktop app, so it
was withdrawn before it was offered as an update. Everything intended for it
shipped in 0.6.2.

## [0.6.0] - 2026-10-16

A new Diagram workspace for printed folding instructions, Pin and Pull tools in Simulate, OBJ export of a simulated fold, and References that reopen as they were saved.

### Added

- Make printed folding instructions in the new **Diagram** workspace. Each step's picture is a pattern from the Edit canvas — shown as its crease pattern, folded (flat, with any of its layer orders, or 3D) or simulated at any fold percentage — a step pulled from References, its marks editable, or a picture of your own (SVG, PNG or JPEG). Turn, rotate or orbit it, spread a flat fold's layers apart so the hidden edges show, and draw the standard symbols: valley, mountain, fold-and-unfold, pleat, push, white and solid arrows — shaped node by node if you like — fold lines, angle bisectors, equal divisions, right angles, circles, stars, eyes, ovals, rectangles, labels, callouts, close-ups, and X-ray windows that show what lies under the top layers; put a mark behind a flap to draw it dotted there; copy, paste and flip marks. Enlarge an area of one step and show the next steps as a window of it. Turn-overs and rotations go between steps, unnumbered. Lay the steps out on A4, A5, B5 or Letter pages, as a grid or a winding flow, the paper kept one size from step to step and zoomed in where the model stays much smaller; give any page its own number of steps and move steps on the page by hand. Open page 1 with a title block — the title, the credits and a description beside the crease pattern, with the finished model in front of it — and export a PDF with the text embedded, or a ZIP of the step pictures. A step linked to a pattern says when the pattern has changed and refreshes on request; moving the pattern on the canvas is not a change.
- Pin faces in the **Simulate** workspace and fold the rest of the paper around them. A tool rail beside the canvas holds Orbit (O) and Pin (P).
- Pull the paper open in Simulate with the **Pull** tool (U): pin what should hold still, drag any other part, and it turns about its creases and stays where you let go.
- Export a simulated fold as **OBJ**, from Simulate and from inline simulations, with texture coordinates taken from the unfolded sheet, so it imports into Blender ready for a texture.
- Export a paper style from Settings ▸ Paper with an **Export…** button beside Import…; the two slots are now named Display style and Export style.

### Improved

- Reopen a project with the **References** workspace as it was saved — the plan, its settings, the mode, the sheet, the open card and the chosen ways — without planning again.
- Export each face of a flat folded figure as one editable path, woven flaps included, so reshaping a face in Inkscape moves its fill and outline together.
- Draw a number field as one joined control, with its unit inside the field.
- Choose Simulate's render Style (Paper or X-ray) and Color (Paper or Strain) with segmented controls instead of dropdowns.
- Give the crease-angle popover the same look as the other tool windows.
- Leave a hidden layer's row blank in the Layers menus, instead of showing its icon as if it were a third state.

### Fixed

- Save and Save As from every workspace when a crease pattern is open on its own. They were greyed out everywhere but Edit.
- Import SVG reference images on the Edit canvas. Insert ▸ Image and drops offered `.svg` but every SVG failed to load.
- Fit the View pane's grid scale rows to the pane instead of running past its edge.
- Fold the same way every time Simulate opens. Whether the opening material push landed before or after the first settle could flip a bistable fold, such as the crane at 60%.

## [0.5.2] - 2026-10-01

One paper style and one export dialog for every folded surface, other ways to fold a precreasing step, and update checks that work behind a proxy.

### Added

- Fold a precreasing step another way. Beside the planner's pick, each card in the References workspace offers the best construction of each other kind the paper allows at that step — corner to corner, a corner bisected, through two marks, a swing onto a crease — up to four in all. Dots along the card's foot show how many there are; "Way 2 of 3" under the sentence, ↑/↓, the context menu, or a vertical swipe on a phone switches between them, and the card, the diagram and the fold animation all follow the choice. Switching a way never re-plans the rest of the sequence.
- Add one **paper style** for every surface that draws paper — the simulator, the 3D and flat folded figures, and the References steps — under Settings ▸ Paper: paper colours, lighting, and a pen each for edges, folds, diagram creases, auxiliary creases and arrows. It has a Display slot and an Export slot, Default and Diagram presets alongside saved and imported ones, and per-object overrides in the Properties pane that are saved with the `.osf` file.
- Export every paper surface through one dialog, with a live preview of the exact file: SVG or PNG, the style, a size in millimetres, margin, background, PNG resolution and whether to keep hidden faces. SVG exports keep each face as a whole object in view order, with buried layers kept and marked. In References, **Export all steps…** saves the whole sequence as one ZIP.

### Improved

- Draw a folded figure's **Shadow** as a soft contact shadow cast by each layer onto the paper beneath it: continuous along an edge, rounded at corners, kept on the paper it falls on, and deeper where the ledge is more sheets tall. The old per-edge bands spilled over flap tips, notched at corners and darkened where they overlapped. SVG and PNG exports draw the same shadow.
- Draw ExplOri result trees as their mirror image: pairs of flaps as exact reflections on either side of a dashed mirror line, turned to agree with the crease pattern beside them. A pattern with no mirror is drawn without a line.
- Give every menu one row style — inset, rounded, filled solid under the pointer or the keyboard — with a check mark on the current value and a red fill on destructive rows. Highlighted text now meets WCAG AA contrast in every theme; the old white-on-accent text fell short in 22 of 23.
- Round every control, card and floating surface to one radius, so a number field and its stepper buttons match the select beside them. Design's tab strip is the same height as the References and Simulate headers, and the Edit workspace's tool card animates its height instead of jumping.
- Leave the References fold animation off until asked. **Auto-play folds** now defaults to off, so a fold plays on Play, Space or the menu; turn the setting on to have each fold play on arrival. A choice already made either way is kept.

### Fixed

- Check for updates behind a proxy. The desktop app's update check ignored the operating system's proxy settings, so on a machine with one configured every check failed while the rest of the app worked. A check now also gives up after 30 seconds instead of hanging, and a failure is reported by its cause.
- Close an open menu-bar menu when clicking on the crease pattern canvas. The click landed but the menu stayed open.

## [0.5.1] - 2026-09-21

Two desktop fixes — a folded figure's colour picker, and ExplOri search — with faster precreasing sequences and a detector solve that reads the image's own ink.

### Added

- Offer **Review & Fix** beside Add after a clean Detect CP solve, not only after something went wrong. It opens the recognised pattern in the Edit workspace with the image behind it and the solver attached, which is the one place a vertex can be pinned or moved before the solve is run again.
- Warn, once per plan, when a precreasing sequence contains approximated folds. If the pattern came from Detect CP from Image, the detection may have converged on an inaccurate solution, and the reference points are worth checking.

### Improved

- Recover a detected pattern's construction from the image's own ink. A solve that passed the folding checks could still carry dimensions a little off the reference; the solver now measures the original strokes, proposes nearby constructions, and adopts one only when it fits the image better and passes every check. Exact recoveries on the clean benchmark rise from 287 to 319 of 421.
- Plan a precreasing sequence in a fraction of the time. The presentation pass stops scanning at its own caps, so a 3,600-crease pattern's sequence takes 34 seconds where it took 125; and ReferenceFinder's line search scores each reference once, so a round of line queries on a 330-line pattern takes seconds rather than a minute.
- Let a precreasing sequence run as long as the pattern needs. The 30-second ceiling is gone, Stop now reaches the plan (it never had), and the last card says how the run ended — finished, stopped with N of M creases made, or incomplete with the rest listed under the cards. The progress counter counts what is left, rather than reading "Folded 0 of 332" a minute in.
- Give the Simulate workspace's Patterns rail the References look: crease-coloured thumbnails at a constant stroke width, with an index chip and a face count under each card. On a phone the list comes first, and a card opens the simulator with a Back button.

### Fixed

- Keep a folded figure's colour picker open. On the desktop app and in Safari, choosing Front or Back colour from the figure's Style menu showed the picker only until the mouse moved, and a pick that did land left the next click on the page dead.
- Reach ExplOri search from the desktop app. Every search from the desktop had failed since the feature shipped: the app asked its own origin, which has no search proxy, and reported the answer as a timeout.
- Restore Undo on older WebKit. On a WebKit from before Safari 15.4, every ⌘Z was refused; a similar gap on macOS 10.15 failed an ExplOri search before the request left the app.
- Refuse a Copy or Move whose points would place creases nowhere. Clicking the same source vertex twice in a four-point Copy scaled every endpoint to infinity and appended invisible creases that poisoned point snapping and stopped the file opening again. The transform is now refused, the snap ignores such points, and a file already carrying them opens with them dropped.
- Stop a precreasing sequence on a very dense pattern failing outright. Passing the planner's point cap now ends the plan cleanly and says so.
- Show the context-lost notice, and recover when the context returns, when WebGL is lost before the first frame — instead of telling the user to update their graphics drivers.
- Tell a browser without module workers that it cannot run Ori Studio, instead of failing every engine with a "worker stopped" toast.
- Stop a page Chrome has translated raising an error toast for the browser's own cross-origin placeholder error.

## [0.5.0] - 2026-09-17

A References workspace that works out how to fold a pattern, a Properties pane, and a new crease-pattern detector.

### Added

- Add the **References** workspace, beside Edit, Design and Simulate. It shows the open crease pattern read-only and answers two questions about it. **Find a reference**: tap a vertex or a crease and get ranked folding constructions for it from Robert J. Lang's ReferenceFinder, each step drawn as a card and on the pattern itself; approximate solutions are opt-in. **Precreasing sequence**: an ordered sequence of folds that creases every line of the design from a blank sheet, with pinches wherever a mark is all that is needed, mountain and valley, and the turn-overs a folder would make. The phone layout is a first-class case throughout.
- Play each step's fold. A Play button, Space, and an auto-play setting run the paper from flat to folded and back on both tabs of the References workspace: the flap lands exactly where a sharp fold would put it, pinches are pressed around the marks the fold passes through, and a turn-over rolls across the table.
- Add a **Properties** pane to the Edit workspace, beside View. It shows the editable properties of whatever canvas object is selected — reference image, text box, folded figure, inline simulation window, suppression region — with one undo entry per change.
- Add **Pin Vertex**, beside Move Vertex and on the solve chip. Pin the junctions whose position you already know and the exact solver, Move Vertex, Move and Lengthen all hold them while everything else re-equilibrates. Pinned vertices draw amber.
- Give a folded figure its own **Style** menu, on the figure's floating toolbar and its right-click menu: render as paper, wireframe or X-ray, front or back, the three paper colours, and shadow. It acts on the figure you clicked, not on whichever figure happens to be active, and the viewport bar's Folded models dropdown retires.
- Offer to detect a crease pattern dropped on the Edit canvas. When an image that looks like one lands there, a pill offers **Detect creases** and opens the Detect dialog with the image already loaded. The check runs on the device and downloads nothing; Settings ▸ General turns the suggestion off.
- Ask, before detecting, that the crease pattern in the image was obtained legally and that you have the right to use it.
- Add **Pair with mirror** and **Pair all mirrored** to box-pleating symmetry, and make Unpair mean unpaired: a vertex now mirrors only its explicit pair, so an unpaired vertex no longer follows whatever sits at its reflection. A `.bps` import, or a design whose two halves were drawn without mirror draw, mirrors nothing until it is paired; Pair all mirrored does it in one step.
- Offer the desktop app on the website. The start screen, the landing page, the workspace toolbar and the About dialog link to the installer for each platform.
- Add a Discord link to the workspace toolbar. New, Open and Save leave the toolbar and stay in the File menu.

### Improved

- Recognise crease patterns with a new detector. Dense patterns keep the nearby junctions the previous model lost, and cyan construction lines come through as auxiliary lines rather than valley folds. On patterns the model never trained against, exact recognitions rise from 74 to 92 of 112. The model is downloaded once, as before, and is 1.5 MB where the old one was 45.
- Find the paper in a photo that is rotated or a few degrees off square, and crop to the paper rather than to a box one edge wider — a title, legend or page rule beside the pattern no longer stretches the crop. A tall image now fits the crop pane instead of running off the bottom of the dialog.
- Solve a box-pleated design onto its grid. The exact solver reads the lattice from the geometry and snaps every vertex to it, so the answer lands exactly on the grid rather than a fraction of a pixel off, and the grid completes the creases that leave the paper edge in the last cell.
- Straighten a crease that runs through several vertices. Detection bends such a line a degree or so at each vertex, and the solver held the halves as separate lines; it now reads which creases are one line and solves them as one. A 22.5° design's 11.25° subdivisions are held on their half step.
- Put a crease's contact with the paper edge on the crease's centreline. A shallow crease met the border a few pixels along the edge from where it was drawn, and two shallow creases meeting at one point decoded as two.
- Recover the construction behind a recognised pattern. A solve that passed the folding checks could still carry the image's noise or pick the wrong construction; it now proposes nearby construction coordinates and propagates them through the folding constraints, and a large clean pattern finishes within a 25-second budget instead of stopping after the lattice pass.
- Give the simulator one **Restart** control (`R`) in place of Refresh and Reset. It rewinds the fold and puts the view back to its opening transform; Cmd/Ctrl+← and Cmd/Ctrl+→ jump to the flat and folded ends and leave the camera alone.
- Recolour a folded figure without refolding it. A flat figure keeps its fold graph after the fold, so a colour tick no longer rebuilds it.
- Let an open menu own the keys aimed at it. Escape on a context menu now closes the menu and keeps the selection, and Delete with a menu open no longer deletes the object the menu is about.

### Fixed

- Stop the simulator's rebuild changing the camera and paper colour. Refresh dropped the only session it had and reopened on the default view and the default blue.
- Make Cmd+drag pan wherever it starts. Over a canvas object's body, its resize or rotate handle, or a focused folded figure, it moved, resized, rotated or orbited instead; the middle button and the hand tool were wrong in the same places.
- Resize a text box around its text instead of sliding the text out of the frame.
- Stop the Windows build opening a console window beside the app, which quit the app when closed. Contributed by @amatouhake.
- Stop "Unpair from mirror" leaving the two vertices mirroring each other.

## [0.4.0] - 2026-09-04

Crease patterns read from images, and a tool for moving a vertex.

### Added

- Add **Detect CP from Image**, in beta. Point Ori Studio at a photo, scan or screenshot of a crease pattern and get an editable pattern back. The model is downloaded once per device, verified, and kept; the desktop app runs it natively on Apple Silicon and Windows, and everywhere else it runs in the browser engine, on the GPU where there is one. Two limits worth knowing: it works best on small and medium crease patterns, and a solve guarantees a pattern that folds flat, not necessarily the one the designer drew.
- Add **Move Vertex**: grab a junction, drag it, and every crease that ends there follows. Creases that merely pass nearby are left alone, the destination snaps like any other draw point, and the whole drag is a single undo.
- Repair a detected pattern before solving it. The pattern lands under a region that quiets the angle checks while its topology is fixed; Solve then runs the exact solver over the creases as drawn and offers Accept or Try again with a sentence saying what remains. A slow solve can be stopped, and a refused answer names what it would have broken.
- Add Settings ▸ Models, which lists the detector versions on this device and can download, update or remove them.

### Improved

- Let the desktop app bind the chords only a browser reserves. `Mod+R`, `Mod+W`, `Mod+T`, `Mod+L`, `F5` and others were refused on every surface because the web cannot have them — the desktop app can. `Mod+R` in particular is a shipped default twice over, as Optimize Scale and as Reflect Through Lines, and the browser was eating both. An imported Oriedita configuration now keeps the chords only a browser objects to, instead of discarding them.
- Hold a pleated design to one pitch. A detected box-pleated or 22.5° design came back foldable with every pleat crease wherever pixel noise had put it; equal spacings are now found and held, taking a 30-crease run from 1.1% spread to none.
- Pin a designed pattern to its angle family, so a solved 22.5° or hex pattern keeps the angles it was drawn on rather than settling near them. 30° and 15° join the families.
- Solve a hard pattern in a fraction of the time. Ordering the system by reverse Cuthill–McKee and reusing its symbolic factor takes a 7.7-second solve to 0.09 seconds.
- Say when Big-Little-Big is what stands between a pattern and folding flat, rather than reporting a clean solve for a pattern that still will not fold.

### Fixed

- Stop the flat-foldability check answering differently depending on which way up the pattern is. The same pattern, rotated, reported between two and five violations that were not there, and no reported site survived every orientation.
- Stop counting auxiliary lines as folds. A guide line through a vertex made its four folds read as degree five — "cannot fold flat wherever the vertices sit" — about a vertex that folds perfectly well.
- Keep the app working on a page the browser has translated. Google Translate rewrites the text nodes React is holding, which took out whatever was on screen; the box-pleating optimizer dialog vanished every time it was run on a translated page.
- Stop a `$` in a share title corrupting the link's preview card. The title was expanded as a replacement pattern, splicing the rest of the document into a meta tag.
- Stop the share dialog reopening empty after a dismiss that lands while the link is still being created.
- Stop an armed shortcut capture eating the whole keyboard.
- Ask the renderer's own question when probing WebGL support, so a browser that matches extension names case-sensitively no longer yields a probe that says "supported" and a renderer that throws.
- Stop File ▸ New advertising a `Mod+N` no browser will ever deliver.

## [0.3.1] - 2026-09-01

The first release you can use on a tablet or a phone.

### Added

- Add touch support throughout: a tablet workspace, a phone layout, and an installable PWA. Gestures are arbitrated across the whole crease-pattern surface, so a pinch no longer fights a drag, and the phone toolbar and tool sheet can be given your own favourites.
- Add context menus to every canvas surface, so the verbs a thing offers are reachable where the thing is.
- Add a view cube to the Simulate workspace for orienting the folded model.
- Fold paper that has a hole in it. A sheet with an interior boundary is no longer refused as unfoldable.
- Add an Insert menu, and let creases be drawn at an active fold angle rather than only assigned one afterwards.
- Solve fold angles for undecided creases, and stop a silent solve reading as success.
- Bisect parallel creases between two crossing destinations, which Angle Bisector previously had no way to express.
- Let a click select creases with the lasso tools, not only a dragged loop.

### Improved

- Draw the document grid and non-180° fold angles into exported and shared images, so an export looks like what was on the canvas.
- Default non-180° creases to the opacity display, making a partially folded crease legible at a glance.
- Take the stroke-sizing reference off the render path and bound the orbit-camera queue, removing zoom and orbit stalls that grew with the session.

### Fixed

- Stop the simulator mirroring every crease pattern. The simulated model was a reflection of the sheet it came from.
- Fix a crease pattern that simulated as two torn halves, and close the 3D layer-order hierarchy before searching it.
- Stop a selected mountain crease reading as a valley.
- Read ORIPA's line-type codes the way Oriedita does, so `.cp` files round-trip with the right assignments.
- Fix Angle Bisector on parallel lines, and the rendering blow-up it caused.
- Let Make Auxiliary reach an unassigned crease.
- Let creases take a press from the image or text sitting under them.
- Ask the worker before committing a simulator canvas, fixing a blank render on some Linux systems.
- Stop the welcome screen's figure taking the page down with it.
- Draw folded figures above crease points and vertices, and stop a live transform stranding the fold-angle badges.
- Let a design be authored beside an imported crease pattern, and balance the design tab's two ends.
- Correct several Japanese translations.

## [0.3.0] - 2026-09-01

Not released. The tagged build lost its Intel macOS leg to a toolchain
configuration error, so no artifact was ever published under this version.
Everything intended for it shipped in 0.3.1.

## [0.2.1] - 2026-08-19

### Changed

- Move Startup, Updates and Privacy into their own **General** tab in Settings, first in the list. They are not workspace settings, and Updates in particular had ended up between Privacy and the crease-pattern canvas — on the seam between how the app behaves and how it edits. The Workspace tab keeps Folding, the crease-pattern canvas, and Layout.

### Fixed

- Say what checking for updates found. "Check now" reported nothing at all when a check failed, leaving the row reading "Not checked yet" however many times it was pressed, and the Help menu's "Check for Updates" was silent on every outcome. Both now report an up-to-date app, an available version, and a failure. A failed check is also no longer retried on every window focus.
- Offer Windows the update payload it can actually install. The manifest looked for an artifact name Tauri no longer produces, so Windows installs were offered nothing.
- Stop charging every simulation frame for the largest window ever opened. With inline simulations open, zooming the crease pattern in and back out left orbiting slow for the rest of the session — the shared drawing buffer was grow-only, so one deep zoom pinned it at 2048×2048 and the browser cleared all of it every frame. Visible in Safari and the desktop shell; Chromium never showed it.

## [0.2.0] - 2026-08-18

First release for Windows and Linux, and the first that can update itself.

### Added

- Add Windows and Linux desktop builds, alongside macOS on both Apple Silicon and Intel. Every platform is built and signed by CI from one source revision; macOS is notarized.
- Add in-app updates. Ori Studio checks quietly in the background, downloads in full, and offers to relaunch only once the update is on disk and verified. Automatic, notify-only and off are all available under Settings ▸ Workspace ▸ Updates.
- Add the Box Pleating workspace: a full box-pleating design surface with flap and river editing, symmetry, a layout optimizer, and `.bps` interchange.
- Add 3D folding on the canvas, inline simulation windows saved with the project, and SVG export of the simulator view.
- Add crease-pattern sharing by link, with a preview card.
- Add images to the Edit workspace, so a reference photo can sit beside the crease pattern it describes.
- Add rich text and circle annotations to the crease-pattern canvas.
- Add ExplOri, Brandon Wong's 22.5° archive, searchable from a Design tab.
- Add localization in eight languages: German, Spanish, French, Japanese, Korean, Brazilian Portuguese, Russian and Simplified Chinese.
- Add non-180° fold angles throughout — representation, editing, file I/O, and vertex checks.

### Improved

- Rebuild the crease-pattern canvas on WebGL, and bring the editing tools much closer to Oriedita: line styles, the eraser, symmetry, snapping, measurement in real units, and the selection toolbar.
- Cut folding time on a large crease pattern from roughly 18 seconds to under two, and reduce peak memory when opening large `.osf` files.
- Give the app per-surface routing and deep links, so a workspace can be linked to directly.
- Report errors properly: error boundaries with copyable reports, plus optional analytics and crash reporting that can be turned off in Settings.

### Fixed

- Fix a long list of crease-pattern editing defects, including selection ownership, eraser precedence, delete behaviour, tool snapping, and canvas panning jank.
- Stop a dropped `.ori` file being read as a camera raw image.
- Keep FOLD per-edge data aligned when edges are rebuilt, and fix n-gon triangulation winding and slivers.

### Note on file compatibility

Projects saved by this version use a newer `.osf` schema and may not open in 0.1.2. Older projects continue to open normally.

## [0.1.2] - 2026-05-26

### Added

- Add native `.osf` Ori Studio project files for TreeMaker documents and editable crease-pattern documents.
- Register `.osf` as a macOS document type with Finder open support and a dedicated document icon.
- Add the editable Oriedita crease-pattern workspace, including CP tools, diagnostics, import/export flows, and viewport controls.
- Add first-run/start-screen flows and richer help for crease-pattern editing.

### Improved

- Polish crease-pattern tool selection, snapping, infinite-canvas behavior, and Oriedita angle-bisector parity.
- Add export options for crease-pattern images and keep TreeMaker 5 export explicit from the file menu.
- Improve folded-base and sequence preview behavior for crease-pattern workflows.

## [0.1.1] - 2026-05-20

Initial signed and notarized Ori Studio macOS app release.

- Publish an Apple Silicon DMG for Ori Studio.
- Keep Cloudflare Pages as the hosted browser app at oristudio.pages.dev.
