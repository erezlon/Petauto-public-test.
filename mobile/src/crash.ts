// Last-resort crash report, drawn with plain DOM so it shows even when React
// itself has stopped rendering. Lets testers screenshot the actual error.
const describe = (err: unknown) =>
  err instanceof Error
    ? `${err.name}: ${err.message}\n${(err.stack ?? '').split('\n').slice(1, 6).join('\n')}`
    : String(err);

export function showCrash(where: string, err: unknown, extra = '') {
  let box = document.getElementById('crash-report');
  if (!box) {
    box = document.createElement('div');
    box.id = 'crash-report';
    box.setAttribute('dir', 'ltr');
    box.style.cssText =
      'position:fixed;inset:auto 8px calc(8px + env(safe-area-inset-bottom)) 8px;z-index:9999;max-height:60vh;overflow:auto;' +
      'background:#fff4f2;color:#7a271a;border:2px solid #d92d20;border-radius:12px;padding:10px 12px;' +
      'font:12px/1.4 monospace;white-space:pre-wrap;box-shadow:0 8px 24px rgba(0,0,0,.25)';
    const buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;gap:8px;margin-top:8px';
    for (const [label, action] of [
      ['Restart', () => location.reload()],
      ['Close', () => box!.remove()],
    ] as const) {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText =
        'flex:1;padding:8px;border-radius:8px;border:1px solid #d92d20;background:#fff;font:600 14px sans-serif';
      b.onclick = action;
      buttons.append(b);
    }
    const text = document.createElement('div');
    text.className = 'crash-text';
    box.append(text, buttons);
    document.body.append(box);
  }
  const text = box.querySelector('.crash-text')!;
  text.textContent =
    `PetAuto ${__APP_VERSION__} · ${where}\n${describe(err)}${extra ? `\n${extra}` : ''}\n\n${text.textContent ?? ''}`.slice(
      0,
      4000,
    );
}

export function installCrashReporting() {
  window.addEventListener('error', (e) => showCrash('error', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => showCrash('promise', e.reason));
}
