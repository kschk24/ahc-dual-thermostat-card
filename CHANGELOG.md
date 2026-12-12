# Changelog

## 1.4.0

### Changed

- Live preview in the card picker ("Add to dashboard" > "By card") instead of a text description
- Until thermostat or helpers are selected, the card shows sample values and a hint what is still
  missing, instead of an empty hint. Changes made on sample values are not sent to Home Assistant
- The card picker search also finds the card with terms like "heating", "climate", "radiator",
  "TRV", "eco" or "comfort"
- The automatic entity selection for a new card prefers entities not used on the dashboard yet

## 1.3.0

### Changed

- Touch screens: swiping over the card outside the rings now scrolls the page. Before, the whole
  card blocked scrolling. Dragging a ring still starts at once. Touch input uses touch events,
  like Home Assistant's own slider, so dragging works reliably on iPhone / iPad (Safari and the
  Companion app)
- Narrow cards (e.g. half width in a sections view) get a smaller centre, so the -/+ rows no longer
  overlap the ring
- Uses the temperature unit of Home Assistant (°C or °F) instead of a fixed °C
- The card title defaults to the thermostat's name instead of "Thermostat"
- `comfort_min` / `comfort_max` / `eco_min` / `eco_max` can only narrow the helper's range.
  Values outside it were rejected by Home Assistant
- Mode detection ("Comfort active" / "Eco active") tolerates rounding differences between
  thermostat and helpers
- Fewer redraws: the card updates only when one of its entities changes

### Fixed

- Console error after tapping + at the maximum, or + then − quickly
- A second finger on the other ring discarded the first change
- Tapping near the end of the comfort ring could move the eco ring
- A drag could get stuck when the browser dropped the pointer
- The editor preview did not update right away after a config change
- The pill showed "–" instead of "unavailable" when the thermostat was unavailable
- Inverted or non-numeric range options broke the slider; they now show an error
- Failed Force Eco toggles are shown instead of failing silently
- "preheating" counts as heating
- Works on older browsers that Home Assistant still supports (e.g. old wall tablets): no
  modern-only syntax or CSS
- Loading the file twice no longer throws an error
- Screen readers announce the value with its unit

## 1.2.2

- README: screenshot and link to the Advanced Heating Control community thread
- No functional changes to the card

## 1.2.1

- First public release
- Two half-circle sliders for comfort (top) and eco (bottom) temperature
- Mode detection (Comfort active / Eco active) based on the thermostat target
- Optional Force Eco button and valve opening bar
- Visual editor
