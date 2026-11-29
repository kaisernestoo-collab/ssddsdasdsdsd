const CACHE='qais-shell-v1';
const SHELL=['/','/index.html','/manifest.webmanifest'];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();await Promise.all(keys.map(k=>k!==CACHE?caches.delete(k):Promise.resolve()));await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const req=event.request;const url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/'))return;
 event.respondWith((async()=>{
  const cached=await caches.match(req);if(cached)return cached;
  try{const response=await fetch(req);if(response.ok){const cache=await caches.open(CACHE);cache.put(req,response.clone());}return response;}
  catch(err){if(req.mode==='navigate')return (await caches.match('/index.html'))||new Response('Offline. Buka kembali saat tersambung untuk memuat aplikasi.',{status:503,headers:{'Content-Type':'text/plain'}});throw err;}
 })());
});
