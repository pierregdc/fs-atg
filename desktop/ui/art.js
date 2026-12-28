export function extractHTML(text) {
  const fenced = text.match(/```(?:html|htm)?[ \t]*\r?\n([\s\S]*?)```/i)?.[1];
  if (fenced && /<\w+/i.test(fenced)) return fenced.trim();
  return text.match(/(?:<!doctype\s+html[^>]*>\s*)?<html\b[\s\S]*?<\/html>/i)?.[0] || '';
}
export function setupArt({ $, show, button, modal, request, notice }) {
  let markup,
    cycle = 0,
    stream,
    recorder;
  const report = (error) => notice(error.message);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function stop() {
    ++cycle;
    if (recorder?.state === 'recording') recorder.stop();
    stream?.getTracks().forEach((t) => t.stop());
    if (url) URL.revokeObjectURL(url);
    if (markup) request('stopHTML').catch(() => {});
    url = null;
  }
  modal.addEventListener('close', () => {
    stop();
    markup = '';
    modal.classList.remove('screen');
  });
  async function save(format, bytes) {
    if (await request('saveArt', { format, bytes })) $('artStatus').textContent = 'Fichier enregistré.';
  }
  async function play(record = false) {
    stop();
    const run = cycle;
    const canvas = $('scene'),
      ctx = canvas.getContext('2d', { alpha: false });
    const label = $('artStatus');
    label.textContent = 'Préparation de l’aperçu…';
    $('recordClip').disabled = record;
    $('savePng').disabled = true;
    const id = await request('renderHTML', markup);
    const start = performance.now();
    let first = 0,
      frames = 0;
    const chunks = [];
    while (run === cycle && modal.open) {
      const bytes = await request('frame', { id, png: !record });
      if (run !== cycle) return;
      if (!bytes) {
        if (performance.now() - start > 5000) throw new Error('Le rendu de la scène a échoué.');
        await wait(50);
        continue;
      }
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: record ? 'image/jpeg' : 'image/png' }),
      );
      if (run !== cycle) {
        bitmap.close();
        return;
      }
      ctx.drawImage(bitmap, 0, 0, 1280, 720);
      bitmap.close();
      if (!first) {
        first = performance.now();
        $('savePng').disabled = false;
        if (record) {
          stream = canvas.captureStream(30);
          recorder = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 6000000 });
          recorder.ondataavailable = (event) => chunks.push(event.data);
          recorder.start();
        } else label.textContent = 'Aperçu local · 1 280 × 720';
      }
      frames++;
      const elapsed = performance.now() - first;
      if (record) {
        label.textContent = 'Capture · ' + (elapsed / 1000).toFixed(1) + ' / 6 s';
        if (elapsed >= 6000) {
          await new Promise((resolve) => {
            recorder.onstop = resolve;
            recorder.stop();
          });
          stream.getTracks().forEach((t) => t.stop());
          if (run !== cycle) return;
          label.textContent = 'Clip prêt · ' + frames + ' images';
          $('recordClip').disabled = false;
          const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
          $('saveClip').hidden = false;
          $('saveClip').onclick = () => save('webm', bytes).catch(report);
          break;
        }
      } else if (elapsed >= 12000) {
        label.textContent = 'Aperçu en pause';
        break;
      }
      await wait(record ? 4 : 24);
    }
    if (run === cycle) await request('stopHTML');
  }
  function open(html, clip) {
    if (!html) return;
    markup = html;
    modal.classList.add('screen');
    show(
      clip ? 'Clip HTML' : 'Création HTML',
      '<canvas id="scene" width="1280" height="720"></canvas><div id="artStatus"></div><div class="artTools"><button id="restart">Rejouer</button><button id="saveHtml">HTML</button><button id="savePng">PNG</button><button id="recordClip">Capturer 6 s</button><button id="saveClip" class="primary" hidden>Enregistrer le WebM</button></div>',
    );
    const start = (record) =>
      play(record).catch((e) => {
        stop();
        report(e);
        if ($('recordClip')) $('recordClip').disabled = false;
      });
    $('restart').onclick = () => start(false);
    $('saveHtml').onclick = () => save('html', markup).catch(report);
    $('savePng').onclick = () =>
      $('scene').toBlob(
        (blob) =>
          blob
            .arrayBuffer()
            .then((buf) => save('png', new Uint8Array(buf)))
            .catch(report),
        'image/png',
      );
    $('recordClip').onclick = () => start(true);
    start(false);
  }
  return open;
}
