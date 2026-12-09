import 'dart:math' as math;
import 'dart:ui';

import 'limbs.dart';

// Port of core/hands.js: a vector glove (cuff, palm, two-joint fingers, thumb)
// drawn from capsules in the glove's own colors. Keep the numbers in sync.

/// Fixed hand poses. Leave [MascotController.handPose] null to let actions pick.
enum MascotHandPose { relaxed, fist, open, point, peace }

class HandParams {
  HandParams(this.curl, this.thumbAng, this.thumbCurl, this.spread, this.turn, [this.vec = 0]);
  final List<double> curl; // per finger: 0 straight .. 1 curled into a fist
  final double thumbAng, thumbCurl, spread;

  /// 0 palm to viewer .. 1 back of the hand to viewer.
  final double turn;

  /// How much of the drawn glove shows: 0 = the real hand image (fists), 1 = drawn (open poses).
  final double vec;

  HandParams copy() => HandParams([...curl], thumbAng, thumbCurl, spread, turn, vec);

  static HandParams mix(HandParams a, HandParams b, double w) {
    double l(double x, double y) => x + (y - x) * w;
    return HandParams(
      [for (var i = 0; i < 4; i++) l(a.curl[i], b.curl[i])],
      l(a.thumbAng, b.thumbAng),
      l(a.thumbCurl, b.thumbCurl),
      l(a.spread, b.spread),
      l(a.turn, b.turn),
      l(a.vec, b.vec),
    );
  }
}

final Map<MascotHandPose, HandParams> handPoses = {
  MascotHandPose.relaxed: HandParams([0.85, 0.9, 0.95, 1], -40, 0.3, 0, 0.7, 0),
  MascotHandPose.fist: HandParams([1, 1, 1, 1], -70, 0.2, 0, 0.68, 0),
  MascotHandPose.open: HandParams([0.05, 0.05, 0.05, 0.05], 50, 0, 0.8, 0.05, 1),
  MascotHandPose.point: HandParams([0, 1, 1, 1], -55, 0.3, 0.1, 0.15, 1),
  MascotHandPose.peace: HandParams([0, 0, 1, 1], -55, 0.3, 1, 0.1, 1),
};

const _tau = math.pi * 2;

/// Hand pose for [action] at [t] seconds; [pose] fixes it instead.
HandParams handPoseFor(MascotAction action, double t, String side, {String waveSide = 'right', MascotHandPose? pose}) {
  if (pose != null) return handPoses[pose]!.copy();
  final ph = side == 'right' ? math.pi : 0.0;
  List<double> wiggle(double hz, double amp) =>
      [for (var i = 0; i < 4; i++) amp * math.max(0, math.sin(_tau * hz * t - i * 0.7 + ph))];
  switch (action) {
    case MascotAction.wave:
      if (side != waveSide) return handPoses[MascotHandPose.relaxed]!.copy();
      final o = handPoses[MascotHandPose.open]!, w = wiggle(3.6, 0.14);
      return HandParams([for (var i = 0; i < 4; i++) o.curl[i] + w[i]], o.thumbAng, o.thumbCurl, o.spread,
          0.04 + 0.06 * math.sin(_tau * 1.8 * t), 1);
    case MascotAction.cheer:
      final f = handPoses[MascotHandPose.fist]!;
      return HandParams([...f.curl], f.thumbAng, f.thumbCurl, f.spread, 0.6 + 0.12 * math.sin(_tau * 2 * t + ph), 0);
    case MascotAction.run:
      return handPoses[MascotHandPose.fist]!.copy();
    case MascotAction.dance:
      final o = handPoses[MascotHandPose.open]!, w = wiggle(4, 0.12);
      return HandParams([for (var i = 0; i < 4; i++) o.curl[i] + w[i]], o.thumbAng, o.thumbCurl, 1,
          0.1 + 0.32 * (0.5 + 0.5 * math.sin(_tau * t + ph)), 1);
    case MascotAction.idle:
    case MascotAction.walk:
      final r = handPoses[MascotHandPose.relaxed]!;
      return HandParams([for (var i = 0; i < 4; i++) r.curl[i] + 0.05 * math.sin(_tau * 0.25 * t + i + ph)], r.thumbAng,
          r.thumbCurl, r.spread, r.turn, 0);
  }
}

class HandUnit {
  HandUnit(this.width, this.segs);
  final double width;
  final List<(Offset, Offset)> segs;
}

/// Capsule units of one hand, back to front. [w] wrist, [u] unit vector along the hand.
List<HandUnit> handUnits(double len, double width, Offset w, Offset u, String side, HandParams p) {
  final L = len, wd = width;
  final inner = side == 'right' ? Offset(-u.dy, u.dx) : Offset(u.dy, -u.dx);
  final xs = math.cos(math.pi * p.turn.clamp(0.0, 1.0));
  Offset at(double x, double y, [bool scale = true]) => w + inner * (x * (scale ? xs : 1)) + u * y;
  (Offset, Offset) seg(Offset a, Offset b) => (b - a).distance < 0.3 ? (a, b + u * 0.3) : (a, b);
  double rad(double d) => d * math.pi / 180;

  final cuff = HandUnit(0.26 * L, [seg(at(-0.36 * wd, 0.12 * L, false), at(0.36 * wd, 0.12 * L, false))]);
  final hw = math.max(xs.abs() * 0.55 * wd, 0.32 * wd);
  final palm = HandUnit(2 * hw, [seg(at(0, 0.24 * L + hw * 0.5), at(0, 0.72 * L - hw * 0.55))]);

  final fingers = <HandUnit>[];
  for (var i = 0; i < 4; i++) {
    final bx = const [0.36, 0.12, -0.12, -0.36][i] * wd, by = 0.66 * L, m = const [0.96, 1.06, 1.0, 0.84][i];
    final l1 = 0.25 * L * m, l2 = 0.21 * L * m, sg = rad(p.spread * const [12, 4, -4, -12][i]);
    final c = p.curl[i].clamp(0.0, 1.15), p1 = rad(c * 85), p2 = rad(c * 110);
    final k1x = bx + l1 * math.sin(sg) * math.cos(p1), k1y = by + l1 * math.cos(sg) * math.cos(p1);
    final k2x = k1x + l2 * math.sin(sg) * math.cos(p1 + p2), k2y = k1y + l2 * math.cos(sg) * math.cos(p1 + p2);
    fingers.add(HandUnit(0.3 * wd * (i == 3 ? 0.9 : 1), [seg(at(bx, by), at(k1x, k1y)), seg(at(k1x, k1y), at(k2x, k2y))]));
  }

  final a1 = rad(p.thumbAng), a2 = rad(p.thumbAng - p.thumbCurl * 60);
  final tbx = 0.44 * wd, tby = 0.4 * L;
  final t1x = tbx + 0.2 * L * math.sin(a1), t1y = tby + 0.2 * L * math.cos(a1);
  final t2x = t1x + 0.17 * L * math.sin(a2), t2y = t1y + 0.17 * L * math.cos(a2);
  final thumb = HandUnit(0.34 * wd, [seg(at(tbx, tby), at(t1x, t1y)), seg(at(t1x, t1y), at(t2x, t2y))]);

  return xs >= 0 ? [cuff, palm, ...fingers.reversed, thumb] : [cuff, thumb, ...fingers, palm];
}
