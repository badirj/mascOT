import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';

import 'hands.dart';
import 'limbs.dart';

/// The animated values the painter draws. All are small, unitless amounts.
class MascotPose {
  double blink = 0; // 0 open .. 1 closed
  Offset look = Offset.zero; // gaze, roughly -1..1 scaled by lookAmount
  double breath = 0; // vertical stretch
  double sway = 0; // lean (tan of the angle)
  double squash = 0; // + squash, - stretch
  double jump = 0; // lift as a fraction of image height
  double talk = 0; // 0 closed .. 1 open

  /// Limb motion: blends from [prevAction] to [action] as [actionBlend] goes 0 -> 1.
  MascotAction action = MascotAction.idle;
  MascotAction prevAction = MascotAction.idle;
  double actionBlend = 1;
  double time = 0; // seconds, drives limb cycles
  String waveSide = 'right';

  /// Fixed pose for vector hands; null = follows the action.
  MascotHandPose? handPose;
}

double _smooth(double a, double b, double x) {
  final t = ((x - a) / (b - a)).clamp(0.0, 1.0);
  return t * t * (3 - 2 * t);
}

/// Drives a [MascotView] procedurally: idle life (blinks, glances, breathing,
/// sway) plus commands you call from your app.
class MascotController extends ChangeNotifier {
  MascotController({
    this.autoBlink = true,
    this.autoLook = true,
    this.breathAmount = 0.025,
    this.swayAmount = 0.03,
    this.lookAmount = 0.25,
    this.blinkEvery = const Duration(milliseconds: 3500),
    int? seed,
  }) : _rand = math.Random(seed) {
    _nextBlink = _randomBlinkGap();
    _nextGlance = 1.0;
  }

  /// Blink on its own every ~[blinkEvery] (randomized).
  bool autoBlink;

  /// Glance around on its own when not told where to look.
  bool autoLook;
  double breathAmount;
  double swayAmount;

  /// How far the pupils travel (fraction of the eye radius).
  double lookAmount;
  Duration blinkEvery;

  final math.Random _rand;
  final MascotPose pose = MascotPose();
  double _t = 0;

  // blink
  double _nextBlink = 2;
  double? _blinkStart;
  bool _doublePending = false;

  // gaze
  Offset _lookTarget = Offset.zero;
  Offset? _manualLook;
  double _manualUntil = double.infinity;
  double _nextGlance = 1;

  // talk
  double? _talkLevel;
  bool _speaking = false;

  // reactions
  double? _bounceStart;
  int _bounceHops = 0;
  double _bounceHeight = 0.07;
  bool _sleepy = false;
  double _sleepiness = 0;

  // limb action
  double _actionUntil = double.infinity;

  // ---------- public API ----------

  /// Blink now.
  void blink() => _blinkStart = _t;

  /// Look in a direction: x right, y down, each in -1..1. Held until [clearLook]
  /// or for [hold] if given.
  void lookAt(Offset direction, {Duration? hold}) {
    final d = direction.distance > 1 ? direction / direction.distance : direction;
    _manualLook = d;
    _manualUntil = hold == null ? double.infinity : _t + hold.inMicroseconds / 1e6;
  }

  /// Go back to looking around on its own.
  void clearLook() => _manualLook = null;

  /// Mouth opening driven by your app (e.g. microphone or TTS amplitude, 0..1).
  /// Set to null to stop driving it.
  set talkLevel(double? v) => _talkLevel = v?.clamp(0.0, 1.0);
  double? get talkLevel => _talkLevel;

  /// Simulated speech mouth movement (when you have no audio level).
  set speaking(bool v) => _speaking = v;
  bool get speaking => _speaking;

  /// Hop [times] times. [height] is a fraction of the mascot's height.
  void bounce({int times = 1, double height = 0.07}) {
    _bounceStart = _t;
    _bounceHops = times;
    _bounceHeight = height;
  }

  /// A cheerful double hop with a blink.
  void happy() {
    bounce(times: 2);
    blink();
  }

  /// Droopy eyelids and slow breathing; cleared with `sleepy = false`.
  set sleepy(bool v) => _sleepy = v;
  bool get sleepy => _sleepy;

  /// Start a limb motion (needs a mascot rigged with arm / leg parts).
  /// With [duration] it returns to idle afterwards; otherwise it loops until
  /// [stop] or another action.
  void play(MascotAction action, {Duration? duration}) {
    if (action != pose.action) {
      pose.prevAction = pose.action;
      pose.action = action;
      pose.actionBlend = 0;
    }
    _actionUntil = duration == null ? double.infinity : _t + duration.inMicroseconds / 1e6;
  }

  /// Wave with one hand ('left' or 'right' as seen in the image).
  void wave({String side = 'right', Duration duration = const Duration(milliseconds: 2400)}) {
    pose.waveSide = side;
    play(MascotAction.wave, duration: duration);
  }

  /// Both arms up with little hops.
  void cheer({Duration duration = const Duration(milliseconds: 2000)}) {
    play(MascotAction.cheer, duration: duration);
    blink();
  }

  /// Loop a run / walk / dance until [stop].
  void run() => play(MascotAction.run);
  void walk() => play(MascotAction.walk);
  void dance() => play(MascotAction.dance);

  /// Back to idle.
  void stop() => play(MascotAction.idle);

  MascotAction get action => pose.action;

  /// Hold a hand pose (fist, open, point, peace...) on vector hands; null = follow the action.
  set handPose(MascotHandPose? v) => pose.handPose = v;
  MascotHandPose? get handPose => pose.handPose;

  // ---------- frame update (called by MascotView every tick) ----------

  void update(double dt) {
    _t += dt;
    final t = _t;
    pose.time = t;
    if (t > _actionUntil && pose.action != MascotAction.idle) play(MascotAction.idle);
    pose.actionBlend = math.min(1, pose.actionBlend + dt / 0.3);
    _sleepiness += ((_sleepy ? 1.0 : 0.0) - _sleepiness) * (1 - math.exp(-dt * 2.5));

    // breathing & sway (slower when sleepy)
    final breathPeriod = 2.0 + 1.6 * _sleepiness;
    final phase = t / breathPeriod;
    pose.breath = (1 - math.cos(2 * math.pi * phase)) * 0.5 * breathAmount * (1 + 0.6 * _sleepiness);
    pose.sway = math.sin(2 * math.pi * t / 4.0) * swayAmount * (1 - 0.6 * _sleepiness);

    // blink
    if (autoBlink && t >= _nextBlink && _blinkStart == null) {
      _blinkStart = t;
      _doublePending = _rand.nextDouble() < 0.25;
      _nextBlink = t + _randomBlinkGap();
    }
    var blink = 0.0;
    if (_blinkStart != null) {
      const dur = 0.18;
      final x = t - _blinkStart!;
      if (x >= dur) {
        _blinkStart = null;
        if (_doublePending) {
          _doublePending = false;
          _blinkStart = t + 0.08;
        }
      } else if (x >= 0) {
        blink = x < dur * 0.4 ? _smooth(0, dur * 0.4, x) : 1 - _smooth(dur * 0.4, dur, x);
      }
    }
    final droop = 0.72 * _sleepiness;
    pose.blink = droop + (1 - droop) * blink;

    // gaze
    if (_manualLook != null && t > _manualUntil) _manualLook = null;
    if (_manualLook != null) {
      _lookTarget = _manualLook! * lookAmount;
    } else if (autoLook && _sleepiness < 0.5 && t >= _nextGlance) {
      if (_rand.nextDouble() < 0.35) {
        _lookTarget = Offset.zero;
      } else {
        final a = _rand.nextDouble() * 2 * math.pi, r = 0.5 + _rand.nextDouble() * 0.5;
        _lookTarget = Offset(math.cos(a) * r, math.sin(a) * r * 0.6) * lookAmount;
      }
      _nextGlance = t + 1.2 + _rand.nextDouble() * 2.3;
    } else if (_sleepiness >= 0.5) {
      _lookTarget = Offset(0, 0.4 * lookAmount);
    }
    final k = 1 - math.exp(-dt * (_manualLook != null ? 14 : 18));
    pose.look = pose.look + (_lookTarget - pose.look) * k;

    // talk
    var talkTarget = 0.0;
    if (_talkLevel != null) {
      talkTarget = _talkLevel!;
    } else if (_speaking) {
      final v = 0.5 + 0.32 * math.sin(2 * math.pi * 4.3 * t) + 0.22 * math.sin(2 * math.pi * 6.7 * t + 1.3);
      final gate = _smooth(-0.2, 0.3, math.sin(2 * math.pi * 1.7 * t));
      talkTarget = (v * gate).clamp(0.0, 1.0);
    }
    final up = talkTarget > pose.talk;
    pose.talk += (talkTarget - pose.talk) * (1 - math.exp(-dt * (up ? 30 : 14)));

    // bounce: anticipation squash -> hop (stretch) -> landing squash
    pose.jump = 0;
    pose.squash = 0;
    if (_bounceStart != null) {
      const hop = 0.6;
      final x = (t - _bounceStart!) / hop;
      if (x >= _bounceHops) {
        _bounceStart = null;
      } else {
        final a = _bounceHeight, p = x - x.floorToDouble();
        if (p < 0.15) {
          pose.squash = 0.5 * a * math.sin(math.pi * p / 0.15);
        } else if (p < 0.65) {
          final q = (p - 0.15) / 0.5;
          pose.jump = a * 4 * q * (1 - q);
          pose.squash = -0.35 * a * math.sin(math.pi * q);
        } else if (p < 0.8) {
          pose.squash = 0.7 * a * math.sin(math.pi * (p - 0.65) / 0.15);
        }
      }
    }

    // body motion of the current limb action, crossfaded from the previous one
    final w = _smooth(0, 1, pose.actionBlend);
    final (j0, s0, q0) = limbBodyPose(pose.prevAction, t);
    final (j1, s1, q1) = limbBodyPose(pose.action, t);
    pose.jump += j0 + (j1 - j0) * w;
    pose.sway += s0 + (s1 - s0) * w;
    pose.squash += q0 + (q1 - q0) * w;

    notifyListeners();
  }

  double _randomBlinkGap() {
    final base = blinkEvery.inMilliseconds / 1000.0;
    return base * (0.55 + _rand.nextDouble() * 0.9);
  }
}
