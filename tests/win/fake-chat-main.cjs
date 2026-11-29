// Um app Electron minúsculo para os testes do Windows: ele mostra a conversa de
// mentira numa janela num lugar conhecido e escreve onde a primeira mensagem
// está na tela. O teste que o abriu é quem o fecha.
const { app, BrowserWindow, screen } = require('electron');
const { join } = require('node:path');

// O que der errado é dito na saída, para o teste falhar com um motivo em vez
// de ficar esperando (e nenhuma caixa de erro fica aberta na tela).
const fail = (error) => {
  console.log(JSON.stringify({ error: String((error && error.stack) || error) }));
  app.exit(1);
};
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);

// A rede de proteção do teste: ninguém deveria encontrar esta janela ainda aberta.
// (A entrada padrão não serve para isso: um programa com janela no Windows não tem uma.)
setTimeout(() => app.exit(0), 240_000);

// O Teams mostra as conversas no motor do Edge, que sempre descreve o conteúdo
// pela UI Automation. Aqui isso também é pedido, para os dois se comportarem igual.
app.commandLine.appendSwitch('enable-features', 'UiaProvider');

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({ x: 40, y: 40, width: 900, height: 560, show: false, alwaysOnTop: true });
    await window.loadFile(join(__dirname, '..', 'fixtures', 'fake-chat.html'));
    window.show();
    window.focus();
    // Deixa a janela chegar à tela antes de medir.
    await new Promise((resolve) => setTimeout(resolve, 800));

    const inPage = await window.webContents.executeJavaScript(
      `(() => { const r = document.getElementById('target').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; })()`,
    );
    const content = window.getContentBounds();
    const display = screen.getDisplayMatching(content);
    const scale = display.scaleFactor;
    // Na unidade que as janelas usam e nos pixels da própria tela (a medida que o leitor usa).
    const dip = { x: Math.round(content.x + inPage.x), y: Math.round(content.y + inPage.y) };
    const point = { x: Math.round(dip.x * scale), y: Math.round(dip.y * scale) };
    console.log(JSON.stringify({ ready: true, point, dip, scale, display: display.bounds, pid: process.pid }));
  })
  .catch(fail);
