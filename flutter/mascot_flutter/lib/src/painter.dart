import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';

import 'controller.dart';
import 'hands.dart';
import 'limbs.dart';
import 'model.dart';

// Must match mcp/lib/rig.js so previews, Lottie files and the live view agree.
const _lookScaleWhole = 0.6;
const _lookScalePupil = 0.9;

double _lerp(double a, double b, double t) => a + (b - a) * t;

Color _shade(Color c, double k) {
  int ch(double v) => (v.clamp(0.0, 1.0) * 255).round();
  final r = c.r, g = c.g, b = c.b;
  if (k <= 1) return Color.fromARGB(255, ch(r * k), ch(g * k), ch(b * k));
  final w = k - 1;
  return Color.fromARGB(255, ch(r + (1 - r) * w), ch(g + (1 - g) * w), ch(b + (1 - b) * w));
}

/// Paints a [MascotData] in the current [MascotController.pose].
class MascotPainter extends CustomPainter {
  MascotPainter(this.data, this.controller) : super(repaint: controller);

  final MascotData data;
  final MascotController controller;

  final Paint _img = Paint()
    ..filterQuality = FilterQuality.medium
    ..isAntiAlias = true;

  /// Scale and offset that fit the mascot canvas into [size] (contain, centered).
  static (double, Offset) fit(MascotData d, Size size) {
    final s = math.min(size.width / d.canvasSize.width, size.height / d.canvasSize.height);
    return (s, Offset((size.width - d.canvasSize.width * s) / 2, (size.height - d.canvasSize.height * s) / 2));
  }

  Paint _sphere(MascotEye e, Color c) => Paint()
    ..isAntiAlias = true
    ..shader = ui.Gradient.radial(
      e.shadeCenter,
      e.shadeRadius,
      [_shade(c, 1.1), c, _shade(c, 0.78)],
      const [0, 0.55, 1],
    );

  @override
  void paint(Canvas canvas, Size size) {
    final d = data, p = controller.pose;
    final (scale, offset) = fit(d, size);
    final H = d.height;

    final b = p.breath, q = p.squash;
    final sx = (1 - 0.45 * b) * (1 + 0.6 * q);
    final sy = (1 + b) * (1 - q);

    canvas.save();
    canvas.translate(offset.dx, offset.dy);
    canvas.scale(scale);
    canvas.translate(d.padding.dx + d.anchor.dx, d.padding.dy + d.anchor.dy - p.jump * H);
    canvas.rotate(math.atan(p.sway));
    canvas.scale(sx, sy);
    canvas.translate(-d.anchor.dx, -d.anchor.dy);

    final w = p.actionBlend * p.actionBlend * (3 - 2 * p.actionBlend);
    // absolute bone poses (hose arms bend smoothly, the hand follows the tube's end)
    final local = [
      for (final pt in d.parts)
        () {
          final (r0, y0) = limbPartPose(p.prevAction, p.time, pt.kind, pt.side, waveSide: p.waveSide, bone: pt.bone, bones: pt.bones);
          final (r1, y1) = limbPartPose(p.action, p.time, pt.kind, pt.side, waveSide: p.waveSide, bone: pt.bone, bones: pt.bones);
          return (r0 + (r1 - r0) * w, y0 + (y1 - y0) * w);
        }(),
    ];
    final (abs, hoses) = solveBones(
      [for (final pt in d.parts) (pivot: pt.pivot, parent: pt.parent, hose: pt.hose != null)],
      local,
      H,
    );

    void hand(MascotPart pt, MascotHand h, BonePose b) {
      final r = b.rot * math.pi / 180;
      final u = Offset(h.rest.dx * math.cos(r) - h.rest.dy * math.sin(r), h.rest.dx * math.sin(r) + h.rest.dy * math.cos(r));
      final hp = HandParams.mix(
        handPoseFor(p.prevAction, p.time, pt.side, waveSide: p.waveSide, pose: p.handPose),
        handPoseFor(p.action, p.time, pt.side, waveSide: p.waveSide, pose: p.handPose),
        w,
      );
      final vec = hp.vec.clamp(0.0, 1.0);
      // real glove image for fists, crossfading to the drawn glove for open poses
      final img = pt.image;
      if (img != null && vec < 0.99) {
        canvas.save();
        canvas.translate(b.pos.dx, b.pos.dy);
        canvas.rotate(b.rot * math.pi / 180);
        canvas.translate(-pt.pivot.dx, -pt.pivot.dy);
        canvas.drawImage(img, pt.origin, Paint()..color = Color.fromRGBO(0, 0, 0, 1 - vec)..filterQuality = FilterQuality.medium);
        canvas.restore();
      }
      if (vec < 0.01) return;
      canvas.saveLayer(null, Paint()..color = Color.fromRGBO(0, 0, 0, vec));
      final ol = math.max(1.0, 0.05 * h.width);
      for (final unit in handUnits(h.len, h.width, b.pos, u, pt.side, hp)) {
        for (final (color, width, op, off) in [
          (h.dark, unit.width, 1.0, 0.0),
          (h.color, math.max(1.0, unit.width - 2 * ol), 1.0, 0.0),
          (h.light, unit.width * 0.55, 0.45, 0.1 * unit.width),
          (h.spec, unit.width * 0.18, 0.55, 0.22 * unit.width),
        ]) {
          final o = Offset(-off * 0.707, -off * 0.707);
          final path = Path();
          for (final (a, c) in unit.segs) {
            path
              ..moveTo(a.dx + o.dx, a.dy + o.dy)
              ..lineTo(c.dx + o.dx, c.dy + o.dy);
          }
          canvas.drawPath(
            path,
            Paint()
              ..isAntiAlias = true
              ..style = PaintingStyle.stroke
              ..strokeCap = StrokeCap.round
              ..strokeWidth = width
              ..color = color.withValues(alpha: op),
          );
        }
      }
      canvas.restore();
    }

    void part(MascotPart pt) {
      final i = d.parts.indexOf(pt);
      if (pt.hand != null) return hand(pt, pt.hand!, abs[i]);
      final img = pt.image;
      if (img == null) {
        final h = pt.hose;
        if (h == null) return;
        for (final c in hoses) {
          if (c.index != i) continue;
          final path = Path()
            ..moveTo(c.s.dx, c.s.dy)
            ..quadraticBezierTo(c.q.dx, c.q.dy, c.w.dx, c.w.dy);
          for (final (color, width, op) in [(h.dark, h.width, 1.0), (h.color, h.width * 0.7, 1.0), (h.light, h.width * 0.16, 0.45)]) {
            canvas.drawPath(
              path,
              Paint()
                ..isAntiAlias = true
                ..style = PaintingStyle.stroke
                ..strokeCap = StrokeCap.round
                ..strokeWidth = width
                ..color = color.withValues(alpha: op),
            );
          }
        }
        return;
      }
      final b = abs[i];
      canvas.save();
      canvas.translate(b.pos.dx, b.pos.dy);
      canvas.rotate(b.rot * math.pi / 180);
      canvas.translate(-pt.pivot.dx, -pt.pivot.dy);
      canvas.drawImage(img, pt.origin, _img);
      canvas.restore();
    }

    for (final pt in d.parts) {
      if (!pt.front) part(pt);
    }
    canvas.drawImage(d.image, Offset.zero, _img);

    // ---- gaze ----
    for (final e in d.eyes) {
      final s = e.shape;
      final k = e.pupil != null ? _lookScalePupil : _lookScaleWhole;
      final look = Offset(p.look.dx * k * s.rx, p.look.dy * k * s.ry);
      if (look.distanceSquared < 0.0004) continue;
      if (e.pupil != null && e.sclera != null) {
        canvas.drawOval(s.rect(0.8), _sphere(e, e.sclera!));
        canvas.save();
        canvas.translate(look.dx, look.dy);
        canvas.clipPath(Path()..addOval(e.pupil!.rect(1.12)));
        canvas.drawImage(d.image, Offset.zero, _img);
        canvas.restore();
      } else {
        canvas.save();
        canvas.clipPath(Path()..addOval(s.rect(0.78)));
        canvas.drawImage(d.image, look, _img);
        canvas.restore();
      }
    }

    // ---- eyelids ----
    final bl = p.blink;
    if (bl > 0.001) {
      for (final e in d.eyes) {
        final s = e.shape;
        canvas.save();
        canvas.clipPath(Path()..addOval(s.rect(1.06)));
        if (d.eyesClosed != null) {
          if (bl >= 0.45) canvas.drawImage(d.eyesClosed!, Offset.zero, _img);
        } else {
          final upperEdge = _lerp(s.cy - 1.08 * s.ry, s.cy + 0.55 * s.ry, bl);
          final lowerEdge = _lerp(s.cy + 1.08 * s.ry, s.cy + 0.12 * s.ry, bl);
          final upper = Rect.fromCenter(center: Offset(s.cx, upperEdge - 1.3 * s.ry), width: 3.2 * s.rx, height: 2.6 * s.ry);
          final lower = Rect.fromCenter(center: Offset(s.cx, lowerEdge + 1.3 * s.ry), width: 4 * s.rx, height: 2.6 * s.ry);
          final lid = _sphere(e, e.lid);
          canvas.drawOval(lower, lid);
          canvas.drawOval(upper, lid);
          final lashOp = ((bl - 0.15) / 0.35).clamp(0.0, 1.0);
          if (lashOp > 0) {
            canvas.drawOval(
              upper,
              Paint()
                ..isAntiAlias = true
                ..style = PaintingStyle.stroke
                ..strokeWidth = math.max(1.5, 0.12 * s.ry)
                ..color = d.lash.withValues(alpha: lashOp),
            );
          }
        }
        canvas.restore();
      }
    }

    // ---- mouth ----
    final m = d.mouth, t = p.talk;
    if (m != null && t > 0.03) {
      canvas.save();
      canvas.clipPath(Path()..addOval(m.rect()));
      if (d.mouthOpen != null) {
        canvas.drawImage(d.mouthOpen!, Offset.zero, Paint()..color = Color.fromRGBO(0, 0, 0, (t * 2).clamp(0.0, 1.0)));
      } else {
        final hh = 0.85 * m.ry * t;
        final inner = Rect.fromCenter(center: m.center, width: 1.6 * m.rx, height: 2 * hh);
        canvas.drawOval(inner, Paint()..color = d.mouthColor..isAntiAlias = true);
        canvas.drawOval(
          Rect.fromCenter(center: Offset(m.cx, m.cy + 0.45 * hh), width: 0.9 * m.rx, height: 0.8 * hh),
          Paint()..color = d.tongue..isAntiAlias = true,
        );
        canvas.drawOval(
          inner,
          Paint()
            ..isAntiAlias = true
            ..style = PaintingStyle.stroke
            ..strokeWidth = math.max(1.5, 0.1 * m.ry)
            ..color = d.lash,
        );
      }
      canvas.restore();
    }

    for (final pt in d.parts) {
      if (pt.front) part(pt);
    }

    canvas.restore();
  }

  @override
  bool shouldRepaint(MascotPainter old) => old.data != data || old.controller != controller;
}
