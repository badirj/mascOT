# mascot_flutter

Live, interactive mascots for Flutter, generated from **a single image** by the mascOT MCP tool. It isn't a fixed Lottie loop: the mascot blinks at random moments, glances around, breathes, follows the user's finger, opens its mouth with your audio level and reacts when you tell it to.

```dart
final mascot = MascotController();

MascotView(
  asset: 'assets/mascot/brain.mascot.json',
  controller: mascot,
  followPointer: true,      // eyes follow finger / mouse over the widget
  onTap: mascot.happy,      // hop on tap
)

mascot.blink();
mascot.happy();             // double hop
mascot.bounce(times: 3);
// needs a rig with arm/leg parts (mascot_preview_parts → mascot_animate):
mascot.wave();              // or wave(side: 'left')
mascot.cheer();
mascot.walk(); mascot.run(); mascot.dance(); mascot.stop();
mascot.handPose = MascotHandPose.open; // fist, point, peace, relaxed; null = follow the action
mascot.lookAt(const Offset(1, 0));   // look right (x,y in -1..1)
mascot.clearLook();
mascot.speaking = true;     // simulated talking
mascot.talkLevel = 0.6;     // or drive the mouth from mic / TTS amplitude (null = off)
mascot.sleepy = true;       // droopy eyes, slow breathing
```

## Getting a `.mascot.json`

Ask your coding agent (Claude Code, Codex, Cursor…) with the mascOT MCP server installed:

> "Animate assets/mascot.png for Flutter."

It finds the eyes and mouth, checks them on a preview, and writes `<name>.mascot.json` (the live rig) next to the Lottie fallbacks.

## Install

```yaml
dependencies:
  mascot_flutter:
    git:
      url: https://github.com/badirj/mascOT
      path: flutter/mascot_flutter

flutter:
  assets:
    - assets/mascot/brain.mascot.json
```

`MascotView` keeps the mascot's aspect ratio, so give it a bounded size (a `SizedBox`, `Expanded` or `Center` inside a sized parent).

## Tuning

`MascotController(breathAmount: 0.025, swayAmount: 0.03, lookAmount: 0.25, blinkEvery: Duration(milliseconds: 3500), autoBlink: true, autoLook: true)`

See `example/` for a demo with buttons and a talk-level slider.
