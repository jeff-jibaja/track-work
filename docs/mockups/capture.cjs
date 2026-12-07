const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '2');
app.disableHardwareAcceleration();

const OUT = __dirname;
const FILE = path.join(OUT, 'mockup.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    useContentSize: true,
    frame: false,
    show: false,
    paintWhenInitiallyHidden: true,
    backgroundColor: '#10150f',
    webPreferences: { backgroundThrottling: false },
  });

  for (const v of ['a', 'b', 'c']) {
    await win.loadURL('file://' + FILE + '?v=' + v);
    await sleep(500);
    const img = await win.webContents.capturePage();
    const size = img.getSize();
    fs.writeFileSync(path.join(OUT, `opcion-${v}.png`), img.toPNG());
    console.log(`opcion-${v}.png`, size.width + 'x' + size.height);
  }

  app.quit();
});

setTimeout(() => {
  console.log('TIMEOUT');
  app.quit();
}, 60000);
