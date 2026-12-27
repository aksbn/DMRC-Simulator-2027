# Module D: driver's cab
Edit only `src/cab/cab.ts`. Keep exports: `EYE`, and `class Cab` with `group`, `pickables`, `lever`, and `update(sim, notch, lights)`. Keep `displays.ts` as it is and keep both screens
readable from EYE: at a 62 degree vertical field of view and 16:9, looking 11 degrees down, both screens, the lever and all buttons must stay fully in view, and the lower edge of the windscreen
must sit near the vertical middle of the picture. Do not shrink the screens.
Every pickable must keep `userData.action` or `userData.lever`, and all current actions must remain (doors-left, doors-right, doors-close, lights, horn, reset, emergency).
Match `cab.png` closely:
- Curved wraparound charcoal desk with a rounded front lip, instrument binnacle around the two framed screens with corner screws, screwed blank panels left and right.
- Lever on the left: housing, slotted quadrant with small notch ticks, steel arm and rounded black grip; movement as now (forward is power).
- Square illuminated push buttons with bezels and clear captions; red mushroom on a yellow collar; gooseneck microphone on the right; a small document clip.
- Windscreen surround with thick rounded dark pillars, rubber seal, header with sun blind, one parked wiper on the right, and glass with a very faint reflection (additive or low opacity, no sorting artefacts).
- Side walls with laminate, side window on each side (look-around works, about 110 degrees each way), overhead panel with small breakers, back wall with a door, driver's seat edge below the eye.
- cab-plastic and cab-laminate textures at a fine scale. One or two weak PointLights inside the cab group are allowed, with short range. Darker than the tunnel, so the view ahead dominates.
