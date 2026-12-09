import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';

/// An axis-aligned ellipse in image pixels.
class MascotEllipse {
  const MascotEllipse(this.cx, this.cy, this.rx, this.ry);

  factory MascotEllipse.fromJson(Map<String, dynamic> j) => MascotEllipse(
        (j['cx'] as num).toDouble(),
        (j['cy'] as num).toDouble(),
        (j['rx'] as num).toDouble(),
        (j['ry'] as num).toDouble(),
      );

  final double cx, cy, rx, ry;

  Offset get center => Offset(cx, cy);

  Rect rect([double scale = 1]) =>
      Rect.fromCenter(center: center, width: rx * 2 * scale, height: ry * 2 * scale);
}

class MascotEye {
  const MascotEye({
    required this.shape,
    required this.lid,
    required this.shadeCenter,
    required this.shadeRadius,
    this.sclera,
    this.pupil,
  });

  final MascotEllipse shape;
  final Color lid;
  final Color? sclera;
  final MascotEllipse? pupil;
  final Offset shadeCenter;
  final double shadeRadius;
}

/// Style of an arm redrawn as one smooth shaded tube (shoulder → elbow → wrist).
class MascotHose {
  const MascotHose({required this.width, required this.dark, required this.color, required this.light});
  final double width;
  final Color dark, color, light;
}

/// A vector glove that replaces the hand image (fist, open palm, fingers...).
class MascotHand {
  const MascotHand({required this.len, required this.width, required this.rest, required this.dark, required this.color, required this.light, required this.spec});
  final double len, width;

  /// Direction from the wrist along the hand in the rest pose.
  final Offset rest;
  final Color dark, color, light, spec;
}

/// A cut-out limb (arm, leg, ...) drawn separately so it can swing.
class MascotPart {
  const MascotPart({
    required this.name,
    required this.kind,
    required this.side,
    required this.front,
    required this.origin,
    required this.pivot,
    required this.image,
    this.parent = -1,
    this.bone = 0,
    this.bones = 1,
    this.hose,
    this.hand,
  });

  /// Set on the hand bone of an arm with a vector glove.
  final MascotHand? hand;

  /// Set on the first bone of an arm drawn as a tube (its bones carry no image).
  final MascotHose? hose;

  final String name;

  /// Index of the parent bone in [MascotData.parts] (-1 = hangs from the body).
  final int parent;

  /// Position in its limb chain (0 shoulder/hip, 1 elbow/knee, 2 wrist) and chain length.
  final int bone, bones;

  /// 'arm', 'leg' or 'other'.
  final String kind;

  /// 'left' or 'right' as seen in the image.
  final String side;

  /// Drawn over the body instead of behind it.
  final bool front;

  /// Top-left of [image] in mascot image pixels.
  final Offset origin;

  /// Joint the part rotates around, in mascot image pixels.
  final Offset pivot;
  /// Null for bones that are drawn as a tube.
  final ui.Image? image;
}

Color _hex(String? s, Color fallback) {
  if (s == null || s.length < 7) return fallback;
  return Color(int.parse(s.substring(1, 7), radix: 16) | 0xFF000000);
}

Future<ui.Image> _decode(String b64) async {
  final codec = await ui.instantiateImageCodec(Uint8List.fromList(base64Decode(b64)));
  final frame = await codec.getNextFrame();
  return frame.image;
}

/// A rigged mascot loaded from a `.mascot.json` file produced by the mascOT MCP tool.
class MascotData {
  MascotData._({
    required this.name,
    required this.image,
    required this.eyesClosed,
    required this.mouthOpen,
    required this.canvasSize,
    required this.padding,
    required this.anchor,
    required this.span,
    required this.eyes,
    required this.mouth,
    required this.lash,
    required this.mouthColor,
    required this.tongue,
    required this.parts,
  });

  final String name;
  final ui.Image image;
  final ui.Image? eyesClosed;
  final ui.Image? mouthOpen;

  /// Drawing area: the image plus room for sway / jump.
  final Size canvasSize;
  final Offset padding;

  /// Feet point the body pivots around (image pixels).
  final Offset anchor;
  final double span;
  final List<MascotEye> eyes;
  final MascotEllipse? mouth;
  final Color lash, mouthColor, tongue;

  /// Cut-out limbs; empty when the mascot was rigged without parts.
  final List<MascotPart> parts;

  double get width => image.width.toDouble();
  double get height => image.height.toDouble();

  /// Midpoint between the eyes in canvas coordinates (used to aim the gaze).
  Offset get gazeOrigin {
    if (eyes.isEmpty) return Offset(padding.dx + width / 2, padding.dy + height / 3);
    var sum = Offset.zero;
    for (final e in eyes) {
      sum += e.shape.center;
    }
    return sum / eyes.length.toDouble() + padding;
  }

  static Future<MascotData> load(String asset, {AssetBundle? bundle}) async {
    final text = await (bundle ?? rootBundle).loadString(asset, cache: false);
    return parse(text);
  }

  static Future<MascotData> parse(String jsonText) =>
      fromJson(jsonDecode(jsonText) as Map<String, dynamic>);

  static Future<MascotData> fromJson(Map<String, dynamic> j) async {
    if (j['format'] != 'mascot') {
      throw const FormatException('Not a .mascot.json file');
    }
    final img = j['image'] as Map<String, dynamic>;
    final canvas = j['canvas'] as Map<String, dynamic>;
    final anchor = j['anchor'] as Map<String, dynamic>;
    final style = (j['style'] as Map<String, dynamic>?) ?? const {};
    final eyesClosed = j['eyesClosed'] as Map<String, dynamic>?;
    final mouthOpen = j['mouthOpen'] as Map<String, dynamic>?;

    final images = await Future.wait([
      _decode(img['png'] as String),
      if (eyesClosed != null) _decode(eyesClosed['png'] as String),
      if (mouthOpen != null) _decode(mouthOpen['png'] as String),
    ]);
    var k = 1;
    final eyesImg = eyesClosed != null ? images[k++] : null;
    final mouthImg = mouthOpen != null ? images[k++] : null;

    final rawParts = (j['parts'] as List? ?? const []).cast<Map<String, dynamic>>();
    final partImages = await Future.wait([
      for (final p in rawParts) p['png'] == null ? Future<ui.Image?>.value(null) : _decode(p['png'] as String),
    ]);
    final parts = <MascotPart>[
      for (var i = 0; i < rawParts.length; i++)
        MascotPart(
          name: (rawParts[i]['name'] as String?) ?? 'part$i',
          kind: (rawParts[i]['kind'] as String?) ?? 'other',
          side: (rawParts[i]['side'] as String?) ?? 'left',
          front: rawParts[i]['layer'] == 'front',
          origin: Offset((rawParts[i]['x'] as num).toDouble(), (rawParts[i]['y'] as num).toDouble()),
          pivot: Offset(
            ((rawParts[i]['pivot'] as List)[0] as num).toDouble(),
            ((rawParts[i]['pivot'] as List)[1] as num).toDouble(),
          ),
          image: partImages[i],
          parent: (rawParts[i]['parent'] as num?)?.toInt() ?? -1,
          bone: (rawParts[i]['bone'] as num?)?.toInt() ?? 0,
          bones: (rawParts[i]['bones'] as num?)?.toInt() ?? 1,
          hand: rawParts[i]['hand'] == null ? null : () {
            final h = rawParts[i]['hand'] as Map;
            final u0 = (h['u0'] as List).cast<num>();
            return MascotHand(
              len: (h['len'] as num).toDouble(),
              width: (h['width'] as num).toDouble(),
              rest: Offset(u0[0].toDouble(), u0[1].toDouble()),
              dark: _hex(h['dark'] as String?, const Color(0xFF8A5000)),
              color: _hex(h['color'] as String?, const Color(0xFFE09010)),
              light: _hex(h['light'] as String?, const Color(0xFFFFC040)),
              spec: _hex(h['spec'] as String?, const Color(0xFFFFE6B0)),
            );
          }(),
          hose: rawParts[i]['hose'] == null
              ? null
              : MascotHose(
                  width: ((rawParts[i]['hose'] as Map)['width'] as num).toDouble(),
                  dark: _hex((rawParts[i]['hose'] as Map)['dark'] as String?, const Color(0xFF000000)),
                  color: _hex((rawParts[i]['hose'] as Map)['color'] as String?, const Color(0xFF222222)),
                  light: _hex((rawParts[i]['hose'] as Map)['light'] as String?, const Color(0xFF555555)),
                ),
        ),
    ];

    final eyes = <MascotEye>[];
    for (final raw in (j['eyes'] as List? ?? const [])) {
      final e = raw as Map<String, dynamic>;
      final sc = (e['shadeCenter'] as List).cast<num>();
      eyes.add(MascotEye(
        shape: MascotEllipse.fromJson(e),
        lid: _hex(e['lid'] as String?, const Color(0xFFE0B090)),
        sclera: e['sclera'] == null ? null : _hex(e['sclera'] as String, const Color(0xFFFFFFFF)),
        pupil: e['pupil'] == null ? null : MascotEllipse.fromJson(e['pupil'] as Map<String, dynamic>),
        shadeCenter: Offset(sc[0].toDouble(), sc[1].toDouble()),
        shadeRadius: (e['shadeRadius'] as num).toDouble(),
      ));
    }

    return MascotData._(
      name: (j['name'] as String?) ?? 'mascot',
      image: images[0],
      eyesClosed: eyesImg,
      mouthOpen: mouthImg,
      canvasSize: Size((canvas['width'] as num).toDouble(), (canvas['height'] as num).toDouble()),
      padding: Offset((canvas['padX'] as num).toDouble(), (canvas['padY'] as num).toDouble()),
      anchor: Offset((anchor['x'] as num).toDouble(), (anchor['y'] as num).toDouble()),
      span: (j['span'] as num).toDouble(),
      eyes: eyes,
      mouth: j['mouth'] == null ? null : MascotEllipse.fromJson(j['mouth'] as Map<String, dynamic>),
      lash: _hex(style['lash'] as String?, const Color(0xFF2A1A1A)),
      mouthColor: _hex(style['mouth'] as String?, const Color(0xFF3B0D14)),
      tongue: _hex(style['tongue'] as String?, const Color(0xFFDB6170)),
      parts: parts,
    );
  }
}
