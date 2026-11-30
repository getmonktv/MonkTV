// Native builds have no file download; Settings offers it on the web only.
export function downloadText(_fileName: string, _text: string): boolean { return false; }
