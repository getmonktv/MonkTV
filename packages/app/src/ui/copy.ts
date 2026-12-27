// The clipboard, with a word for what happened: "Copied", or that the system refused.
import { currentLang } from '../i18n';
import { platform } from '../platform';
import { shellStrings } from '../shell/strings';
import { toast } from './Toast';

export function copyText(text: string): void {
  const t = shellStrings[currentLang()];
  platform.copy?.(text).then(
    () => toast(t.copied, 'success'),
    () => toast(t.copyFailed, 'error'),
  );
}
