// Keyboard exercises the production component. Picker, capability service and
// model choice are controlled fixtures so this checks renderer behavior only.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const root = mkdtempSync(path.join(tmpdir(), 'oyvyo-attachment-composer-'));
app.setPath('userData', root);
let win;
async function waitFor(expression) {
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    if (await win.webContents.executeJavaScript(expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(
    'Composer state did not appear: ' +
      expression +
      ' · ' +
      (await win.webContents.executeJavaScript(
        'JSON.stringify({body:document.body.innerText,events:window.keyTrace})'
      ))
  );
}
async function press(label) {
  const focus =
    "document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim()";
  for (let index = 0; index < 35; index++) {
    if ((await win.webContents.executeJavaScript(focus)) === label) break;
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(await win.webContents.executeJavaScript(focus), label);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
}
(async () => {
  let code = 0;
  try {
    await app.whenReady();
    buildSync({
      stdin: {
        contents: `
      import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
      import {ChatComposer} from './ChatComposer'; import {I18nProvider} from './i18n';
      let files=[], model='textual';
      window.electronBrowser={
        selectChatAttachments:async()=>{ files=['registro.txt','grafico.png'].map((name,i)=>({id:String(i),name,size:10,kind:i?'png':'text',mode:i?'visual':'text',state:'unverified'}));return {success:true,files,errors:[]}},
        reviewChatAttachments:async verify=>{if(verify)files=files.map(f=>({...f,state:model==='visual'||f.mode==='text'?'verified':'incompatible'}));return {files,model,destination:model}},
        removeChatAttachment:async id=>{ files=files.filter(f=>f.id!==id);return true }
      };
      function Fixture(){const[key,setKey]=useState(model);return <I18nProvider locale="pt-BR"><ChatComposer modelKey={key} busy={false}
        send={value=>{document.title=JSON.stringify(value)}} settings={()=>{model='visual';files=files.map(f=>({...f,state:'unverified'}));setKey(model)}}/></I18nProvider>}
      createRoot(document.getElementById('root')).render(<Fixture/>);
    `,
        resolveDir: path.resolve('src/ui'),
        sourcefile: 'fixture.tsx',
        loader: 'tsx'
      },
      bundle: true,
      platform: 'browser',
      outfile: path.join(root, 'ui.js')
    });
    writeFileSync(
      path.join(root, 'index.html'),
      '<!doctype html><meta charset="utf-8"><div id="root"></div><script src="ui.js"></script>'
    );
    win = new BrowserWindow({
      show: true,
      width: 540,
      height: 360,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    await win.loadFile(path.join(root, 'index.html'));
    await win.webContents.executeJavaScript(
      "window.keyTrace=[];for(const k of ['keydown','keyup','click'])document.addEventListener(k,e=>window.keyTrace.push([e.type,e.key,e.target.tagName]))"
    );
    win.focus();
    win.webContents.focus();
    await waitFor('document.querySelector(\'[aria-label="Anexar arquivos"]\')?.disabled === false');
    await press('Anexar arquivos');
    await waitFor("document.body.innerText.includes('grafico.png')");
    await press('Verificar modelo');
    await waitFor("document.body.innerText.includes('Incompatível com este modelo')");
    await press('Escolher modelo');
    await waitFor("document.body.innerText.includes('Aguardando verificação')");
    await press('Verificar modelo');
    await waitFor(
      "document.querySelectorAll('[role=status]').length === 2 && [...document.querySelectorAll('[role=status]')].every(e=>e.textContent.startsWith('Verificado'))"
    );
    await press('Remover registro.txt');
    await waitFor("!document.body.innerText.includes('registro.txt')");
    await win.webContents.executeJavaScript("document.querySelector('textarea').focus()");
    await win.webContents.insertText('Qual é a maior barra?');
    await press('Enviar');
    await waitFor("document.title.includes('attachmentIds')");
    assert.deepEqual(JSON.parse(await win.webContents.executeJavaScript('document.title')), {
      text: 'Qual é a maior barra?',
      attachmentIds: ['1']
    });
    console.log(
      'Passed: keyboard attachment choice, mixed compatibility, explicit model switch, removal and send.'
    );
  } catch (error) {
    code = 1;
    console.error(error);
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.exit(code);
  }
})();
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
