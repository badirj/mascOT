import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'controller.dart';
import 'model.dart';
import 'painter.dart';

/// Shows a live mascot from a `.mascot.json` asset (or preloaded [MascotData]).
///
/// ```dart
/// MascotView(asset: 'assets/mascot/brain.mascot.json', controller: c, followPointer: true)
/// ```
class MascotView extends StatefulWidget {
  const MascotView({
    super.key,
    this.asset,
    this.data,
    this.controller,
    this.followPointer = false,
    this.onTap,
    this.placeholder,
    this.bundle,
  }) : assert(asset != null || data != null, 'Give either asset or data');

  /// Path of a `.mascot.json` asset listed in pubspec.yaml.
  final String? asset;

  /// Already loaded mascot (see [MascotData.load]); takes precedence over [asset].
  final MascotData? data;

  /// Commands and tuning. One is created internally if omitted.
  final MascotController? controller;

  /// Eyes follow the finger / mouse while it is over the widget.
  final bool followPointer;
  final VoidCallback? onTap;

  /// Shown while the asset loads.
  final Widget? placeholder;
  final AssetBundle? bundle;

  @override
  State<MascotView> createState() => _MascotViewState();
}

class _MascotViewState extends State<MascotView> with SingleTickerProviderStateMixin {
  MascotData? _loaded;
  MascotController? _own;
  late final Ticker _ticker;
  Duration _last = Duration.zero;
  Object? _error;

  MascotController get _ctrl => widget.controller ?? (_own ??= MascotController());
  MascotData? get _data => widget.data ?? _loaded;

  @override
  void initState() {
    super.initState();
    _ticker = createTicker(_tick)..start();
    _load();
  }

  @override
  void didUpdateWidget(MascotView old) {
    super.didUpdateWidget(old);
    if (old.asset != widget.asset && widget.data == null) _load();
  }

  Future<void> _load() async {
    final asset = widget.asset;
    if (widget.data != null || asset == null) return;
    try {
      final d = await MascotData.load(asset, bundle: widget.bundle);
      if (mounted && asset == widget.asset) setState(() => _loaded = d);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  void _tick(Duration elapsed) {
    final dt = ((elapsed - _last).inMicroseconds / 1e6).clamp(0.0, 0.1);
    _last = elapsed;
    if (_data != null) _ctrl.update(dt);
  }

  void _pointTo(Offset local, Size size) {
    final d = _data;
    if (d == null) return;
    final (scale, offset) = MascotPainter.fit(d, size);
    final p = (local - offset) / scale;
    final delta = p - d.gazeOrigin;
    final reach = d.width * 0.35;
    final dist = delta.distance;
    if (dist < 1) {
      _ctrl.lookAt(Offset.zero);
      return;
    }
    final strength = (dist / reach).clamp(0.0, 1.0);
    _ctrl.lookAt(delta / dist * strength);
  }

  @override
  void dispose() {
    _ticker.dispose();
    _own?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    if (d == null) {
      if (_error != null) return ErrorWidget(_error!);
      return widget.placeholder ?? const SizedBox.shrink();
    }
    final paint = CustomPaint(painter: MascotPainter(d, _ctrl), child: const SizedBox.expand());
    Widget child = AspectRatio(
      aspectRatio: d.canvasSize.width / d.canvasSize.height,
      child: !widget.followPointer
          ? paint
          : LayoutBuilder(
              builder: (context, box) {
                final size = box.biggest;
                return MouseRegion(
                  onHover: (e) => _pointTo(e.localPosition, size),
                  onExit: (_) => _ctrl.clearLook(),
                  child: Listener(
                    behavior: HitTestBehavior.opaque,
                    onPointerDown: (e) => _pointTo(e.localPosition, size),
                    onPointerMove: (e) => _pointTo(e.localPosition, size),
                    // keep looking where the finger left for a moment, then wander again
                    onPointerUp: (_) => _ctrl.lookAt(
                      _ctrl.pose.look / (_ctrl.lookAmount == 0 ? 1 : _ctrl.lookAmount),
                      hold: const Duration(milliseconds: 600),
                    ),
                    onPointerCancel: (_) => _ctrl.clearLook(),
                    child: paint,
                  ),
                );
              },
            ),
    );
    if (widget.onTap != null) {
      child = GestureDetector(onTap: widget.onTap, behavior: HitTestBehavior.opaque, child: child);
    }
    return child;
  }
}
