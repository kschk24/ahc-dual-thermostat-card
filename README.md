# AHC Dual Thermostat Card

A Home Assistant dashboard card in the style of the built-in thermostat card, with **two
half-circle sliders**: the upper half sets the **comfort** temperature, the lower half sets the
**eco** temperature.

![AHC Dual Thermostat Card](images/screenshot.png)

This card is made for compatibility with the
**[Advanced Heating Control](https://github.com/panhans/HomeAssistant/blob/main/blueprints/automation/panhans/advanced_heating_control.yaml)**
blueprint by [panhans](https://github.com/panhans/HomeAssistant) (AHC). It is an independent
project and not affiliated with AHC.

- AHC discussion and documentation: [Home Assistant Community thread](https://community.home-assistant.io/t/advanced-heating-control/469873)
- AHC blueprint source: [panhans/HomeAssistant on GitHub](https://github.com/panhans/HomeAssistant/blob/main/blueprints/automation/panhans/advanced_heating_control.yaml)

## Features

- Upper half-circle: comfort temperature, lower half-circle: eco temperature
- The sliders write **directly to the helpers** AHC uses for comfort and eco. There is no shared
  target temperature that AHC has to map back to a mode
- Centre: room temperature, current target and whether the thermostat is heating, plus
  comfort and eco values with -/+ buttons
- Shows which mode is active ("Comfort active" / "Eco active"). The active half-circle is drawn
  at full strength, the other one dimmed
- Optional **Force Eco** button
- Optional valve opening bar (in %). Without a valve entity the footer only shows
  "Heating" while the thermostat is heating
- Visual editor, sliders usable by drag, tap, -/+ buttons and keyboard (arrow keys)
- Touch: put a finger on a ring and drag, no hold needed. Swiping anywhere else on the card
  scrolls the page as usual
- Adapts to narrow cards and uses the temperature unit of your Home Assistant (°C or °F)
- Uses theme colours and standard Material Design Icons

## Requirements

- Home Assistant 2025.1 or newer
- An AHC automation where **Comfort Temperature** and **Eco Temperature** each point to an
  `input_number` helper (not only the static values)
- Optional: an `input_boolean` that is set as **Force Eco Temperature** in AHC
- Optional: AHC **Valve Positioning** enabled (e.g. `regular`). AHC then writes the desired
  valve opening to a `number` entity of the thermostat (for the SONOFF TRVZB:
  `..._valve_opening_degree`), which the card can display

**Recommendation:** turn **UI Change** (`input_ui_change`) off in AHC. With this card the target
temperature on the thermostat is no longer changed directly. With UI Change enabled, AHC can
misread its own target change after fast switching between eco and comfort as a user change and
write it to the wrong helper.

## Installation

### Marketplace / HACS (custom repository)

1. Open the Marketplace (or HACS) and choose **Custom repositories** from the menu.
2. Add the URL of this repository with the type **Dashboard** (plugin).
3. Install **AHC Dual Thermostat Card**. The dashboard resource is added automatically.
4. Reload the browser.

### Manual

1. Copy `dist/ahc-dual-thermostat-card.js` to `<config>/www/`.
   If the `www` folder did not exist before, restart Home Assistant once.
2. Go to **Settings > Dashboards > ... > Resources > Add resource**:
   - URL: `/local/ahc-dual-thermostat-card.js?v=1.4.0`
   - Type: **JavaScript module**
3. Hard-reload the browser (`Ctrl+Shift+R`). In the Companion app use
   **Settings > Companion App > Debugging > Reset frontend cache**.

After updating the file manually, increase the number after `?v=` so browsers load the new version.

## Configuration

### Visual editor

Edit a dashboard, add a card and search for **AHC Dual Thermostat** (or e.g. "thermostat",
"heating", "eco"). The card picker shows a live preview. Thermostat, comfort and eco helpers are
pre-selected when suitable entities are found. Until all required fields are set, the card shows
sample values and a short hint what is still missing; nothing is sent to Home Assistant then.

### YAML

```yaml
type: custom:ahc-dual-thermostat-card
climate: climate.my_thermostat
comfort: input_number.comfort_temperature
eco: input_number.eco_temperature
force_eco: input_boolean.force_eco
valve: number.my_thermostat_valve_opening_degree
```

| Option | Required | Description |
| --- | --- | --- |
| `climate` | yes | Thermostat entity (room temperature, target, heating state) |
| `comfort` | yes | `input_number` (or `number`) for the comfort temperature (upper half-circle) |
| `eco` | yes | `input_number` (or `number`) for the eco temperature (lower half-circle) |
| `force_eco` | no | `input_boolean` or `switch` used as Force Eco in AHC. Hidden when not set |
| `valve` | no | Valve opening in % (`number`, `sensor` or `input_number`). When not set, the footer only shows "Heating" while heating |
| `name` | no | Card title, default: name of the thermostat |
| `comfort_min`, `comfort_max` | no | Narrows the range of the comfort slider, default: min/max of the helper |
| `eco_min`, `eco_max` | no | Narrows the range of the eco slider, default: min/max of the helper |

The range options can only narrow the helper's own min/max, because Home Assistant rejects values
outside the helper's range. Set the helper's min/max to widen the range.

## How the active mode is detected

The card compares the thermostat's current target temperature with both helpers:

- target = eco value (and eco differs from comfort): **Eco active**
- target = comfort value: **Comfort active**
- values count as equal when they differ by less than half the thermostat's temperature step,
  because thermostat and helper may round differently
- otherwise the card shows the current target

This catches every reason AHC switches to eco (away, schedule, Force Eco, ...), not only the
Force Eco button. If comfort and eco are set to the same value, the card shows "Comfort active".

## License

[MIT](LICENSE)
