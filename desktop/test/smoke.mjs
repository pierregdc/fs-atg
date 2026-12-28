import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
export async function check(win) {
  const evalUi = (code) => win.webContents.executeJavaScript(code);
  const click = async (selector) => {
    await evalUi('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await delay(100);
  };
  await delay(700);
  assert.equal(await evalUi("document.querySelectorAll('#scale button').length"), 6);
  assert.equal(await evalUi('typeof require'), 'undefined');
  writeFileSync(join(process.cwd(), 'preview.png'), (await win.webContents.capturePage()).toPNG());
  await click('[data-mode=image]');
  await click('#model');
  assert.ok(await evalUi("document.querySelectorAll('#choices button').length>1"));
  await click('#choices button:last-child');
  await click('[data-mode=project]');
  await click('[data-action=level][data-value="5"]');
  assert.equal(await evalUi("document.querySelector('#scale .chosen').textContent"), 'Expert');
  await click('[data-action=settings]');
  await click('[data-action=glass][data-value=intense]');
  assert.equal(await evalUi("document.body.classList.contains('intense')"), true);
  await click('[data-action=close]');
  await click('[data-mode=chat]');
  await click('[data-action=account]');
  assert.equal(await evalUi("document.querySelector('#key').type"), 'password');
  const size = await evalUi(`(async()=>{
    const api=window.studio;
    const run=await api.request('renderHTML','<!doctype html><body style="background:#123456">FS One</body>');
    if(run.error)throw new Error(run.error);
    try{
      for(let n=0;n<40;n++){
        await new Promise(resolve=>setTimeout(resolve,100));
        const frame=await api.request('frame',{id:run.data,png:true});
        if(frame.data?.length)return frame.data.length;
      }
    }finally{await api.request('stopHTML');}
    return 0;
  })()`);
  assert.ok(size > 100);
  console.log('FS_ONE_SMOKE_OK');
}
