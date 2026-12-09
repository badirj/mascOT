---
name: mascot-animation
description: Animate a mascot/character image (blink, look around, breathe, sway, bounce, talk, follow the finger, wave, cheer, walk, run, dance) and wire it into an app. Flutter gets a live interactive mascot (mascot_flutter); React, React Native and web get Lottie. Use when the user wants their mascot, logo character or avatar to move, blink, idle, react or talk, or asks for a Lottie/Rive-style mascot animation from a PNG/JPG.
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
5. **Arms and legs (optional, for wave / cheer / walk / run / dance).** For each limb, pass a part to **`mascot_preview_parts`**:
   - `name`, `kind` (`arm` | `leg` | `other`), `side` (`left` | `right` as seen in the image), and `layer` (`behind` is the usual choice; use `front` when the limb overlaps the body).
   - `pivot`: the joint, i.e. the shoulder or hip, where the limb meets the body.
   - `joints` (strongly recommended for arms): `[elbow, wrist]` on the limb's center line. Put the wrist where the hand or cuff starts. The arm then bends at the elbow and the hand waves at the wrist, instead of swinging as one stiff stick. Joints snap to the limb's center, and every joint gets a round cap so it stays closed when bent. A leg may take `[knee]`. A jointed arm is redrawn as one smooth, shaded tube in its own colors from the shoulder to the wrist, and only the hand stays an image. This looks natural at any angle, without chopped ends. For sleeves with a pattern or text, pass `hose: false` to keep rigid image segments instead. The hand keeps its real image for fists and relaxed hands. For open poses it crossfades to a drawn, shaded glove in the hand's own colors, which can open its palm, point, show a peace sign, turn, and wiggle its fingers. Actions pick a hand pose by themselves: waving opens the palm, running makes fists, and dancing uses jazz hands. A clip's `hands` option fixes a pose. Pass `hand: 'image'` to keep the drawn hand as it is.
   - `polygon`: 6 to 14 points around the limb. Start at the joint and include the hand or shoe. Cut-outs grow into same-colored pixels on their own, so a polygon that is slightly loose is fine. Don't let it cover the body.
   - Check the returned images. The overlay shows the polygons. The sheet shows the limbs removed (holes should be filled), then rest, cheer and run. On jointed arms, check that the elbow looks closed and that the whole hand moves with the last bone. Fix any part that drags along a piece of body, or that leaves a bit of arm behind.
   - Mirror the right-side limbs from the left ones (x' = 1 − x) when the mascot is symmetric.
6. **`mascot_animate`** with the regions and `output_dir` (the app's asset folder, e.g. `assets/mascot`):
   - Default `formats` are `["lottie","mascot","html"]`. `mascot` writes `<name>.mascot.json`, the live rig for Flutter.
   - For Flutter use `max_size: 768` for crisp phones.
   - Pass the same `parts` you checked in step 5.
   - `clips` (for Lottie) are presets `idle`, `talking`, `happy`, `listening`, `blink`, and with parts `wave`, `cheer`, `walk`, `run`, `dance` (`wave_side` picks the hand). You can also use `animations: [...]` from `blink, look, breath, sway, bounce, talk`, with `intensity` and `loop_seconds`.
   - Add `"sprite"` only for game engines (Unity, Godot).
7. **Check the key-frame sheet** (one row per clip, the first column is rest). If the lid color is off, pass `lid_color` on that eye. If closed eyes still show the old outline, enlarge that eye ellipse a little. If the user has drawings with closed eyes or an open mouth, pass `eyes_closed_image` / `mouth_open_image`.
8. **Integrate** it into the user's stack (below) and tell them which files you created.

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
// with arm/leg parts:
mascot.wave();                  // greet (side: 'left'|'right'), back to idle after ~2.4 s
mascot.cheer();                 // both arms up, little hops
mascot.walk(); mascot.run(); mascot.dance(); mascot.stop();   // looping, crossfaded
mascot.play(MascotAction.run, duration: Duration(seconds: 3));
mascot.handPose = MascotHandPose.point;   // fist, open, point, peace, relaxed; null = follow the action
```
Give `MascotView` a bounded size (`SizedBox(width: 180, height: 220, child: MascotView(...))`). Hook reactions into real app events:
- a correct answer triggers `happy()` or `cheer()`;
- opening a screen triggers `wave()`;
- loading triggers `run()` or `speaking`;
- inactivity triggers `sleepy`.

## React / React Native / web: Lottie

- **React**: `npm i lottie-react`, then `<Lottie animationData={idle} loop style={{ width: 180 }} />`
- **React Native**: `npm i lottie-react-native`, then `<LottieView source={require('./mascot/mascot_idle.json')} autoPlay loop />`
- **Web**: lottie-web `lottie.loadAnimation({ container, path, loop: true, autoplay: true, renderer: 'svg' })`

Switch clips by state (talking while audio plays, otherwise idle). Lottie can also be used in Flutter (`lottie` package) when interactivity isn't needed.

## Notes

- Works best on cartoon / stylized mascots, including glossy 3D-render styles. On photos, drawn eyelids can look flat; ask for an eyes-closed version.
- Rive (`.riv`) is not generated. The Flutter runtime covers what Rive's state machines are typically used for (reactions, gaze, talking).
