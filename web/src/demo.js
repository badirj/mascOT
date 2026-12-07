// Draws a sample mascot so the tool can be tried without uploading anything.
export function drawDemoMascot() {
  const S = 512, c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const body = '#ff9a3c', belly = '#ffd29a', line = '#3a2212';
  g.lineWidth = 8; g.strokeStyle = line; g.lineJoin = 'round';

  // feet
  g.fillStyle = '#e07a22';
  for (const x of [190, 322]) { g.beginPath(); g.ellipse(x, 470, 46, 24, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  // ears
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(256 + s * 80, 120); g.lineTo(256 + s * 150, 40); g.lineTo(256 + s * 160, 150); g.closePath();
    g.fillStyle = body; g.fill(); g.stroke();
  }
  // body blob
  g.beginPath();
  g.moveTo(256, 90);
  g.bezierCurveTo(400, 90, 440, 220, 430, 330);
  g.bezierCurveTo(420, 440, 340, 470, 256, 470);
  g.bezierCurveTo(172, 470, 92, 440, 82, 330);
  g.bezierCurveTo(72, 220, 112, 90, 256, 90);
  g.fillStyle = body; g.fill(); g.stroke();
  // belly
  g.beginPath(); g.ellipse(256, 370, 105, 80, 0, 0, Math.PI * 2); g.fillStyle = belly; g.fill();
  // cheeks
  g.fillStyle = 'rgba(255,90,90,.35)';
  for (const x of [150, 362]) { g.beginPath(); g.ellipse(x, 280, 26, 16, 0, 0, Math.PI * 2); g.fill(); }
  // eyes
  for (const x of [196, 316]) {
    g.beginPath(); g.ellipse(x, 220, 38, 46, 0, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 6; g.stroke();
    g.beginPath(); g.ellipse(x + 4, 226, 20, 25, 0, 0, Math.PI * 2); g.fillStyle = '#1d1410'; g.fill();
    g.beginPath(); g.ellipse(x + 11, 215, 7, 8, 0, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  }
  // mouth (smile)
  g.lineWidth = 7; g.lineCap = 'round';
  g.beginPath(); g.arc(256, 278, 30, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();

  return {
    dataURL: c.toDataURL('image/png'),
    regions: {
      eyes: [
        { cx: 196 / S, cy: 220 / S, rx: 42 / S, ry: 50 / S, lid: body },
        { cx: 316 / S, cy: 220 / S, rx: 42 / S, ry: 50 / S, lid: body },
      ],
      mouth: { cx: 256 / S, cy: 300 / S, rx: 34 / S, ry: 26 / S },
    },
  };
}
