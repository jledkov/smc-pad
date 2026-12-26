# SMC-PAD

SMC-PAD is a zero-install Chrome drum sampler for the M-VAVE SMC-Pad: 32 pads, 8 Master FX knobs, and kits that stay in the browser.

## Run

Serve the folder over HTTP (the service worker and ES modules need a local server):

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` in Chrome, Edge, Arc, or Brave.

## Hardware

Factory map, all MIDI channels:

- Bank A pads 1–16: notes 36–51
- Bank B pads 17–32: notes 52–67
- Knobs 1–8: CC 30–37

The app auto-connects to ports whose names contain `SMC`, `M-VAVE`, or `SINCO`. MIDI Learn rebinds any pad or knob. Reset MIDI Map restores the factory layout.

Without the controller, play with the mouse, touch, or the computer keyboard: `Z X C V` / `A S D F` / `Q W E R` / `1 2 3 4` from the bottom row up. `Tab` or `[` `]` switches banks.

## Data

Kits, uploaded samples, pad settings, Master FX values, and the MIDI map are stored in IndexedDB under the `smc-pad` database. Theme and accent use `localStorage` keys prefixed with `smc-pad.`. Nothing is uploaded. Export and Import in Settings write or read a JSON file.

## Design

The interface uses Ivan Ledkov’s LEDS design system, extended with a hardware faceplate: white square pads with a 1 px shadow, rotary knobs, and a peak meter. Settings sit at the bottom of the play screen. `leds.css` is a copy of the design system and should not be edited by hand.

The app icon and Open Graph image in this repository are solid-colour placeholders until the owner supplies the real artwork.
