const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('force-device-scale-factor', '2');
app.disableHardwareAcceleration();

const OUT = __dirname;
const FILE = path.join(OUT, 'gitkraken-sidebar.html');
const PNG = path.join(OUT, 'gitkraken-sidebar.png');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    useContentSize: true,
    frame: false,
    show: false,
    paintWhenInitiallyHidden: true,
    backgroundColor: '#10150f',
    webPreferences: { backgroundThrottling: false },
  });

  await win.loadURL('file://' + FILE);
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage();
  const size = img.getSize();
  fs.writeFileSync(PNG, img.toPNG());
  console.log('gitkraken-sidebar.png', size.width + 'x' + size.height);
  app.quit();
});

setTimeout(() => {
  console.log('TIMEOUT');
  app.quit();
}, 60000);
