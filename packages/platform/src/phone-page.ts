// The phone side of a TV form (`Platform.phoneInput`): the page a phone opens from the QR code, the answer it sends,
// and the QR code. Only the Android TV build carries it (native/phone-input.ts), and the dev server's stand-in
// (web.ts, `?phone=1`) for the browser tests: no other build imports it.
import { encode } from 'uqr';
import type { PhoneForm } from './types';

/** The page, with the form's labels in it (never a value: links and sign-ins stay on the TV): plain HTML and old-browser JavaScript, nothing loaded from elsewhere. It posts
 *  `{"values":{id:value}}` as JSON to its own address, which holds the one-time token. */
export function phonePage(form: PhoneForm): string {
  const config = {
    title: form.title,
    texts: form.texts,
    fields: form.fields.map((f) => ({ id: f.id, label: f.label, secret: !!f.secret, url: !!f.url })),
  };
  // Send is off until a field is filled. Inside a <script>: "<" never closes it early.
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>MonkTV</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#0A1326;color:#EEF2F8;font:16px/1.4 -apple-system,system-ui,Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:24px 16px 40px}
h1{font-size:22px;margin:0 0 6px}
p{margin:0 0 20px;color:#97A6C0}
label{display:block;font-size:14px;color:#97A6C0;margin:16px 0 6px}
input{box-sizing:border-box;width:100%;padding:12px 14px;border:2px solid #15223D;border-radius:12px;background:#15223D;color:#EEF2F8;font-size:16px}
input:focus{outline:none;border-color:#F7802A}
button{box-sizing:border-box;width:100%;margin-top:24px;padding:14px;border:0;border-radius:12px;background:#F7802A;color:#0A1326;font-size:17px;font-weight:600}
button:disabled{opacity:.5}
#msg{margin-top:16px;min-height:22px}
.ok{color:#6CBDE9}.err{color:#F25F5C}
</style></head><body><main>
<h1 id="title"></h1><p id="hint"></p><form id="form" autocomplete="off"></form><div id="msg" role="status"></div>
</main><script>
var C=${json};
var form=document.getElementById('form'),msg=document.getElementById('msg');
document.getElementById('title').textContent=C.title;
document.getElementById('hint').textContent=C.texts.hint;
var inputs=C.fields.map(function(f,i){
  var l=document.createElement('label'),el=document.createElement('input');
  el.id='f'+i;l.htmlFor=el.id;l.textContent=f.label;
  el.type=f.secret?'password':f.url?'url':'text';el.name=f.id;
  el.setAttribute('autocapitalize','none');el.setAttribute('autocorrect','off');el.spellcheck=false;
  form.appendChild(l);form.appendChild(el);return el;
});
var send=document.createElement('button'),sent=false;send.type='submit';send.textContent=C.texts.send;form.appendChild(send);
function sync(){send.disabled=sent||!inputs.some(function(el){return el.value!=='';});}
form.oninput=sync;sync();
function say(t,ok){msg.textContent=t;msg.className=ok?'ok':'err';}
form.onsubmit=function(e){
  e.preventDefault();if(send.disabled)return;var values={};
  inputs.forEach(function(el){values[el.name]=el.value;});
  sent=true;sync();
  var x=new XMLHttpRequest();x.open('POST',location.pathname);x.setRequestHeader('Content-Type','application/json');
  x.onload=function(){if(x.status===200){say(C.texts.sent,true);}else{sent=false;sync();say(C.texts.failed,false);}};
  x.onerror=function(){sent=false;sync();say(C.texts.failed,false);};
  x.send(JSON.stringify({values:values}));
};
</script></body></html>`;
}

/** The phone's answer: the form's fields the phone filled, by id (an empty one keeps the TV's value); undefined when
 *  it is not an answer. */
export function phoneValues(form: PhoneForm, body: string): Record<string, string> | undefined {
  let v: unknown;
  try {
    v = (JSON.parse(body) as { values?: unknown }).values;
  } catch (_e) {
    return undefined;
  }
  if (!v || typeof v !== 'object') return undefined;
  const got = v as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const f of form.fields) {
    const x = got[f.id];
    if (typeof x === 'string' && x !== '') out[f.id] = x;
  }
  return out;
}

/** The address as a QR code without its quiet zone: one SVG path of unit squares, a row's run of dark modules as one
 *  rectangle. */
export function qrPath(url: string): { size: number; path: string } {
  const { data, size } = encode(url, { ecc: 'M', border: 0 });
  let path = '';
  for (let y = 0; y < size; y++) {
    const row = data[y]!;
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      let end = x;
      while (end + 1 < size && row[end + 1]) end++;
      path += `M${x} ${y}h${end - x + 1}v1h-${end - x + 1}z`;
      x = end;
    }
  }
  return { size, path };
}
