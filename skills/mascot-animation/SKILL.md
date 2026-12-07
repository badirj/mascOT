---
name: mascot-animation
description: Animate a mascot/character image (blink, look around, breathe, sway, bounce, talk) and wire it into an app as Lottie — Flutter, React, React Native or web. Use when the user wants their mascot, logo character or avatar to move, blink, idle or talk, or asks for a Lottie/Rive-style mascot animation from a PNG/JPG.
---

# Mascot animation from a single image

The `mascot` MCP server turns one mascot image into seamlessly looping Lottie files. You do the "seeing" (where the eyes and mouth are); the tools do the animation.

## Workflow

1. **Find the image.** Ask for it or locate it in the project (e.g. `assets/`). Use an absolute path. Transparent PNG works best.
2. **`mascot_inspect`** with `image_path`. You get the image back with a labeled 0.1 grid.
3. **Estimate regions** in normalized 0..1 coordinates (`cx, cy, rx, ry`; y = 0 is the top):
   - One ellipse per eye, wrapping the **whole eye including its outline**. The eyelid fills exactly this area.
   - The mouth ellipse wraps the mouth line with a bit of room to open (about 1.2× the mouth width, ~2× its stroke height).
   - Skip the mouth if the mascot has none and nobody asked for talking.
4. **`mascot_preview_regions`** and look at the result. Adjust and repeat until every ellipse sits tightly on its feature. This step matters most for quality, so don't skip it.
5. **`mascot_animate`** with the regions, `output_dir` (the app's asset folder, e.g. `assets/mascot`), and `clips`:
   - presets: `idle` (blink, glance, breathe, sway), `talking` (idle and mouth), `happy` (bounce, squash), `listening`, `blink`
   - or `animations: [...]` from `blink, look, breath, sway, bounce, talk`; `intensity` 0.2–3; `loop_seconds`
   - Add `"sprite"` to `formats` only when the target can't play Lottie (games, Unity, Godot).
6. **Check the returned key-frame sheet** (one row per clip, the first column is rest). If the eyelid color is off, pass `lid_color` on that eye. If closed eyes still show the old outline, enlarge that eye's ellipse slightly. If the user has drawings with closed eyes or an open mouth, pass `eyes_closed_image` / `mouth_open_image` for nicer results.
7. **Integrate** it into the user's stack (below) and tell them which files you created.

## Integration

**Flutter**: `flutter pub add lottie`, add the folder under `flutter: assets:` in pubspec.yaml:
```dart
import 'package:lottie/lottie.dart';
Lottie.asset('assets/mascot/mascot_idle.json', width: 180, repeat: true)
```
Switch clips by state (e.g. `isSpeaking ? 'mascot_talking.json' : 'mascot_idle.json'`), and wrap in `AnimatedSwitcher` for a soft change.

**React / Next.js**: `npm i lottie-react`
```tsx
import Lottie from 'lottie-react';
import idle from './mascot/mascot_idle.json';
<Lottie animationData={idle} loop style={{ width: 180 }} />
```

**React Native / Expo**: `npm i lottie-react-native`, then `<LottieView source={require('./mascot/mascot_idle.json')} autoPlay loop style={{width:180,height:180}} />`

**Plain web**: lottie-web, `lottie.loadAnimation({ container, path: 'mascot_idle.json', loop: true, autoplay: true, renderer: 'svg' })`.

## Notes

- Files are self-contained: the image is embedded as base64. `max_size` (default 512) controls the weight, usually 60–150 KB per clip.
- Talking is a loop, not lip-sync. Play the `talking` clip while TTS or audio is playing, and `idle` otherwise.
- Works best on cartoon/flat mascots. On photos or heavily shaded 3D renders, drawn eyelids can look flat; ask for an eyes-closed version of the image.
- Rive (`.riv`) is not generated. Lottie covers the same runtimes (Flutter, RN, web).
