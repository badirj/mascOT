---
name: mascot-animation
description: Animate a mascot/character image (blink, look around, breathe, sway, bounce, talk, follow the finger) and wire it into an app. Flutter gets a live interactive mascot (mascot_flutter); React, React Native and web get Lottie. Use when the user wants their mascot, logo character or avatar to move, blink, idle, react or talk, or asks for a Lottie/Rive-style mascot animation from a PNG/JPG.
---

# Mascot animation from a single image

The `mascot` MCP server rigs one mascot image automatically. You do the "seeing" (where the eyes and mouth are); the tools do the animation. There's no manual animation work, and no Rive or After Effects.

## Workflow

1. **Find the image.** Ask for it or locate it in the project (e.g. `assets/`). Use an absolute path. Transparent PNG is best; a flat white background is removed automatically.
2. **`mascot_inspect`** with `image_path`. You get the image back with a labeled 0.1 grid.
3. **Estimate regions** in normalized 0..1 coordinates (`cx, cy, rx, ry`; y = 0 is the top):
   - One ellipse per eye, wrapping the **whole eyeball including its dark outline ring** (inside glasses, if any). The eyelid fills exactly this area.
   - The mouth ellipse is centered on the mouth line and a bit wider than it (rx ≈ 0.55× mouth width, ry ≈ 0.6× rx).
   - Skip the mouth if there is none and nobody asked for talking.
4. **`mascot_preview_regions`**. Check both returned images. The second is a zoom with a fine 0.02 grid. Adjust and repeat until each ellipse hugs its feature. `pupil_found: true` means look-around moves only the pupil (best); if false, the whole eye content shifts slightly.
5. **`mascot_animate`** with the regions and `output_dir` (the app's asset folder, e.g. `assets/mascot`):
   - Default `formats` are `["lottie","mascot","html"]`. `mascot` writes `<name>.mascot.json`, the live rig for Flutter.
   - For Flutter use `max_size: 768` for crisp phones.
   - `clips` (for Lottie) are presets `idle`, `talking`, `happy`, `listening`, `blink`, or `animations: [...]` from `blink, look, breath, sway, bounce, talk`, with `intensity` and `loop_seconds`.
   - Add `"sprite"` only for game engines (Unity, Godot).
6. **Check the key-frame sheet** (one row per clip, the first column is rest). If the lid color is off, pass `lid_color` on that eye. If closed eyes still show the old outline, enlarge that eye ellipse a little. If the user has drawings with closed eyes or an open mouth, pass `eyes_closed_image` / `mouth_open_image`.
7. **Integrate** it into the user's stack (below) and tell them which files you created.

## Flutter: live mascot (preferred)

pubspec.yaml:
```yaml
dependencies:
  mascot_flutter:
    git: { url: https://github.com/badirj/mascOT, path: flutter/mascot_flutter }
flutter:
  assets:
    - assets/mascot/<name>.mascot.json
```
```dart
import 'package:mascot_flutter/mascot_flutter.dart';

final mascot = MascotController();             // keep in State, dispose() it
MascotView(asset: 'assets/mascot/<name>.mascot.json', controller: mascot, followPointer: true, onTap: mascot.happy)

mascot.happy();                 // hop (success, reward, correct answer)
mascot.blink();
mascot.lookAt(Offset(dx, dy));  // -1..1, e.g. toward a highlighted button; mascot.clearLook()
mascot.speaking = true;         // simulated talking while TTS plays
mascot.talkLevel = amplitude;   // real lip movement from mic/TTS amplitude 0..1 (null = off)
mascot.sleepy = true;           // idle for a long time / night mode
```
Give `MascotView` a bounded size (`SizedBox(width: 180, height: 220, child: MascotView(...))`). Hook reactions into real app events (correct answer leads to `happy()`, loading leads to `speaking`, inactivity leads to `sleepy`).

## React / React Native / web: Lottie

- **React**: `npm i lottie-react`, then `<Lottie animationData={idle} loop style={{ width: 180 }} />`
- **React Native**: `npm i lottie-react-native`, then `<LottieView source={require('./mascot/mascot_idle.json')} autoPlay loop />`
- **Web**: lottie-web `lottie.loadAnimation({ container, path, loop: true, autoplay: true, renderer: 'svg' })`

Switch clips by state (talking while audio plays, otherwise idle). Lottie can also be used in Flutter (`lottie` package) when interactivity isn't needed.

## Notes

- Works best on cartoon / stylized mascots, including glossy 3D-render styles. On photos, drawn eyelids can look flat; ask for an eyes-closed version.
- Rive (`.riv`) is not generated. The Flutter runtime covers what Rive's state machines are typically used for (reactions, gaze, talking).
