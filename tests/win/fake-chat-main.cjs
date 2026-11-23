// A tiny Electron app for the Windows tests: it shows the fake conversation in
// a window at a known place and prints where the first message is on the
// screen. The test that opened it closes it.
const { app, BrowserWindow, screen } = require('electron');
const { join } = require('node:path');

// Whatever goes wrong is said on the output, so the test fails with a reason
// instead of waiting (and no error box is left open on the screen).
const fail = (error) => {
  console.log(JSON.stringify({ error: String((error && error.stack) || error) }));
  app.exit(1);
};
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);

// The net under the test: nobody should find this window still open.
// (Standard input cannot be used for that: a windowed program on Windows has none.)
setTimeout(() => app.exit(0), 240_000);

// Teams shows its conversations in Edge's engine, which always describes its
// contents through UI Automation. Asked for here too, so both behave alike.
app.commandLine.appendSwitch('enable-features', 'UiaProvider');

app
  .whenReady()
  .then(async () => {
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
    const display = screen.getDisplayMatching(content);
    const scale = display.scaleFactor;
    // In the units windows use, and in the screen's own pixels (what the reader speaks).
    const dip = { x: Math.round(content.x + inPage.x), y: Math.round(content.y + inPage.y) };
    const point = { x: Math.round(dip.x * scale), y: Math.round(dip.y * scale) };
    console.log(JSON.stringify({ ready: true, point, dip, scale, display: display.bounds, pid: process.pid }));
  })
  .catch(fail);
