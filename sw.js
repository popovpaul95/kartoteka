// Сохраняем только иллюстрации добавленных в коллекцию изданий.
const CACHE='kartoteka-owned-media-v1';
function allowed(url){
 try{
  const u=new URL(url);
  if(u.origin===self.location.origin&&u.pathname===new URL('./api/wiki-image',self.registration.scope).pathname){
   const source=new URL(u.searchParams.get('url'));
   return source.protocol==='https:'&&['upload.wikimedia.org','thumb.wikimedia.org'].includes(source.hostname)
  }
  return u.protocol==='https:'&&(u.hostname==='www.metacritic.com'&&/^\/a\/img\/catalog\/provider\/[\w/-]+\.(jpg|png|webp)$/i.test(u.pathname)||u.hostname==='images.launchbox-app.com'&&/^\/[a-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname)||['upload.wikimedia.org','thumb.wikimedia.org'].includes(u.hostname))
 }catch{return false}
}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
 if(e.data?.type!=='cache-owned'||!Array.isArray(e.data.urls))return;
 e.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  for(const url of e.data.urls.slice(0,6)){
   if(!allowed(url))continue;
   try{
    if(await cache.match(url))continue;
    // GET с CORS, когда источник поддерживает его, позволяет проверить HTTP-статус.
    let response;try{response=await fetch(url,{credentials:'omit',mode:'cors'})}
    catch{response=await fetch(url,{credentials:'omit',mode:'no-cors'})}
    if(response.ok||response.type==='opaque')await cache.put(url,response)
   }catch{/* При следующем открытии карточки можно повторить загрузку. */}
  }
 })())
});
self.addEventListener('fetch',e=>{
 if(e.request.method==='GET'&&e.request.destination==='image'&&allowed(e.request.url)){
  e.respondWith((async()=>await (await caches.open(CACHE)).match(e.request.url)||fetch(e.request))())
 }
});
