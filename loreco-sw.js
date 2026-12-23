const root=new URL(self.registration.scope).pathname
const nameCache='loreco-6d7846d7cb49:'+root,assets='media-6d7846d7cb49:'+root
const shell=[root,root+'beta-6d7846d7cb49.js']
const warm=['app.webmanifest','interests-lite.jpg','a/loreco180.png','a/Onest-v2.woff2','a/OnestSemi-v2.woff2'].map(s=>root+s)
const pending=new Map()
async function retry(req){
 for(let i=0;i<2;i++){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),i?14000:5500)
  try{
   const res=await fetch(req,{signal:abort.signal})
   if(res.status<500||i)return res
  }catch(err){if(i)throw err}
  finally{clearTimeout(timer)}
 }
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(nameCache)
 await Promise.all(shell.map(async path=>{
  const r=await retry(new Request(new URL(path,location.origin),{cache:path===root?'reload':'default'}))
  if(!r.ok||r.redirected)throw Error('Invalid shell')
  await c.put(path,r)
 }))
 await self.skipWaiting()
})()))
async function load(path){
 const c=await caches.open(assets)
 const cached=await c.match(path)
 if(cached)return cached
 if(!pending.has(path)){
  const job=retry(new Request(new URL(path,location.origin),{cache:/\/(?:mark11|loreco(?:180|192|512)|logo)\.png$/.test(path)?"reload":"default"})).then(async r=>{
   if(r.status===200&&r.type==='basic'&&!r.redirected){
    try{await c.put(path,r.clone())}catch{}
   }
   return r
  }).finally(()=>pending.delete(path))
  pending.set(path,job)
 }
 return (await pending.get(path)).clone()
}
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 await self.clients.claim()
 await Promise.allSettled(warm.map(load))
})()))
async function video(req,path,e){
 const c=await caches.open(assets)
 const saved=await c.match(path)
 if(!saved){
  const r=await retry(req)
  // Preserve streaming. Save only an entire movie, never a partial fragment.
  const range=/^bytes 0-(\d+)\/(\d+)$/.exec(r.headers.get('content-range')||'')
  if(r.status===200||(r.status===206&&range&&Number(range[1])+1===Number(range[2]))){
   const h=new Headers(r.headers)
   h.delete('content-range')
   e.waitUntil(c.put(path,new Response(r.clone().body,{headers:h})).catch(()=>{}))
  }
  return r
 }
 const header=req.headers.get('range')
 if(!header)return saved
 const m=/^bytes=(\d*)-(\d*)$/.exec(header)
 if(!m||(!m[1]&&!m[2]))return fetch(req)
 const blob=await saved.blob(),size=blob.size
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
 const end=m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1
 if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
 return new Response(blob.slice(start,end+1),{status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':String(end-start+1),'Content-Range':'bytes '+start+'-'+end+'/'+size}})
}
self.addEventListener('fetch',e=>{
 const req=e.request,u=new URL(req.url),path=u.pathname
 if(u.origin!==location.origin||req.method!=='GET')return
 if(shell.includes(path)||path===root+'index.html'){
  e.respondWith(caches.open(nameCache).then(c=>c.match(path===root+'index.html'?root:path)).then(r=>r||retry(req)))
 }else if((path.startsWith(root+'a/')||warm.includes(path))){
  if(path.endsWith('.mp4'))e.respondWith(video(req,path,e))
  else if(!req.headers.has('range'))e.respondWith(load(path).catch(()=>new Response(null,{status:503})))
 }
})

self.addEventListener('message',event=>{
 const {type,urls}=event.data||{}
 if(type!=='firstImages'||!Array.isArray(urls))return
 const paths=new Set()
 for(const value of urls){
  if(typeof value!=='string')continue
  try{
   const url=new URL(value)
   if(url.origin===location.origin&&url.pathname.startsWith(root+'a/')&&!url.search&&!url.hash&&/\.(png|jpe?g|webp|svg|avif)$/i.test(url.pathname))paths.add(url.pathname)
  }catch{}
 }
 event.waitUntil(Promise.allSettled([...paths].map(load)))
})
