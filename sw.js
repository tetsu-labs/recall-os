const CACHE='recall-shell-v10';
const ROOT=new URL('./',self.location.href).href;
const SHELL=['./','./index.html','./manifest.webmanifest','./icon.svg','./scheduler.js','./storage.js','./archive.js','./sync.js','./sql-wasm.js','./sql-wasm.wasm'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('recall-shell-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('fetch',event=>{const req=event.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(ROOT))return;if(req.mode==='navigate'){event.respondWith(caches.open(CACHE).then(cache=>cache.match(new URL('./index.html',ROOT).href)).then(hit=>hit||fetch(req)));return}if(SHELL.some(p=>new URL(p,ROOT).href===url.href))event.respondWith(caches.open(CACHE).then(cache=>cache.match(req)).then(hit=>hit||fetch(req)))});

