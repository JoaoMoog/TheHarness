// A tiny Electron app for the Windows reader test: it shows the fake
// conversation in a window at a known place and prints where the first
// message is on the screen. It closes when its input closes.
const { app, BrowserWindow, screen } = require('electron');
const { join } = require('node:path');

app.whenReady().then(async () => {
  const window = new BrowserWindow({ x: 40, y: 40, width: 900, height: 560, show: false, alwaysOnTop: true });
  await window.loadFile(join(__dirname, '..', 'fixtures', 'fake-chat.html'));
  window.show();
  window.focus();
  // Let the window reach the screen before measuring.
  await new Promise((resolve) => setTimeout(resolve, 800));

  const inPage = await window.webContents.executeJavaScript(
    `(() => { const r = document.getElementById('target').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; })()`,
  );
  const content = window.getContentBounds();
  const scale = screen.getDisplayMatching(content).scaleFactor;
  const point = { x: Math.round((content.x + inPage.x) * scale), y: Math.round((content.y + inPage.y) * scale) };
  console.log(JSON.stringify({ ready: true, point, pid: process.pid, scale }));
});

process.stdin.on('end', () => app.quit());
process.stdin.resume();
