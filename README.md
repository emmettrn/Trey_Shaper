# Trey Shaper: parametric surfboard designer

[![Tests](https://github.com/emmettrn/trey_shaper/actions/workflows/tests.yml/badge.svg)](https://github.com/emmettrn/trey_shaper/actions/workflows/tests.yml)
[![Deploy site](https://github.com/emmettrn/trey_shaper/actions/workflows/pages.yml/badge.svg)](https://github.com/emmettrn/trey_shaper/actions/workflows/pages.yml)

**Live app: https://emmettrn.github.io/Trey_Shaper/**

Design a surfboard from the measurements a shaper takes (width, rocker and thickness at five
stations) plus nose type, tail type, rails and bottom contours, then refine the curves with
anchor points. The board shows up live as a 3D view, plan / profile / cross-section graphs and
a spec sheet, and exports to STL / OBJ.

The whole app runs in the browser (three.js), so there is nothing to install. A Python
package holds the reference version of the board math, and the tests check that the two agree.

## Try it

Open **https://emmettrn.github.io/Trey_Shaper/** on a computer, phone or iPad. On a phone you
can add it to the home screen and it works offline.

Use the **Feedback** button in the app to write notes. It copies them, together with the board
you have open, so you can paste them into a text or email.

### How the site is published

`.github/workflows/pages.yml` publishes the `docs/` folder to GitHub Pages whenever it changes
on `main` (repo **Settings → Pages → Source: GitHub Actions**). The site updates a minute or
two after a push.

## Run it on your own computer

Any static file server works, for example:

```bash
cd docs
python -m http.server 8000
# open http://localhost:8000
```

`python app.py` (after `pip install -r requirements.txt`) also serves the app, plus the Python
geometry as an API at `/api/board` and `/api/export` for scripts.

Tests (the second one needs Node 18+):

```bash
python tests/test_geometry.py
python tests/test_js_parity.py
```

## Entering a board

The **Measurements** table at the top of the sidebar takes the numbers straight off a board
or a spec sheet. Fractions are fine: `19 3/4`, `19-3/4`, `6'2"`, `1.9`.

| Station | Width | Rocker | Thickness |
|---|---|---|---|
| Nose tip | set by nose type | height at the tip | tip thickness |
| 12" from nose | N12 width | rocker at 12" | thickness at 12" |
| Wide point | max width | 0 (low point) | max thickness |
| 12" from tail | T12 width | rocker at 12" | thickness at 12" |
| Tail end | tail block width, or set by tail type | height at the tail | tail thickness |

Rocker is the height of the bottom above a flat table that touches the low point.

The sliders below the table edit the same numbers. Typing a number is literal. Dragging an
end slider (nose rocker, tail rocker, thickness) keeps the curve's shape, so its 12" value
follows along.

If a measurement can't be reached by a fair curve (for example more rocker at 12" than at
the tip), it is limited to the nearest value that can, and a warning chip says so.

## Round 20

- **Beak nose**: a mix of the two earlier versions. Near the beak's start only the deck comes down, flat at the
  stringer and easing out across the deck into the rail (the blend of the "divot" version, without the divot);
  toward the tip more and more of the whole nose turns down, apex and tuck included (the shape and angle of the
  "plane" version).

## Round 18

- **Beak nose**: the deck comes down flat across the middle (flat at the stringer) and eases out into the rail band
  on each side, so the beak bends into the rails and the rail keeps its angle (round 19; round 18 dropped the
  stringer most, which left a divot). Toward the very tip, where the board is all rail, the whole section comes down with it, so the rail never
  stands above the beak.
- **Pointed nose tuck**: over the last 8 to 14" the tuck is a fixed share of the half width, so its shadow line is a
  smaller copy of the outline and tapers evenly into the point.

## Round 17

- **Pointed nose tuck**: blends down into the point gradually over the last 8 to 14" (was 4 to 6"), so there is no
  flat spot or kink in the rail. About 1/8" of tuck is left a quarter inch from the tip.
- **Beak nose rail**: the whole cross section now comes down with the beak, rail apex included, and through the
  beak the apex drops toward the bottom edge and the tuck closes up. The rail runs down into the beak instead of
  the tuck standing up above it (the lump next to the beak).
- **Flat deck corner into a beak**: ahead of the widest point the corner line is the nose outline itself, scaled
  in and eased along to end at the beak's start, so it has the same curve as the nose.
- **Swallow inside rail**: the cut's angle is read over 1 1/2" (no wobble on deep swallows) and the bevel eases
  from that angle to square past the crotch (no ridge across the deck at the crotch).

## Round 16

- **Flat deck corner into a beak**: from the wide point forward the corner line follows the outline's own curve,
  eased in a little more toward the nose so it lands on the stringer at the beak's start. One continuous curve
  (the last round's version bent the wrong way where it changed over).
- **Swallow inside rail**: past the crotch the two bevels again meet in a point on the stringer, over 2 to 3½"
  (depending on how wide the bevel is) instead of running far up the board.

## Round 15

- **Flat deck corner into a beak**: the beak's start is now the corner line's tip. The corner follows the same fair
  curve it makes into a nose, landing on the stringer where the beak starts; where that runs inside the usual
  distance, it wins (the corner sits closer to the rail than the slider there), so nothing blends.
- **Shape3D export, swallow tails**: inside the swallow's cut the stringer lines follow the designed rocker and
  thickness straight through (no dive at the tail, no wild tail points), and the cross sections there are whole
  sections from the stringer (no deck concave in the tail). Shape3D cuts the swallow itself.
- **Skeleton** lines turn black on the Blue walls background.

## Round 14b

- **Beak nose** again: the crease across the deck is gone. With a flat deck, the flat's corners sharpen into hard
  edges as they close onto the stringer at the beak, and from there the two bevels meet in a ridge down into the
  beak, like a fish's beak nose. The deck still turns down into the beak as before.
- **Swallow inside rail**: past the crotch the two bevels now close onto the stringer within about an inch, so the
  shadow line stops just ahead of the crotch instead of running up the board.

## Round 14

- **Export to Shape3D** (Export ▾ → Shape3D (.s3dx)): writes the board as a Shape3D X design that opens in
  Shape3D for CNC. It carries the outline, bottom and deck stringers, the rail edge and apex lines, and about ten
  cross sections (tail, 6" and 12" in, the wide point, 12" and 6" from the nose, the nose, plus any you edited).
  Each curve is fitted to the board here: the outline and stringers within about 1/64", the cross sections within
  about 1/50". Channels, concave and step deck tools and a swallow's cut are not in the file (a Shape3D cross
  section is one smooth curve from stringer to rail); add those in Shape3D. Shape3D measures rocker and thickness
  at the stringer, so with a concave its numbers read a little lower than Trey Shaper's (which measure from the
  rail line); the shape is the same.
- **Beak nose**: the deck now breaks into the beak over a hard edge (a crease across the deck where the beak
  starts) instead of blending into it, and a flat deck runs right up to that edge.
- **Step-up 6'8½"** is the new step-up sample. The lump on its deck was the thickness 12" from the nose (1 5/8")
  pinned between two anchor points that both asked for a thinner nose; it now reads 1 1/2" there with the anchors
  refitted, so the deck runs smooth.

## Round 13

- **Blue walls** (3D view bar): switches the background between dark and a shaping bay's light blue. Remembered.
- **Swallow inside rail**: now a rounded rail bevel that follows the cut on each half at an even width, and
  past the crotch the two bevels carry on along the lines of the cut until they meet in a point on the stringer
  (no more soft valley).
- **Flat deck corner** is in inches in from the rail apex. The corner follows the outline at that distance out
  through the tail (and each half of a swallow), so it no longer dips at the tail; toward the nose it closes in
  with the outline into the tip, or with a beak nose, onto the stringer where the beak starts. Older designs
  are converted (0.68 on a 20 1/2" board = 3 1/4").
- **Bottom contours across a swallow**: concave and vee are measured from the stringer across the whole board,
  so a spiral vee no longer lips up along the swallow's cut.
- **Concave to vee**: a vee too deep for the rail at some spot is scaled down as a whole instead of being cut
  off spot by spot, so the rail line has no hump and dip where a single concave hands over to a vee.
- **Channels**: the points across a channel bottom gather on each wall's corners wherever the channel runs, so
  several channels no longer wrinkle, including where they cross a swallow's cut or run off the rail. Where a
  channel meets its depth limit (thin tips) it eases into it.
- **Pointed noses**: on pointed and semi-pointed noses the tuck blends down into the point over the last 4-6"
  (a 1" tuck is about 1/8" a quarter inch from the tip), with more stations at the tip. The stringer is drawn as
  a flat strip on the deck and bottom, so it no longer pokes out as a block at a thin nose.

## Round 12

- **Nose finish**: pointed and semi-pointed noses now finish into a point at an angle over the last 1.5-2",
  like Shape3D, instead of a rounded end, and the tip keeps its thickness to a small rounded nub (no hump
  in the deck right at the nose). Round and blunt noses are unchanged.
- **Beak nose** (Foil): tick Beak nose and set where it starts (1/4" to 5" back): the deck turns down into
  a beak toward the tip; the bottom stays.
- **Flat deck** (Foil): the deck runs flat across to a corner, then bevels down and rounds into the rail.
  **Flat deck corner** moves the corner in toward the stringer: further in = a longer bevel and a softer,
  thinner rail (the foam comes out of the corners).
- **Swallow inside rail**: each half rolls into its own rail on the inside of the cut over a wider span,
  and the roll carries on past the crotch as a soft valley down the stringer, so the halves blend into it.
- **Nose tuck**: a wide soft tuck under a low apex turns up a little sooner right before the apex, so the
  rail stays round instead of pinched.
- **Contour blends at an end**: a contour that is deepest right at one end (a spiral vee deepest at the
  tail) now blends out to flat at that end with its blend slider (over up to 12").
- **Default fish** is the owner's updated fish. The Bottom section note says two ways to shape it.

## Round 11

- **Load a Shape3D design** (.s3dx): Load takes Shape3D X files as well as Trey Shaper designs. It reads the
  file's outline, bottom and deck stringer curves and cross sections and fits a Trey Shaper design to them:
  the outline with the photo trace's fitter, rocker and thickness from their measurements plus a few
  anchor points, and each of the file's cross sections between the tips as a cross section here (apex
  height, tuck, the tuck point's arms, concave or vee, rail fullness matched to the file's section area).
  On the test file the outline, rocker and thickness land within about 1/16" and the volume matches.
  Fin boxes are left out.
- **New stock shortboard**: "Shortboard 6'0¾"" is fitted from a real Shape3D shortboard and is the first
  sample (and the starting design). The old "Shortboard 6'0"" sample is gone.
- **Tuck point arms**: in the cross section editor, click the edge (tuck) point for two arms, like the apex.
  The rail arm sets the angle the rail meets the bottom at (lying along the bottom = a soft edge, tilted
  up = a hard corner) and how full the tuck is near the edge; the bottom arm, along the bottom, sets how
  far the edge's roundness runs in (its radius). Double-click an arm to go back to the usual tuck.

## Round 10

- **Nose and tail anchor points** on the graphs work as they did before round 8 again: their arms are plain
  Bezier arms (the "fullness" pull now only applies to the points between the tips). Fixes the spiky
  "T" at the nose or tail when its arm was dragged.
- **Single concave / Tail vee sliders are gone** from the Bottom section. A design that used them (all the
  presets did) gets the same shape as two bottom contours you can edit.
- **Channels**: bottom channels get "blend → stringer" too. Boards with channels are meshed finer and
  the bottom is spaced to follow the channel walls, so channels read clean instead of wrinkled.
- **Photo trace**: the traced outline is built with as few anchor points as it needs (usually 1 to 3,
  within 1/16" of the traced line), and the trace's own points are cleared once it is applied.

## Round 9

- **Diamond tail** (Outline > Tail): the outline runs to the corners as usual (the tail block width is
  across them, and the 12" tail width stays exact), then straight in to a point. **Diamond depth** sets how
  far the point sticks out past the corners; anchor points can curve the diamond's sides.
- **Bottom channels**: + Channel in the concave tools. Each channel is a groove each side of the stringer
  (up to 4 a side), its line shaped on the Plan graph with dots and arms like a venturi edge (angle it,
  curve it). Run its line past the outline and it steps the rail's hard edge, like a venturi off the rail.
  Width and depth on its card, with deepest spot and blends along the board.
- **Deck tools** are now **step decks** and **channels**. A step deck is a tear drop pocket with a hard
  edge and a dished floor, like the tear drop concave, at the nose or the tail (round end either way).
  Deck channels are channel tools too (up to 2 a side), shaped on the Plan graph, with "blend → stringer".
  The old step deck (raised strip) and step tail are gone; deck channels saved as a deck contour become
  channel tools when the design loads.
- **Sections**: the mini outline map is to scale and only shows in the expanded Sections graph. Cross
  sections are no longer drawn on the Plan graph.

## Round 8

- **Anchor points, all the same way.** On the Plan, Profile and thickness graphs every point (measured or
  anchor) holds its height; its slope is the one you gave it or follows its neighbours; the curve between
  points is smooth in curvature. No more flat spot at a measured point (the lump between center and T12").
  Arms now mean fullness on the real curve: drag an arm longer and the curve hugs its line further
  (fuller); shorter and it falls away sooner. The center's arms stay level but their length now pulls the
  outline full. Arm angles are calmer to drag. Designs saved before this keep their slopes; their arm
  lengths go back to automatic once.
- **Contours that meet end to end cross-fade** (e.g. the single concave into the vee on the 5'10"), so
  there is no flat trough between them.
- **Deck contours** work like the bottom contours: from / until, deepest spot, blend sliders. Deck
  concave and vee have a width; channels are one or two a side, set from the stringer and apart, with
  a "blend → stringer" slider.
- **Deck tools** (Foil section): **step deck**, **step tail** and **pocket**, shaped on the Plan graph like
  the concave tools (tear drop, straight edges, venturi), each stepping down outside its edges (step deck)
  or inside them (step tail, pocket), with deepest spot and blends (an S-deck is a step deck blended out).
- **Flat deck** slider (next to Deck dome): flattens the deck across and turns it into the rail later with
  a slight corner, like a classic fish.
- **Swallow**: the tip radius thins each half down onto its bottom to a thin tip; the inside rail rolls
  only the deck. Neither touches the bottom or its edge.
- **Sections graph**: a mini outline map in the top right shows the sections you have changed (orange)
  and where you are; click or drag along it to move. The Plan graph is back to plain section marks. The
  orange sections in the Skeleton view now sit on the board.

## Round 7

- **Edited cross sections lead.** A setting you change on a cross section is pinned there; the board
  runs through your edited sections as one smooth curve and the rest of the board is generated
  around them. A setting you did not touch on a section is not pinned (it follows its neighbours),
  so lowering the rail apex at T4" no longer snaps back at a T2" section you only changed the tuck
  on. Past the last edited section the change eases out toward the tip: kept almost whole when the
  section is near the tip (the apex releases out the tail), faded out within 24" when it is far.
  Edited sections are orange on the Plan and Profile graphs and in the Skeleton view, and in the
  section editor the settings you set there are marked orange.
- **Swallow** sliders are in **Foil**. New **Swallow inside rail**: each half of the swallow rolls into
  its own rail on the inside of the cut (0 = a square wall, 1 = deck and bottom meet at the apex
  height), so each half foils like a small tail.
- **Deck contours** (Foil section): deck concave (the deck rises toward the rails, the stringer stays
  on your thickness), deck vee (a ridge on the stringer), deck channels (1 to 4 a side), step deck
  (a band along each rail cut down, with the step a set distance in from the rail) and step tail
  (the whole deck steps down across the board). Each runs from one spot to another and eases in and
  out over the inches you set at each end; 0 is a crisp step. They show as bands on the Plan graph.

## Round 5

- **Vee** keeps the stringer on the rocker and lifts the rails (it used to drop the stringer
  below the rocker, which also made a divot where a vee met a single concave).
- **Single concave** is one dish across the bottom (the old curve flattened toward the rail and
  read as two under the bay lights).
- **Bay lights**: a soft warm lamp on one rail, a soft cool one on the other, plus a dim overhead
  lamp and a brighter-from-above fill for natural shading. A concave's colours cross over at the
  stringer; a vee's or a roll's stay on their own side; flat foam stays dim. The fixed light
  starts lower (about 10 degrees) so slight contours show.
- **Concave tools**: edges rounded over 1/10" and a finer mesh (at least 96 points round each
  section), so edges read crisp without stair-stepping or ripples. An edge dragged past the
  outline runs the concave off the rail, lifting the rail there (a step in the edge). Ends can run
  past the nose or tail; straight-edge widths can be wider than the board, so any angle works.
- **Swallow tip**: selecting the tail end shows two arms, one for the outline and one for the cut.
- Short arms are drawn at least 16 px out so they can be grabbed.

## Rails: tuck in inches (round 4)

The old Rail edge sliders (0 to 1) are now **Nose rail tuck** and **Tail rail tuck**, in inches:
how far in from the rail apex the rail turns under to the flat bottom. 0" drops straight down
from the apex; 1/2" is a firm rail; 3" is very soft, and the upturn never reaches further in than
that. **Hard edge (tail)** and **Hard edge (nose)** make that end's tuck end in a corner instead of
meeting the bottom smoothly; unticked, the rail is soft there and the tuck (rail edge) point in the section editor is
a smooth point like any other, never a corner. **Tail tuck reaches** and **Nose tuck reaches** set how far up the board each end's tuck
(and the hard edge) holds before blending into the other. In the section editor, **Rail tuck**
and **Edge** (0 soft, 1 hard) change one section, and the orange edge point drags the tuck in or
out. Designs saved earlier are converted when they load.

Every cross section is now sampled the same way (the apex and the edge always on the same mesh
points, the flat bottom evenly), so rails, the stringer line and concave edges no longer ripple.
Concave tools stay on the flat bottom, clear of the rail's tuck. A concave that runs out the tail
or nose holds its depth out by default; its blend slider eases it out flat at that end.

The 3D view is back to the original orbit (no flipping at the top or bottom); use Bottom up to
see the bottom.

## November 18 update (round 3)

- **3D view:** the old orbit control is back. Dragging past straight above or below turns the
  board over (like Bottom up), so you can still go all the way around.
- **Photo trace:** finds a swallow cut (depth and width, pointed or rounded tips). On the fix
  screen the nose and tail end points move (the length follows) and have arms; a swallow's V has
  two points of its own, and buttons add or remove the cut.
- **Swallow tips** slider: 0 makes each side of a swallow come to a point.
- **Swallow tip radius** (Outline, swallows only): rounds the deck down toward the rail over that
  many inches at each tip, like a rail radius on the swallow's ends. 0 keeps square ends.
- **Nose tip and tail end arms** on the Plan graph: click the square at either tip to shape how
  the outline leaves it (blunter or more pointed). The 12" widths and the width do not move.
- **Concave tools:** tear drop and venturi edges are curves through points with arms (click a
  point for its arms, click an edge to add a point). The tear drop starts rounder.
- **Deepest spot and blends:** every concave tool and every contour stretch has a "deepest at"
  box (or drag the small triangle on the Plan graph) and two sliders that ease the depth out toward
  the nose and toward the tail. Left holds full depth to the end; right eases all the way.
- **Overlapping contours** combine (each spot takes the stronger of each contour) instead of
  cutting into each other.
- **Added measurements** go into the measurement table itself, in order nose to tail.
- **Hard rails:** past 0.3, Rail edge turns into a tucked edge: the bottom runs flat to a real
  corner at 1, with a rounded tuck up to the apex. **Edge tuck** (Rails, and per section) sets how
  far the edge sits in under the apex; in the section editor drag the orange **edge** point. Apex
  arms now reach the whole side, so a rail can always be rounded right into the apex.

## Tracing an outline from a photo

**Trace photo** on the Plan graph makes the outline from a photo of a board (or a template on
paper). Shoot it from straight above on a floor that contrasts with it. Tap the nose tip and
the tail end, check the length, then **Trace**. It finds the edge on one side (the board is
symmetric, so the other side is its mirror; **Trace the other side** uses the other edge) and
asks *Does this look good?* **Yes** uses it; **No, fix it** shows points on the line to drag
onto the edge (click the line to add one, double-click to remove one). The design is then
fitted: width, wide point, the widths 12" from each end, tail block, nose and tail type, and
outline anchor points for everything in between. The straightened photo stays behind the Plan
graph (**Photo** turns it on and off) until the page is reloaded. The photo never leaves the
device. Only the outline comes from a photo; rocker, foil and rails still come from your numbers.
The edge is found against the floor where it is (a floor that changes along the board is fine), with the floor in
shadow still counted as floor (so the board's shadow isn't traced), and anything that isn't floor counted as board (so
graphics, a painted rail or the rail darkening as it turns away aren't stopping points); then it settles on the
sharp step from floor to board nearby. The line is then followed out from the middle of the board: an outline only
narrows past its wide point and can only turn so fast, so a stretch that jumps onto something next to the board (foam
offcuts, a stand under the tail, another board) is replaced by the curve carried on from the good stretch. It starts
on the side it saw more clearly. While fixing it, the tail end and the nose tip slide freely along the stringer.

## Positions

Wherever a spot on the board is typed (added measurements, bottom stations, concave tools) it
can be measured from the nose, from the tail, or ahead of / behind center.

## Bottom: three ways

1. **Contour stations** (blended): say what the bottom does at a few spots and it is blended
   in between. A station can be a stretch, with **until…**: "single concave 1/8" from 3" off
   the nose until 1" behind center" holds that contour the whole way, then blends toward the
   stations either side.
2. **Concave tools** (hard edges): **+ Tear drop**, **+ Straight edges** or **+ Venturi**, each
   single or double. The edges of the concave are creases, not blends; a double can be hard on
   both sides or only on the rail side (blending into the ridge). **Shape it on the Plan graph**
   puts handles on it: diamonds move its ends, dots move its edges.
   - **Center line** (on each tool's card) sets the rocker along the stringer inside the concave,
     separate from the rail-line rocker:
     *blended* uses the deepest spot and the two blend sliders (a blend of 0 now gives a kink in
     the rocker at that end instead of a step); *flat* runs the stringer straight from one end
     of the tool to the other, so the rocker kinks at both ends; *custom* lets you draw it on the
     Profile graph (drag points up to go deeper, click the line to add one; each point is a
     kink). For a nose concave that exits straight out the rocker, put the nose end point at 0.
   - *Tear drop*: the noserider nose concave: round at one end (following the rails near the
     nose), tapering to a point, deepest a third of the way along.
   - *Straight edges*: set the width at each end: equal widths are parallel, different widths
     converge or spread (the box shows the angle).
   - *Venturi*: curved edges you shape with points, like the double concaves of a Bonzer
     through the tail (pinched in the middle, flaring out the tail).
3. **By hand** on any cross section (Sections graph, **Edit here**).

## Control points (Shape3D style)

New boards, loaded designs, photo traces and Shape3D imports open as control points: the outline (Plan) and the
rocker and deck (Profile) and the sections are each a few points with arms, cubic Beziers in between, like Shape3D. They
start with as few as make sense: the outline, rocker and deck have five (tail, 12" from the tail, the wide / low /
thickest point, 12" from the nose, nose tip), a section has four (deck stringer, rail apex, rail edge, bottom
stringer). Click a line to add more. A new nose or tail redraws just that end, with only its tip and 12" point. The measurements become readouts of the points; typing one moves the points to give it.

- The wide point (outline) and low point (rocker) are their own points with level arms. No other point or arm end can
  go wider (lower), so the widest spot stays where it is while you drag the rest.
- The 12" points stay 12" from the ends. The deck has a point at the thickest spot.
- **Fix dimensions** on: the measured points (wide / low point, 12" points, thickest point, ends) can't be dragged,
  only their arms turned, so no drag changes a measurement. Off: drag them to change the widths, rockers and
  thicknesses.
- Control points are the only way to edit the outline, rocker, deck and sections: **Edit points** turns dragging on.
- The rocker can't rise into the deck and the deck can't drop into the rocker (1/4" apart at least).
- **Sections**: built from the rail and bottom settings (sliders change the board at once). Roll the slider anywhere
  and **Edit here** opens that section as four control points (deck stringer, rail apex, rail edge, bottom stringer;
  click the line to add more). Once changed it is an edited section, highlighted orange, and the board there is
  exactly what its points draw. Toward the nearer tip its deck and rail shape carries on (as shares of the width and
  thickness, so it tapers out with the board instead of the settings' rail coming back); toward the far end its
  change eases out within 24", so one section only reshapes the board around it; between edited sections they blend.
  While shaping, the rail edge (tuck) stays below the apex, and arms shrink with the line between points and never
  reach past the next point or out past the outline, so the rail can't wrinkle or fold. **Done** closes a section
  (one opened and not changed goes away); **Restore** undoes what was changed in that section. Edited sections show
  as orange lines on the Plan and Profile graphs: click the diamond on one to open that section (then **Restore**
  if you want it back to the board's own shape).
- **Concave / roll width**: each concave and roll in the Bottom list has a width slider in its box: how the depth
  carries out toward the rails, from deep only near the stringer to deep most of the way out. Past "narrow" (the left
  part of the slider, "panels") the concave narrows to the middle and leaves flat panels out to the rails, so the rail
  keeps its whole tuck.
- A concave keeps the stringer on the rocker everywhere: the concave is made by the rails and the concave's edges
  dropping below it, so the rocker you set stays the bottom along the stringer and the thickness you typed stays. The
  nose blend still works: blended, the rails come back up to the stringer (flatter near the nose); unblended, the
  concave holds until the rail band tapers down at the tip, where the rails wrap up to meet the stringer. The front of
  a round nose closes over about its thickness, and the stringer runs straight into the point.
- A roll is the same the other way up: the stringer stays on the rocker and the rails lift, so going from a roll into a
  concave the rocker never moves (no flat spot) and the tuck lines run on without a kink. Shaped sections saved
  before this are measured again against the settings as they now draw, so the board at each one is what its points
  draw.
- A pointed nose's very point has a tiny round (about 1/16") that eases smoothly into the outline, no knob or nub. Designs
  saved with the old knobbed point have that end redrawn when they load.
- **Wings**: each wing's two corners work like other control points: click to pick one (its arm lights up), drag it or
  its arm, double-click to put that wing back to the sliders.
- **Concave tools, custom center line**: the line runs smoothly through its points; each point has arms to shape the
  blend.
- Control points show only while **Edit points** is on, so the curves are easy to read otherwise.
- A soft tuck is a plain quarter ellipse from the apex to the rail edge: round at the apex, arriving level at the edge,
  so it meets the bottom (flat, concave, rolled or veed) with no crease and the rail reads round (lower **Rail
  fullness** for a rounder deck side). Old cross-section slices (from before sections were control points) are
  gone from the stock longboard, and designs with sections as control points drop them when they load: they held
  invisible changes to the tuck and apex along the board, which bent the tuck line.
- Shaped sections closer than 4" act as one (their average), and **Edit here** within 4" of a shaped section opens
  that one, so two sections half an inch apart can't put a crease across the rail and tuck line.
- Shaped sections: their lines are read smoothly and finely (no ripples in the light, no corner at the apex), and
  toward the tip the shaped rail bends to meet the bottom's own contours at the rail edge (no step or fold there).

## 3D view

The board turns freely all the way around (end over end, past straight above and below). The
view buttons are **3/4, Top, Bottom, Side, Nose** and **Tail**: Bottom turns the board over and
looks down on its bottom, the others set it deck up again.

## Sections, light and layout

- **Rail apex point.** While shaping a cross section (Sections graph, **Edit here**), each rail
  apex has a point of its own (a ring with up / down ticks). Drag it up or down to set the apex
  height of that section. It cannot move in or out, because the width belongs to the outline.
  Double-click it to go back to the board-wide height. Click it to show its two **arms**, one
  toward the deck and one toward the bottom. Each has its own angle and length: upright arms
  give a round rail, arms angled in make the deck and bottom meet at a point (a pinched rail),
  and the length sets how far the rail holds that line before rolling back into its usual
  shape. Double-click an arm to put that side back. Like everything a section changes, the
  pinch blends out toward the neighbouring sections and the tips.
- **Fixed light.** With Bay lights and Fixed light on, the **Light** pad in the corner of the 3D
  view moves the lamp: drag the dot (the rim is side-on and raking, the middle lights the board
  straight on). The ball shows how the light falls. Double-click the pad to reset it.
- **Bottom** sits next to Top and turns the board over; **Nose** looks down the board from the nose.
- **Resizing.** Drag the dividers between the sidebar and the views, between the 3D view and the
  graphs, and between the graphs. Double-click a divider to put it back. The layout is
  remembered. On phones the views stack, so there are no dividers.
- **Blank.** Under Bottom, the Blank section finds the US Blanks blanks (from their September 2026 catalog's charts:
  rocker, thickness and width at each charted station, natural rockers) that the board can be cut out of. The board
  is laid in each blank with its deck as close to the blank's deck as it goes (the skin side), slid along it and
  tipped up to 1.5° to leave the most foam under the bottom; it fits when its bottom stays above the blank's bottom
  and its outline inside the blank's at every station. Blanks it fits are listed closest fit first (least foam to
  spare), with the tightest spot and where the nose sits; with none, the nearest misses and why. The picked blank is
  drawn dashed on the Plan and Profile graphs. Filter by foam (PU / EPS).
- **Move (✥)** in the 3D view: drags slide the board across the screen instead of turning it, to look at the nose or
  tail up close without losing the angle.
- **Roll curve.** A roll's slider in the Bottom list is its **curve**, not a width: the roll always runs smooth from
  the stringer out to the rail. Left is a flatter roll that lifts mostly out near the rails, the middle an even roll,
  right more belly, rounding right off the stringer. (A concave's slider is still its width.)
- **Section blend.** While shaping a section (Sections graph, Edit here), two sliders under the mini map set how far
  its shape carries toward the tail and toward the nose. All the way left it fades out within 8"; at the middle it
  fades evenly all the way to that end; all the way right it holds, unchanged, to the end (a rail shaped by hand
  carries on to the tip). The mini map shades how far it reaches. On a phone they show with Sections expanded.
- **Blank clearance.** The Blank list keeps at least 1/8" of foam all round the board: under the blank's deck, under
  the bottom, out to the blank's rail, and at both ends. Click any blank in the list to draw it on Plan and Profile.
- **Phone graphs.** The graphs get more room under the 3D view, with their title and buttons on one short line. The
  Profile graph's height is stretched to fill it on a phone (true scale left a 3" board a few pixels thick, piling
  the points up), and a section's text no longer sits over the section.
- **Hard rails.** A hard-edged rail keeps its apex low as the board thins: the apex height set holds at the thickest
  point and comes down with the thickness toward the tail (and a hard nose), never past about 3/8 of the thickness,
  and the upper rail rolls down rounder. Thin tails get a turned-down rail instead of a tall, square one. Soft rails
  are unchanged. Shaped sections in saved designs are rebased, so they still draw exactly what they did.
- **Feature blends.** A bottom contour or tool blended all the way now has under a tenth of its depth left in the
  last quarter of the way to its end, so a fully blended vee no longer bends the rail line near the tip.
- **New boards.** The outline of a new board is faired harder, and the 12" widths that weren't typed are free to move
  with it, so a board from a few numbers curves one way, nose to tail.
- **Shape3D cross sections.** The export adds cross sections wherever Shape3D's blend between them would stray more
  than about 1/32" from the board (concaves and vees coming in, venturis, nose and tail decks, rails shaped by hand),
  so the stringer's lift no longer carries out to the rails and kinks the rail rocker. Each section has five points
  (Shape3D takes no more), so a double concave or venturi is smoothed over there; Shape3D's own tools put it back.
- **Tips.** The nose thickness (and a pin, round or diamond tail's) is measured 1" back from the tip; in that last
  inch the deck and bottom close at the tip apex (below), so the tip has no nub or flat face.
- **Fins.** Under Bottom, Fins marks the setup as pencil lines on the bottom (3D) and in plan: pick single, twin,
  thruster, quad, twinzer, bonzer or 2+1, or add fins one by one. Each is placed by the rear of its base: inches up
  from the tail and inches in from the rail (a pair sits on both rails; a centre fin on the stringer). Toe is how much
  closer to the stringer the front of the fin sits than its rear, in inches; base is the base length. Marks only: no
  fin boxes or 3D fins yet.
- **Rail fullness.** Works on the rail itself: over the last 2 1/2" in from the outline, above and below the apex.
  Fuller is boxier and rounder; less full is leaner. The deck across the board only follows it a little. Whatever
  the fullness, the rail rolls round the apex in one curve: the rail over the apex and the rail under it meet there
  at the same radius (a share of the rail's thinner half, bigger for a fuller rail), so there is no point, flat spot
  or crease at the apex. A hard edge leaves the apex straight down and curves in to its corner at the edge. Shaped
  sections in saved designs are rebased, so they still draw exactly what they did at the section.
- **Flat deck reach.** How far back from the nose the flat deck and its corners go: 0 none, all the way nose to
  tail (a fish), half a flat deck in the nose that blends gradually into a rolled deck by about the middle.
- **Beak nose.** The beak starts level (no crease where it begins) and its drop is a ridge along the stringer, so
  the rail bands run on into its sides.
- **Tip apex.** Nose tip apex and Tail tip apex (under Foil) are a micro rocker at the very tip, at the stringer:
  where the deck and bottom meet, from down on the bottom line (a hard edge that releases clean) to up at the deck (a
  rolled longboard or hull tip). The bottom rises to it, and the deck comes down to it, over the last inch only, at
  every end (a square or squash tail too), so the rocker and thickness 1" in are kept and the rails are untouched.
  Left blank: down for a hard edge and for a tight soft rail (tucked half an inch or less, like most shortboards and
  step-ups), easing up to half way for a full rolled rail tucked 2" or more.
  The tip thickness reaches its typed value 1" in by easing the last foot of the foil along, not by bending the
  last few inches.
- **Rail fullness at 12".** Rails has Rail fullness, nose 12" and tail 12" (blank = the same as Rail fullness): the
  rail blends from the tail value through the middle to the nose value.
- **Foil order.** Thickness sliders first, then deck dome, the flat deck and beak, the swallow, and the tip apexes.
- **Foil tips.** The thickness curve's ends are 1" in from each tip (where the typed tip thickness is); it carries on
  past them the way it was going. (Last round stretched the last foot of the foil instead, which put a slight S in
  the deck line 6-10" from each tip.)
- **Swallow tip radius** only thins the swallow's tips; it no longer re-fits the tail outline (which was changing the
  tail width).
- **End labels.** Expanded, the Plan and Profile graphs say TAIL and NOSE at their edges.
- **Phones.** The 3D view and the graphs stay at the top of the screen while the settings scroll under them, so a
  change shows as it is made. Plan, Profile and Sections are three tabs; the 3D view's buttons sit along its top on
  two small lines. Pinch a graph to zoom it (out to half its fitted size too). Expanding a view (⤢) fills the screen; held upright, the 3D board and the Plan and
  Profile graphs stand on their nose so they are as big as they can be (the 3D board stays the right way up, so it
  turns the same as anywhere else). Folding a graph (▾) folds all three into their tabs so the 3D view gets the room;
  tap a tab to open them again. The 3D view's options (lights, skeleton, stringer, 3D fold) open from ☀.

## Layout

```
docs/               the web app (what GitHub Pages serves)
  index.html, style.css
  app.js            UI, three.js viewer, 2D panels, exports, feedback form
  geometry.js       the board math, a port of surfboard/geometry.py
  data.js           defaults, presets and UI controls, generated from the Python package
surfboard/          Python reference implementation
  geometry.py       outline, rocker, foil, rail sections, mesh, volume, exports
  units.py          feet / inches / fractions parsing and formatting
  presets.py        starting-point boards
  schema.py         UI definitions: the measurement table and the slider groups
tools/build_data.py regenerates docs/data.js
app.py              optional local server + Python API
tests/
```

The Python code is the reference. `docs/geometry.js` mirrors it line for line, and
`tests/test_js_parity.py` builds every preset plus 60 random boards both ways and checks they
agree (volume to about $10^{-14}$, identical station table, warnings and spec sheet).

To add a design parameter: add a field to `BoardParams`, use it in `geometry.py` **and**
`docs/geometry.js`, add one entry to `schema.py`, then run `python tools/build_data.py`.

## Using it from Python directly

```python
from surfboard import build_board

b = build_board(dict(length="6'2\"", width="19 3/4", nose_rocker="5 1/4", nose_rocker_12="1 3/4",
                     tail_type="swallow", nose_type="round"))
print(b.spec_sheet())                      # overall dimensions + station table
open("board.stl", "wb").write(b.to_stl(units="mm"))
```

## Geometry model

Board space is in inches: $x$ along the stringer (0 = tail, $L$ = nose), $y$ across, $z$ up.

Every curve has one free shape exponent per side, solved in closed form so the curve passes
through the 12" measurement exactly. Because each side is a single power curve it cannot
overshoot, wiggle or change the sign of its curvature. In each formula $u$ runs from 0 at
the curve's origin (wide point, low point or thick point) to 1 at the end of the board, and
$u_{12}$ is the position of the 12" station.

**Outline.** With max half-width $W/2$ at the wide point,

$$h(u) = \tfrac{W}{2}\left(1 - u^{a}\right)^{1/b}, \qquad a = \frac{\ln\left(1 - r^{b}\right)}{\ln u_{12}}, \qquad r = \frac{N_{12}}{W}$$

where $b$ sets the nose type (1 pointed, 1.4 semi-pointed, 2 round, 3 blunt). The tail side
is the same with an offset for the tail block width, plus corner rounding (square, squash,
swallow) or full closure (round, rounded pin, pin).

**Rocker.** With tip rocker $R$ and rocker $r_{12}$ at the 12" station,

$$z_b(u) = R\,u^{k}, \qquad k = \frac{\ln\left(r_{12}/R\right)}{\ln u_{12}}$$

**Foil.** With max thickness $T$, end thickness $t_e$ and thickness $t_{12}$ at the 12" station,

$$t(u) = t_e + (T - t_e)\left(1 - u^{p}\right), \qquad p = \frac{\ln\left(1 - \frac{t_{12} - t_e}{T - t_e}\right)}{\ln u_{12}}$$

then pinched by $\tanh(1.5\,h/t)$ so the tips close cleanly.

**Rail sections.** Each station is two superellipses meeting at the rail apex (height
`rail_apex` $\times\ t$). Deck exponent comes from `rail_fullness`, bottom exponent from rail
hardness (blended nose to tail), deck dome thins the rails, and concave/vee are added across
the bottom. Points are resampled by arc length weighted toward high curvature so the rail
edge stays crisp instead of faceted.

**Mesh and volume.** Stations are lofted into a watertight triangle mesh (welded stringer
seam, capped tail, side walls for swallow notches). Volume comes from the divergence theorem,

$$V = \frac{1}{6}\sum_{\text{tris}} \mathbf{v}_0 \cdot (\mathbf{v}_1 \times \mathbf{v}_2)$$

and *Lock volume* rescales the foil iteratively until $V$ hits the target. Exports use a
finer mesh (about 120k triangles) than the on-screen preview (about 30k).

## What came from surfboard_cad_v3.py

- The station table as the way to enter a board, and the measurement table as output
  (now the spec sheet export).
- Feet / inches / fraction parsing (`units.py`).
- A finer mesh for export than for preview.
- Its example board, as the preset "Round pin 6'0" (v3 example)". The two programs agree on
  its volume to within 2% (29.5 L there, 29.0 L here, with different rail shapes).

What changed: the minimum-bending spline was replaced by the closed-form curves above
(the spline overshot the wide point on parallel-railed boards and dipped below the table
on flat rockers), the wide / low / thick points can move off center, nose and tail types
were added, rails are sampled evenly, and the tkinter + matplotlib window became the
browser UI. Designs saved by the first version of this app (with `nose_kick`,
`tail_kick`, `foil_fullness`) still load and keep their shape.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up, the rules that keep the Python and
JavaScript geometry in sync, and how changes get merged.

## Ideas for next steps

- Double concave, channels, chines
- Overlay two designs to compare
- Curvature plot of the outline and rocker to catch flat spots
- Export to shaping-machine formats
- **Rocker and foil at the low point.** The rocker and the foil each meet their two halves (nose side, tail side) with
  a real bend at the low point and the thickest point. They used to run there as a pure power curve, which bends
  sharply or not at all right at that point, a notch that showed as an S in the deck. The typed rocker and thickness
  at the ends and at 12" are held exactly. The stock shortboard and step-up also lost a few leftover thickness
  points next to the nose 12" measurement that put an S in their deck (the step-up is about 1 L lighter for it).
- **Shaped sections carried along.** A section shaped with control points carries its change to the deck and rail as
  how much it opens or closes the gap to the outline, scaled to each section it reaches. Before, a fuller rail added
  on to a section with a higher apex pushed a second bulge out past that apex (wider than the outline, with a corner
  at the apex) a little up from the shaped section. The shaped section's own line is also read smoothly between its
  samples (no ripple in the light).
- **Apex arms.** The apex's arms (straight up and down) now go with the height to the points either side when the
  apex is dragged, and are held to about half that height, so the rail rolls round the apex instead of standing
  straight up through it (a flat spot with a corner at each end).
- **Shape3D rail line.** The export's rail edge (tuck) line now sits on the board's own tuck point at every section.
  It used to pick the sharpest turn on each section, which on a soft rail jumped back and forth, so the rail line
  (and the outline near it) came out lumpy in Shape3D. The export also has a hidden test mode (extra bottom points
  with their own guide curves) for trying more points per section in Shape3D.
- **Caliper (⌖).** Next to the view buttons over the 3D board. Click anywhere on the board (deck or bottom) to read how
  thick it is right there, how far that spot is from the tail, the nose and the stringer, how far in from the rail,
  and its height off a flat table. A thin line marks the thickness through the board. It stays on the same spot as
  the board changes, so you can watch a rail's thickness while you shape it. Click ⌖ again to put it away.
- **Rail band.** Where the deck hands over to the rail band (the last 2 1/2" or so), the deck keeps its own bend as well
  as its slope, and the band never dips below a straight line across. Before, a slight hollow ran along the board
  there: dips in the deck seen from the tail, worst on a rockered nose. A thin nose rail is also no longer made boxy
  to reach a round apex.
- **Tuck.** A tuck always rolls under the rail a little, at least about 0.4 of the rail's height under the apex (a tuck
  set to next to nothing stood the rail up as a straight wall). Above that it is the tuck as set. Section control
  points can still make it straight or pinch the rail: the apex's arms can be shortened (sharper, pinched) or
  lengthened by dragging them.
- **Concaves at a tip.** A concave that fades out right at the tail or nose tip fades one way only, so the rail line
  (the rocker less the concave's drop) no longer bends into reverse rocker near the tip (the stock fish).
- **Swallow tips.** The tips no longer close in the last inch on top of the Swallow tip radius (they were thinned
  twice), and the radius takes them down to about a third of their thickness at the very end, not an eighth.
- **Length** goes up to 12 feet.
- **Resizing.** The bar between the 3D view and the graphs drags on a phone too, and stays while one graph is folded.
