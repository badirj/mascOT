import 'package:flutter/material.dart';
import 'package:mascot_flutter/mascot_flutter.dart';

void main() => runApp(const MascotDemoApp());

class MascotDemoApp extends StatelessWidget {
  const MascotDemoApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'mascOT demo',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorSchemeSeed: const Color(0xFFF6A928), useMaterial3: true),
      home: const DemoPage(),
    );
  }
}

class DemoPage extends StatefulWidget {
  const DemoPage({super.key});

  @override
  State<DemoPage> createState() => _DemoPageState();
}

class _DemoPageState extends State<DemoPage> {
  final mascot = MascotController();
  double _level = 0;

  @override
  void dispose() {
    mascot.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Canlı maskot')),
      body: SafeArea(
        child: Column(
          children: [
            const Padding(
              padding: EdgeInsets.all(12),
              child: Text('Parmağını maskotun üstünde gezdir: gözleriyle takip eder. Dokun: zıplar.'),
            ),
            Expanded(
              child: Center(
                child: MascotView(
                  asset: 'assets/brain.mascot.json',
                  controller: mascot,
                  followPointer: true,
                  onTap: mascot.happy,
                  placeholder: const CircularProgressIndicator(),
                ),
              ),
            ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                FilledButton.tonal(onPressed: mascot.blink, child: const Text('Göz kırp')),
                FilledButton.tonal(onPressed: mascot.happy, child: const Text('Sevin')),
                FilledButton.tonal(
                  onPressed: () => setState(() => mascot.speaking = !mascot.speaking),
                  child: Text(mascot.speaking ? 'Sus' : 'Konuş'),
                ),
                FilledButton.tonal(
                  onPressed: () => setState(() => mascot.sleepy = !mascot.sleepy),
                  child: Text(mascot.sleepy ? 'Uyan' : 'Uyu'),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                FilledButton(onPressed: () => mascot.wave(), child: const Text('El salla')),
                FilledButton(onPressed: () => mascot.cheer(), child: const Text('Tezahürat')),
                for (final (label, action) in const [
                  ('Yürü', MascotAction.walk),
                  ('Koş', MascotAction.run),
                  ('Dans', MascotAction.dance),
                ])
                  FilledButton(
                    onPressed: () => setState(() =>
                        mascot.action == action ? mascot.stop() : mascot.play(action)),
                    child: Text(mascot.action == action ? 'Dur' : label),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                for (final (label, pose) in const [
                  ('Eller: otomatik', null),
                  ('Yumruk', MascotHandPose.fist),
                  ('Avuç', MascotHandPose.open),
                  ('İşaret', MascotHandPose.point),
                  ('Zafer', MascotHandPose.peace),
                ])
                  ChoiceChip(
                    label: Text(label),
                    selected: mascot.handPose == pose,
                    onSelected: (_) => setState(() => mascot.handPose = pose),
                  ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
              child: Row(
                children: [
                  const Text('Ses seviyesi'),
                  Expanded(
                    child: Slider(
                      value: _level,
                      onChanged: (v) {
                        setState(() => _level = v);
                        // In a real app feed your mic / TTS amplitude here.
                        mascot.talkLevel = v == 0 ? null : v;
                      },
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
