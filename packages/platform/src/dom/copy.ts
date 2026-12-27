// The clipboard, for browsers and the desktop. The async API exists only on https://, localhost and file:// (the
// desktop, allowed in main.qml): a page served on the owner's network copies a selection instead. TVs' web builds leave this out.
export async function copy(text: string): Promise<void> {
  if (window.isSecureContext) return navigator.clipboard.writeText(text);
  const box = document.createElement('textarea');
  box.value = text;
  box.style.position = 'fixed';
  box.style.opacity = '0';
  document.body.appendChild(box);
  box.select();
  const done = document.execCommand('copy');
  box.remove();
  if (!done) throw new Error('The clipboard refused the text.');
}
