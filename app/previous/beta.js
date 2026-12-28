// Embedded guest player. No storage shared with other Pages applications.
const guestFrameStore = () => {
 const data = new Map();
 return {
  getItem(key) { return data.get(String(key)) ?? null },
  setItem(key,value) { data.set(String(key),String(value)) },
  removeItem(key) { data.delete(String(key)) }
 };
};
const guestFrameLocal=guestFrameStore(),guestFrameSession=guestFrameStore();
window.addEventListener("storage",event=>event.stopImmediatePropagation(),true);
// Private buyer beta. A separate capability for each workspace, no identity-provider credentials.
const vault=(()=>{
 const slot='loreco.beta.vault1',terms='buyer-beta-1',backend='https://loreco.ru/api/buyer-beta-v1/'
 const encoder=new TextEncoder(),decoder=new TextDecoder(),activeId='loreco.profile.v2'
 const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s)}
 const url64=bytes=>b64(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 const session=()=>guestFrameSession
 let account=null,timer,flight=null,checking=false,notice='',stale=false,revoked=false,serial=0,ending=false
 try{account=JSON.parse(session().getItem(slot))}catch{}
 const active=!!account
 if(active){
  window.addEventListener('storage',e=>e.stopImmediatePropagation(),true)
  window.addEventListener('pageshow',e=>{if(e.persisted&&JSON.parse(session().getItem(slot)||'null')?.code!==account.code)location.reload()})
 }
 const persist=()=>session().setItem(slot,JSON.stringify(account))
 const stats=()=>revoked?'Профиль недоступен':stale?'Есть изменения на другом устройстве':transfer||notice|| (account?.dirty?'Сохраняем…':'Синхронизировано')
 function display(){
  for(const el of document.querySelectorAll('[data-cloud-state]')){
   el.textContent=stats();el.dataset.retry=stale||revoked||notice&&!flight?'yes':'no'
   const button=el.parentNode?.querySelector('.syncRetry')
   if(button)button.textContent=stale||revoked?'Открыть':'Повторить'
  }
 }
 function alertUser(s){
  notice=s;display()
  if(typeof socialNotice==='function'&&!document.hidden&&!dlg.open&&!document.querySelector('.mediaSync'))socialNotice(s)
 }
 const limit=()=>new Error('Недостаточно места. Уменьшите размер файла или удалите ненужное.')
 function modify(key,value){
  if(ending||revoked)throw Error('Войдите заново')
  const before=account.rows[key],prev=account.dirty
  if(before===value)return
  if(value===undefined)delete account.rows[key];else account.rows[key]=value
  account.dirty=true
  try{
   if(encoder.encode(JSON.stringify(account.rows)).length>3600000)throw limit()
   persist()
  }catch(e){
   if(before===undefined)delete account.rows[key];else account.rows[key]=before
   account.dirty=prev;throw limit()
  }
  serial++
  clearTimeout(timer);timer=setTimeout(save,520);display()
 }
 const local={getItem:k=>Object.hasOwn(account.rows,k)?account.rows[k]:null,setItem:(k,v)=>modify(k,String(v)),removeItem:k=>modify(k,undefined)}
 const prefix='loreco.beta.tab.'
 const temp={getItem:k=>session().getItem(prefix+k),setItem:(k,v)=>session().setItem(prefix+k,v),removeItem:k=>session().removeItem(prefix+k)}
 async function credentials(code){
  const raw=un64(code)
  if(raw.length!==32||url64(raw)!==code)throw Error('Проверьте ключ целиком.')
  const root=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveBits','deriveKey'])
  const options=s=>({name:'HKDF',salt:encoder.encode('LORECO beta v1'),info:encoder.encode(s),hash:'SHA-256'})
  return {token:url64(new Uint8Array(await crypto.subtle.deriveBits(options('login'),root,256))),
   key:await crypto.subtle.deriveKey(options('account'),root,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
 }
 function aes(iv,rev){return {name:'AES-GCM',iv,additionalData:encoder.encode(terms+'-'+rev)}}
 async function seal(code,rows,rev){
  const iv=crypto.getRandomValues(new Uint8Array(12)),key=(await credentials(code)).key
  const cipher=new Uint8Array(await crypto.subtle.encrypt(aes(iv,rev),key,encoder.encode(JSON.stringify(rows))))
  const out=new Uint8Array(12+cipher.length);out.set(iv);out.set(cipher,12)
  return b64(out)
 }
 async function read(code){
  const d=await api('get',{},code)
  if(d.consent!==terms)throw Error('Обновите приложение.')
  const raw=un64(d.body)
  const msg=await crypto.subtle.decrypt(aes(raw.slice(0,12),d.rev),(await credentials(code)).key,raw.slice(12))
  const rows=JSON.parse(decoder.decode(msg))
  if(rows[activeId]!=='0')throw Error('Данные не прочитаны.')
  return {code,rows,rev:d.rev,created:d.created,saved:d.saved,dirty:false}
 }
 async function api(action,data={},code=account.code){
  const {token}=await credentials(code),controller=new AbortController(),t=setTimeout(()=>controller.abort(),action==='bank'?22000:12000)
  try{
   const res=await fetch(backend+action,{method:'POST',mode:'cors',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)})
   if(!res.ok)throw Object.assign(Error('api'),{status:res.status})
   return await res.json()
  }finally{clearTimeout(t)}
 }
 function message(e){
  return ({413:'Не хватает места для файлов. Уберите лишние дубли.',422:'Не все части файла доступны. Повторите загрузку.',401:'Ключ не подходит или профиль удалён.',409:'Версия на сервере изменилась.',429:'Слишком много запросов. Повторите через минуту.',507:'В бете закончились свободные места.'})[e.status]||(e.name==='QuotaExceededError'?'Недостаточно места в браузере.':'Нет связи с сервером. Повторите попытку.')
 }
 async function save(){
  if(!active||stale||revoked||ending)return false
  if(flight)return flight
  if(!account.dirty)return true
  const n=serial,rev=account.rev,rows={...account.rows}
  flight=(async()=>{
   try{
    if(account.attempt){
     const status=await api('status')
     if(status.request===account.attempt&&status.rev===account.rev+1)account.rev=status.rev
     delete account.attempt;persist()
    }
    const refs=directory(rows),sent=await uploadMedia(refs)
    const revision=account.rev,body=await seal(account.code,rows,revision+1)
    account.attempt=crypto.randomUUID();persist()
    const d=await api('put',{body,rev:revision,request:account.attempt,media:refs})
    delete account.attempt
    for(const id of sent)queueStore(id,null).catch(()=>{})
    account.rev=d.rev;account.saved=d.saved;account.dirty=serial!==n;notice=''
    persist();display();return true
   }catch(e){
    if(e.status===409)stale=true
    if(e.status===401)revoked=true
    alertUser(message(e));return false
   }finally{
    flight=null;progress('')
    if(account.dirty&&!stale&&!revoked&&!ending){clearTimeout(timer);timer=setTimeout(save,notice?12000:350)}
   }
  })()
  return flight
 }
 async function flush(){
  for(let i=0;i<4&&account.dirty;i++)if(!await save())return false
  return !account.dirty
 }
 async function check(manual=false){
  if(!active||checking||ending||revoked)return
  checking=true
  try{
   if(account.dirty&&!stale&&!await flush())return
   const initial=account.rev,d=await api('status')
   if(initial!==account.rev||flight||ending)return
   if(d.rev>account.rev){
    const first=!stale
    stale=true
    if(first)alertUser('Новая версия в профиле. Откройте «Синхронизация».')
   }else if(!account.dirty){notice='';display()}
  }catch(e){if(e.status===401)revoked=true;notice=message(e);display()}
  finally{checking=false;if(manual&&dlg.querySelector('[data-cloud-state]'))show()}
 }
 function enter(data){
  session().setItem(slot,JSON.stringify(data))
  for(const k of Object.keys(session()))if(k.startsWith(prefix))session().removeItem(k)
  restart()
 }
 function restart(){
  ending=true;clearTimeout(timer)
  history.replaceState(null,'',location.pathname+'#account')
  location.reload()
 }
 function exit(){
  clearQueue();session().removeItem(slot)
  for(const k of Object.keys(session()))if(k.startsWith(prefix))session().removeItem(k)
  restart()
 }
 // Only the encrypted manifest enters the small account snapshot. Unsent chunks survive a tab reload.
 const chunkSize=900*1024
 let transfer='',queueReady,readTail=Promise.resolve()
 function queueStore(id,value){
  queueReady??=new Promise((resolve,reject)=>{
   const req=indexedDB.open('loreco.beta.outbox',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('pending')
   req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result)
  })
  return queueReady.then(db=>new Promise((ok,no)=>{
   const tx=db.transaction('pending',value===undefined?'readonly':'readwrite'),store=tx.objectStore('pending')
   const op=value===undefined?store.get(id):value===null?store.delete(id):store.put(value,id)
   tx.oncomplete=()=>ok(op.result);tx.onabort=()=>no(tx.error)
  }))
 }
 function progress(s){transfer=s;display()}
 const mediaParams=(item,n,iv)=>({name:'AES-GCM',iv,additionalData:encoder.encode('creator-v1:'+item+':'+n)})
 function missing(){return Object.assign(Error('Файл не найден. Добавьте его заново.'),{status:422})}
 function directory(rows){
  const refs={}
  for(const [k,v] of Object.entries(rows))if(k.startsWith('asset.')){
   const a=JSON.parse(v)
   if(a.item)refs[a.item]=a.count
  }
  return refs
 }
 async function uploadMedia(refs){
  const done=[]
  for(const [item,count] of Object.entries(refs)){
   const pack=await queueStore(item)
   if(!pack)continue
   const have=new Set((await api('parts',{item})).parts)
   for(let n=0;n<count;n++){
    if(ending||revoked||stale)throw missing()
    if(have.has(n))continue
    progress('Загрузка · '+Math.floor(have.size/count*100)+'%')
    await api('upload',{item,n,body:b64(pack[n])});have.add(n)
   }
   done.push(item)
  }
  if(done.length)progress('Сохраняем изменения…')
  return done
 }
 async function fetchMedia(d){
  const {item,count,type,size,coverSize}=d
  const localParts=await queueStore(item),key=(await credentials(account.code)).key
  const data=new Uint8Array(size+coverSize)
  for(let n=0;n<count;n++){
   if(ending)throw missing()
   const bytes=localParts?.[n]||un64((await api('download',{item,n})).body)
   const raw=await crypto.subtle.decrypt(mediaParams(item,n,bytes.subarray(0,12)),key,bytes.subarray(12))
   if(raw.byteLength!==Math.min(chunkSize,data.length-n*chunkSize))throw missing()
   data.set(new Uint8Array(raw),n*chunkSize)
  }
  return {file:data.slice(0,size).buffer,cover:coverSize?data.slice(size).buffer:null,type}
 }
 async function file(k,v){
  const name='asset.'+k,prev=JSON.parse(local.getItem(name))
  if(v===undefined){
   if(!prev)return null
   if(!prev.item)return {file:un64(prev.file).buffer,type:prev.type,cover:prev.cover?un64(prev.cover).buffer:null}
   const read=readTail.then(()=>fetchMedia(prev))
   readTail=read.catch(()=>{});return read
  }
  if(v===null)local.removeItem(name)
  else{
   if(v.file.byteLength>40*1024**2)throw limit()
   const item=crypto.randomUUID(),key=(await credentials(account.code)).key
   const source=new Blob([v.file,v.cover||new Uint8Array()]),parts=[]
   for(let pos=0;pos<source.size;pos+=chunkSize){
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const cipher=await crypto.subtle.encrypt(mediaParams(item,parts.length,iv),key,await source.slice(pos,pos+chunkSize).arrayBuffer())
    const bytes=new Uint8Array(12+cipher.byteLength);bytes.set(iv);bytes.set(new Uint8Array(cipher),12);parts.push(bytes)
   }
   await queueStore(item,parts)
   try{
    local.setItem(name,JSON.stringify({item,type:v.type,count:parts.length,size:v.file.byteLength,coverSize:v.cover?.byteLength||0}))
   }catch(e){await queueStore(item,null);throw e}
  }
  if(prev?.item)queueStore(prev.item,null).catch(()=>{})
 }
 function clearQueue(){
  for(const id of Object.keys(directory(account.rows)))queueStore(id,null).catch(()=>{})
 }
 function start(){
  if(!active)return
  if(account.dirty)setTimeout(save,500)
  setTimeout(()=>check(),1800)
  setInterval(()=>{if(!document.hidden&&!stale&&!revoked)check()},30000)
  window.addEventListener('online',()=>check())
  document.addEventListener('visibilitychange',()=>{if(document.hidden)save();else check()})
 }
 const action=(a,t,style='soft')=>btn(a,t,style)
 let draft='',busy=false
 const note='<p>Используйте только вымышленные данные и тестовые материалы. Не вводите банковские реквизиты.</p>'
 function sheet(title,html,parent=''){
  panel(title,'<div class="vaultBody">'+html+'<p role="alert"></p></div>',parent)
 }
 const format=t=>new Date(t*1000).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})
 function show(){
  if(!active)return sheet('Профиль на двух устройствах',
   '<p>Создайте отдельный профиль для беты или войдите с ключом, который сохранили на другом устройстве.</p>'+
   '<p>Профиль останется в этом браузере. Его данные не будут загружены.</p>'+
   action('vJoin','Войти по ключу','cta')+action('vNew','Создать профиль')+action('vInfo','Как хранятся данные','vLink'),'profileMenu')
  sheet('Синхронизация','<p data-cloud-state role="status">'+stats()+'</p>'+
   '<p>Версия '+account.rev+' · '+format(account.saved)+'</p>'+
   (revoked?'<p>Этот ключ больше не действует. Выйдите, чтобы удалить копию из вкладки.</p>':
   stale?'<p>'+(account.dirty?'Есть несохранённые изменения. Мы остановили запись, чтобы не затереть данные другого устройства.':'Получите новые данные, чтобы продолжить с того же места.')+'</p>'+action('vPull','Получить версию с сервера','cta'):
   action('vCheck','Обновить сейчас','cta'))+
   (!revoked?action('vKey','Ключ для входа')+action('vInfo','Данные и разрешения'):'')+
   action('vExit','Выйти на этом устройстве','vLink')+(!revoked?action('vDelete','Удалить профиль','vLink danger'):'')
  ,'profileMenu')
 }
 function info(){
  sheet('Данные профиля',
   '<p>Ключ открывает ваш закрытый профиль. Файлы черновиков до 40 МБ загружаются частями. Сервер хранит номера и размеры частей, незавершённая загрузка очищается через сутки. С ним доступны тестовые публикации, файлы, комментарии, корзина, заказы, настройки и действия в кабинетах. Видят их только устройства с ключом.</p>'+
   '<p>Браузер шифрует содержимое перед отправкой на loreco.ru. Сервер хранит зашифрованную копию, идентификатор доступа, версию, дату записи и отметку о включении синхронизации. Отчёт «Путь к покупке» остаётся в своей вкладке.</p>'+
   '<p>Через 30 дней без записи сервер удалит копию в течение получаса. Выйдите, чтобы убрать ключ из вкладки. Удаление профиля отключает синхронизацию и удаляет серверную копию. На остальных устройствах также закройте вкладки.</p>'+
   (active?'<p>Синхронизация включена '+format(account.created)+' · редакция '+terms+'.</p>'+action('vDelete','Отозвать разрешение и удалить','vLink danger'):'')+
   note+action('vRules','Правила тестирования','vLink'),'vHome')
 }
 function rules(parent){
  sheet('Правила беты','<h3>Только для теста</h3><p>Товары, продавцы и пункты выдачи — примеры. Заказ не создаёт договор купли-продажи. Деньги не списываются, товары не отправляются. Заявки на возврат и решения по ним учебные.</p>'+
   '<h3>Что сохраняется</h3><p>Без ключа данные доступны в этом браузере. В профиле с ключом они синхронизируются между устройствами. Доступ к профилю не означает согласия на рекламу или публикацию материалов в интернете.</p>'+note+
   '<p>По вопросам данных можно обратиться на support@loreco.ru. <a href="https://loreco.ru/documents/" target="_blank" rel="noopener noreferrer">Проекты документов пилота</a> относятся к работе с авторами и брендами. Условия реальных покупок ещё не утверждены.</p>'+
   action('close','Понятно','cta'),parent)
 }
 function create(){
  draft=url64(crypto.getRandomValues(new Uint8Array(32)))
  sheet('Новый профиль','<p>Сохраните ключ в менеджере паролей. Он нужен на каждом устройстве. Восстановления нет. Никому его не передавайте.</p>'+
   keyInput(draft)+
   '<p>На сервере будет отдельная зашифрованная копия профиля. Срок хранения — 30 дней с последнего изменения. В профиле можно отключить синхронизацию и удалить данные.</p>'+
   '<label><input id="vKept" type="checkbox">Я сохранил ключ для входа</label>'+
   '<label><input id="vSync" type="checkbox">Разрешаю хранить и синхронизировать тестовые данные на сервере LORECO</label>'+
   '<details><summary>Какие данные и зачем</summary><p>Профиль, заказы, корзина, настройки, комментарии, черновики, публикации и файлы до 40 МБ нужны для продолжения на другом устройстве. Отчёт о просмотрах в синхронизацию не входит. В меню «Синхронизация» доступно удаление.</p></details>'+
   note+action('vCreate','Создать и войти','cta'),'vHome')
  const b=dlg.querySelector('[data-a=vCreate]')
  b.disabled=true
  for(const c of dlg.querySelectorAll('input[type=checkbox]'))c.onchange=()=>{b.disabled=!$('#vKept').checked||!$('#vSync').checked}
 }
 function keyInput(value){
  return '<label class="vField">Ключ профиля<input autocomplete="off" autocapitalize="off" spellcheck="false" type="password" id="vCode" maxlength="64" '+(value?'readonly value="'+esc(value)+'"':'placeholder="Вставьте ключ"')+'></label>'+
   '<div class="vTools">'+action('vReveal','Показать','vLink')+(value?action('vCopy','Скопировать','vLink'):'')+'</div>'
 }
 function error(s){const el=dlg.querySelector('.vaultBody [role=alert]');if(el){el.textContent=s;el.scrollIntoView({block:'nearest'})}}
 async function run(k,b){
  if(busy)return
  busy=true
  const view=dlg.querySelector('.vaultBody')
  if(b)b.disabled=true
  try{
   if(k==='vCopy'){
    try{await navigator.clipboard.writeText($('#vCode').value);if(b)b.textContent='Скопировано'}
    catch{$('#vCode').type='text';$('#vCode').select();error('Скопируйте выделенный ключ.')}
    return
   }
   if(k==='vCreate'||k==='vLogin'){
    const code=$('#vCode').value.trim()
    if(!/^[A-Za-z0-9_-]{43}$/.test(code)||url64(un64(code))!==code)return error('Вставьте весь ключ из 43 символов.')
    if(k==='vCreate'){
     if(!$('#vSync').checked||!$('#vKept').checked||code!==draft)return
     const rows={[activeId]:'0'}
     await api('open',{body:await seal(code,rows,1),consent:terms,sync:true},code)
    }
    const next=await read(code)
    if(view.isConnected&&dlg.open)enter(next)
   }
   if(k==='vCheck')await check(true)
   if(k==='vLoad'){
    const n=serial,next=await read(account.code)
    if(n!==serial)return error('Во вкладке появились изменения. Повторите действие.')
    if(view.isConnected&&dlg.open){clearQueue();enter(next)}
   }
   if(k==='vErase'){
    if(flight)await flight
    const r=await api('delete',{rev:account.rev})
    if(r.deleted)exit()
   }
   if(k==='vEnd'){
    if(!revoked&&!await flush())return sheet('Есть изменения','<p>Часть изменений ещё не на сервере. Чтобы не потерять их, вернитесь к синхронизации.</p>'+action('vHome','Назад','cta')+action('vDiscard','Выйти без сохранения','vLink danger'))
    exit()
   }
   if(k==='vTest'){
    const result=await api('bank')
    if(!view.isConnected||!dlg.open)return
    if(!result.created||!result.status||!result.refund)throw Error()
    sheet('Ответ Точки','<p>Песочница ответила на три запроса. Создана тестовая ссылка, получены примеры статуса и ответа на возврат.</p>'+
    '<p>'+(result.matched?'Ответы относятся к тестовому примеру.':'Идентификаторы в примерах банка различаются. Оплату по ним подтвердить нельзя.')+' Сумма заказа и получатель в банк не передавались.</p><p>Доставка через Ozon не оформлялась. Статус заказа не изменился.</p>'+action('close','К оформлению','cta'))
   }
  }catch(e){
   if(e.status===409)stale=true
   if(view?.isConnected)error(k==='vTest'?'Песочница недоступна. Оплата не проводилась.':message(e))
  }finally{busy=false;if(b?.isConnected)b.disabled=false}
 }
 function handle(k,b){
  if(active&&['changeLogin','logout'].includes(k))k='vExit'
  if(active&&['reset','clear'].includes(k))k='vDelete'
  if(k==='vHome')show()
  else if(k==='vNew')create()
  else if(k==='vJoin')sheet('Войти по ключу',keyInput('')+'<p>На другом устройстве откройте меню профиля → «Синхронизация» → «Ключ для входа».</p>'+action('vLogin','Войти','cta'),'vHome')
  else if(k==='vReveal'){const i=$('#vCode');i.type=i.type==='text'?'password':'text';b.textContent=i.type==='text'?'Скрыть':'Показать'}
  else if(k==='vKey')sheet('Ключ для входа',keyInput(account.code)+'<p>Этот ключ даёт полный доступ к профилю. Скопируйте его только на своё устройство.</p>','vHome')
  else if(k==='vInfo')info()
  else if(k==='vRules')rules('profileMenu')
  else if(k==='vCheckout')sheet('Условия заказа','<p>Заказ сохраняется без оплаты и доставки. Пункты выдачи и сроки условные. Данные покупателя не отправляются в банк или службу доставки.</p><p>Можно отменять отдельные товары и проверять возвраты без движения денег.</p>'+note+
   (active?action('vTest','Проверить песочницу Точки'):'<p>Проверка связи с песочницей Точки доступна в профиле с ключом.</p>')+action('close','К оформлению','cta'))
  else if(k==='vPull')sheet('Получить изменения?', '<p>Версия с сервера заменит данные этой вкладки. Несохранённые правки будут потеряны.</p>'+action('vLoad','Получить и открыть','cta')+action('vHome','Отмена'),'vHome')
  else if(k==='vExit')sheet('Выйти из профиля?','<p>Для следующего входа понадобится ключ. Профиль браузера сохранится.</p>'+action('vEnd','Выйти','cta')+action('vKey','Сохранить ключ'),'vHome')
  else if(k==='vDelete')sheet('Удалить профиль?', '<p>Синхронизация прекратится. Удалятся серверная копия, данные этой вкладки, тестовые заказы, комментарии и публикации. Восстановить профиль нельзя.</p>'+action('vErase','Удалить навсегда','cta')+action('vHome','Отмена'),'vHome')
  else if(k==='vDiscard')exit()
  else if(['vCopy','vCheck','vLogin','vCreate','vLoad','vEnd','vErase','vTest'].includes(k))run(k,b)
  else return false
  return true
 }
 return {get local(){return active?local:guestFrameLocal},get tab(){return active?temp:guestFrameSession},
  active,stats,handle,file,start,flush,show,display,get conflict(){return stale||revoked}}
})()
;
const authors=['Анна Миронова','Лиза Воронова','Мария Белова','Полина Соколова'],faces=['purchase-post-v1.jpg','vinyl-avatar.webp','audience-maria-v1.jpg','audience-reader-v1.jpg']
const brands=['MUSE','FORMA','LINE','Утро','LAVO','NORD']
const goods=[
[0,'Рубашка свободного кроя',4990,'white.png'],[1,'Сумка на плечо',6490,'everyday-bag.jpg'],[0,'Юбка миди',5290,'milk-skirt.webp'],[2,'Широкий браслет',3890,'gallery-cuff.webp'],[0,'Лимонная рубашка',4590,'models10.png',1],[0,'Льняная рубашка',5990,'models10.png',2],[1,'Замшевая куртка',18990,'pack12.png',3],[2,'Прямые джинсы',7490,'pack12.png',4],[0,'Футболка из хлопка',2490,'pack12.png',5],[2,'Графитовая рубашка',5490,'pack12.png',6],
[3,'Чашка из керамики',1490,'sampling-cup.jpg'],[3,'Кофейник со стеклянной колбой',3490,'everyday-brewer.jpg'],[4,'Мыло с бергамотом',890,'hand-soap.jpg'],[5,'Юбка цвета какао',4490,'cocoa-skirt.webp'],[5,'Футболка с V-вырезом',2290,'products17.png'],
[1,'Чёрная сумка мини',5390,'products17.png'],[2,'Стальной браслет-цепь',2590,'products17.png'],[5,'Рубашка шалфей',3790,'products17.png'],[3,'Большая кружка графит',1790,'products17.png'],[4,'Мыло с лавандой',990,'products17.png'],
[5,'Бомбер графит',13990,'products17.png'],[2,'Серые джинсы',4890,'products17.png'],[1,'Сумка бордо',7190,'products17.png'],[5,'Юбка плиссе',3690,'products17.png'],[0,'Лавандовая рубашка',4190,'products17.png'],
[4,'Мыло с розой',790,'products17.png'],[3,'Чашка олива',1190,'products17.png'],[1,'Оливковая куртка',15990,'products17.png'],[2,'Браслет с подвеской',3190,'products17.png'],[5,'Джинсы индиго',5990,'products17.png']]
// Последнее поле указывает номер фотографии на листе, начиная с нуля.
const posts=[
 [0,'post.jpg','Люблю, как голубой хлопок смотрится с коричневой кожей.',[0,1]],
 [1,'records-skirt.webp','Зашла за пластинкой. У окна видно, что юбка шоколадная, а в тени почти чёрная.',[13]],
 [0,'bakery-tee.webp','Вышла за круассанами. Сегодня заправила белую футболку в оливковые брюки.',[8]],
 [3,'gallery-outfit.webp','Накинула жакет поверх белой футболки. На запястье оставила только широкий браслет.',[3,8]],
 [1,'coat.jpg','Проверила, удобно ли носить эту сумку поверх пальто. Ремень с плеча не сползает.',[1]],
 [0,'peonies.mp4','Как сидит свободная рубашка.',[1,0]],
 [2,'brew.mp4','Наливаю первую чашку кофе у окна.',[11,10,8]],
 [0,'bouquet.mp4','Коралловый пион в центре букета.',[0]],
 [2,'daily17.png','По утрам открываю окно в ванной. Запах лаванды после мытья рук едва заметен.',[19],0],
 [0,'purchase-post-v1.jpg','В этой рубашке почти всё лето. Закатываю рукава до локтя и ношу навыпуск.',[0]],
 [2,'daily17.png','У нас с сестрой даже чашки разные. Мне маленькую зелёную, ей большую для кофе с молоком.',[26,18],1],
 [3,'daily17.png','Поменяла рюкзак на маленькую сумку. Телефон, ключи и наушники как раз поместились.',[15,20],2],
 [0,'outfits17.png','В жару завязываю льняную рубашку на талии. Так юбка сохраняет форму.',[5,2],1],
 [2,'outfits17.png','На кухне держу мыло с бергамотом у самой мойки. После лимона почти не чувствую его запах.',[12],4],
 [3,'daily17.png','Лёгкая куртка с большими карманами. Сегодня даже сумку оставила дома.',[27,29],5],
 [0,'outfits17.png','Выбрала на рынке лимоны под цвет рубашки.',[4,7],0],
 [1,'outfits17.png','Беру на выходные сразу две книги. В библиотеке прохладно, так что пригодилась плотная рубашка.',[9],3],
 [2,'daily17.png','Сменили дозатор у раковины. Теперь можно нажимать запястьем, когда руки в муке.',[25],6],
 [1,'outfits17.png','Первый выезд на велосипеде этой осенью. Укороченная куртка не мешает крутить педали.',[6,7],2],
 [3,'daily17.png','Подвернула манжету, чтобы было видно крошечную подвеску.',[28,24],3],
 [0,'outfits17.png','Подсолнухи для дома и молочная юбка, которую достаю каждое лето.',[14,2,1],5],
 [3,'daily17.png','Мне нравится, как крупные звенья выглядывают из-под тёмного рукава.',[16],7],
 [3,'daily17.png','Прогулка по старому городу. Взяла бордовую сумку к тёмной юбке в складку.',[22,23],8],
 [0,'daily17.png','В полдень присела на тёплые ступеньки. Шалфейный хорошо сочетается с серым денимом.',[17,21],4],
 [2,'coffee-break.jpg','В этой кружке кофе долго остаётся горячим. Люблю держать её двумя руками.',[10]],
 [2,'coffee-pour.jpg','Наливаю кофе медленно, чтобы не расплескать его на стол.',[11]]
]
posts.forEach((p,n)=>p.uid='pub-'+['cotton','vinyl','bakery','gallery','coat','peonies','brew','bouquet','bath','summer','sisters','mini','linen','sink','jacket','lemons','library','morning','day18','day19','day20','day21','day22','steps','cup','pour'][n])
goods.forEach((g,n)=>g.uid='sku-'+(n===1?'forma-shoulder':String(1000+n)))
// Категории сюжетов нужны подбору ленты даже там, где автор ничего не продаёт.
// Сохраняем номера публикаций, чтобы не менять ссылки, закладки и черновики.
const storyTopics=posts.map(p=>p[3].slice())
const diaries={
 3:'В галерее было тихо. Задержалась перед одним полотном на полчаса.',
 19:'Весь вечер учились плести браслеты. К концу занятия наконец получился ровный узел.',
 6:'Десять минут у окна до первого звонка. Сегодня получилось не открыть почту за завтраком.',
 7:'Собирала букет для подруги. Один коралловый пион меняет всё.',
 20:'Подсолнухи с рынка. Нашла для них самый солнечный угол в комнате.',
 10:'Договорились завтракать вместе по воскресеньям. Сегодня моя очередь варить кофе.',
 12:'Первый по-настоящему жаркий день за всё лето. До вечера бродили по городу.',
 13:'Собирались приготовить пирог. В итоге выжали все лимоны на лимонад.',
 14:'Ушла гулять с одними ключами в кармане. Даже телефон чуть не оставила дома.',
 15:'По дороге на рынок обещала себе взять только лимоны. Как обычно, не вышло.',
 16:'В библиотеке снова разрешили брать две книги сразу. Вы бы с какой начали?',
 17:'За окном дождь, дома пахнет цитрусами. Кажется, сегодня никуда не пойду.',
 18:'Открыла велосипедный сезон. Обратно ехала вдоль набережной уже в темноте.',
 21:'Поймала последние минуты солнца. Люблю это время перед закатом.',
 22:'В старом городе свернули не туда и нашли лучший двор за всю поездку.',
 23:'Нашла прохладные ступеньки в полдень. Сижу и слушаю уличного музыканта.',
 25:'Воскресенье начинается с шума воды. А вы как завариваете кофе?'
}
for(const [id,caption] of Object.entries(diaries)){posts[id][2]=caption;posts[id][3]=[]}
const localLooks=new URLSearchParams(location.search).get("wardrobe")==="1" && typeof wardrobe!=="undefined"
if(localLooks){
 brands.splice(0,brands.length,...wardrobe.brands)
 goods.splice(0,goods.length,...wardrobe.entries.map(p=>[p.brand,p.title,p.price,p.photos[0]]))
 posts.splice(0,posts.length,...wardrobe.posts.map((p,i)=>[i%4,p.frames[0],p.caption,p.items]))
 storyTopics.splice(0,storyTopics.length,...posts.map(p=>p[3].slice()))
}
// Capture the shared catalogue before any local-only draft products are appended.
const sharedProductCount=goods.length
const clips=localLooks?wardrobe.feedOrder.filter(i=>posts[i][1].endsWith('.mp4')):posts.flatMap((p,i)=>p[1].endsWith('.mp4')?[i]:[])
const isClip=id=>clips.includes(id)
const feedOrder=localLooks?wardrobe.feedOrder.slice():[0,6,3,1,7,14,5,16,10,11,15,13,2,18,21,8,4,23,19,9,17,20,22,12,24,25]
const shortNames=localLooks?wardrobe.entries.map(p=>p.short):['Рубашка','Сумка','Юбка','Браслет','Рубашка','Рубашка','Куртка','Джинсы','Футболка','Рубашка','Чашка','Кофейник','Мыло','Юбка','Футболка','Сумка','Браслет','Рубашка','Кружка','Мыло','Куртка','Джинсы','Сумка','Юбка','Рубашка','Мыло','Чашка','Куртка','Браслет','Джинсы']

;
const copy = {
  cart:'Корзина', checkout:'Оформление', total:'Итого', add:'В корзину',
  empty:'В корзине пока пусто', catalog:'В каталог', proceed:'Оформить',
  submit:'Создать заказ без оплаты', demo:'Самовывоз · Без списания денег',
  orders:'Мои заказы', order:'Заказ №', noOrders:'Пока нет заказов',
  minus:'Убрать одну', plus:'Добавить одну', units:'шт.', size:'Размер',
  refunded:'Возвращено', test:'Изменения видны только в этой вкладке',
  status:{transit:'В пути',received:'Получено',requested:'Заявка на возврат',refunded:'Деньги возвращены'},
  action:{transit:'Отметить полученным',received:'Оформить возврат',requested:'Подтвердить возврат'}
}

;
// Состояние заказа не зависит от языка и разметки экрана.
const purchase = (() => {
  const sizes = ['XS','S','M','L','XL']
  const clothing = new Set([0,2,4,5,6,7,8,9,13,14,17,20,21,23,24,27,29])
  const selected = new Map()
  const cart = new Map()
  const orders = []
  const wears = id => typeof edition!=='undefined'&&edition[id]?edition[id].category==='clothes':clothing.has(id)
  const rate = (id,size) => typeof itemRate==='function'?itemRate(id,size):goods[id][2]
  const sizeOf = id => wears(id) ? selected.get(id) || (typeof edition!=='undefined'&&edition[id]?itemSizes(id)[0]:'M') : ''
  function select(id,size) {
    if (wears(id) && sizes.includes(size)) selected.set(id,size)
  }
  function add(id) {
    if (!goods[id]) return
    const size = sizeOf(id), key = id+'-'+size
    if (!cart.has(key)) cart.set(key,{key,id,size,unit:rate(id,size),quantity:0})
    change(key,1)
  }
  function change(key,delta) {
    const line = cart.get(key)
    if (!line || ![1,-1].includes(delta)) return
    line.quantity += delta
    if (!line.quantity) cart.delete(key)
  }
  const lines = () => [...cart.values()]
  const count = () => lines().reduce((sum,line)=>sum+line.quantity,0)
  const total = items => items.reduce((sum,line)=>sum+line.quantity*line.unit,0)
  function submit() {
    if (!cart.size) return
    const items = lines().map(line=>({...line,status:'transit'}))
    const order = {id:(orders[0]?.id||0)+1,items,total:total(items)}
    orders.unshift(order)
    cart.clear()
    return order
  }
  const find = id => orders.find(o=>o.id===id)
  const next = {transit:'received',received:'requested',requested:'refunded'}
  function advance(id,key,expected) {
    const line = find(id)?.items.find(item=>item.key===key)
    if (line && line.status===expected && next[expected]) line.status=next[expected]
  }
  // Восстанавливаем только проверенные позиции. Цены в заказе фиксируются при покупке.
  function restore(state) {
    const positive=n=>Number.isSafeInteger(n)&&n>0
    function unpack(rows,ordered){
      if(!Array.isArray(rows))return []
      const entries=new Map()
      for(const row of rows){
        if(!row)continue
        const {id,size,quantity,status}=row
        if(!Number.isInteger(id)||!goods[id]||!positive(quantity))continue
        if(wears(id)?!sizes.includes(size):size!=='')continue
        const unit=ordered?row.unit:rate(id,size)
        if(!positive(unit)||!positive(unit*quantity))continue
        if(ordered&&!['transit','received','requested','refunded'].includes(status))continue
        const key=id+'-'+size
        entries.set(key,{key,id,size,unit,quantity,...(ordered?{status}:{})})
      }
      return [...entries.values()]
    }
    const restored=[],seen=new Set()
    for(const o of Array.isArray(state.orders)?state.orders:[]){
      if(!o||!positive(o.id)||seen.has(o.id))continue
      const items=unpack(o.items,true)
      if(!items.length||items.length!==o.items.length||!positive(total(items)))continue
      seen.add(o.id)
      restored.push({id:o.id,items,total:total(items),address:o.address,customer:o.customer,phone:o.phone})
    }
    orders.splice(0,orders.length,...restored.sort((a,b)=>b.id-a.id))
    cart.clear()
    for(const l of unpack(state.cart,false))cart.set(l.key,l)
    selected.clear()
    for(const l of cart.values())select(l.id,l.size)
  }
  return {sizes,select,sizeOf,add,change,lines,count,total,submit,orders,find,advance,restore}
})()

;
function sizePicker(id) {
  const current=purchase.sizeOf(id)
  if(!current)return ''
  return '<div class="strip sizes">'+purchase.sizes.map(size=>
    '<button data-a="size:'+size+'" aria-pressed="'+(current===size)+'" class="'+(current===size?'sel':'')+'">'+size+'</button>'
  ).join('')+'</div>'
}
function orderName(order){return copy.order+' '+order.id}
function summary(label,value){
  return '<div class="summary"><span>'+esc(label)+'</span><b>'+price(value)+'</b></div>'
}
function productLine(line,order) {
  const {id,size,key,quantity,unit,status}=line
  const detail=[size?copy.size+' '+size:'',quantity+' '+copy.units].filter(Boolean).join(' · ')
  const product=btn('item:'+id,pic(id)+'<span><b>'+esc(goods[id][1])+'</b><small>'+esc(detail)+'</small>'+price(unit*quantity)+'</span>'+icon('forward'),'row')
  let controls
  if(!order) {
    controls='<div class="stepper">'+ico('minus:'+key,'minus',copy.minus)+quantity+ico('plus:'+key,'plus',copy.plus)+'</div>'
  } else {
    const action=copy.action[status]
    controls='<div class="progress"><b>'+esc(copy.status[status])+'</b>'+
      (action?btn('advance:'+order.id+':'+key+':'+status,esc(action)+icon('forward')):'')+'</div>'
  }
  return '<section class="purchaseLine">'+product+controls+'</section>'
}
function basketView(stage) {
  const items=purchase.lines(),checkout=stage==='checkout'
  const body=items.length?items.map(line=>productLine(line)).join('')+
    summary(copy.total,purchase.total(items))+
    (checkout?'<p>'+esc(copy.demo)+'</p>'+btn('order',esc(copy.submit),'cta'):btn('checkout',esc(copy.proceed),'cta')):
    '<h2>'+esc(copy.empty)+'</h2>'+btn('catalog',esc(copy.catalog),'cta')
  return head(esc(copy[stage]))+'<div class="pad">'+body+'</div>'
}
function orderList(withTitle=true){
  return (withTitle?'<h2>'+esc(copy.orders)+'</h2>':'')+(purchase.orders.map(o=>{
    const states=[...new Set(o.items.map(item=>copy.status[item.status]))]
    return btn('receipt:'+o.id,'<span><b>'+esc(orderName(o))+' · '+price(o.total)+'</b><small>'+esc(states.join(' · '))+'</small></span>'+icon('forward'),'row orderLink')
  }).join('')||'<small>'+esc(copy.noOrders)+'</small>')
}
function orderView(id){
  const order=purchase.find(id)
  if(!order)return head(esc(copy.orders))+'<div class="pad">'+orderList()+'</div>'
  const refund=purchase.total(order.items.filter(item=>item.status==='refunded'))
  return '<header>'+ico('back','back','Назад')+'<b>'+esc(orderName(order))+'</b>'+btn('labels','Тексты','labelsButton')+ico('cart','cart',copy.cart)+'</header>'+'<div class="pad"><small class="testNote">'+esc(copy.test)+'</small>'+
    order.items.map(item=>productLine(item,order)).join('')+summary(copy.total,order.total)+
    (refund?summary(copy.refunded,refund):'')+'</div>'
}
function purchaseAction(action){
  const [kind,value,key,status]=action.split(':')
  const redraw=()=>go(route,true,main.scrollTop)
  switch(kind){
    case 'labels':editLabels();break
    case 'size':
      purchase.select(Number(route.split(':')[1]),value)
      for(const b of main.querySelectorAll('.sizes button')){
        const on=b.dataset.a===action
        b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on)
      }
      break
    case 'add':purchase.add(Number(value));go('cart');break
    case 'minus':case 'plus':purchase.change(value,kind==='minus'?-1:1);redraw();break
    case 'order':{
      const order=purchase.submit()
      if(order){stack=[['feed',0],['account',0]];if(typeof myProfile==='function')stack.push(['orders',0]);go('receipt:'+order.id,true)}
      break
    }
    case 'advance': purchase.advance(Number(value),key,status);redraw();break
    default:return false
  }
  return true
}

// Редактирование подписей в локальной демонстрации. В макет Figma ничего не записывается.
function editLabels(){
  const fields=Object.entries(copy.status).map(([state,text])=>
    '<label>'+esc(initialStatus[state])+'<input required maxlength="48" name="'+state+'" value="'+esc(text)+'"></label>'
  ).join('')
  panel('Статусы заказа','<form id="labels">'+fields+'<small>Изменения действуют до перезагрузки вкладки.</small><button type="submit" class="cta">Применить</button><button type="button" id="defaults">Вернуть исходные</button></form>')
  const form=$('#labels')
  form.onsubmit=e=>{
    e.preventDefault()
    const labels=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()||initialStatus[key]]))
    Object.assign(copy.status,labels)
    go(route,true,main.scrollTop)
  }
  $('#defaults').onclick=()=>{
    Object.assign(copy.status,initialStatus)
    go(route,true,main.scrollTop)
  }
  form.querySelector('input').focus()
}
const initialStatus={...copy.status}

;
function bindReelSeek(slide){
 const v=slide.querySelector('video'),bar=slide.querySelector('.reelSeek')
 if(!v||!bar||bar.onpointerdown)return
 const fill=bar.querySelector('i'),label=bar.querySelector('output')
 let session=null,frame=0,last=-1
 const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
 const ready=()=>Number.isFinite(v.duration)&&v.duration>0
 function paint(){
  if(!ready())return
  const t=v.currentTime,d=v.duration
  fill.style.transform='scaleX('+Math.min(1,t/d)+')'
  bar.style.setProperty('--position',Math.min(100,t/d*100)+'%')
  const tick=Math.floor(t*10)
  if(tick===last)return
  last=tick
  bar.setAttribute('aria-valuemax',d.toFixed(1))
  bar.setAttribute('aria-valuenow',t.toFixed(1))
  const value=time(t)+' / '+time(Math.round(d))
  bar.setAttribute('aria-valuetext',value)
  if(label.textContent!==value)label.textContent=value
 }
 function update(){
  cancelAnimationFrame(frame)
  if(!v.isConnected)return
  paint()
  if(!v.paused&&!document.hidden&&slide.classList.contains('watching'))frame=requestAnimationFrame(update)
 }
 function seek(t){
  v.currentTime=Math.max(0,Math.min(t,Math.max(0,v.duration-.04)))
  positions.set(+v.dataset.id,v.currentTime)
  paint()
 }
 const move=e=>seek((e.clientX-session.x)*v.duration/session.width)
 function finish(e){
  if(session?.id!==e.pointerId)return
  const old=session
  if(e.type==='pointerup')move(e)
  else seek(old.time)
  session=null
  bar.classList.remove('scrubbing')
  if(old.playing&&v.isConnected&&slide.classList.contains('watching')&&!window.lorecoCovered)attemptPlay(v)
 }
 bar.onpointerdown=e=>{
  e.stopPropagation()
  if(!e.isPrimary||e.button!==0||session||!ready()||dlg.open||!slide.classList.contains('watching'))return
  e.preventDefault()
  const r=bar.getBoundingClientRect()
  session={id:e.pointerId,time:v.currentTime,playing:!v.paused,x:r.left,width:r.width}
  bar.setPointerCapture(e.pointerId)
  bar.classList.add('scrubbing')
  v.pause()
  move(e)
 }
 bar.cancelSeek=()=>{if(session)finish({pointerId:session.id,type:'pointercancel'})}
 bar.onpointermove=e=>{if(session?.id===e.pointerId)move(e)}
 bar.onpointerup=bar.onpointercancel=bar.onlostpointercapture=finish
 bar.onkeydown=e=>{
  if(!ready())return
  const t=v.currentTime
  const keys={ArrowLeft:t-1,ArrowRight:t+1,ArrowUp:t+1,ArrowDown:t-1,Home:0,End:v.duration}
  if(!Object.hasOwn(keys,e.key))return
  e.preventDefault();e.stopPropagation();seek(keys[e.key])
 }
 for(const type of ['loadedmetadata','playing','pause','seeked','timeupdate'])v.addEventListener(type,update)
 update()
}
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const paused=new Set(), positions=new Map()
const expandedPosts=new Set()
const initialComments={
  0:[['Полина','А с чем носишь эту рубашку, кроме джинсов?'],['Анна','С молочной юбкой миди. Завязываю полы на талии.'],['Лера','Рукава после стирки не стали короче?']],
  5:[['Лиза','А где посмотреть сумку?'],['Анна','Нажми на вещи в кадре, она первая.']]
}
let currentPlayer=null, stopMedia=()=>{}
function demoLikes(id){
 return Math.max(0,128-(id===5?0:id*4))
}
// Only the standalone legacy demo has local reactions. The embedded app
// has no public counters and must not borrow a previous viewer's state.
function postReactions(id,social){
 if(social)return {
  liked:social.likes.includes(id),saved:social.saved.includes(id),
  likes:social.counts[id]??0,comments:social.replies[id]??0
 }
 if(localLooks||window.ReactNativeWebView||window.parent!==window)
  return {liked:false,saved:false}
 return {
  liked:likes.has(id),saved:saved.has(id),
  likes:(authorDesk.local(id)?0:demoLikes(id))+Number(likes.has(id)),comments:discussionCount(id)
 }
}
function reelActions(id){
 const state=postReactions(id,window.lorecoNetwork)
 const reaction=(key,label,svg,on,count)=>{
  const text=count==null?'':'<span>'+count+'</span>'
  const markup=btn(key+':'+id,svg+text,on?'active':'',label+(count==null?'':', '+count))
  return on==null?markup:markup.replace('<button','<button aria-pressed="'+on+'"')
 }
 return reaction('like','Нравится',icon(state.liked?'heart-on':'heart'),state.liked,state.likes)+
 reaction('talk','Комментарии',icon('comment'),null,state.comments)+
 (authorDesk.local(id)?'':reaction('share','Поделиться ссылкой',icon('share')))+
 reaction('save',state.saved?'Убрать публикацию из сохранённого':'Сохранить публикацию',icon(state.saved?'save-on':'save'),state.saved)
}
function followClip(id){
 const u=posts[id][0],on=window.lorecoNetwork?window.lorecoNetwork.following.includes('author:'+u):following.has('author:'+u)
 return btn('clipFollow:'+u,'<span>'+(on?'Вы подписаны':'Подписаться')+'</span>','clipFollow',on?'Отписаться от автора '+authors[u]:'Подписаться на автора '+authors[u]).replace('<button','<button aria-pressed="'+on+'"')
}
function syncClips(changed){
 const focused=document.activeElement?.dataset?.a

 for(const slide of main.querySelectorAll('.slide[data-post]')){
  const id=+slide.dataset.post,bar=slide.querySelector('.rail'),follow=slide.querySelector('.clipFollow')
  if(bar)bar.innerHTML=reelActions(id)
  if(follow)follow.outerHTML=followClip(id)
  if(!slide.inert&&changed){
   const button=slide.querySelector('[data-a="'+changed+'"]')
   if(button?.getAttribute('aria-pressed')==='true')button.classList.add('justAdded')
   if(focused===changed)button?.focus({preventScroll:true})
  }
 }
}
function actions(id,reel=false){
 if(reel)return reelActions(id)
 const state=postReactions(id),like=state.liked,save=state.saved
 const button=(key,symbol,label,on=false,count='')=>{
  const markup=btn(key+':'+id,icon(symbol)+count,on?'active':'',label)
  return ['like','save'].includes(key)?markup.replace('<button','<button aria-pressed="'+on+'"'):markup
 }
 return button('like',like?'heart-on':'heart','Нравится',like,state.likes)+
 button('talk','comment','Комментарии',false,state.comments)+
 (authorDesk.local(id)?'':button('share','share','Поделиться ссылкой'))+
 (reel?'':button('save',save?'save-on':'save',save?'Убрать публикацию из сохранённого':'Сохранить публикацию',save))
}
const reelAvatars={"purchase-post-v1.jpg": "data:image/jpeg;base64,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", "audience-maria-v1.jpg": "data:image/jpeg;base64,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"}
function authorButton(id,sub=''){
 const u=posts[id][0],own=u===0?authorDesk.identity():{}
 return btn('author:'+u,(own.avatar?'<img class="ava" alt="" src="'+own.avatar+'">':reelAvatars[faces[u]]?'<img class="ava" alt="" src="'+reelAvatars[faces[u]]+'">':img(faces[u],'ava'))+'<span><b>'+esc(own.name||authors[u])+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</span>','byline')
}
// Demo only. Product IDs refer to the original post, times are seconds.
const demoCues = new Map([
 ['brew.mp4', [
  {item:8, start:0, end:2.5},
  {item:11, start:2.5, end:7},
  {item:10, start:5, end:10}
 ]]
])
function momentOrder(ids, cues, time){
 let lead
 if(ids.length<2 || !Array.isArray(cues) || !Number.isFinite(time))return ids
 for(const cue of cues){
  if(!cue || !ids.includes(cue.item) || !Number.isFinite(cue.start) ||
     !Number.isFinite(cue.end) || cue.start<0)continue
  if(cue.start<=time && time<cue.end && (!lead || cue.start>lead.start))lead=cue
 }
 return lead ? [lead.item,...ids.filter(id=>id!==lead.item)] : ids
}
function arrangeThings(layer,row,id){
 const cues=demoCues.get(posts[id][1])
 if(!cues || authorDesk.local(id))return
 const v=layer.parentElement.querySelector('video')
 const time=v && !v.error && v.readyState>=1 ? v.currentTime : NaN
 const tags=new Map(Array.from(row.children,tag=>[tag.dataset.a || tag.querySelector('.tag')?.dataset.a,tag]))
 const ordered=momentOrder(posts[id][3].filter(n=>tags.has('quick:'+n)),cues,time).map(n=>tags.get('quick:'+n))
 if(ordered.every(Boolean) && ordered.length===tags.size)row.replaceChildren(...ordered)
}

const productThumbs={"a/everyday-bag.jpg": "data:image/webp;base64,UklGRkoEAABXRUJQVlA4ID4EAABQGQCdASqQAJAAPnk8m0gko6KhKlYouJAPCWcA1SXN/4Fnx+Xru/8z/Ta/ev8atF1ByFniXsAfob0LdD/1USVHtcgamY+B6wg8iJ6+gA6uoquTOJKNb6AZOL4mJPmHCTskA+1W5RZYQcc8REzvON18AytwR7Gs+seEAVxiGQPizPREpcVNHIsYCx8lJvpoPZaOXzIeMxKurZfW4U1Aefd4eNJhI8VAB0Z7daIZxmFLltrXQJaiQQ8r+dtoEQvUB8HEhnqrr1oc9TTW7Pe4/0mQXQgAAP77DQdbtVlGWDIQ/5/8yJR14drZbX/m1//atfjfk+YZkRvzStt+wkOCz+5BUpWpIiHr1vADQwSTlxt1R1Hu7YZi0BmgFvUBLYd2xM0O+1LXp8tgqew2QhbK5KldYgrtvDUXLMdTfVXmcs8zP+S8saJ3O/bAsXttuQBrXofzC/Trm9gtuA2FSQb7tU7/MWiCJa5A/dc5Rv0If5r6EHGhkCedPpo9KV0mPb2v5BkumSx5LuSFl7RYRVX/FePi9s4C98dpcisUClOWRRsYGInZP6KyrLeMPii47P3QOatuwEa6P3GitjVQfuqcgPewjV90P3ytDWq0hxNekV0287wWIsoeAb3u+i7WPSFraSN2E7yzqkWDduuJg93Yggfh3EhYA+7QOYMo7WmTIp1Zm/4ln/lRaW1kc9YEGMU998TllsKVGr7knmxEQ0esfKzlFCERO+EquvzhSgXp7cm7kNv/qb03Z9PGYimok3DZ9as6Zr8DjtSKy8KHuuB03aTjv8ns05nn/wbOJmD7nh8Jn2JJBdAMFi4wUHWQRwORX1wWNhciTZWkyPiug5yp2oawVvImaDoOG/ze9XIadyQVpr4bVWFVvV61oczkk5RT96kEV64a64b3VcT4OTasHJUxZo/Nrf/GGyZ+/yX9btDexqFqi2v69CDVeE6QQHe9c/RxgGUcgH1d982d+6w9Ev+qMf5KhvElz9s8epsC07ofTP8SK8zzVwyy4S08c8Ee73tvnFC+y+JFAPSaBB7p+Nw/d99BbPMadVPOb8/M8NM+ppzMUycNzV6vG5PCjLxRfvQiszI1gBTFL74OWBNzcKFCty+tVgNyaQ3GQxNn5IJ2BOBZzolOSuSFTTZtHwcpq2QvQDJZ2zsf2kC6iWUyjihR17haMBqg8BH6y4PpBoKbH66ipEjRk8SMyMfziw+SiZBx1j6x1Ekh0jHgIhGUnAWW0cXwJPHVm2SuIsyPOeJWWoQ0o0zc3/HJBuIQKSHrAKBdLCA/wvEbG2dKo7eMy31wfzzaGnt71R6nbbpYL4NtTuGwJq9xRXNDQLNhPNphdne8W2km72aTKoS1xiRp3/ODblIfNNPYiSajN00U8RWgKaJ5DgnUR1kmMmkXdinTUj1YdICgl8s4IXF1qj997556h8OJLaMvwZIz0jAAAAA=", "a/white.png": "data:image/webp;base64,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"}
function tagImage(n,open){
 const markup=pic(n)
 const path=(localLooks?'/loreco-beta/app/previous/a/':'a/')+goods[n][3]
 if(productThumbs[path])return markup.replace('src="'+path+'"','src="'+productThumbs[path]+'"')
 return open?markup:markup.replace(' src=', ' data-src=')
}
// Public links contain only the route, the public catalogue id or a time offset.
const shopPath=(()=>{
 const shown=id=>!!posts[id]&&authorDesk.visible(id)&&!concealed.has(id)&&!isBlocked(posts[id][0])
 const available=(id,i)=>shown(id)&&Number.isInteger(i)&&!!goods[i]&&posts[id][3].includes(i)&&linked(id,i)
 const items=id=>shown(id)?posts[id][3].filter(i=>available(id,i)):[]
 const label=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
 const player=id=>main.querySelector('.watching video[data-id="'+id+'"]')||main.querySelector('video[data-id="'+id+'"]')
 const moment=(id,i)=>available(id,i)&&isClip(id)?authorDesk.productTime(id,i):null
 function jumpButton(id,i,small=false){
  const start=moment(id,i)
  if(start==null)return ''
  const title='Смотреть с '+label(start)
  return btn('showAt:'+id+':'+i,icon('play')+(small?label(start):title),small?'stamp':'inScene',title+' · '+goods[i][1])
 }
 function tag(id,i,html){
  const jump=jumpButton(id,i,true)
  return jump?'<div class="timedTag">'+html+jump+'</div>':html
 }
 function playAt(id,i){
  const t=moment(id,i)
  if(t==null)return
  const v=player(id)
  if(dlg.open){stopSheetExit();dlg.close()}
  closeClipGoods(id)
  paused.delete(id);positions.set(id,t)
  if(!v){go('video:'+id);return}
  if(!v.closest('.watching'))v.scrollIntoView({block:'center',behavior:'instant'})
  if(v.readyState>=1&&Number.isFinite(v.duration))v.currentTime=Math.min(t,Math.max(0,v.duration-.08))
  v.parentElement.classList.add('watching')
  attemptPlay(v,true)
 }
 function actions(id,i){
  const jump=jumpButton(id,i)
  return jump?'<div class="fromClip">'+jump+'</div>':''
 }
 function quick(i){
  const id=source?.route===route?source.id:null
  return id!=null&&!responseOrigin&&available(id,i)?actions(id,i):''
 }
 function attach(id){
  const i=questionDraft.get(id)
  if(!available(id,i)){questionDraft.delete(id);return ''}
  return '<div class="questionTag">'+pic(i)+'<span><small>Вопрос о товаре</small><b>'+esc(goods[i][1])+'</b></span>'+ico('noSku:'+id,'close','Убрать товар из вопроса')+'</div>'
 }
 function comment(id,index){
  const i=questionItems[id+':'+index]
  if(!Number.isInteger(i))return ''
  if(!available(id,i))return '<small>Товар больше недоступен</small>'
  return btn('questionSku:'+id+':'+index,pic(i)+'<span>'+esc(goods[i][1])+'<strong>'+skuLabel(i)+'</strong></span>'+icon('forward'),'replySku askedSku')
 }
 function openQuestion(id,index){
  const i=questionItems[id+':'+index]
  if(!available(id,i))return
  rememberResponse(id,dialogue.signed(id,index))
  source={id,ref:captureRef(id,i),route,y:main.scrollTop,stack:stack.slice()}
  sheetProduct(i)
 }
 function choices(id,select=false){
  const list=items(id)
  const body=list.map(i=>'<div class="linkedChoice">'+btn((select?'sendSku:':'seeSku:')+id+':'+i,pic(i)+'<span><b>'+esc(goods[i][1])+'</b><small>'+esc(brands[goods[i][0]])+' · '+skuLabel(i)+'</small></span>'+icon('forward'),'linkedRow')+(select?'':actions(id,i))+'</div>').join('')
  panel(select?'Какой товар отправить?':'Товары из публикации',body||'<p>Эти товары больше недоступны.</p>',select?'shareBack:'+id:'')
 }
 let sharing=null
 function share(id,parent='',restore=false){
  if(!shown(id)||authorDesk.local(id))return shareLink((isClip(id)?'video:':'post:')+id)
  const movie=isClip(id),list=items(id)
  if(!restore||sharing?.id!==id)sharing={id,parent,time:Math.max(0,Math.floor(player(id)?.currentTime||0))}
  const row=(kind,t,k)=>btn(kind+':'+id,icon(k)+'<span>'+t+'</span>'+icon('forward'),'sendRow')
  panel('Поделиться','<div class="sendChoices">'+row('sendWhole',movie?'Весь ролик':'Вся публикация','share')+
   (movie?row('sendTime','С момента '+label(sharing.time),'play'):'')+
   (list.length?row('sendOne','Выбрать товар','bag')+row('sendSet','Все товары · '+list.length,'save'):'')+'</div>',sharing.parent)
 }
 function send(k,id,i){
  if(!shown(id)||authorDesk.local(id)||sharing?.id!==id)return
  const parent='shareBack:'+id
  const routeKey=(isClip(id)?'video:':'post:')+id
  if(k==='sendWhole')return shareLink(routeKey,parent)
  if(k==='sendOne')return choices(id,true)
  if(k==='sendSku')return available(id,i)?shareLink('item:'+i,'sendOne:'+id,captureRef(id,i)):choices(id,true)
  const time=k==='sendTime'
  if(time&&!isClip(id)||!time&&!items(id).length)return
  const url=location.origin+location.pathname+'#'+routeKey+(time?'?t='+sharing.time:'?products=all')
  showProfileLink(time?'Ролик с '+label(sharing.time):'Все товары из публикации',url,time?'Ролик откроется с выбранного момента.':'Откроется список вещей из публикации.',parent)
 }
 function incoming(){
  if(creditPath.incoming())return true
  const m=/^#(video|post):(0|[1-9]\d*)\?(t=(0|[1-9]\d{0,4})|products=all)$/.exec(location.hash)
  if(!m)return false
  const id=+m[2],time=m[4]!==undefined
  if(!shown(id)||authorDesk.local(id)||isClip(id)!==(m[1]==='video')||time&&!isClip(id))return false
  if(time){positions.set(id,+m[4]);paused.delete(id)}
  go(m[1]+':'+id)
  if(!time)choices(id)
  return true
 }
 function handle(a){
  const [k,n,x]=a.split(':'),id=+n,i=+x
  switch(k){
   case 'showAt':playAt(id,i);break
   case 'noSku':questionDraft.delete(id);thread(id,true);break
   case 'questionSku':openQuestion(id,i);break
   case 'allSku':choices(id);break
   case 'seeSku':if(available(id,i)){source={id,ref:captureRef(id,i),route,y:main.scrollTop,stack:stack.slice()};sheetProduct(i)}break
   case 'shareBack':share(id,'',true);break
   case 'sendWhole':case 'sendTime':case 'sendOne':case 'sendSet':case 'sendSku':send(k,id,i);break
   default:return false
  }
  return true
 }
 return {available,attach,comment,tag,quick,share,incoming,handle}
})()
function things(id){
 const offers=isClip(id)&&!authorDesk.local(id)?window.lorecoOffers:null
 const ids=offers?[...new Set(posts[id][3])].filter(n=>offers[n]&&goods[n]):posts[id][3],open=expandedPosts.has(id)
 if(!ids.length)return ''
 const cards=ids.map(n=>{
  const offer=offers?.[n]
  if(offer){
   const body=tagImage(n,open)+'<span>'+esc(offer.label)+'</span><b>'+esc(offer.price)+'</b>'
   return shopPath.tag(id,n,btn('quick:'+n,body,'tag',offer.title+', '+offer.price))
  }
  const analog=authorDesk.isAnalog(id,n),removed=skus[n]?.removed,enabled=removed||linked(id,n)
  const body=tagImage(n,open)+'<span>'+(analog?'Аналог':shortNames[n])+'</span><b>'+(enabled?skuLabel(n):'Недоступно')+'</b>'
  const tile=btn((removed?'item:':'quick:')+n,body,'tag',(analog?'Аналог · ':'')+goods[n][1])
  return shopPath.tag(id,n,enabled?tile:tile.replace('<button','<button disabled'))
 }).join('')
 const toggle=btn('reveal:'+id,icon(open?'close':'bag')+(open?'':countBadge(ids.length)),'reveal',open?'Скрыть товары':'Показать товары, '+quantity(ids.length))
 return '<div class="goodsLayer '+(open?'open':'')+'" data-list="'+id+'"><div class="goodsRow" '+(open?'':'inert')+'>'+cards+'</div>'+
  toggle.replace('<button','<button aria-expanded="'+open+'"')+'</div>'
}
function videoTag(id){
 const media=authorDesk.asset(id)
 if(media)return '<video muted playsinline loop preload="none" data-id="'+id+'" data-path="'+media.src+'" poster="'+media.cover+'" aria-label="'+esc(posts[id][2])+'"></video>'+btn('ccAudio:'+id,'Включить звук','ccAudio')
 const path=(localLooks && posts[id][1].startsWith('look-')?'/loreco-beta/app/previous/a/':'a/')+posts[id][1]
 return '<video muted playsinline loop preload="none" data-id="'+id+'" data-path="'+path+'" poster="'+(reelCovers[path]||path.replace('.mp4','.jpg'))+'" aria-label="'+esc(posts[id][2])+'"></video>'+btn('ccAudio:'+id,'Включить звук','ccAudio')+(reelCovers[path]?'<img class="firstFrame" alt="" src="'+reelCovers[path]+'">':'')
}
function seekMarkup(){return '<div class="reelSeek" role="slider" tabindex="0" aria-label="Перемотка ролика" aria-valuemin="0" aria-valuenow="0"><span class="seekTrack"><i></i></span><output aria-hidden="true" aria-live="off"></output></div>'}
function post(id){
 if(!authorDesk.visible(id)||concealed.has(id))return '<article class="entry" data-post="'+id+'">'+hiddenNotice(id)+'</article>'
 const [,file,caption]=posts[id],clip=isClip(id)
 const credit='<div class="credit">'+authorButton(id,authorDesk.local(id)?(vault.active?'В закрытом профиле':'Только на устройстве'):clip?(authorDesk.inspiration.song(id)?'Видео':'Видео · Без звука'):feedOrder.indexOf(id)>21?'Вчера':(feedOrder.indexOf(id)+2)+' ч назад')+ico('more:'+id,'more','Меню публикации')+'</div>'
 const body=clip?videoTag(id)+btn('video:'+id,icon('play'),'playZone','Открыть ролик на весь экран')+credit:authorDesk.photoDeck(id)||scene(id)
 return '<article class="entry" data-post="'+id+'">'+(clip?'':credit)+'<div class="mediaBox '+(clip?'inlineClip':'')+'">'+body+authorDesk.postInk(id)+things(id)+'</div><div class="bar">'+actions(id)+'</div>'+authorDesk.inspiration.credit(id)+'<p class="caption">'+authorDesk.taggedCaption(caption,id)+'</p></article>'
}
function timeline(sub){
 const ids=authorDesk.list(sub?feedOrder:recommendations.list()).filter(recommendations.allowed).filter(id=>!sub||(following.has('author:'+posts[id][0])||posts[id][3].some(n=>following.has('brand:'+goods[n][0]))))
 return '<header class="mast">'+authorDesk.shortcut('photo')+btn('feed','Для вас',sub?'':'sel')+btn('subs','Подписки',sub?'sel':'')+ico('search','search','Поиск','find')+'</header>'+
 (ids.map(post).join('')||(sub?suggestAuthors(true):'<div class="pad"><h2>Всё скрыто</h2>'+btn('hiddenList','Вернуть публикации','soft')+'</div>'))
}
function reelCorner(){
 const from=stack.at(-1)?.[0]?.split(':')[0]
 const label=({author:'Вернуться к блогеру',brand:'Вернуться к бренду',account:'Вернуться в профиль',catalog:'Вернуться к результатам',item:'Вернуться к товару',post:'Вернуться к публикации'})[from]
 return label?ico('back','back',label):ico('search','search','Поиск')
}
function film(id){
 if(!authorDesk.visible(id)||concealed.has(id))return '<section class="slide" data-post="'+id+'">'+hiddenNotice(id,true)+'</section>'
 return '<section class="slide" data-post="'+id+'">'+videoTag(id)+authorDesk.postInk(id)+btn('play',icon('play'),'playZone','Пауза или воспроизведение')+
 seekMarkup()+'<div class="clipTop">'+(reelCorner())+'<b>Ролики</b>'+authorDesk.shortcut('video')+ico('more:'+id,'more','О видео')+'</div><div class="rail">'+actions(id,true)+'</div>'+
 '<div class="storyText '+(expandedPosts.has(id)?'lift':'')+'"><div class="clipIdentity">'+authorButton(id)+followClip(id)+'</div><div class="captionLine"><p>'+authorDesk.taggedCaption(posts[id][2],id)+'</p><button type="button" class="captionToggle" aria-expanded="false" hidden>ещё</button></div>'+authorDesk.inspiration.credit(id)+'</div>'+things(id)+'</section>'
}
function toggleThings(id,trigger){
 const open=!expandedPosts.has(id)
 if(open)expandedPosts.add(id);else expandedPosts.delete(id)
 for(const layer of main.querySelectorAll('.goodsLayer[data-list="'+id+'"]')){
  const row=layer.querySelector('.goodsRow'),button=layer.querySelector('.reveal')
  const count=row.childElementCount
  layer.classList.toggle('open',open)
  row.inert=!open
  if(open){
   for(const image of row.querySelectorAll('img[data-src]')){
    image.src=image.dataset.src
    image.removeAttribute('data-src')
   }
  }
  if(open){arrangeThings(layer,row,id);row.scrollLeft=0}
  button.innerHTML=icon(open?'close':'bag')+(open?'':countBadge(count))
  button.setAttribute('aria-expanded',String(open))
  button.setAttribute('aria-label',open?'Скрыть товары':'Показать товары, '+quantity(count))
  if(open)layer.parentNode.querySelector('.captionLine')?.collapseDescription?.()
  layer.parentNode.querySelector('.storyText')?.classList.toggle('lift',open)
  if(trigger===button)(open?row.querySelector('.tag'):button)?.focus({preventScroll:true})
 }
}
const replyTarget=new Map(),commentLikes=new Set(),replyTo={}
function commentRows(id,messages){
 const early=initialComments[id]?.length||0
 if(!discussionCount(id))return ''
 const state=dialogue.state()
 state.owner=authorDesk.ownPost(id)
 const rows=messages.map(([name,text],index)=>{
  if(excludedComment(id,index))return '<section class="noteRow" hidden style="display:none"></section>'
  const code=id+':'+index,own=index>=early
  const parent=replyTo[code]??((id===0||id===5)&&index===1?0:undefined)
  const on=commentLikes.has(code)
  const avatar=own?myAvatar('ava'):img(faces[Math.max(0,authors.findIndex(a=>a.startsWith(name+' ')))],'ava')
  const byAuthor=!own&&authors[posts[id][0]].startsWith(name+' ')
  return '<section tabindex="-1" data-note="'+code+'" class="noteRow'+(parent!==undefined?' nestedNote':'')+'">'+
   (own||!authors.some(a=>a.startsWith(name+' '))?'<span class="noteAvatar">'+(own?avatar:'<span class="ava initials">'+esc(name[0])+'</span>')+'</span>':btn('author:'+authors.findIndex(a=>a.startsWith(name+' ')),avatar,'noteAvatar',name))+
   '<div>'+dialogue.badge(state,id,index)+(messages[parent]&&!excludedComment(id,parent)?btn('quote:'+id+':'+parent,'В ответ · '+esc(messages[parent][0]),'quoted'):'')+
   '<p><b>'+esc(name)+'</b>'+(byAuthor?'<small>Автор</small>':'')+'<br>'+dialogue.format(text,state.h)+'</p>'+
   shopPath.comment(id,index)+btn('reply:'+code,'Ответить','replyButton')+btn('noteMenu:'+code,'Ещё','replyButton flagComment','Действия с комментарием')+belowComment(id,own?index-early:-index-1,state)+'</div>'+
   '<button type="button" class="noteHeart" aria-label="Нравится комментарий" aria-pressed="'+on+'" data-a="noteLike:'+code+'">'+icon(on?'heart-on':'heart')+'</button></section>'
 })
 return dialogue.sort(state,id,rows)
}
function noteGestures(log){
 let press=null,last=null,timer
 function cancel(){
  clearTimeout(timer)
  if(press){
   press.row.style.transform=''
   press.row.classList.remove('noteDragging','noteReady')
  }
  press=null
 }
 const rowOf=e=>!e.target.closest('button,a,input,textarea,video,summary')&&e.target.closest('.noteRow[data-note]')
 // Replacing the sheet while a finger is still down can retarget its click
 // to the backdrop. Suppress that release only, never a new tap or keyboard event.
 function guardRelease(){
  const ac=new AbortController(),options={capture:true,signal:ac.signal}
  const stop=()=>ac.abort()
  window.addEventListener('pointerdown',stop,options)
  window.addEventListener('blur',stop,{signal:ac.signal})
  window.addEventListener('pointercancel',stop,options)
  window.addEventListener('pointerup',()=>setTimeout(stop,450),options)
  window.addEventListener('click',e=>{
   if(e.detail&&e.isTrusted){e.preventDefault();e.stopImmediatePropagation()}
   stop()
  },options)
 }
 function open(row){
  if(press)guardRelease()
  cancel();last=null
  if(!row.isConnected)return
  if(!reduced.matches)try{navigator.vibrate?.(10)}catch{}
  act('noteMenu:'+row.dataset.note)
 }
 log.oncontextmenu=e=>{
  const row=rowOf(e)
  if(row){e.preventDefault();open(row)}
 }
 log.onpointerdown=e=>{
  cancel()
  const row=rowOf(e)
  if(!row||!e.isPrimary||e.button!==0||e.clientX<20)return
  press={row,x:e.clientX,y:e.clientY,id:e.pointerId}
  timer=setTimeout(()=>open(row),510)
 }
 log.onpointermove=e=>{
  if(!press||e.pointerId!==press.id)return
  const x=e.clientX-press.x,y=Math.abs(e.clientY-press.y)
  if(!press.horizontal){
   if(Math.max(Math.abs(x),y)<9)return
   clearTimeout(timer)
   if(x<0||y>x*.68)return cancel()
   press.horizontal=true;last=null
   log.setPointerCapture(e.pointerId)
   press.row.classList.add('noteDragging')
  }
  press.ready=x>=58&&y<68
  press.row.classList.toggle('noteReady',press.ready)
  if(!reduced.matches)press.row.style.transform='translateX('+Math.min(80,Math.max(0,x))+'px)'
 }
 log.onpointerup=e=>{
  if(!press||press.id!==e.pointerId)return
  const {row,ready,horizontal,x,y}=press,code=row.dataset.note
  cancel()
  if(horizontal){
   if(ready&&e.clientX-x>=58&&Math.abs(e.clientY-y)<68)act('reply:'+code)
   return
  }
  if(Math.hypot(e.clientX-x,e.clientY-y)>10)return
  if(last?.row===row&&e.timeStamp-last.t<310&&Math.hypot(x-last.x,y-last.y)<28){
   last=null
   const heart=row.querySelector('.noteHeart')
   if(heart.getAttribute('aria-pressed')!=='true')act('noteLike:'+code,heart)
   if(!reduced.matches&&heart.isConnected)heart.animate([{transform:'scale(1)'},{transform:'scale(1.25)'},{transform:'scale(1)'}],{duration:210})
  }else last={row,t:e.timeStamp,x,y}
 }
 log.onpointercancel=cancel
 log.addEventListener('scroll',()=>{last=null;cancel()},{passive:true})
}
function commentAction(a,b){
 const [k,p,n]=a.split(':'),id=+p,index=+n
 if(k==='quote'){
  dialogue.show(id,index)
 }else if(k==='reply'||k==='cancelReply'){
  const y=dlg.querySelector('.messages').scrollTop
  const draft=dlg.querySelector('.discussion textarea').value
  if(draft)drafts.set(id,draft);else drafts.delete(id)
  if(k==='reply'){questionDraft.delete(id);replyTarget.set(id,index)}else replyTarget.delete(id)
  thread(id)
  dlg.querySelector('.messages').scrollTop=y
  dlg.querySelector('textarea').focus({preventScroll:true})
  storeSocial()
 }else if(k==='noteLike'){
  const code=p+':'+n
  if(!signedIn){beginAccess(a);return true}
  const on=!commentLikes.has(code)
  if(on)commentLikes.add(code);else commentLikes.delete(code)
  if(!b){
   thread(id)
   b=dlg.querySelector('[data-a="'+a+'"]')
   if(b)b.closest('section').scrollIntoView({block:'nearest'})
  }
  if(b){b.setAttribute('aria-pressed',on);b.innerHTML=icon(on?'heart-on':'heart')}
  storeSocial()
 }else return false
 return true
}
function threadMessages(id){
 return [...(initialComments[id]||[]),...(comments[id]||[]).map(t=>[displayName(),t])]
}
// События другой вкладки обновляют список, но не меняют ввод и адресата ответа.
function refreshOpenThread(){
 const form=dlg.querySelector('.discussion[data-thread]')
 if(!form)return
 const id=+form.dataset.thread,messages=threadMessages(id),log=dlg.querySelector('.messages')
 const y=log.scrollTop,active=document.activeElement
 const focus=log.contains(active)&&active.dataset.a
 dlg.querySelector('#sheetTitle').textContent='Комментарии · '+discussionCount(id)
 log.innerHTML=commentRows(id,messages)||'<p>Оставьте первый комментарий</p>'
 log.scrollTop=y
 if(focus)log.querySelector('[data-a="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
}
// Preserve the form and draft while switching between reading and writing.
function bindComposer(form,field){
 const log=dlg.querySelector('.messages')
 const state=new AbortController()
 const {signal}=state
 const viewport=window.visualViewport
 const update=()=>{
  if(!form.isConnected||!dlg.open){state.abort();return}
  const r=dev.getBoundingClientRect()
  const visible=viewport&&viewport.scale===1?viewport:null
  const bottom=visible?Math.min(r.bottom,visible.height+visible.offsetTop):r.bottom
  const room=bottom-Math.max(r.top,visible?.offsetTop||0)
  form.classList.toggle('shortForm',room<305)
  dlg.style.setProperty('--thread-inset',Math.max(0,r.bottom-bottom)+'px')
  dlg.style.setProperty('--thread-room',Math.max(0,room)+'px')
  form.classList.toggle('tight',room<490)
  if(form.classList.contains('writing')&&room<490)dlg.scrollTop=dlg.scrollHeight
 }
 const open=()=>{
  form.classList.add('writing')
  update()
 }
 form.addEventListener('focusin',open)
 form.addEventListener('focusout',()=>{
  setTimeout(()=>{
   if(!form.isConnected||form.contains(document.activeElement))return
   form.classList.remove('writing')
   update()
  },120)
 })
 log.addEventListener('pointerdown',e=>{
  if(!e.target.closest('button')&&form.contains(document.activeElement))document.activeElement.blur()
 })
 field.addEventListener('input',open)
 window.addEventListener('resize',update,{signal})
 viewport?.addEventListener('resize',update,{signal})
 viewport?.addEventListener('scroll',update,{signal})
 const observer=new MutationObserver(()=>{if(!form.isConnected||!dlg.open)state.abort()})
 observer.observe(dlg,{childList:true,attributes:true,attributeFilter:['open']})
 signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
 update()
}
function thread(id,restore=false,posted=false){
 const messages=threadMessages(id)
 const target=replyTarget.get(id),recipient=excludedComment(id,target)?null:messages[target]
 const replying=recipient?'<div class="replying">В ответ · '+esc(recipient[0])+ico('cancelReply:'+id,'close','Отменить ответ')+'</div>':''
 panel('Комментарии · '+discussionCount(id),'<div class="messages" role="log">'+(commentRows(id,messages)||'<p>Оставьте первый комментарий</p>')+'</div><form class="discussion">'+replying+shopPath.attach(id)+
 '<label class="messageLabel"><textarea aria-label="Комментарий" required name="message" rows="1" maxlength="500" placeholder="'+(questionDraft.has(id)?'Задайте вопрос':'Написать комментарий')+'">'+esc(drafts.get(id)||'')+'</textarea></label>'+
 '<small role="status">'+(posted?'Видно только вам':restore&&drafts.get(id)?'Черновик восстановлен':signedIn?'Видно только вам':'Для публикации потребуется вход')+'</small>'+
 btn('send',icon('share'),'cta sendComment',signedIn?'Опубликовать комментарий':'Войти и продолжить')+'</form>')
 const form=dlg.querySelector('form'),field=form.elements.message
 form.dataset.thread=id
 bindComposer(form,field)
 noteGestures(dlg.querySelector('.messages'))
 const input=()=>{
  if(recipient)replyTarget.set(id,target);else replyTarget.delete(id)
  const text=field.value
  if(text)drafts.set(id,text);else drafts.delete(id)
  form.querySelector('.cta').disabled=!text.trim()
  storeSocial()
 }
 field.oninput=()=>{input();form.querySelector('[role=status]').textContent=signedIn?'Видно только вам':'Для публикации потребуется вход'}
 input()
 if(restore||posted){
  const log=dlg.querySelector('.messages')
  log.scrollTop=posted?log.scrollHeight:0
  if(restore){field.focus({preventScroll:true});field.setSelectionRange(field.value.length,field.value.length)}
  if(dlg.scrollHeight>dlg.clientHeight)dlg.scrollTop=dlg.scrollHeight
 }
 form.onsubmit=e=>{
  e.preventDefault()
  const t=field.value.trim()
  if(!t||!form.isConnected)return
  if(!signedIn){input();beginAccess('comment:'+id);return}
  if(questionDraft.has(id)){
   const i=questionDraft.get(id)
   if(!shopPath.available(id,i)){form.querySelector('[role=status]').textContent='Товар недоступен. Уберите его из вопроса.';return}
   questionItems[id+':'+threadMessages(id).length]=i
   questionDraft.delete(id)
  }
  if(recipient)replyTo[id+':'+threadMessages(id).length]=target
  replyTarget.delete(id)
  ;(comments[id]??=[]).push(t)
  drafts.delete(id)
  thread(id,false,true)
  syncClips()
  const bar=main.querySelector('[data-post="'+id+'"] .bar')
  if(bar)bar.innerHTML=actions(id)
 }
}
// Feedback belongs to the current action, not to the floating product controls.
function bookmarkFeedback(bar,on){
 if(!bar)return
 dev.querySelector('.bookmarkFeedback')?.remove()
 const note=document.createElement('span')
 note.className='bookmarkFeedback'
 note.setAttribute('role','status')
 note.setAttribute('aria-live','polite')
 bar.insertBefore(note,bar.lastElementChild)
 note.textContent=on?'Сохранено':'Убрано'
 setTimeout(()=>note.remove(),1450)
}
function mediaAction(a,b,keyboard){
 const [k,n,z]=a.split(':'),id=Number(n)
 switch(k){
  case 'reveal':if(!expandedPosts.has(id))betaPath.event('bag');toggleThings(id,keyboard?b:null);break
  case 'talk':thread(id);break
  case 'clipFollow':{
    const target='author:'+id
    if(changeFollow(target,!following.has(target))){
     const focused=document.activeElement===b
     refreshFollows()
     if(focused)main.querySelector('.watching .clipFollow')?.focus({preventScroll:true})
    }
    break
  }
  case 'like':case 'save':{
    const set=k==='like'?likes:saved
    if(set.has(id))set.delete(id);else set.add(id)
    const bar=main.querySelector('[data-post="'+id+'"] :is(.rail,.bar)')
    if(route.startsWith('video:'))syncClips(a);else if(bar)bar.innerHTML=actions(id)
    const current=route.startsWith('video:')?main.querySelector('.watching .rail'):bar
    reactMotion(current?.querySelector('[data-a="'+a+'"]'),k,set.has(id))
    if(k==='save')bookmarkFeedback(current,set.has(id))
    if(dlg.open)slideOut()
    break
  }
  case 'play':{
    const v=b.parentNode.querySelector('video'),num=+v.dataset.id
    if(v.error||v.parentElement.matches('.failed,.retrying')){retryVideo(v);break}
    if(!v.parentNode.classList.contains('watching'))watch(v,true)
    if(v.paused){paused.delete(num);attemptPlay(v,true)}
    else{positions.set(num,v.currentTime);paused.add(num);currentPlayer?.reveal();v.pause()}
    break
  }
  case 'next':case 'prev':currentPlayer?.step(k==='next'?1:-1);break
  default:return false
 }
 return true
}
// The small covers are available before the first network request for a movie.
const reelCovers={"a/peonies.mp4": "data:image/jpeg;base64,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", "a/brew.mp4": "data:image/jpeg;base64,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", "a/bouquet.mp4": "data:image/jpeg;base64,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"}
const movies=(()=>{
 const key='loreco.video-quality'
 const options={auto:'Автоматически',low:'Экономия трафика',high:'Оригинал'}
 let mode='auto',slowUntil=0
 try{const value=guestFrameLocal.getItem(key);if(Object.hasOwn(options,value))mode=value}catch{}
 const connection=navigator.connection
 const resource=performance.getEntriesByType('resource').find(r=>/\/beta-[a-f0-9]+\.js/.test(r.name))
 const elapsed=resource?.responseEnd-resource?.responseStart
 // Cached scripts are not a measurement of current bandwidth.
 const measured=resource?.transferSize&&elapsed>0&&resource.encodedBodySize>0?resource.encodedBodySize*.008/elapsed:0
 const recent=Date.now()+60000
 if(measured&&measured<4)slowUntil=recent
 const weak=()=>!!(connection?.saveData||(!(measured&&Date.now()<recent)&&(/^(slow-2g|2g|3g)$/.test(connection?.effectiveType)||(connection?.downlink>0&&connection.downlink<4)))||Date.now()<slowUntil)
 const limited=()=>mode==='low'||weak()
 function source(path){
  return reelCovers[path]&&(mode==='low'||mode==='auto'&&weak())?path.replace('.mp4','-low21.mp4'):path
 }
 function reset(v){
  clearTimeout(v.bufferTimer)
  clearTimeout(v.hintTimer)
  v.parentElement?.classList.remove('buffering')
 }
 function active(v){
  return v.isConnected&&v.parentElement.classList.contains('watching')&&!document.hidden&&!main.hidden&&(!dlg.open||reelSheetActive(v))
 }
 function detach(v){
  reset(v)
  if(v.readyState>0&&!v.seeking)positions.set(+v.dataset.id,v.currentTime)
  v.pause()
  v.classList.remove('frameReady')
  v.removeAttribute('src')
  v.load()
 }
 function replace(v){
  detach(v)
  videoStatus(v,'')
  if(active(v))attemptPlay(v)
 }
 function recover(v){
  if(mode!=='auto'||!reelCovers[v.dataset.path]||v.getAttribute('src')!==v.dataset.path||!active(v)||paused.has(+v.dataset.id))return false
  slowUntil=Date.now()+120000
  for(const sibling of main.querySelectorAll('video[src]'))if(sibling!==v&&!active(sibling))detach(sibling)
  replace(v)
  return true
 }
 function waiting(v){
  reset(v)
  const t=v.currentTime
  const stalled=()=>active(v)&&!v.paused&&v.currentTime<=t+.05&&v.readyState<3
  v.hintTimer=setTimeout(()=>{if(stalled())v.parentElement.classList.add('buffering')},550)
  v.bufferTimer=setTimeout(()=>{
   if(!stalled()||recover(v))return
   v.bufferTimer=setTimeout(()=>{
    if(!stalled())return
    v.pause()
    videoStatus(v,'failed')
   },21000)
  },2200)
 }
 function select(value){
  if(!Object.hasOwn(options,value))return
  mode=value
  try{guestFrameLocal.setItem(key,value)}catch{}
  for(const v of main.querySelectorAll('video[src]')){
   if(!reelCovers[v.dataset.path])continue
   if(v.getAttribute('src')!==source(v.dataset.path)||v.error)replace(v)
   else if(!active(v)&&limited())detach(v)
  }
 }
 window.addEventListener('online',()=>{
  for(const v of main.querySelectorAll('.watching video')){
   if(active(v)&&!paused.has(+v.dataset.id)&&(v.error||v.parentElement.classList.contains('failed')))retryVideo(v)
  }
 })
 return {options,get mode(){return mode},limited,source,reset,recover,waiting,select,detach}
})()
function prepare(v){
 if(v.getAttribute('src')||!v.isConnected)return Promise.resolve()
 const id=Number(v.dataset.id)
 v.muted=true
 v.preload='auto'
 v.onloadedmetadata=()=>{const t=positions.get(id)||0;if(t&&t<v.duration)v.currentTime=t}
 // iOS can hide the native poster as soon as play() is requested.
 const showFrame=()=>{
  if(v.readyState>=2&&v.getAttribute('src'))v.classList.add('frameReady')
 }
 v.onloadeddata=()=>{
  if(v.requestVideoFrameCallback)v.requestVideoFrameCallback(showFrame)
  if(v.paused||!v.requestVideoFrameCallback)requestAnimationFrame(showFrame)
 }
 // Keep the last decoded position even when a broken request resets currentTime to zero.
 v.ontimeupdate=()=>{
  if(v.readyState>=2&&!v.seeking&&v.currentTime>0&&v.parentElement?.classList.contains('watching'))
   positions.set(id,v.currentTime)
 }
 v.onwaiting=()=>movies.waiting(v)
 v.onplaying=()=>{
  requestAnimationFrame(()=>requestAnimationFrame(showFrame))
  videoStatus(v,'')
  v.parentElement?.classList.remove('paused')
 }
 v.onpause=()=>{
  movies.reset(v)
  if(v.parentElement?.classList.contains('watching')&&paused.has(id))v.parentElement.classList.add('paused')
 }
 v.onerror=()=>{
  if(v.currentTime>0&&Number.isFinite(v.currentTime))positions.set(id,v.currentTime)
  if(v.error&&v.getAttribute('src')&&!movies.recover(v)){
   v.classList.remove('frameReady')
   videoStatus(v,'failed')
  }
 }
 v.src=movies.source(v.dataset.path)
 return Promise.resolve()
}
function stopVideo(v){
 movies.reset(v)
 if(movies.limited()&&v.getAttribute("src")&&v.networkState===2&&reelCovers[v.dataset.path])return movies.detach(v)
 if(v.readyState>0&&!v.paused)positions.set(+v.dataset.id,v.currentTime)
 v.pause()
}
// Keep the current player and its timeline when a bottom sheet moves in.
function reelSheetActive(v){
 return dlg.open && (sheetClip===v || (route.startsWith('video:') && v.closest('.slide')?.classList.contains('watching')))
}
function fitReelVideo(){
 if(!dlg.open||!sheetClip?.isConnected)sheetClip=null
 const v=sheetClip||main.querySelector('.slide.watching video')
 dev.classList.toggle('inlineSheet',!!sheetClip)
 if(sheetClip&&!sheetClip.parentNode.classList.contains('watching')){
  for(const prior of main.querySelectorAll('.inlineClip.watching video'))watch(prior,false)
  watch(sheetClip,true)
 }
 const active=!!v&&reelSheetActive(v)&&!dlg.classList.contains('leaving')
 dev.classList.toggle('reelSheet',!!active)
 if(!active)return
 // panel() has already measured the target height. Ignore intermediate animation frames.
 if(dlg.getAnimations().some(a=>a.id==='sheet-height'&&a.playState==='running'))return
 const top=dev.querySelector('.status')?.offsetHeight ? 52 : Math.max(8,parseFloat(getComputedStyle(dev).getPropertyValue('--safeTop'))||0)
 const host=sheetClip?dev:main
 const room=Math.max(1,host.clientHeight-dlg.offsetHeight-top-3)
 const ratio=v.videoWidth&&v.videoHeight?v.videoWidth/v.videoHeight:9/16
 const h=Math.min(room,main.clientWidth/ratio)
 v.style.setProperty('--miniHeight',h+'px')
 v.style.setProperty('--miniWidth',h*ratio+'px')
 const offset=sheetClip?dev.getBoundingClientRect().top-v.parentNode.getBoundingClientRect().top:0
 v.style.setProperty('--miniY',(offset+top+(room-h)/2)+'px')
}

function videoStatus(v,status){
 movies.reset(v)
 const host=v.parentElement,button=host?.querySelector('.playZone')
 if(!button)return
 host.classList.toggle('failed',status==='failed')
 host.classList.toggle('retrying',status==='retrying')
 button.setAttribute('aria-busy',String(status==='retrying'))
 button.setAttribute('aria-label',status==='retrying'?'Загружаем…':status==='failed'?'Повторить загрузку':
  host.classList.contains('slide')?'Пауза или воспроизведение':'Открыть ролик на весь экран')
}
function retryVideo(v){
 if(!v||v.parentElement.classList.contains('retrying'))return
 const id=+v.dataset.id
 if(v.currentTime>0&&Number.isFinite(v.currentTime))positions.set(id,v.currentTime)
 paused.delete(id)
 videoStatus(v,'retrying')
 if(!v.parentElement.classList.contains('watching')){
  for(const other of main.querySelectorAll('.inlineClip.watching video'))watch(other,false)
  v.parentElement.classList.add('watching')
 }
 // WebKit may report paused=false even though the media request failed.
 v.load()
 v.play().catch(()=>{
  if(v.isConnected&&v.parentElement.classList.contains('retrying'))videoStatus(v,'failed')
 })
}
function attemptPlay(v,manual=false){
 const id=Number(v.dataset.id)
 if(window.lorecoCovered&&v.closest('.slide'))return
 if(!manual&&paused.has(id)){
  // Новый элемент после возврата должен загрузить сохранённый кадр без автозапуска.
  v.parentNode.classList.add('paused')
  prepare(v)
  return
 }
 prepare(v).then(()=>{
  if(!v.isConnected||main.hidden||(dlg.open&&!reelSheetActive(v))||document.hidden||!v.parentElement.classList.contains('watching'))return
  if((window.lorecoCovered&&v.closest('.slide'))||paused.has(id))return
  if(manual&&v.error)v.load()
  v.play().catch(error=>{
   // A delayed play() can reject after the user has swiped away or opened a sheet.
   if(error.name==='AbortError'||!v.isConnected||!v.paused||(dlg.open&&!reelSheetActive(v))||document.hidden)return
   if(error.name==='NotAllowedError' && !v.muted && currentPlayer && v.closest('.slide.watching') && !window.lorecoCovered && !paused.has(id)){
    currentPlayer.setSound(false)
    if(v.muted)return attemptPlay(v)
   }
   if(v.parentNode.classList.contains('watching'))v.parentNode.classList.add('paused')
  })
 })
}
function watch(v,yes){
 v.parentNode.classList.toggle('watching',yes)
 if(yes&&!document.hidden&&(!dlg.open||reelSheetActive(v))&&!main.hidden){if(v.paused)attemptPlay(v)}
 else stopVideo(v)
}
let sheetClip=null
function mountFeed(){
 for(const el of main.querySelectorAll('.inlineClip'))bindReelSeek(el)
 const videos=[...main.querySelectorAll('video')]
 let scheduled=0
 function adjust(){
  scheduled=0
  if(dlg.open&&sheetClip?.isConnected)return
  const r=main.getBoundingClientRect()
  let best=null,amount=0
  for(const v of videos){
   const rect=v.getBoundingClientRect(),visible=Math.min(rect.bottom,r.bottom-60)-Math.max(rect.top,r.top+50)
   if(visible<=0&&expandedPosts.has(+v.dataset.id))closeClipGoods(+v.dataset.id)
   if(visible>Math.min(rect.height,r.height-110)*.48&&visible>amount){best=v;amount=visible}
  }
  for(const v of videos)if((v===best)!==v.parentNode.classList.contains('watching'))watch(v,v===best)
 }
 function update(){if(!scheduled)scheduled=requestAnimationFrame(adjust)}
 main.addEventListener('scroll',update);window.addEventListener('resize',update);update()
 stopMedia=()=>{cancelAnimationFrame(scheduled);main.removeEventListener('scroll',update);window.removeEventListener('resize',update);videos.forEach(v=>{closeClipGoods(+v.dataset.id);stopVideo(v)})}
}
function closeClipGoods(id){
 if(expandedPosts.has(id))toggleThings(id)
}
// The caption and shopping rail must never share a hit target.
function bindDescription(slide) {
 const line=slide.querySelector('.captionLine')
 if(!line)return
 const text=line.querySelector('p'), toggle=line.querySelector('.captionToggle')
 function collapse(){
  line.classList.remove('expanded')
  toggle.textContent='ещё'
  toggle.setAttribute('aria-expanded','false')
  text.scrollTop=0
 }
 function measure(){
  if(!line.isConnected||!line.clientWidth||line.classList.contains('expanded'))return
  toggle.hidden=true
  toggle.hidden=text.scrollWidth<=text.clientWidth+1
 }
 line.collapseDescription=collapse
 collapse()
 toggle.onclick=e=>{
  e.preventDefault()
  e.stopPropagation()
  if(line.classList.contains('expanded')){collapse();measure();return}
  line.classList.add('expanded')
  toggle.setAttribute('aria-expanded','true')
  toggle.textContent='Свернуть'
 }
 measure()
 if(!line._measure){
  line._measure=new ResizeObserver(measure)
  line._measure.observe(line)
  document.fonts?.ready.then(measure)
 }
}
function mountReel(id,audible=window.lorecoSound===true){
 for(const j of clips)closeClipGoods(j)
 const track=main.querySelector('.track')
 const edge=reelEdge()
 const [,,role,index]=route.split(':'),scope=role?':'+role+':'+index:''
 const queue=role?profileData(role+':'+index).videos:clips.filter(j=>authorDesk.visible(j)&&(j===id||authorDesk.inFeed(j)&&recommendations.allowed(j)))
 const session=new window.LorecoReels.ReelSession(queue,id)
 track.classList.remove('immersive')
 session.audible=audible
 const page=delta=>session.at(delta)===undefined?'<div class="slide" inert aria-hidden="true"></div>':film(session.at(delta))
 track.innerHTML=[-1,0,1].map(page).join('')
 const height=()=>main.clientHeight
 const move=y=>{track.style.transform='translate3d(0,calc(-100% + '+y+'px),0)'}
 const reveal=()=>{session.reveal();track.classList.remove('immersive')}
 const dismissEnd=()=>track.querySelector('.reelEnd')?.remove()
 function sound(v,on){
  if(!v)return
  v.muted=!on
  const hasTrack=authorDesk.inspiration.song(Number(v.dataset.id))
  if(hasTrack){
   if(!on&&v.dataset.withSound)authorDesk.endTune()
   v.dataset.withSound=on?'yes':''
  }
  const control=v.parentElement.querySelector('.ccAudio')
  if(control){
   control.setAttribute('aria-label',on?'Выключить звук':'Включить звук')
   control.innerHTML='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24"><path fill="white" d="M2 9H6L12 4V20L6 15H2Z"/><path stroke="white" stroke-width="2" stroke-linecap="round" fill="none" d="'+(on?'M15 8Q18 12 15 16M18 5Q24 12 18 19':'M16 9L22 15M22 9L16 15')+'"/></svg>'
   control.setAttribute('aria-pressed',String(on))
  }
 }
 function showEnd(){
  if(track.querySelector('.reelEnd'))return
  block=0
  cancelMediaTap()
  const current=track.children[1]
  closeClipGoods(id)
  const options=window.LorecoReels.reelEndOptions(()=>{
   const first=session.ids[0]
   stopMedia()
   paused.delete(first);positions.set(first,0)
   route='video:'+first+scope
   rememberShoppingPage()
   mountReel(first,session.audible)
   track.children[1].querySelector('.playZone')?.focus({preventScroll:true})
  },()=>window.lorecoReturnToFeed())
  current.append(options)
  if(document.activeElement!==document.body)options.firstChild.focus({preventScroll:true})
 }
 let direction=0,queuedStep=0,motion=null,drag=null,block=0
 const select=()=>{
  for(const [index,slide] of [...track.children].entries()){
   const v=slide.querySelector('video')
   slide.inert=index!==1;slide.setAttribute('aria-hidden',index!==1?'true':'false')
   if(!v)continue
   watch(v,index===1)
   sound(v,index===1&&session.audible&&!window.lorecoCovered)
   if(index===1){
    bindDescription(slide)
    window.LorecoReels.bindReelCaptions(slide,v)
    bindReelSeek(slide)
    edge.follow(v)
    v.addEventListener('playing',()=>{
     const next=track.children[2]?.querySelector('video')
     if(track.isConnected&&v===track.children[1]?.querySelector('video')&&next&&!movies.limited())prepare(next)
    },{once:true})
   }
  }
 }
 function settle(dir,from=0,speed=0){
  if(motion||dlg.open)return
  if(dir&&session.at(dir)===undefined){
   if(dir>0)showEnd()
   move(0)
   return
  }
  if(dir){cancelMediaTap();dismissEnd()}
  if(!dir&&!from)return
  direction=dir
  const end=-dir*height(),distance=Math.abs(end-from)
  const duration=reduced.matches?0:dir?Math.max(138,Math.min(275,130+distance*.19)-Math.min(75,speed*35)):Math.min(200,120+distance*.25)
  const anim=track.animate([from,end].map(y=>({transform:'translate3d(0,calc(-100% + '+y+'px),0)'})),{duration,easing:'cubic-bezier(.22,.72,.22,1)',fill:'forwards'})
  motion=anim
  anim.onfinish=()=>{
   if(motion!==anim)return
   commit(dir)
   const next=queuedStep
   queuedStep=0
   if(next&&!drag&&!dlg.open)settle(next)
  }
 }
 function commit(dir){
   const active=document.activeElement
   const restore=dir&&track.children[1].contains(active)
   const action=active?.dataset.a?.split(':')[0]
   if(dir){
    const center=track.children[1],old=center.querySelector('video')
    cancelMediaTap()
    center.classList.remove('paused')
    sound(old,false)
    closeClipGoods(id)
    if(old){stopVideo(old);positions.set(id,0);if(old.readyState)old.currentTime=0}
    paused.delete(id)
    if(dir===1)track.append(track.firstElementChild);else track.prepend(track.lastElementChild)
    session.commit(dir)
    track.classList.toggle('immersive',session.forward>=3)
    id=session.at(0);route='video:'+id+scope;rememberShoppingPage()
    track.children[dir>0?2:0].outerHTML=page(dir)
   }
   move(0);motion.cancel();motion=null
   if(dir)select()
   if(restore&&!dlg.open){
    const slide=track.children[1]
    const same=[...slide.querySelectorAll('button[data-a]')].find(b=>action&&b.dataset.a.split(':')[0]===action&&!b.disabled&&!b.closest('[inert]')&&b.getClientRects().length)
    ;(same||slide.querySelector('.playZone')).focus({preventScroll:true})
   }
 }
 select()
 const start=e=>{
  if(wheelReturn)cancelWheelPreview()
  if(!e.isPrimary){if(drag)drag.allowTabs=false;return}
  if(dlg.open||e.button!==0||e.target.closest('.reelEnd'))return
  dismissEnd()
  if(e.target.closest('.reelSeek,.captionLine.expanded,.captionToggle'))return
  block=0
  // The moving player can put its audio button under the next swipe.
  // Keep taps on it, but transfer a real drag to the horizontal pager.
  drag={allowTabs:!motion&&e.clientX>=24&&e.clientX<=main.clientWidth-24&&!e.target.closest(".goodsRow,.rail,.clipTop,.reveal,.clipIdentity,.goodsLayer")&&(window.lorecoBuyerTabs||!e.target.closest(".ccAudio")),y:e.clientY,x:e.clientX,screenX:e.screenX,time:e.timeStamp,dy:0,base:0,velocity:0,pointer:e.pointerId}
 }
 const slide=e=>{
  if(!drag||drag.pointer!==e.pointerId)return
  const dy=e.clientY-drag.y
  if(!drag.moved){
   // Axis lock must use the same coordinates as move and release, even if
   // another page is still sliding under the new pointer.
   const dx=window.lorecoBuyerTabs?e.screenX-drag.screenX:e.clientX-drag.x
   if(Math.max(Math.abs(dx),Math.abs(dy))<8)return
   if(Math.abs(dx)>Math.abs(dy)){
    if(!drag.allowTabs||Math.abs(dx)<1.5*Math.abs(dy)||(!window.lorecoBuyerTabs&&dx<0)){drag=null;return}
    drag.horizontal=true
    cancelMediaTap()
   }
   drag.moved=true;track.setPointerCapture(e.pointerId)
  }
  if(drag.horizontal){
   // The iframe itself moves with the pointer, so clientX is no longer stable.
   const dx=window.lorecoBuyerTabs?e.screenX-drag.screenX:e.clientX-drag.x,dt=e.timeStamp-drag.time
   if(dt>0)drag.velocity=(dx-(drag.dx||0))/dt
   drag.dx=dx;drag.time=e.timeStamp
   if(window.lorecoBuyerTabs)window.lorecoTabSwipe?.({dx,dy,width:main.clientWidth,velocity:0,tracking:true})
   else if(!reduced.matches)track.style.translate=Math.max(-32,Math.min(32,dx*.21))+'px 0'
   return
  }
  if(!drag.vertical){
   drag.vertical=true
   cancelMediaTap()
   // Preserve the exact visible position when a new swipe interrupts settling.
   if(motion){
    const h=height(),offset=track.children[1].getBoundingClientRect().top-main.getBoundingClientRect().top
    const step=Math.abs(offset)>=h/2||direction*dy<0?direction:0
    queuedStep=0
    commit(step)
    drag.base=offset+step*h
   }
   if(!navigator.connection?.saveData){
    const incoming=track.children[dy<0?2:0].querySelector('video')
    if(incoming&&!movies.limited())prepare(incoming)
   }
  }
  const dt=e.timeStamp-drag.time
  if(dt>0)drag.velocity=(dt<80 ? .35*drag.velocity:0)+.65*(dy-drag.dy)/dt
  drag.time=e.timeStamp;drag.dy=Math.max(-height(),Math.min(height(),dy))
  move(session.offset(drag.base+drag.dy,height()))
 }
 const end=e=>{
  if(!drag||drag.pointer!==e.pointerId)return
  const d=drag;drag=null
  if(!d.moved)return
  if(d.horizontal){
   block=performance.now()+250
   const dx=window.lorecoBuyerTabs?e.screenX-d.screenX:e.clientX-d.x,dy=e.clientY-d.y
   const from=track.style.translate
   track.style.removeProperty('translate')
   if(window.lorecoBuyerTabs&&(!d.allowTabs||e.type!=='pointerup'))
    window.lorecoTabSwipe?.({dx:0,dy:0,width:main.clientWidth,velocity:0})
   if(d.allowTabs&&e.type==='pointerup'&&!dlg.open){
    if(window.lorecoBuyerTabs)
     window.lorecoTabSwipe?.({dx,dy,width:main.clientWidth,velocity:e.timeStamp-d.time<90?d.velocity:0})
    else if(!concealed.has(id)&&dx>=Math.max(52,main.clientWidth*.18)&&dx>Math.abs(dy)*1.3)
     return go('author:'+posts[id][0],false,0,-1)
   }
   if(from&&!reduced.matches)track.animate({translate:[from,'0px 0px']},{duration:155,easing:'ease-out'})
   return
  }
  if(e.type==='pointerup')d.dy=Math.max(-height(),Math.min(height(),e.clientY-d.y))
  cancelMediaTap();block=performance.now()+230
  const from=session.offset(d.base+d.dy,height())
  const dir=window.LorecoReels.ReelSession.release(d.dy,height(),d.velocity,e.timeStamp-d.time,e.type!=='pointerup')
  settle(dir,from,dir?Math.abs(d.velocity):0)
 }
 track.onpointerdown=start;track.onpointermove=slide;track.onpointerup=end
 track.onpointercancel=end
 track.onlostpointercapture=e=>{if(e.target===track)end(e)}
 track.addEventListener('click',e=>{if(performance.now()<block||motion){e.preventDefault();e.stopPropagation()}},true)
 const wheel=new window.LorecoReels.ReelWheel()
 let wheelReturn
 const cancelWheelPreview=()=>{
  clearTimeout(wheelReturn)
  wheelReturn=undefined
  window.lorecoTabSwipe?.({dx:0,dy:0,width:main.clientWidth,velocity:0})
 }
 dev.onwheel=e=>{
  if(dlg.open||track.querySelector('.scrubbing')||e.ctrlKey||e.target.closest('.captionLine.expanded,.goodsRow'))return
  e.preventDefault()
  const width=main.clientWidth
  if(window.lorecoTabWheel?.())return
  const step=wheel.push(e,width,!!(motion||drag||window.lorecoCovered))
  if(step?.dy){
   if(wheelReturn)cancelWheelPreview()
   settle(Math.sign(step.dy))
  }else if(step?.dx&&window.lorecoBuyerTabs){
   clearTimeout(wheelReturn)
   wheelReturn=undefined
   window.lorecoTabWheel?.(true)
   window.lorecoTabSwipe?.({dx:step.dx,dy:0,width,velocity:0})
  }else if(window.lorecoBuyerTabs&&!wheel.consumed&&Math.abs(wheel.x)>Math.max(8,1.5*Math.abs(wheel.y))){
   clearTimeout(wheelReturn)
   window.lorecoTabSwipe?.({dx:wheel.x,dy:0,width,velocity:0,tracking:true})
   wheelReturn=setTimeout(cancelWheelPreview,110)
  }
 }
 currentPlayer={
  acceptsItem:post=>post===id && !motion && !drag && performance.now()>=block && !window.lorecoCovered,
  reveal,
  toggleSound:()=>{
   session.audible=!session.audible
   window.lorecoSound=session.audible
   sound(track.children[1].querySelector('video'),session.audible)
   window.lorecoSoundChanged?.(session.audible)
  },
  setSound:on=>{
   session.audible=on
   sound(track.children[1].querySelector('video'),on&&!window.lorecoCovered)
  },
  cover:(hidden,leaving)=>{
   if(leaving){reveal();dismissEnd()}
   const v=track.children[1].querySelector('video')
   if(hidden){
    clearTimeout(wheelReturn)
    wheelReturn=undefined
    queuedStep=0
    drag=null
    if(motion)commit(0)
    move(0);track.style.removeProperty('translate')
    track.querySelector('.scrubbing')?.cancelSeek?.()
   }
   sound(v,!hidden&&session.audible)
  },
  step:d=>{
   if(drag||dlg.open||track.querySelector('.scrubbing'))return
   if(motion)queuedStep=d
   else settle(d)
  }
 }
 stopMedia=()=>{clearTimeout(wheelReturn);closeClipGoods(id);edge.stop();dev.onwheel=null;motion?.cancel();drag=null;currentPlayer=null;track.querySelectorAll('video').forEach(stopVideo)}
}
function focusMedia(){
 for(const v of main.querySelectorAll('.watching video'))watch(v,true)
}
function initMedia(){
 bindPressFeedback()
 bindTabSlide()
 main.addEventListener('click',e=>{
  const clip=e.target.closest('.entry')?.querySelector('.inlineClip video')
  if(!clip||dlg.open)return
  sheetClip=clip
  setTimeout(()=>{if(!dlg.open&&sheetClip===clip)sheetClip=null},0)
 },true)
 dlg.addEventListener('close',()=>{if(!dlg.open)main.dispatchEvent(new Event('scroll'))})
 const fit=new ResizeObserver(()=>{if(dlg.open)fitReelVideo()})
 fit.observe(dlg);fit.observe(main)
 main.addEventListener('loadedmetadata',()=>{if(dlg.open)fitReelVideo()},true)
 document.addEventListener('visibilitychange',focusMedia)
 new MutationObserver(()=>{dev.classList.toggle('dialogOpen',dlg.open);fitReelVideo();focusMedia()}).observe(dlg,{attributes:true,attributeFilter:['open']})
}

// A media double tap only adds a like. Native controls and keyboard activation stay immediate.
let mediaTouch=null
function cancelMediaTap(){
 if(mediaTouch)clearTimeout(mediaTouch.timer)
 mediaTouch=null
}
function mediaTap(e){
 const zone=e.target.closest('.entry .mediaBox,.slide.watching')
 const control=e.target.closest('button,[data-a],[role=slider]')
 if(!dlg.open&&!e.defaultPrevented&&control?.matches('.failed .playZone,.retrying .playZone')){
  cancelMediaTap()
  retryVideo(control.parentNode.querySelector('video'))
  return true
 }
 if(!zone||e.detail===0||dlg.open||e.defaultPrevented||e.button!==0||
    (control&&!control.matches('.playZone'))||e.target.closest('.rail,.credit,.clipTop,.goodsLayer,.storyText,.reelSeek')){
  // Тап по отдельной кнопке ролика завершает ожидание двойного тапа по видео.
  const play=mediaTouch?.control
  const sameReel=zone&&zone===mediaTouch?.zone&&zone.matches('.slide.watching')
  cancelMediaTap()
  if(sameReel&&play?.dataset.a==='play'&&control&&control!==play&&!dlg.open&&!e.defaultPrevented&&e.button===0)act('play',play)
  return false
 }
 const post=zone.closest('[data-post]'),id=Number(post.dataset.post)
 const x=e.clientX,y=e.clientY,now=performance.now()
 const double=mediaTouch?.zone===zone&&now-mediaTouch.time<=290&&Math.hypot(x-mediaTouch.x,y-mediaTouch.y)<=42
 cancelMediaTap()
 if(!double){
  const timer=setTimeout(()=>{
   mediaTouch=null
   if(control&&control.isConnected&&!dlg.open&&!document.hidden&&(!zone.matches('.slide')||zone.matches('.watching')))act(control.dataset.a,control)
  },290)
  mediaTouch={zone,control,x,y,time:now,timer}
  return true
 }
 if(!window.lorecoReelAction?.('double:'+id)){
 if(!likes.has(id))act('like:'+id,post.querySelector('[data-a="like:'+id+'"]'))
 if(!likes.has(id))return true
 }
 const rect=zone.getBoundingClientRect()
 const heart=document.createElement('span')
 heart.className='tapHeart'
 heart.setAttribute('aria-hidden','true')
 heart.innerHTML=icon('heart-on')
 heart.style.left=Math.max(52,Math.min(rect.width-52,x-rect.left))+'px'
 heart.style.top=Math.max(52,Math.min(rect.height-52,y-rect.top))+'px'
 zone.querySelector('.tapHeart')?.remove()
 zone.append(heart)
 setTimeout(()=>heart.remove(),720)
 return true
}
document.addEventListener('pointercancel',cancelMediaTap)
document.addEventListener('visibilitychange',cancelMediaTap)
function setEdgeTone(tone){
 const meta=document.querySelector('meta[name="theme-color"]')
 if(meta&&meta.content!==tone)meta.content=tone
 document.documentElement.style.setProperty('--reelTone',tone)
}
function setTopColor(dark){
 document.documentElement.classList.toggle('reelPage',dark)
 document.documentElement.classList.remove('insetReel')
 setEdgeTone(dark?'#393633':'#ffffff')
}
// If the OS reserves the top of the screen, blend its tint into the cropped frame.
function reelEdge(){
 const installed=navigator.standalone||matchMedia('(display-mode: standalone)').matches
 if(!installed)return {follow(){},stop(){}}
 const canvas=document.createElement('canvas')
 canvas.width=12;canvas.height=2
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 let video,timer,last,retryFrame
 function paint(){
  const v=video
  if(!document.documentElement.classList.contains("insetReel")||!v?.isConnected||document.hidden||dlg.open||!ctx||!v.videoWidth||v.readyState<2)return
  const w=v.clientWidth,h=v.clientHeight
  if(!w||!h)return
  const scale=Math.max(w/v.videoWidth,h/v.videoHeight)
  const cw=w/scale,ch=h/scale
  try{
   ctx.drawImage(v,(v.videoWidth-cw)/2,(v.videoHeight-ch)/2,cw,ch*.045,0,0,12,2)
   const px=ctx.getImageData(0,0,12,2).data
   const mean=[0,0,0]
   for(let i=0;i<px.length;i+=4)for(let j=0;j<3;j++)mean[j]+=px[i+j]/24
   if(Math.max(...mean)<8)return
   const gain=Math.min(.64,96/Math.max(1,...mean))
   const next=mean.map(n=>Math.round(25+n*gain*.86))
   if(last&&next.every((c,i)=>Math.abs(c-last[i])<8))return
   last=next
   setEdgeTone('#'+next.map(n=>n.toString(16).padStart(2,'0')).join(''))
  }catch{clearInterval(timer)}
 }
 function onPlay(){
  clearTimeout(retryFrame)
  retryFrame=setTimeout(paint,240)
 }
 function layout(){
  if(!video)return
  clearInterval(timer)
  const top=parseFloat(getComputedStyle(video.parentElement.querySelector('.clipTop')).top)
  const inset=top<=8&&innerHeight>innerWidth
  document.documentElement.classList.toggle('insetReel',inset)
  if(inset){
   timer=setInterval(()=>{if(!video.paused&&!reduced.matches)paint()},900)
   paint()
  }
 }
 function stop(){
  clearInterval(timer)
  clearTimeout(retryFrame)
  video?.removeEventListener('playing',onPlay)
  video?.removeEventListener('loadeddata',paint)
  video?.removeEventListener('seeked',paint)
  window.removeEventListener('resize',layout)
  video=null
 }
 function follow(v){
  stop();video=v;last=null
  window.addEventListener('resize',layout)
  v.addEventListener('playing',onPlay)
  v.addEventListener('loadeddata',paint)
  v.addEventListener('seeked',paint)
  layout()
 }
 return {follow,stop}
}

// The animation follows the pointer, never delaying the action or taking capture.
function bindPressFeedback(){
 const motions=new Map()
 // Keep the counter and hit area still while the icon responds to the press.
 function face(button){
  return button.matches('.bar button[data-a^="like:"],.bar button[data-a^="talk:"],.rail button')?
   button.querySelector('svg')||button:button
 }
 let held,frame=0
 // Integrate in small steps. A reversal keeps both displacement and velocity.
 function tick(now){
  frame=0
  for(const [button,s] of motions){
   if(!button.isConnected||reduced.matches){
    reset(button);continue
   }
   const target=s.down||now<s.until?1:0
   const stiffness=target?2300:1050
   const damping=target?83:s.cancel?66:30
   let elapsed=Math.min(64,Math.max(0,now-s.time))/1000
   s.time=now
   while(elapsed>0){
    const dt=Math.min(.004,elapsed)
    s.speed+=((target-s.x)*stiffness-damping*s.speed)*dt
    s.x+=s.speed*dt
    elapsed-=dt
   }
   if(Math.abs(s.x-target)<.003&&Math.abs(s.speed)<.08){
    if(!target){reset(button);continue}
    s.x=1;s.speed=0
   }else schedule()
   if(!s.down&&target)schedule()
   face(button).style.scale=String(1-s.depth*Math.min(1,s.x))
  }
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(tick)}
 function reset(b){
  face(b).style.removeProperty('scale')
  motions.delete(b)
 }
 function press(button,pointer,x,y){
  if(!button||button.disabled||button.closest('[inert],[aria-disabled=true]')||button.matches('.playZone,.pin,.heroPic,.enlargePhoto'))return
  release(true)
  const box=button.getBoundingClientRect()
  held={button,pointer,x,y,box}
  button.classList.add('touchDown')
  if(reduced.matches)return
  // Preserve taps near the border as the visual surface shrinks.
  const limit=pointer==='key'?1:Math.max(0,Math.min((x-box.left)/box.width,(box.right-x)/box.width,(y-box.top)/box.height,(box.bottom-y)/box.height)*1.7)
  const depth=Math.min(limit,.065,Math.max(.032,10/Math.max(box.width,box.height)))
  const now=performance.now()
  const s=motions.get(button)||{x:.27,speed:0,depth}
  Object.assign(s,{depth:Math.min(s.depth,limit),down:true,time:now,until:now+62,cancel:false})
  motions.set(button,s)
  face(button).style.scale=String(1-s.depth*Math.min(1,s.x))
  schedule()
 }
 function release(cancel=false){
  if(!held)return
  const {button,box}=held
  held=null
  button.classList.remove('touchDown')
  const s=motions.get(button)
  if(!s)return
  s.down=false;s.cancel=cancel;s.time=performance.now()
  if(cancel)s.until=0
  else if(s.x<.55){
   s.x=.55
   face(button).style.scale=String(1-s.depth*Math.min(1,s.x))
   s.until=Math.max(s.until,s.time+30)
  }
  schedule()
  // Some selectors (e.g. sizes) are rebuilt by the click. Continue on
  // the replacement only if the same action remains under the finger.
  if(!cancel&&button.dataset.a)requestAnimationFrame(()=>{
   if(button.isConnected||held||reduced.matches)return
   const b=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)?.closest('button')
   if(!b||b.disabled||b.dataset.a!==button.dataset.a||motions.has(b))return
   reset(button)
   Object.assign(s,{time:performance.now(),until:0,x:Math.max(.72,s.x)})
   motions.set(b,s);schedule()
  })
 }
 dev.addEventListener('pointerdown',e=>{
  if(e.isPrimary&&e.button===0)press(e.target.closest('button'),e.pointerId,e.clientX,e.clientY)
 },true)
 window.addEventListener('pointermove',e=>{
  if(held?.pointer===e.pointerId&&Math.hypot(e.clientX-held.x,e.clientY-held.y)>12)release(true)
 },{passive:true,capture:true})
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
  if(held?.pointer===e.pointerId)release(type==='pointercancel')
 },true)
 function clear(){
  release(true)
  for(const b of motions.keys())reset(b)
 }
 window.addEventListener('blur',clear)
 document.addEventListener('visibilitychange',clear)
 reduced.addEventListener('change',clear)
 dev.addEventListener('keydown',e=>{
  if(!e.repeat&&['Enter',' '].includes(e.key))press(e.target.closest('button'),'key')
 })
 window.addEventListener('keyup',e=>{if(held?.pointer==='key'&&['Enter',' '].includes(e.key))release()})
}
function markTab(index,button){
 const last=nav.style.getPropertyValue('--selectedTab')
 nav.style.setProperty('--selectedTab',String(index))
 if(last===''||Number(last)===index||reduced.matches)return
 const mark=button.querySelector('svg,img')
 if(mark)mark.animate({transform:['translateY(1px) scale(.92)','translateY(-2px) scale(1.08)','translateY(0) scale(1)']},{duration:320,easing:'cubic-bezier(.21,.68,.36,1)'})
}
function reactMotion(button,kind,active){
 const icon=button?.querySelector('svg')
 if(!icon||reduced.matches)return
 const like=kind==='like'
 const frames=!active?['scale(.82)','scale(1)']:like?
 ['scale(.62) rotate(-9deg)','scale(1.22) rotate(6deg)','scale(.96)','scale(1)']:
 ['translateY(-4px) scale(.91)','translateY(3px) scale(1.07)','translateY(-1px)','translateY(0)']
 icon.animate({transform:frames},{duration:active?380:145,easing:'cubic-bezier(.2,.65,.35,1)'})
 if(active&&like){
  const box=button.getBoundingClientRect(),r=icon.getBoundingClientRect()
  const burst=document.createElement('i')
  burst.className='likeBloom';burst.setAttribute('aria-hidden','true')
  burst.style.left=(r.left-box.left+r.width/2)+'px';burst.style.top=(r.top-box.top+r.height/2)+'px'
  button.append(burst)
  burst.addEventListener('animationend',()=>burst.remove(),{once:true})
  setTimeout(()=>burst.remove(),650)
 }
}

function bindTabSlide(){
 let drag,block=false
 function move(e){
  if(!drag||drag.id!==e.pointerId)return
  if(!drag.active){
   if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<9)return
   drag.active=true
   if(e.isTrusted&&nav.hasPointerCapture(e.pointerId)===false&&e.type==='pointermove')nav.setPointerCapture(e.pointerId)
  }
  const r=nav.getBoundingClientRect()
  const inside=e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom
  const first=nav.firstElementChild
  const pos=Math.max(0,Math.min(4,(e.clientX-r.left-nav.clientLeft-first.offsetLeft)/first.offsetWidth-.5))
  const i=Math.round(pos)
  drag.pick=inside?nav.children[i]:null
  for(const b of nav.children)b.classList.toggle('preview',b===drag.pick)
  nav.classList.toggle('sliding',inside)
  nav.style.setProperty('--preview',String(reduced.matches?i:pos))
 }
 function end(e){
  if(!drag||e?.pointerId!=null&&e.pointerId!==drag.id)return
  if(e?.type==='pointerup')move(e)
  const d=drag;drag=null
  if(!d.active)return
  block=true
  nav.classList.remove('sliding')
  nav.style.removeProperty('--preview')
  nav.querySelector('.preview')?.classList.remove('preview')
  if(e?.type==='pointerup'&&d.pick&&!d.pick.classList.contains('sel')&&!nav.inert&&!dlg.open&&route===d.route)d.pick.click()
 }
 window.addEventListener('pointerdown',e=>{
  if(!e.isPrimary){end();return}
  block=false
  if(e.button!==0||!nav.contains(e.target)||nav.hasAttribute('data-studio')||!nav.querySelector('button.sel'))return
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,route}
 },true)
 window.addEventListener('pointermove',move,true)
 window.addEventListener('blur',end)
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,end,true)
 document.addEventListener('visibilitychange',()=>end())
 nav.addEventListener('click',e=>{
  if(block&&e.isTrusted&&e.detail){e.preventDefault();e.stopImmediatePropagation();block=false}
 },true)
}

;
// Профили используют те же ссылки на публикации и товары, что и лента.
const peopleInfo=[
 ['anna.mir',124000,'Образы, дом и любимые находки.\nКрасивое — в повседневном.',[['На каждый день',[0,1,8]],['В молочных тонах',[14,2,5]],['Рубашки на лето',[0,4,17]]]],
 ['liza.v',18450,'Пластинки, книги и прогулки на велосипеде.\nСобираю гардероб для города.',[['Велопрогулки',[6,7]],['Выходные в городе',[13,9,1]]]],
 ['maria.b',31700,'Варю кофе дома. Собираю керамику и делюсь маленькими привычками.',[['Кофе у окна',[11,10,26]],['Моя ванная',[19,25,12]],['Любимые чашки',[18,26,10]]]],
 ['polina.s',8940,'Сочетаю простые вещи и украшения. Люблю тёплые оттенки металла.',[['На прогулку',[27,29,15]],['Украшения к рубашке',[24,28]],['Вечером в городе',[20,22,23]]]]
]
const brandInfo=[
 ['muse',1248,'Рубашки из хлопка и льна свободного кроя.\nПоказываем, с чем их носить каждый день.',[['На каждый день',[0,8,2]],['Лёгкие рубашки',[4,5,24]]]],
 ['forma',2480,'Сумки и верхняя одежда для долгих прогулок по городу.',[['Сумки через плечо',[1,22]],['На прохладный день',[27,15,6]]]],
 ['line',3782,'Чёткие линии в одежде и украшениях. Деним, хлопок и металл.',[['Серебристые акценты',[3,16]],['Повседневный деним',[7,21,9]]]],
 ['utro',1976,'Посуда для тех, кто любит начинать день с домашнего кофе.',[['Для двоих',[11,18,10]],['Керамика',[10,26,18]]]],
 ['lavo',625,'Знакомые ароматы для ванной и кухни.',[['Цветочные ноты',[19,25]],['На кухне',[12,19]]]],
 ['nord',8420,'Мягкие ткани и сдержанные цвета. Собираем вещи на каждый сезон.',[['Осенние слои',[20,17,29]],['В тёплых тонах',[13,14]]]]
]
const labels={posts:'Посты',videos:'Видео',shop:'Витрина',saved:'Сохранено',following:'Подписки',likes:'Нравится'}
// Separate, opt-in test accounts. Only fixed catalogue and workflow fields cross the link.
const exchange=(()=>{
 const path=location.hostname==='127.0.0.1'?'http://127.0.0.1:22630/api/buyer-beta-v1/pair':'https://loreco.ru/api/buyer-beta-v1/pair'
 const random=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('')
 const bearer=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 const stage={pending:'Ждём ответа',approved:'Выберите пункт выдачи',ready:'К отправке',sent:'В пути',delivered:'В пункте выдачи',received:'Получено',cancelled:'Заявка отозвана',declined:'Бренд отказал'}
 const text={purchase:'Покупка',access:'Доступ к тесту изменён',message:'Новое сообщение',agree:'Товар принят',plan:'Лимит на тест изменён',delivery:'Проблема с доставкой',request:'Запрос на тест',accept:'Заявка одобрена',decline:'Бренд отказал',cancel:'Заявка отозвана',point:'Выбран пункт выдачи',ship:'Отправлено',deliver:'В пункте выдачи',receive:'Получено',skip:'Без рекомендации',later:'Решить позже',recommend:'Хочу рекомендовать',fit:'Не подошёл размер',defect:'Есть повреждение',settle:'Вопрос решён',offer:'Предложение бренда',pass:'Предложение отклонено',sku:'Карточка обновлена',sale:'Продажа обновлена',case:'Открыта сверка',resolve:'Сверка завершена'}
 const issue={quantity:'Количество',refund:'Возврат',total:'Сумма'}
 const date=n=>new Date(n*1000).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
 const role=()=>route==='studio:brand'?'brand':route==='studio:author'?'author':''
 const storage=()=> 'testPair.1.'+shoppingKey
 const read=()=>{try{return JSON.parse(guestFrameSession.getItem(storage()))}catch{return null}}
 let room=null,account='',busy=false,view='',previous=0,fail='',revision=0
 const state=()=>signedIn&&account===storage()?room:null
 const live=()=>state()?.role===role()?room:null
 const matches=i=>!!live()&&i<baseCount&&room.brand===goods[i]?.[0]
 const mine=i=>i<baseCount&&state()?.brand===goods[i]?.[0]
 const open=t=>!['declined','cancelled','received'].includes(t.phase)
 const pending=i=>live()?.tickets.find(t=>t.i===i&&open(t))
 const action=(v,label,c='soft')=>btn('pair:'+v,label,c)
 const header=()=>live()?brands[room.brand]+' · '+(room.connected?'Кабинеты связаны':'Ожидаем бренд'):'Связать кабинеты'
 const brief=()=>{
  const r=live(),n=r?.notices.filter(e=>e.by!==r.role&&e.rev>previous).length
  return action('home','<span>'+header()+(n?' · '+n+' новых':'')+'</span>'+icon('forward'),'exEntry')
 }
 function layout(title,html,parent='home'){
  panel(title,'<div class="exBody">'+(fail?'<p role="alert">'+esc(fail)+'</p>':'')+html+'<p class="exError" role="status"></p></div>',parent?'pair:'+parent:'')
  revision=state()?.rev||0
 }
 function connect(target){
  const author=role()==='author'
  if(state()||read())return layout('Связь кабинетов','<p>В этой вкладке уже есть подключение. Откройте свой кабинет или используйте другой профиль для второй стороны.</p>'+action('refresh','Проверить связь'),null)
  layout('Связать кабинеты','<p>'+(author?'Выберите бренд и передайте разовый код владельцу второго кабинета.':'Введите код блогера или приглашение в команду.')+'</p>'+
   (author?'<label>Бренд<select id="exBrand">'+brands.map((n,i)=>'<option value="'+i+'" '+(i===target?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>':'<label>Код от блогера или владельца<input id="exCode" autocomplete="off" maxlength="14" placeholder="12 знаков"></label>')+
   '<small>Участники увидят общие заявки, изменения товаров и переданные продажи. Данные хранятся на сервере 7 дней. Доступ в этой вкладке. Оплата и доставка отключены.</small>'+
   action(author?'start':'join',author?'Получить код':'Подключиться','cta'),null)
 }
 function home(r){
  const brand=r.role==='brand'
  previous=r.rev
  try{guestFrameSession.setItem(storage()+'.seen',String(previous))}catch{}
  layout(brands[r.brand],(r.connected?'<p>Связь до '+date(r.expires)+'</p>':r.code?'<p>В другом профиле откройте кабинет бренда → «Связать кабинеты». Код действует 30 минут с момента создания.</p><button class="exCode" data-a="pair:copy">'+r.code+'</button>':'<p>Срок кода истёк. Завершите тест и создайте новый код.</p>')+
  action('refresh','Обновить')+(!brand||r.connected?action('products',brand?'Товары и предложения':'Запросить товар'):'')+(r.connected?action('reports','Сверка продаж'):'')+
  (brand&&r.connected?action('team','Команда и доступы'):'')+'<h3>Заявки · '+r.tickets.length+'</h3>'+tickets('',null)+
  (r.connected?'<details><summary>Последние изменения</summary>'+r.notices.slice(0,15).map(e=>'<p>'+text[e.op]+' · '+esc(goods[e.i][1])+'<small>'+date(e.at)+'</small></p>').join('')+'</details>':'')+
  action('end','Отключить кабинеты','exDanger'),null)
 }
 function tickets(q,history){
  const r=live()
  return r?r.tickets.filter(t=>(history==null||history!==open(t))&&[goods[t.i][1],stage[t.phase],brands[r.brand]].join(' ').toLowerCase().includes(q.toLowerCase())).map(t=>action('ticket:'+t.id,pic(t.i)+'<span><b>'+esc(goods[t.i][1])+'</b><small>'+stage[t.phase]+(t.size?' · '+t.size:'')+(t.phase==='pending'?' · до '+date(t.due):'')+'</small></span>'+icon('forward'),'exRow')).join(''):''
 }
 function card(i){
  const r=live(),x=r.items[i],t=pending(i),b=role()==='brand'
  const choices=skuSizes(i).filter(z=>available(i,z))
  const reason=skuSizes(i).every(z=>access(i,z)==='pause')?'Приём заявок на паузе':!invited(i)&&skuSizes(i).some(z=>access(i,z)==='invite')?'Только по приглашению бренда':'Нет доступных вариантов для теста'
  const controls=b?skuForm(i):r.offers[i]&&r.kinds?.[i]==='card'?'<p>Можно рекомендовать вещь, которая у вас уже есть. Публикация по желанию.</p>'+action('agree:'+i,'Добавить в товары','cta')+action('pass:'+i,'Отклонить предложение'):t?action('ticket:'+t.id,'Открыть заявку','cta'):!choices.length||x?.ended?'<p>'+reason+'</p>'+(r.offers[i]?action('pass:'+i,'Отклонить предложение'):''):
   (purchase.sizeOf(i)?'<label>Размер<select id="exSize">'+choices.map(z=>'<option>'+z+'</option>').join('')+'</select></label>':'')+
   '<p>Без отправки, оплаты и компенсации. Условия возврата пока не определены. Публикация по желанию.</p>'+action('request:'+i,'Запросить на тест','cta')+(r.offers[i]?action('pass:'+i,'Отклонить предложение'):'')
  layout(brands[r.brand],'<div class="exRow">'+pic(i)+'<span><b>'+esc(goods[i][1])+'</b><small>'+esc(spec[i][0])+' · '+skuLabel(i)+'</small></span></div>'+controls,'products')
 }
 function skuForm(i){
  const x=room.items[i]||{}
  return '<label>Цена, ₽<input id="exPrice" type="number" inputmode="numeric" min="1" max="999999" value="'+goods[i][2]+'"></label><div class="exStock">'+skuSizes(i).map((z,n)=>'<label>'+(z||'Остаток')+'<input id="exQty'+n+'" type="number" min="0" max="99" inputmode="numeric" value="'+(x.stock?.[z]??stock(i,z))+'"></label>').join('')+'</div>'+
   [['pause','Приостановить выдачу образцов'],['removed','Снять с продажи'],['ended','Приостановить рекомендации']].map(([k,v])=>'<label class="exCheck"><input type="checkbox" id="ex'+k+'" '+(x[k]?'checked':'')+'>'+v+'</label>').join('')+
   action('sku:'+i,'Сохранить для обоих','cta')+
   '<label>Кто может запросить<select id="exAccess">'+[['open','Все блогеры'],['invite','Только по приглашению'],['pause','Пауза']].map(([k,v])=>'<option value="'+k+'" '+((x.pause?'pause':room.access?.[i]||'open')===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+action('access:'+i,'Сохранить доступ')+(pending(i)?action('ticket:'+pending(i).id,'Открыть заявку'):room.offers[i]?'<p>Предложение отправлено</p>':'<label>Связанный блогер<select id="exKind"><option value="sample">Предложить на тест</option><option value="card">Предложить товар</option></select></label>'+action('offer:'+i,'Предложить блогеру'))
 }
 function ticket(t){
  if(!t)return home(room)
  const i=t.i,b=role()==='brand',a=(op,name,style)=>action('move:'+t.id+':'+op,name,style)
  const controls=b?{pending:(available(i,t.size,!!t.offered)?a('accept','Одобрить','cta'):'<p>Нет доступного остатка на тест.</p>'+action('card:'+i,'Сверить остаток'))+a('decline','Отказать'),ready:a('ship','Отметить отправку','cta'),sent:a('deliver','Отметить доставку','cta'),received:t.issue?a('settle','Проблема решена'):''}:
   {approved:'<label>Пункт выдачи<select id="exPoint">'+points.map((n,j)=>'<option value="'+j+'">'+esc(n)+'</option>').join('')+'</select></label>'+a('point','Подтвердить пункт','cta'),delivered:a('receive','Подтвердить получение','cta'),received:(t.decision?'<b>'+text[t.decision]+'</b>':'')+(t.decision!=='skip'?a('skip','Не рекомендовать'):'')+(t.decision!=='later'?a('later','Решить позже'):'')+a('recommend','Создать с товаром','cta')+(!t.issue?a('fit','Не подошёл размер')+a('defect','Есть повреждение'):'')}
  layout('Заявка №'+t.id,'<div class="exRow">'+pic(i)+'<span><b>'+esc(goods[i][1])+'</b><small>'+esc(spec[i][0])+' '+t.size+' · '+brands[room.brand]+'</small></span></div><b>'+stage[t.phase]+'</b>'+
  (b?'<small>Свободно для теста · '+(available(i,t.size,!!t.offered)?'Да':'Нет')+' · За всё время по переданным продажам<br>Выкуплено '+Object.values(room.sales).reduce((n,x)=>n+x.received,0)+' шт. · Возвраты '+Object.values(room.sales).reduce((n,x)=>n+x.back,0)+' шт.</small>':'')+(t.phase==='pending'?'<small>Ответ до '+date(t.due)+''+(Date.now()>t.due*1000?' · срок истёк':'')+'</small>':'')+
  (t.point!=null?'<p>'+esc(points[t.point])+'</p>':'')+'<small>Без отправки, оплаты и компенсации. Условия возврата не определены. Публикация по желанию.</small>'+
  (t.issue?'<p>'+text[t.issue]+'</p>':'')+(t.issue?(b?a('settle','Проблема решена'):''):(controls[t.phase]||'')+(!b&&['sent','delivered'].includes(t.phase)?a('delivery','Проблема с доставкой'):''))+(!b&&['pending','approved','ready'].includes(t.phase)?a('cancel','Отозвать заявку'):'')+
  '<label>Сообщение<textarea rows="2" maxlength="400" id="exMessage"></textarea></label>'+action('message:'+t.id,'Отправить сообщение')+
  '<h3>История</h3>'+[...t.events].reverse().map(e=>'<div>'+esc(e.body||text[e.op])+'<small>'+(e.by==='author'?'Блогер':'Бренд')+' · '+date(e.at)+'</small></div>').join(''))
 }
 function reports(){
  const r=live(),rows=Object.entries(r.sales)
  layout('Сверка продаж','<p>Продажи · '+brands[r.brand]+'. Данные покупателя скрыты.</p>'+
  (rows.length?rows.reverse().map(([k,x])=>{
   const c=r.cases[k],left=x.qty-x.voided-x.received-x.held-x.back
   return '<details class="exSale"><summary>№'+x.number+' · '+esc(goods[x.i][1])+' '+x.size+(c&&!c.closed?' · Спор':'')+'</summary>'+
   pair('Цена в заказе',price(x.price)+' × '+x.qty)+pair('Получено без возврата',x.received)+pair('В пути',left)+pair('На проверке',x.held)+pair('Возвращено',x.back)+pair('Отменено',x.voided)+pair('Комиссия · 35%',price(x.fee/100))+pair('Блогеру · 70%',price(x.reward/100))+
   (c?'<p>'+issue[c.reason]+' · '+(c.closed?'Сверка завершена':c.by===role()?'Ждём ответ':'Нужна проверка')+'</p>':'')+
   (c&&!c.closed?(c.by!==role()?action('resolve:'+k,'Подтвердить сверку'):''):'<label>Что проверить<select id="reason'+k+'"><option value="total">Сумму</option><option value="refund">Возврат</option><option value="quantity">Количество</option></select></label>'+action('case:'+k,'Открыть обращение'))+'</details>'
  }).join(''):'<p>Блогер может передать строку из раздела «Доход».</p>'))
 }
 function display(next){
  view=next
  const r=live()
  if(!r)return connect()
  const [cmd,v]=next.split(':')
  if(r.duty)return refresh()
  if(cmd==='team')return team(r)
  if(cmd==='ticket')return ticket(r.tickets.find(t=>t.id===+v))
  if(cmd==='reports')return reports()
  if(cmd==='end')return layout('Завершить тест?','<p>Общая история и изменения товаров будут удалены для обоих кабинетов.</p>'+action('leave','Завершить и удалить','cta'))
  if(cmd==='card'&&matches(+v))return card(+v)
  if(cmd==='products')return layout('Товары · '+brands[r.brand],ids.filter(i=>matches(i)).map(i=>action('card:'+i,pic(i)+'<span>'+esc(goods[i][1])+'<small>'+skuLabel(i)+'</small></span>'+icon('forward'),'exRow')).join(''))
  home(r)
 }
 const shown=()=>dlg.open?dlg.querySelector('.exBody'):null
 const showErr=msg=>{const el=dlg.querySelector('.exError');if(el)el.textContent=msg;else socialNotice(msg)}
 function refresh(){
  if(!dlg.open&&document.activeElement?.matches('input,select,textarea,[contenteditable]'))return
  if(!dlg.open&&/^(studio:|author:|item:|set:|catalog|post:|cart)/.test(route)&&!main.querySelector('.capture,#ccCamera,#trForm,.ccStudio'))go(route,true,main.scrollTop,0)
 }
 function sale(r){return {op:'sale',i:r.item,line:r.line,price:r.unit,qty:r.qty,size:r.size,received:r.received,held:r.held,back:r.back,voided:r.voided}}
 function push(r){
  if(live()?.role!=='author'||!room.connected||!matches(r.item))return ''
  if(!r.line||!matches(r.item))return ''
  const old=room.sales[r.line]
  return old&&['received','held','back','voided'].every(k=>r[k]===old[k])?action('reports','Открыть сверку'):action('send:'+r.line,old?'Обновить строку для бренда':'Передать строку бренду')
 }
 async function run(d,next,quiet=false){
  if(busy||!signedIn)return
  const id=storage(),user=read(),origin=role()
  if(!user&&!['start','join'].includes(d.op))return display('home')
  const token=user?.token||bearer(),ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000)
  busy=true;fail=''
  const sheet=shown()
  if(!quiet&&sheet)sheet.setAttribute('aria-busy','true')
  try{
   const res=await fetch(path,{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ctrl.signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({...d,key:random(12),rev:sheet?revision:state()?.rev})})
   const r=await res.json()
   if(storage()!==id||!signedIn)return
   if(res.status===404&&user||r.closed){
    const retired=user?.duty
    guestFrameSession.removeItem(id);guestFrameSession.removeItem(id+'.seen');account='';room=null
    restoreWatch();if(shown())dismissPanel()
    if(retired&&role()==='brand')go('account',true);else refresh()
    socialNotice(retired?'Доступ к команде закрыт':'Кабинеты отключены');return
   }
   if(res.status===409&&r.role){fail='Данные изменились. Проверьте актуальный статус.';next='home'}
   else if(!res.ok)throw Error(res.status===404?'Код не найден, использован или истёк':res.status===422?'Проверьте введённые данные':'Не удалось выполнить действие')
   const old=state(),changed=r.rev!==old?.rev||r.connected!==old?.connected
   if(!user||user.duty!==r.duty)guestFrameSession.setItem(id,JSON.stringify({token,role:r.role,duty:r.duty}))
   previous=Number(guestFrameSession.getItem(id+'.seen')||0)
   const recovered=failed;account=id;room=r;updated=Date.now();failed=false
   if(r.duty){
    if(changed||recovered||!quiet){
     if(shown())dismissPanel()
     if(role()==='brand')go(route,true,main.scrollTop,0)
    }
    return
   }
   if(next==='purchase'){restoreWatch();return res.ok?'booked':'conflict'}
   if(d.op==='plan'&&res.status===409){restoreWatch();return 'conflict'}
   if(changed||recovered){
    restoreWatch()
    if(quiet){
     const notify=!dlg.open&&live()&&r.notices[0]?.by!==r.role
     if(shown()&&live()&&!dlg.querySelector('input,select'))display(view)
     else if(shown())showErr('Есть обновление. Откройте заново перед сохранением.')
     else if(!main.querySelector('.flPlan[data-dirty],#mcQ:focus,#glQuery:focus')&&(!route.startsWith('studio:')||main.querySelector('.gl,.bzLaunch,.exEntry,.trialLedger,.fl,.mc')))refresh()
     if(notify)socialNotice(r.notices.length?text[r.notices[0].op]+' · '+brands[r.brand]:'Кабинеты связаны','pair:home','Открыть')
    }
   }
   if(!quiet&&next==='inline'){if(!dlg.open&&origin===role())go(route,true,main.scrollTop,0);socialNotice('Данные обновлены');return 'saved'}
   if(!quiet&&origin===role()&&(!sheet||sheet.isConnected&&shown())){
    if(!fail&&d.op==='recommend'){
     dismissPanel();authorDesk.testCompose(d.i);return
    }
    if(shown())dismissPanel()
    refresh();display(!fail&&d.op==='request'?'ticket:'+r.tickets[0].id:next)
   }
  }catch(e){
   const msg=e.name==='TypeError'||e.name==='AbortError'?'Проверьте связь и обновите статус.':e.message
   if(next==='purchase')return 'failed'
   if(!failed){failed=true;if(!main.querySelector('.flPlan[data-dirty]')&&d.op!=='plan')refresh()}if(!quiet)showErr(msg)
  }finally{busy=false;clearTimeout(timer);sheet?.removeAttribute('aria-busy')}
 }
 function handle(a){
  if(!role()||!workspace.allowed(role()))return
  const [,cmd,v,op]=a.split(':'),i=+v,r=live()
  if(busy){const page=role(),last=view,el=shown();if(el?.hasAttribute('aria-busy'))return;return setTimeout(()=>{if(page===role()&&last===view&&el===shown())handle(a)},250)}
  fail=''
  if(staff()){
   if(cmd==='leave')return run({op:'leave'},'inline')
   if(cmd==='staffMove'){
    const t=r?.tickets.find(t=>t.id===i)
    if(t&&r.rev===Number(main.querySelector('.outStaff')?.dataset.rev))return run({op,i:t.i,id:i},'inline')
   }
   return run({op:'read'},'inline')
  }
  if(cmd==='team'&&r?.role==='brand')return display('team')
  if(cmd==='seatCode'&&r?.team){
   const seat=r.team.find(x=>x.slot===i)
   if(seat?.invite)navigator.clipboard?.writeText(seat.invite).then(()=>showErr('Скопировано')).catch(()=>showErr('Скопируйте код вручную'))
   return
  }
  if(['inviteStaff','setStaff','revokeStaff'].includes(cmd)&&r?.role==='brand')return run({op:cmd,slot:cmd==='inviteStaff'?undefined:i,duty:cmd==='inviteStaff'?v:op},'team')
  if(cmd==='reload')return run({op:'read'},'inline')
  if(cmd==='home'||cmd==='refresh')return read()?run({op:'read'},'home'):display('home')
  if(cmd==='start'&&dlg.querySelector('#exBrand'))return run({op:cmd,brand:+dlg.querySelector('#exBrand').value},'home')
  if(cmd==='join'&&dlg.querySelector('#exCode'))return run({op:cmd,code:dlg.querySelector('#exCode').value.toLowerCase().trim()},'home')
  if(cmd==='connect'&&!r)return connect(i)
  if(!r)return display('home')
  if(cmd==='copy')return navigator.clipboard?.writeText(r.code).then(()=>showErr('Код скопирован')).catch(()=>showErr('Скопируйте код вручную'))
  if(cmd==='leave')return run({op:cmd},'home')
  if(cmd==='sku'){
   const val=id=>dlg.querySelector('#ex'+id)
   if([...dlg.querySelectorAll('[type=number]')].some(el=>!el.value||!el.reportValidity()))return showErr('Проверьте цену и остатки')
   const sku={price:+val('Price').value,stock:Object.fromEntries(skuSizes(i).map((z,n)=>[z,+val('Qty'+n).value]))}
   for(const k of ['pause','ended','removed'])sku[k]=val(k).checked
   return run({op:cmd,i,sku},'products')
  }
  if(cmd==='access')return run({op:'access',i,mode:dlg.querySelector('#exAccess').value},'card:'+i)
  if(cmd==='message'){
   const t=r.tickets.find(x=>x.id===i),body=dlg.querySelector('#exMessage')?.value.trim()
   if(!body||!t)return showErr('Напишите сообщение')
   return run({op:'message',i:t.i,id:t.id,body},'ticket:'+i)
  }
  if(cmd==='offer')return run({op:cmd,i,kind:dlg.querySelector('#exKind')?.value||'sample'},'home')
  if(cmd==='request')return run({op:cmd,i,size:dlg.querySelector('#exSize')?.value||''},'home')
  if(['pass','agree'].includes(cmd))return run({op:cmd,i},'home')
  if(cmd==='move'){
   const t=r.tickets.find(x=>x.id===i)
   if(t)return run({op,i:t.i,id:i,point:+dlg.querySelector('#exPoint')?.value},'ticket:'+i)
  }
  if(cmd==='send'){
   const row=demoEntries(false,0).find(x=>x.line===v)
   if(row)return run(sale(row),'reports')
  }
  if(cmd==='case'||cmd==='resolve')return run({op:cmd,i:r.sales[v].i,line:v,reason:dlg.querySelector('#reason'+v)?.value},'reports')
  display([cmd,v].filter(Boolean).join(':'))
 }
 function poll(){
  if(document.hidden||!signedIn||busy||!read())return
  const r=state()
  if(r?.role==='author'&&r.connected){
   const diff=demoEntries(false,0).find(x=>r.sales[x.line]&&['received','held','back','voided'].some(k=>x[k]!==r.sales[x.line][k]))
   if(diff&&!shown())return run(sale(diff),'reports',true)
  }
  run({op:'read'},'home',true)
 }
 function lineId(o,l){
  const key='sale.'+o.id+'.'+l.key
  let code=personalRead(key,null)
  if(!code&&state()?.role==='author'&&state().connected){code=random(12);if(!personalWrite(key,code))return ''}
  return code||''
 }
 function offers(q=''){
  return live()?Object.keys(room.offers).filter(i=>goods[i][1].toLowerCase().includes(q.toLowerCase())).map(i=>action('card:'+i,pic(i)+'<span>'+esc(goods[i][1])+'<small>'+brands[room.brand]+(room.kinds?.[i]==='card'?' · Товар':' · На тест')+'</small></span>'+icon('forward'),'exRow')).join(''):''
 }
 setInterval(poll,7000)
 addEventListener('focus',poll);setTimeout(poll,900)
 function updates(){
  if(!live())return ''
  const recent=room.notices.filter(e=>e.by!==role()&&e.op==='sku')
  return [...new Set(recent.map(e=>e.i))].slice(0,3).map(i=>authorDesk.placementSummary(i)).join('')
 }
 let updated=0,failed=false
 const health=()=>{
  const user=read()
  if(user?.role!==role())return ''
  if(failed||!connectedNow()||!live()||Date.now()-updated>60000)return 'Нет свежих данных'+(updated?' · на '+date(updated/1000):'')
  return ''
 }
 const connectedNow=()=>navigator.onLine!==false
 function savePlan(i,size,plan,rev,physical){
  if(!matches(i)||role()!=='brand')return
  if(busy||room.rev!==rev)return socialNotice('Данные обновляются. Сверьте количество ещё раз.')
  return run({op:'plan',i,size,plan,...(physical==null?{}:{physical,price:goods[i][2]})},'inline')
 }
 function free(i,z,physical){
  const r=state()
  const held=r.tickets.filter(t=>t.i===i&&t.size===z&&(['approved','ready'].includes(t.phase)||!t.issued&&['sent','delivered','received'].includes(t.phase))).length
  return Math.max(0,physical-(r.plans?.[i]?.[z]?.reserved||0)-held)
 }
 function access(i,z){
  const p=room.plans?.[i]?.[z]
  if(p?.pause)return 'pause'
  if(p?.mode&&p.mode!=='inherit')return p.mode
  return room.items[i]?.pause?'pause':room.access?.[i]||'open'
 }
 const invited=i=>!!room?.offers[i]&&room.kinds?.[i]!=='card'
 function available(i,z,invite=invited(i)){
  const plan=room.plans?.[i]?.[z]||{},mode=access(i,z)
  const used=room.tickets.filter(t=>t.i===i&&t.size===z&&['approved','ready','sent','delivered','received'].includes(t.phase)).length
  return mode!=='pause'&&(mode!=='invite'||invite)&&!room.items[i]?.ended&&free(i,z,stock(i,z,true))>0&&(plan.limit??5)>used
 }
 async function reserveCart(lines){
  const r=state()
  if(!r||r.duty||!r.connected||!lines.some(l=>mine(l.id)))return true
  if(busy||r.role!=='author')return false
  const o={id:(purchase.orders[0]?.id||0)+1}
  const rows=lines.filter(l=>mine(l.id)).map(l=>({i:l.id,qty:l.quantity,size:l.size,price:l.unit,line:lineId(o,l)}))
  if(rows.some(l=>!l.line))return false
  return await run({op:'purchase',i:rows[0].i,rows},'purchase',true)==='booked'
 }
 const dutyNames={manager:'Менеджер по блогерам',warehouse:'Склад'}
 const staff=()=>role()==='brand'&&(live()?.duty||read()?.duty)
 function team(r){
  if(!r||r.role!=='brand'||r.duty)return
  layout('Команда','<p>Сотрудник вводит код в разделе «Связать кабинеты». Код одноразовый, действует 30 минут. Доступ закончится вместе со связью кабинетов.</p>'+
   '<p>Менеджер отвечает на заявки и решает вопросы. Склад видит готовые отправления и отмечает доставку. Суммы доступны владельцу.</p>'+
   action('inviteStaff:manager','Пригласить менеджера')+action('inviteStaff:warehouse','Пригласить на склад')+
   (r.team||[]).map((m,j)=>'<article class="outSeat"><b>'+dutyNames[m.duty]+' · '+(j+1)+'</b>'+
    (m.invite?'<small>Код до '+date(m.until)+'</small>'+action('seatCode:'+m.slot,m.invite,'exCode'):'<small>Подключён</small>')+
    action('setStaff:'+m.slot+':'+(m.duty==='manager'?'warehouse':'manager'),m.duty==='manager'?'Перевести на склад':'Назначить менеджером')+
    action('revokeStaff:'+m.slot,'Отозвать доступ','exDanger')+'</article>').join(''))
 }
 function staffHome(){
  const r=live(),warehouse=staff()==='warehouse',head='<div class="wsHome creator biz outStaff" data-rev="'+(r?.rev??-1)+'"><div class="wsTop"><h1>'+btn('workspace',esc(r?brands[r.brand]:'Бренд')+icon('down'),'wsTitle','Мои профили')+'</h1>'+btn('workBuy','К покупкам','wsReturn')+'</div><h2>'+dutyNames[staff()]+'</h2>'
  if(!r||!r.duty)return head+'<p role="status">Проверяем доступ…</p>'+action('reload','Обновить')+'</div>'
  const jobs=r.tickets.filter(t=>warehouse?['ready','sent'].includes(t.phase):t.phase==='pending'||t.issue).sort((a,b)=>+!!b.issue-+!!a.issue||+(b.phase==='ready')-+(a.phase==='ready')||a.due-b.due)
  return head+'<div class="outStaffBody"><div class="outLine"><h3>'+(warehouse?'Отправления':'Заявки')+' · '+jobs.length+'</h3>'+action('reload','Обновить','outLink')+'</div><p role="status">'+esc(fail||health())+'</p>'+
   (jobs.length?jobs.map(t=>{
    const move=(op,label)=>action('staffMove:'+t.id+':'+op,label,op==='decline'?'soft':'cta')
    const problem={delivery:'Проблема с доставкой',fit:'Не подошёл размер',defect:'Есть повреждение'}[t.issue]
    return '<article class="outSeat"><div class="outLine"><b>'+esc(goods[t.i][1])+' · '+esc(t.size||'Один размер')+'</b><small>№'+t.id+'</small></div><p>'+esc(problem||stage[t.phase])+(t.phase==='pending'?' · до '+date(t.due):'')+'</p>'+
     (warehouse&&t.point!=null?'<p>'+esc(points[t.point])+'</p>':'')+
     (health()?'':problem?(warehouse?'Ждём решения менеджера':move('settle','Вопрос решён')):warehouse?t.phase==='ready'?move('ship','Отметить отправку'):move('deliver','Отметить доставку'):move('accept','Одобрить')+move('decline','Отказать'))+'</article>'
   }).join(''):'<p>Сейчас задач нет</p>')+action('leave','Выйти из команды','outLink')+'</div></div>'
 }

 return {setAccess:(i,mode)=>run({op:'access',i,mode},'inline'),invited,free,reserveCart,staff,staffHome,health,savePlan,available,updates,handle,brief,live,matches,mine,offers,tickets,pending,push,lineId,state,action}
})()
let sharedShelf=null
function readShelf(start=true){
 const link=/^#author:0\?show=(.*)$/.exec(location.hash)
 if(!link)return false
 try{
  if(link[1].length>16000)throw Error()
  const [items,sets]=JSON.parse(decodeURIComponent(link[1]))
  const safe=l=>Array.isArray(l)&&l.length<=goods.length&&new Set(l).size===l.length&&l.every(i=>Number.isInteger(i)&&goods[i])
  if(!safe(items)||!Array.isArray(sets)||sets.length>12||!sets.every(x=>Array.isArray(x)&&typeof x[0]==='string'&&x[0].length<=42&&safe(x[1])&&x[1].includes(x[2])))throw Error()
  sharedShelf={items,sets}
  if(start)go('author:0:shop')
 }catch{if(start){go('feed');socialNotice('Не удалось открыть витрину')}}
 return true
}

function profileData(key){
 const [kind,index]=key.split(':'),id=Number(index),user=kind==='author'
 const [handle,base,bio,sets]=(user?peopleInfo:brandInfo)[id]
 const publications=authorDesk.list(feedOrder,user&&id===0).filter(j=>!isBlocked(posts[j][0])).filter(j=>user?posts[j][0]===id:posts[j][3].some(n=>goods[n][0]===id))
 const items=user?[...new Set(publications.flatMap(j=>posts[j][3].filter(n=>linked(j,n))))]:ids.filter(n=>goods[n][0]===id&&!saleStatus(n))
 const own=user&&id===0?authorDesk.identity():{}
 authorDesk.sorted(publications,own.pins)
 const videos=publications.filter(isClip)
 return {key,id,user,name:user?authors[id]:brands[id],handle,bio,publications,videos,items:user&&id===0?sharedShelf?.items||authorDesk.storefront(items):items,sets:user&&id===0?sharedShelf?.sets||authorDesk.shelves():sets,followers:base+Number(following.has(key)),...own}
}
function plural(n,a,b,c){return n%100>=11&&n%100<=14?c:n%10===1?a:[2,3,4].includes(n%10)?b:c}
function quantity(n){return n+' '+plural(n,'товар','товара','товаров')}
function tabs(names,current){
 return '<div class="profileTabs">'+names.map(n=>'<button data-a="tab:'+n+'" aria-pressed="'+(n===current)+'">'+labels[n]+'</button>').join('')+'</div>'
}
function scene(id){
 const [,file,caption,,tile]=posts[id],src=isClip(id)?file.replace('.mp4','.jpg'):file
 if(authorDesk.asset(id))return '<img class="photo" alt="'+esc(caption)+'" src="'+authorDesk.asset(id).cover+'">'
 const photo='<img class="photo" loading="'+(id?'lazy':'eager')+'" alt="'+esc(caption)+'" src="a/'+src+'">'
 if(tile===undefined)return photo
 const rows=file==='daily17.png'?3:2
 return '<span class="scene"><span style="--col:'+tile%3+';--row:'+Math.floor(tile/3)+';--rows:'+rows+';--ratio:'+(rows===3?0.75:2/3)+'">'+photo+'</span></span>'
}
function gallery(list,context='',pins=[]){
 list=list.filter(j=>authorDesk.visible(j)&&!isBlocked(posts[j]?.[0]))
 if(!list.length)return '<p class="profileEmpty">Здесь пока нет публикаций.</p>'
 return '<div class="postGrid">'+list.map(j=>btn(isClip(j)?'video:'+j+context:'post:'+j,scene(j)+(pins.includes(j)?authorDesk.pinMark:'')+(isClip(j)?icon('content'):''),'tile',(isClip(j)?'Видео. ':'Пост. ')+posts[j][2])).join('')+'</div>'
}
function shelf(list){
 return '<div class="profileGrid">'+list.map(n=>btn('item:'+n,pic(n)+'<span>'+esc(goods[n][1])+'</span><b>'+skuLabel(n)+'</b>','productTile')).join('')+'</div>'
}
function stat(action,n,label){
 return btn(action,'<b>'+n+'</b><small>'+label+'</small>','stat')
}
function profileView(d,tab){
 const options=d.user?['posts','videos','shop']:['shop','videos']
 const current=options.includes(tab)?tab:options[0]
 const avatar=d.avatar?'<img class="avatarLarge" src="'+d.avatar+'" alt="">':d.user?img(faces[d.id],'avatarLarge'):'<span class="avatarLarge wordmark">'+d.name+'</span>'
 const count=d.publications.length
 const first=d.user?stat('tab:posts',count,plural(count,'пост','поста','постов')):stat('tab:videos',d.videos.length,'видео')
 const content={
  posts:()=>gallery(d.publications,':'+d.key,d.pins),
  videos:()=>d.videos.length?gallery(d.videos,':'+d.key,d.pins):'<div class="profileEmpty"><h2>Видео пока нет</h2>'+btn('tab:'+(d.user?'posts':'shop'),d.user?'Посмотреть посты':'Открыть витрину','cta')+'</div>',
  shop:()=>(d.user&&d.sets.length?
   '<div class="publicSets" role="group" aria-label="Подборки автора">'+d.sets.map(([title,l,c],index)=>btn('set:'+d.key+':'+index,pic(c??l[0])+esc(title),'publicSet','Подборка «'+title+'»')).join('')+'</div>':'')+shelf(d.items),
  sets:()=>'<div class="setList">'+d.sets.map(([title,list],i)=>btn('set:'+d.key+':'+i,'<span class="setImages">'+list.map(pic).join('')+'</span><span class="setText"><span><b>'+esc(title)+'</b><small>'+quantity(list.length)+'</small></span>'+icon('forward')+'</span>','setCard')).join('')+'</div>'
 }
 return '<header class="profileTop">'+ico('back','back','Назад')+'<b>@'+esc(d.handle)+'</b>'+(d.user?ico('profileSafety:'+d.id,'more','Действия с профилем'):'')+'</header><div class="profileHead"><div class="stats">'+avatar+first+
 stat('followers',d.followers.toLocaleString('ru-RU'),plural(d.followers,'подписчик','подписчика','подписчиков'))+
 stat('tab:shop',d.items.length,plural(d.items.length,'товар','товара','товаров'))+
 '</div><h1>'+esc(d.name)+'</h1><p>'+esc(d.bio)+'</p>'+authorDesk.social(d)+'<div class="profileButtons">'+followButton(d)+ico('shareProfile','share','Поделиться профилем')+'</div></div>'+
 tabs(options,current)+content[current]()
}
function subscriptionList(){
 if(!following.size)return '<div class="profileEmpty">Вы пока ни на кого не подписаны.'+btn('people','Авторы и бренды','cta')+'</div>'
 return [...following].map(key=>{const d=profileData(key);return '<div class="subscription">'+btn(key,(d.user?img(faces[d.id],'ava'):'<span class="ava brandMini">'+d.name+'</span>')+'<span><b>'+d.name+'</b><small>@'+d.handle+'</small></span>','row')+btn('unfollow:'+key,'Отписаться','','Отписаться от '+d.name)+'</div>'}).join('')
}
let myPhoto=''
const menuLines='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5.5h18M3 12h18M3 18.5h18"/></svg>'
function myAvatar(size,photo=myPhoto){
 return validPhoto(photo)?'<img alt="" class="'+size+'" src="'+photo+'">':img('gallery-outfit.webp',size+' demoPortrait')
}
function profileBlank(symbol,title,text,action,cta){
 return '<div class="mineEmpty">'+icon(symbol)+'<h2>'+title+'</h2><p>'+text+'</p>'+btn(action,cta,'cta')+'</div>'
}
function suggestAuthors(shop=false){
 const candidates=[...new Set(recommendations.list().map(j=>posts[j][0]))].slice(0,3)
 const rows=candidates.map(i=>btn('author:'+i+(shop?':shop':''),img(faces[i],'ava')+'<span><b>'+esc(authors[i])+'</b><small>@'+peopleInfo[i][0]+'</small></span>'+icon('forward'),'row',shop?'Открыть витрину · '+authors[i]:'')).join('')
 const lead=shop?'Выберите автора, чтобы посмотреть его витрину. Здесь появятся публикации из ваших подписок.':'Здесь появятся ваши подписки на авторов и бренды.'
 return '<div class="discoverMine'+(shop?' feedSuggestions':'')+'"><h2>На кого подписаться</h2><p>'+lead+'</p>'+rows+btn('people','Все авторы и бренды','soft')+'</div>'
}
function buyerRecent(){
 const history=viewed.preview().filter(key=>{
  if(!/^(item|post|video):\d+$/.test(key))return false
  const [type,x]=key.split(':'),i=+x
  return type==='item'?goods[i]&&!skus[i]?.removed:posts[i]&&authorDesk.visible(i)&&!isBlocked(posts[i][0])&&!concealed.has(i)
 }).slice(0,8)
 const tiles=history.map(key=>{
  const [type,n]=key.split(':'),i=Number(n),item=type==='item'
  const caption=item?price(goods[i][2]):(isClip(i)?'Ролик':'Пост')
  const title=item?goods[i][1]:authors[posts[i][0]]
  return btn(key,'<span class="hubArt">'+(item?pic(i):scene(i))+'</span><b>'+caption+'</b>','hubTile',title+' · '+caption)
 }).join('')
 return tiles?'<section class="hubRecent">'+btn('recent','Недавно смотрели'+icon('forward'),'hubTitle','Вся история просмотров')+'<div class="hubRail">'+tiles+'</div></section>':''
}
function buyerHub(){
 const shortcuts=[['orders','parcel','Заказы','Мои заказы и возвраты'],['account:saved','save','Сохранённое','Сохранённые товары и публикации'],['recent','clock','История','История просмотров']]
 const row=shortcuts.map(([a,k,title,hint])=>btn(a,icon(k)+'<span>'+title+'</span>','hubLink',hint)).join('')
 const interests=btn('interests',icon('filter')+'<span>Мои интересы<small>Настроить рекомендации</small></span>'+icon('forward'),'hubInterest')
 return '<div class="hubLinks">'+row+'</div>'+orderSummary() +'<div class="hubHistory">'+buyerRecent()+'</div>'+interests
}
function myProfile(tab){
 if(tab==='products'){libraryTab=0;return savedPage()}
 if(tab==='saved')return savedPage()
 const active=['products','likes'].includes(tab)?tab:'following'
 const sections=[['following','Подписки','Мои подписки'],['likes','Нравится','Понравившиеся посты и видео']]
 const tabs='<div class="profileTabs mineTabs">'+sections.map(([id,title,label])=>'<button aria-label="'+label+'" data-a="'+('tab:'+id)+'" aria-pressed="'+(active===id)+'">'+title+'</button>').join('')+'</div>'
 const head='<div class="myHead mine"><div class="mineTop"><h1>'+workspace.title()+'</h1>'+(signedIn?notices.button():'')+btn('profileMenu',menuLines,'menuLines','Меню профиля')+'</div>'+
 btn(signedIn?'settings':'accountLogin',(signedIn?myAvatar('avatarLarge'):'<span class="avatarLarge guestBadge" aria-hidden="true">'+icon('user')+'</span>')+'<span><b>'+esc(displayName())+'</b><small>'+(signedIn?'Изменить профиль':'Войти или создать аккаунт')+'</small></span>'+icon('forward'),'identity')+buyerHub()+
 (vault.active?btn('vHome',icon('user')+'<span><b>Синхронизация</b><small data-cloud-state>'+vault.stats()+'</small></span>'+icon('forward'),'savedShortcut'):'')+'</div>'
 let content
 if(active==='following'){
  if(following.size)content='<div class="mineFollowing">'+subscriptionList()+btn('people','Все авторы и бренды','soft')+'</div>'
  else content=suggestAuthors()
 } else content=likes.size?gallery([...likes].reverse()):profileBlank('heart','Понравившиеся публикации','Здесь появятся посты и ролики, которым вы поставили лайк.','feed','Перейти в ленту')
 return head+tabs+content
}
function profileMenu(){
 const row=(a,k,t)=>btn(a,icon(k)+'<span>'+t+'</span>'+icon('forward'),'row')
 panel('Меню профиля','<div class="mineMenu">'+row('vHome','user',vault.active?'Синхронизация':'Вход по ключу')+row('orders','parcel','Мои заказы и возвраты')+(signedIn?notices.button():'')+
 row('recent','clock','История вещей')+row('interests','filter','Мои интересы')+row('insights','info','Как меняется лента')+row('blocked','user','Заблокированные')+row('pathReport','clock','Путь к покупке')+row('vRules','info','Правила беты')+
 row(signedIn?'settings':'accountLogin','user',signedIn?'Изменить профиль':'Войти или создать аккаунт')+
 (signedIn?(vault.active?'':row('switchProfile','people','Войти в другой аккаунт'))+btn('logout','Выйти из аккаунта · '+currentProfile(),'soft'):'')+'</div>')
}
function editMine(){
 const parent=dlg.open&&dlg.querySelector('.mineMenu')?'profileMenu':''
 panel('Изменить профиль','<form class="editMine"><div class="photoEdit">'+myAvatar('avatarLarge')+'<div><input type="file" hidden accept="image/jpeg,image/png,image/webp"><button type="button" class="choose">Выбрать фото</button><button type="button" class="remove">Сбросить фото</button></div></div><small role="status"></small><label>Публичное имя<input type="text" placeholder="Покупатель" maxlength="32" value="'+esc(myName)+'"></label><small>Имя и фото видны в ваших комментариях. </small><button class="cta">Сохранить</button></form>'+btn('reset','Сбросить данные'),parent)
 const form=dlg.querySelector('form'),file=form.querySelector('[type=file]'),save=form.querySelector('.cta'),remove=form.querySelector('.remove'),status=form.querySelector('[role=status]')
 let photo=myPhoto
 let originalName=myName,originalPhoto=myPhoto
 function preview(value){
  photo=value;remove.hidden=!photo;status.textContent=''
  form.querySelector('img').outerHTML=myAvatar('avatarLarge',photo)
 }
 preview(photo)
 remove.onclick=()=>preview('')
 form.querySelector('.choose').onclick=()=>file.click()
 file.onchange=async()=>{
  const f=file.files[0];file.value=''
  if(!f)return
  save.disabled=remove.disabled=file.disabled=true
  status.textContent='Подготовка фото…'
  try{
   if(!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>8*1024*1024)throw Error()
   const bitmap=await createImageBitmap(f)
   try{
    const edge=Math.min(bitmap.width,bitmap.height),canvas=document.createElement('canvas')
    canvas.width=canvas.height=320
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,320,320)
    ctx.drawImage(bitmap,(bitmap.width-edge)/2,(bitmap.height-edge)/2,edge,edge,0,0,320,320)
    const data=canvas.toDataURL('image/jpeg',.8)
    if(!validPhoto(data))throw Error()
    preview(data)
   }finally{bitmap.close()}
  }catch{status.textContent='Выберите фото JPEG, PNG или WebP до 8 МБ.'}
  finally{save.disabled=remove.disabled=file.disabled=false}
 }
 form.onsubmit=e=>{
  e.preventDefault()
  if(save.disabled)return
  if(originalName!==myName||originalPhoto!==myPhoto){
   const field=form.querySelector('[type=text]')
   if(field.value.trim()===originalName)field.value=myName
   if(photo===originalPhoto)preview(myPhoto)
   originalName=myName;originalPhoto=myPhoto
   status.textContent='Профиль изменён в другой вкладке. Проверьте имя и фото перед заменой.'
   save.textContent='Сохранить этот вариант'
   status.scrollIntoView({block:'nearest'})
   return
  }
  const previous=[myPhoto,myName]
  myPhoto=photo;myName=form.querySelector('[type=text]').value.trim()
  if(!storeSocial()){[myPhoto,myName]=previous;status.textContent='Не удалось сохранить. Проверьте свободное место в браузере.';return}
  go(route,true,main.scrollTop,0)
 }
}
let myName=''
function displayName(){return myName||(signedIn?'Покупатель':'Гость')}
function profileKey(){return route.split(':').slice(0,2).join(':')}
function profileAction(action){
 const [k,x,y]=action.split(':'),key=profileKey()
 if(k==='tab'){
  const head=main.querySelector('.profileHead,.myHead'),top=head.getBoundingClientRect().bottom-main.getBoundingClientRect().top+main.scrollTop
  const scroll=main.scrollTop>=top-44?Math.max(0,top-(route.startsWith('account')?0:44)):0
  go((route.startsWith('account')?'account':key)+':'+x,true,scroll,0)
  main.querySelector('.profileTabs [aria-pressed="true"]')?.focus({preventScroll:true})
 }else if(k==='follow'||k==='unfollow'){
  const target=k==='follow'?key:x+':'+y
  const row=k==='unfollow'?main.querySelector('[data-a="unfollow:'+target+'"]'):null
  const index=row?[...main.querySelectorAll('.subscription>button:last-child')].indexOf(row):-1
  if(!changeFollow(target,k==='follow'&&!following.has(target)))return true
  if(dlg.open)dlg.close()
  refreshFollows()
  if(k==='follow')main.querySelector('.profileButtons [data-a=follow]')?.focus({preventScroll:true})
  else{
   const buttons=main.querySelectorAll('.subscription>button:last-child')
   ;(buttons[Math.min(index,buttons.length-1)]||main.querySelector('[data-a=people]'))?.focus({preventScroll:true})
  }
 }else if(k==='followers'){
  const d=profileData(key)
  const sample=authors.map((_,i)=>i).filter(i=>!d.user||i!==d.id).slice(0,3)
  panel('Подписчики','<p>'+d.followers.toLocaleString('ru')+' '+plural(d.followers,'подписчик','подписчика','подписчиков')+'</p>'+(following.has(key)?btn('account',myAvatar('ava')+'Вы · '+esc(displayName()),'row'):'')+''+sample.map(person).join('')+btn('follow',following.has(key)?'Отписаться':'Подписаться','cta'))
 }else if(k==='profileMenu')profileMenu()
 else if(k==='settings')editMine()
 else return false
 return true
}

// Test workspaces only.
// Explicit, short-lived copies. No vault credential or order reference leaves the profile.
const screening=(()=>{
 const endpoint=(location.hostname==='127.0.0.1'?'http://127.0.0.1:22630':'https://loreco.ru')+'/api/buyer-beta-v1/screen'
 const enc=new TextEncoder(),dec=new TextDecoder()
 const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s)}
 const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 const token=()=>b64(crypto.getRandomValues(new Uint8Array(32))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 const keyOf=k=>crypto.subtle.importKey('raw',un64(k),'AES-GCM',false,['encrypt','decrypt'])
 const params=(iv,n)=>({name:'AES-GCM',iv,additionalData:enc.encode('screen-v1-'+n)})
 const text={sending:'Загрузка не завершена',pending:'Ожидает проверки',approved:'Одобрено для просмотра',ads:'Уточните маркировку',sound:'Проверьте права на звук',content:'Доработайте материал'}
 const button=(a,t,c='soft')=>btn('screen:'+a,t,c)
 const box=(title,body)=>panel(title,'<section class="pt inspection">'+body+'</section>')
 let viewer=null,url=null,running=false
 async function request(token,op,rest={}){
  const r=await fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({op,...rest}),signal:AbortSignal.timeout(45000)})
  if(!r.ok)throw Error(String(r.status))
  return r.json()
 }
 function cleanup(){if(url){URL.revokeObjectURL(url);url=null}}
 queueMicrotask(()=>dlg.addEventListener('close',()=>{if(!dlg.open){cleanup();viewer=null}}))
 function incoming(){
  const match=location.hash.match(/^#screen:([\w-]{43})\.([\w-]{43})$/)
  if(!match)return false
  history.replaceState(null,'',location.pathname+location.search+'#account')
  go('account',true)
  viewer={token:match[1],key:match[2]}
  display(viewer)
  return true
 }
 async function display(ctx){
  cleanup()
  box('Закрытый показ','<p role="status">Проверяем доступ…</p>')
  try{
   const info=await request(ctx.token,'status')
   if(viewer!==ctx)return
   if(!['pending','approved'].includes(info.state))return box('Проверка',text[info.state])
   const key=await keyOf(ctx.key)
   async function get(n){
    const raw=un64((await request(ctx.token,'part',{part:n})).body)
    return crypto.subtle.decrypt(params(raw.slice(0,12),n),key,raw.slice(12))
   }
   const meta=JSON.parse(dec.decode(await get(0)))
   if(!/^(image\/(jpeg|webp|png)|video\/(mp4|webm|quicktime))$/.test(meta.type))throw Error()
   const pieces=[]
   for(let i=1;i<info.count;i++){if(viewer!==ctx)return;pieces.push(await get(i))}
   if(viewer!==ctx||!dlg.open)return
   url=URL.createObjectURL(new Blob(pieces,{type:meta.type}))
   const review=info.role==='review'&&info.state==='pending'
   box(review?'Проверка публикации':'Закрытый показ',
    '<small>Доступ до '+new Date(info.expires*1000).toLocaleString('ru')+'</small>'+
    (meta.ad?'<p><b>Реклама · пример</b><br>'+esc(meta.ad.name)+' · ИНН '+esc(meta.ad.inn)+'<br>erid: '+esc(meta.ad.code)+'</p>':'<p>Без рекламы · по оценке автора</p>')+
    (meta.type.startsWith('video')?'<video playsinline controls src="'+url+'"></video>':'<img alt="Фото публикации" src="'+url+'">')+
    '<p class="ptCaption">'+esc(meta.caption)+'</p>'+meta.items.filter(i=>Number.isInteger(i)&&goods[i]).map(i=>btn('item:'+i,esc(goods[i][1])+icon('forward'),'sheetJump')).join('')+
    (review?'<p>Автор подтвердил права на материал. Проверьте содержание, звук и сведения о рекламе. Зритель получит доступ только после одобрения.</p>'+button('approved','Одобрить показ','cta')+'<details><summary>Вернуть на доработку</summary>'+button('ads','Маркировка')+button('sound','Права на звук')+button('content','Содержание')+'</details>':''))
  }catch(e){if(viewer===ctx)box('Закрытый показ','<p>'+(e.message==='404'?'Доступ закрыт или срок истёк.':e.message==='403'?'Просмотр пока недоступен.':'Не удалось загрузить материал. Проверьте связь и ссылку.')+'</p>'+button('reload','Проверить ещё раз'))}
 }
 async function action(a){
  const op=a.split(':')[1],ctx=viewer
  if(!ctx||running)return
  if(op==='reload')return display(ctx)
  if(!['approved','content','ads','sound'].includes(op))return
  running=true
  try{
   const r=await request(ctx.token,op)
   if(viewer===ctx){cleanup();box('Решение сохранено','<b>'+text[r.state]+'</b><p>Автор увидит ответ в разделе «Проверка и доступ».</p>')}
  }catch{if(viewer===ctx)box('Проверка',button('reload','Проверить статус'))}
  finally{running=false}
 }
 function form(t,start){
  if(t.kind==='photo'&&t.cuts?.length>1)return box('Подборка фото','<p>Закрытый показ пока доступен для одного фото или ролика. Подборка остаётся в вашем профиле.</p>')
  if(t.kind==='video'&&Number(t.original??1)!==1)return box('Исходный звук','<p>В этом ролике изменена громкость. Чтобы случайно не передать исходную дорожку, используйте готовый файл с нужным звуком.</p>')
  if(t.track)return box('Музыка','<p>Этот трек доступен только в редакторе и личном просмотре. Для закрытого показа создайте версию без музыки из библиотеки.</p>')
  box('Условия показа','<p>До 24 часов по ссылке. Зашифрованная копия файла с исходным звуком, подписи и отмеченных товаров попадёт на сервер. Используйте только тестовые материалы.</p>'+
   '<form id="ptSend"><label>Реклама<select required name="usage"><option value="">Выберите вариант</option><option value="unsure">Нужна проверка условий</option><option value="plain">Без рекламы</option><option value="ad">Реклама · тест маркировки</option></select></label>'+
   '<small>Если товар предоставил бренд или предусмотрена комиссия, проверьте условия до показа. Не уверены — оставьте пост в профиле.</small>'+
   '<fieldset hidden disabled><legend>Пример маркировки</legend><label>Рекламодатель<input name="company" required maxlength="70" placeholder="Вымышленный бренд"></label><label>ИНН · тестовые цифры<input name="inn" required inputmode="numeric" pattern="[0-9]{10}([0-9]{2})?"></label><label>Идентификатор рекламы<input name="code" required pattern="TEST[0-9A-Za-z]{3,32}" placeholder="TEST123"></label><small>Только вымышленные сведения. Регистрации рекламы нет.</small></fieldset>'+
   '<label class="ptCheck"><input type="checkbox" required>У меня есть права на материал и исходный звук для выбранного использования. Разрешаю закрытый показ по ссылке.</label><p role="status"></p><button class="cta">Передать на проверку</button></form>')
  const f=dlg.querySelector('#ptSend'),field=f.querySelector('fieldset'),s=f.querySelector('[role=status]')
  f.elements.usage.onchange=()=>{field.hidden=field.disabled=f.elements.usage.value!=='ad';s.textContent=''}
  f.onsubmit=e=>{
   e.preventDefault()
   const {usage,company,inn,code}=Object.fromEntries(new FormData(f))
   if(usage==='unsure'){s.textContent='Уточните условия размещения до отправки.';return}
   if(usage==='ad'&&!company.trim()){s.textContent='Укажите рекламодателя';return}
   if(!running)start(usage==='ad'?{name:company.trim(),inn,code}:null,s)
  }
 }
 async function send(file,meta,entry,s){
  const key=await keyOf(entry.key),size=1048576,count=1+Math.ceil(file.byteLength/size)
  if(count>41||count<2)throw Error()
  await request(entry.owner,'create',{count,review:entry.review,read:entry.read})
  for(let n=0;n<count;n++){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const raw=n?file.slice((n-1)*size,n*size):enc.encode(JSON.stringify(meta))
   const cipher=await crypto.subtle.encrypt(params(iv,n),key,raw)
   const bytes=new Uint8Array(12+cipher.byteLength)
   bytes.set(iv);bytes.set(new Uint8Array(cipher),12)
   s.textContent='Загрузка · '+(n+1)+' из '+count
   await request(entry.owner,'send',{part:n,body:b64(bytes)})
  }
 }
 function manage(t,load,slot){
  const old=personalRead(slot,null),profile=shoppingKey
  const same=()=>shoppingKey===profile&&dlg.open&&dlg.querySelector('.inspection')
  const again=()=>manage(t,load,slot)
  if(!old)return form(t,async(ad,s)=>{
   running=true
   try{
    const raw=await load()
    if(!s.isConnected||profile!==shoppingKey)return
    if(!raw||!/^(image\/(jpeg|png|webp)|video\/(mp4|quicktime|webm))$/.test(raw.type.split(';')[0])){s.textContent='Используйте JPEG, PNG, WebP, MP4, MOV или WebM.';return}
    const entry={owner:token(),review:token(),read:token(),key:token()}
    if(!personalWrite(slot,entry))return
    await send(raw.file,{type:raw.type.split(';')[0],items:t.items,caption:t.caption,ad},entry,s)
    if(s.isConnected&&same())again()
   }catch{if(s.isConnected){s.textContent='Передача прервана. Откройте проверку заново и удалите неполную копию.';s.closest('form').querySelector('button').disabled=true}}
   finally{running=false}
  })
  box('Проверка и доступ','<p role="status">Получаем решение…</p>')
  const el=dlg.querySelector('.inspection')
  request(old.owner,'status').then(r=>{
   if(!el.isConnected||!same())return
   const access=r.state==='approved'?old.read:r.state==='pending'?old.review:''
   const link=location.origin+location.pathname+'#screen:'+access+'.'+old.key
   el.innerHTML='<b>'+text[r.state]+'</b><p>Копия действует до '+new Date(r.expires*1000).toLocaleString('ru')+'. Последующие изменения и архивирование оригинала её не меняют.</p>'+
    (access?'<label>'+(r.state==='pending'?'Ссылка для проверяющего':'Ссылка для зрителей')+'<input readonly value="'+esc(link)+'"></label><small>'+(r.state==='pending'?'Передайте только доверенному человеку. По ссылке можно принять решение.':'Просмотр доступен всем, у кого есть ссылка.')+'</small><button class="cta ptCopy">Скопировать ссылку</button>':'<p>Удалите копию перед повторной отправкой.</p>')+
    '<button class="soft ptRefresh">Обновить статус</button><button class="soft ptRemove">Удалить копию и закрыть доступ</button>'
   if(access)el.querySelector('.ptCopy').onclick=async e=>{const b=e.currentTarget;try{await navigator.clipboard.writeText(link);b.textContent='Скопировано'}catch{el.querySelector('input').select()}}
   el.querySelector('.ptRefresh').onclick=again
   el.querySelector('.ptRemove').onclick=async e=>{
    const b=e.currentTarget
    if(!b.dataset.confirm){b.dataset.confirm=1;b.textContent='Подтвердить удаление';return}
    try{await request(old.owner,'delete');if(profile===shoppingKey)personalWrite(slot,null);if(el.isConnected)box('Доступ закрыт','<p>Копия удалена с сервера.</p>')}
    catch{if(el.isConnected)b.textContent='Повторить удаление'}
   }
  }).catch(e=>{
   if(!el.isConnected||!same())return
   if(e.message==='404'){personalWrite(slot,null);box('Копия недоступна','<p>Срок истёк или передача не завершилась. Откройте пост заново.</p>')}
   else el.textContent='Не удалось проверить статус. Откройте снова, когда появится связь.'
  })
 }
 return {manage,incoming,action}
})()

const workspace=(()=>{
 const roles=['author','brand'],label={author:'Блогер',brand:'Бренд'}
 const current=()=>route.startsWith('studio:')?route.split(':')[1]:'buyer'
 // Local access to the isolated creator trial. No production permissions.
 const trial=new URLSearchParams(location.search).get('example')==='pilot'
 const applied=()=>personalRead('apply.author',{})||{}
 const stateName=r=>({clarify:'Нужно уточнение',declined:'Можно подать заново',approved:'Кабинет доступен'})[r.step]||''
 function trialForm(r){
  const item=(id,t,c='soft')=>btn('admit:'+id,t,c)
  const test='<small>Используйте вымышленные данные. Заявка останется в профиле.</small>'
  if(r.step==='approved')return '<div class="pt"><b>Заявка одобрена</b><p>'+esc(r.name)+' · Начните с выбора товара. Решение о публикации остаётся за вами.</p>'+item('enter','Открыть кабинет','cta')+'</div>'
  if(r.sent)return '<div class="pt"><b>Заявка на проверке</b><p>'+esc(r.name)+' · '+esc(r.about)+'</p>'+test+'<details><summary>Проверить варианты ответа</summary>'+item('clarify','Запросить уточнение')+item('declined','Отказать')+item('approved','Одобрить','cta')+'</details>'+btn('workWithdraw:author','Отозвать заявку','soft')+'</div>'
  const help=r.step==='clarify'?'Уточните тематику блога. Приведите пример обзора товара.':r.step==='declined'?'В заявке отказано. Укажите прямую ссылку на открытый профиль и подайте заново.':''
  return help?'<div class="pt"><b>'+stateName(r)+'</b><p role="status">'+help+'</p></div>':''
 }
 function admission(k){
  if(!signedIn||!dlg.open||dlg.dataset.application!=='author')return
  const r=applied()
  if(k==='enter'&&r.step==='approved'){
   if(!trial)return location.assign(location.pathname+'?example=pilot#join-author')
   slideOut();authorDesk.load();return open('author')
  }
  if(!r.sent||!['clarify','approved','declined'].includes(k))return
  if(personalWrite('apply.author',{...r,sent:false,step:k,prior:k==='clarify'?r.about:r.link}))picker('author',true)
 }
 const allowed=r=>roles.includes(r)&&signedIn&&!deskMode&&(trial?r==='author'&&applied().step==='approved':shoppingKey===baseKey)
 const name=r=>r==='author'?(authorDesk.identity().name||authors[0]):r==='brand'?brands[0]:displayName()
 const avatar=r=>r==='author'?img(faces[0],'ava'):r==='brand'?'<span class="ava brandMini">MUSE</span>':myAvatar('ava')
 const state={buyer:{page:'account',y:0,compact:false},author:{y:0},brand:{y:0}}
 const read=r=>personalRead('roles.'+r,{})||{}
 const application=r=>personalRead('apply.'+r,{})||{}
 const key=r=>'roles.'+r
 const title=()=>btn('workspace','<span>'+(current()==='buyer'?(signedIn?'Личный профиль':'Мой профиль'):esc(name(current())))+'</span>'+icon('down'),'wsTitle','Мои профили')
 function picker(edit,show=false){
  const r=current(),demo=allowed('author')
  function row(id,action,sub,heading=name(id)){
   const active=id===r
   return '<button class="wsRow" data-a="'+action+'" '+(active?'aria-current="true"':'')+'>'+avatar(id)+'<span><b>'+esc(heading)+'</b><small>'+esc(sub)+'</small></span>'+(active?'<i>'+icon('check')+'</i>':icon('forward'))+'</button>'
  }
  let html=row('buyer','workOpen:buyer','Личный профиль')
  if((demo||!signedIn)&&(!trial||demo)){
   html+=roles.filter(id=>!trial||allowed(id)).map(id=>row(id,'workOpen:'+id,label[id]+'')).join('')
   if(!signedIn)html+='<p class="wsHint">Войдите через Яндекс ID, чтобы попробовать обе роли.</p>'
  }
  const pendingRoles=signedIn?roles.filter(id=>application(id).sent):[]
  if(!demo||show||edit){
   html+='<h3>Подключить свой профиль</h3>'
   for(const id of (trial?['author']:roles)){
    const req=signedIn?application(id):{}
    const sub=id==='author'&&stateName(req)?stateName(req):req.sent?'На проверке':req.name||req.link||req.about?'Продолжить заявку':id==='author'?'Рекомендовать товары':'Работать с авторами'
    html+=btn('workApply:'+id,icon(id==='brand'?'brand':'user')+'<span><b>'+(id==='brand'?'Я представляю бренд':'Я блогер')+'</b><small>'+sub+'</small></span>'+icon(id===edit?'up':'down'),'wsRow wsAdd')
    if(edit===id)html+=fields(id,req)
   }
  }else{
   html+=btn('workAdd',icon('plus')+'<span>'+(pendingRoles.length?'Заявки на проверке · '+pendingRoles.length:'Подключить свой профиль')+'</span>','wsMore')
   html+='<p class="wsHint">Для быстрой смены роли удерживайте значок профиля внизу. Корзина сохранится.</p>'
  }
  panel('Мои профили','<div class="wsChoices">'+html+'</div>')
  dlg.dataset.application=edit||''
  if(edit)bindForm(edit)
  rememberShoppingPage()
 }
 function fields(id,d){
  const prefix=id==='author'?trialForm(d):''
  if(prefix&&(d.sent||d.step==='approved'))return prefix
  if(d.sent)return '<p class="wsHint">'+esc(d.name)+' · На проверке. Заявка сохранена в профиле.</p>'+btn('workWithdraw:'+id,'Отозвать заявку','soft')
  const author=id==='author'
  return prefix+'<form class="wsForm"><label>'+(author?'Публичное имя':'Название бренда')+'<input name="alias" required maxlength="64" value="'+esc(d.name||'')+'"></label><label>'+(author?'Ссылка на ваш блог':'Сайт или каталог бренда')+'<input name="link" inputmode="url" placeholder="https://" maxlength="240" required value="'+esc(d.link||'')+'"></label><label>'+(author?'О чём ваш блог':'Ваша роль в компании')+'<input name="about" maxlength="100" required value="'+esc(d.about||'')+'"></label><small>Используйте вымышленные данные. Заявка останется в профиле. '+(author?'Решение можно смоделировать после подачи.':'Для допуска проверяются полномочия представителя.')+'</small><p role="status"></p><button class="cta" type="submit">'+(prefix?'Отправить повторно':'Подать заявку')+'</button></form>'
 }
 function bindForm(id){
  const form=dlg.querySelector('.wsForm')
  if(!form){
   const b=dlg.querySelector('.pt')||dlg.querySelector('[data-a="workWithdraw:'+id+'"]')
   if(b)requestAnimationFrame(()=>{if(b.isConnected)dlg.scrollTop=b.offsetTop-220})
   return
  }
  const {alias,link,about}=form.elements
  if(!form.elements.alias.value&&id==='author'&&myName)alias.value=myName
  const status=form.querySelector('[role=status]')
  function save(sent=false){
   if(application(id).sent){picker(id);return false}
   const r=application(id)
   if(r.step==='approved')return false
   if(sent&&((r.step==='clarify'&&r.prior===about.value.trim())||(r.step==='declined'&&r.prior===link.value.trim()))){
    status.textContent=r.step==='clarify'?'Дополните описание блога':'Обновите ссылку на профиль'
    return false
   }
   const ok=personalWrite('apply.'+id,{...r,step:sent?'pending':r.step,name:alias.value.trim(),link:link.value.trim(),about:about.value.trim(),sent})
   status.textContent=ok?'Черновик сохранён':'Не удалось сохранить'
   return ok
  }
  form.oninput=()=>save()
  form.onsubmit=e=>{
   e.preventDefault()
   if(!alias.value.trim()||!about.value.trim()){status.textContent='Заполните все поля';return}
   try{
    const url=new URL(link.value.includes('://')?link.value:'https://'+link.value)
    if(!['https:','http:'].includes(url.protocol)||!url.hostname.includes('.')||url.username||url.password)throw Error()
   }catch{status.textContent='Проверьте ссылку на сайт или профиль';link.focus();return}
   if(save(true))picker(id)
  }
  const position=()=>{
   if(!form.isConnected||!dlg.open||form.contains(document.activeElement))return
   const top=form.offsetTop,room=dlg.clientHeight
   if(id==='author'&&dlg.querySelector('.pt')){dlg.scrollTop=Math.max(0,dlg.querySelector('.pt').offsetTop-85);return}
   dlg.scrollTop=Math.max(0,Math.min(top-80,Math.max(top-140,top+form.offsetHeight+23-room)))
  }
  requestAnimationFrame(position)
  if(!reduced.matches)Promise.allSettled(dlg.getAnimations().map(a=>a.finished)).then(position)
 }
 function remember(){
  const r=current()
  if(r==='buyer'&&!route.startsWith('account'))return
  const s=state[r]
  s.y=main.scrollTop;s.compact=nav.classList.contains('compact')
  if(r==='buyer')s.page=route
  else s.open=[...main.querySelectorAll('details[open]')].map(el=>el.id)
 }
 function personal(){
  if(current()==='buyer')return slideOut()
  remember()
  nav.classList.remove('compact')
  if(state.buyer.direct)return returnShopping()
  go(state.buyer.page,true,state.buyer.y,-1)
 }
 function returnShopping(){
  const frame=state.buyer.direct||stack.pop()||['feed',0]
  state.buyer.direct=null
  if(/^(checkout|pickup)$/.test(frame[0])&&!purchase.count())return go('cart',true)
  if(/^(success|receipt):/.test(frame[0])&&!purchase.find(+frame[0].split(':')[1]))return go('orders',true)
  if(blockedRoute(frame[0]))return go('feed',true)
  resumeFrame(frame)
 }
 function open(id){
  if(id===current())return slideOut()
  if(id==='buyer')return personal()
  if(!allowed(id))return picker()
  if(current()==='buyer'){
   state.buyer.direct=route!=='account'?checkpoint():null
   state.buyer.compact=nav.classList.contains('compact')
  }
  remember()
  nav.classList.remove('compact')
  go('studio:'+id,true,state[id].y)
 }
 function action(a){
  const [k,id]=a.split(':')
  if(k==='make'&&(allowed('author')||current()==='brand'&&allowed('brand'))){authorDesk.action(a);return true}
  if(k==='workspace'){picker();return true}
  if(k==='admit'){admission(id);return true}
  if(k==='workAdd'){picker(null,true);return true}
  if(k==='workOpen'||k==='workApply'){
   if(k==='workApply'&&signedIn&&dlg.open&&dlg.querySelector('.wsChoices')&&dlg.dataset.application===id){picker(null,true);return true}
   if(!roles.includes(id)&&id!=='buyer')return true
   if(id!=='buyer'&&!signedIn)beginAccess(a)
   else if(k==='workApply')picker(id,true)
   else open(id)
   return true
  }
  if(k==='workWithdraw'&&signedIn&&roles.includes(id)&&application(id).sent){
   personalWrite('apply.'+id,{...application(id),sent:false});picker(id);return true
  }
  if(k==='workBuy'){
   remember()
   nav.classList.remove('compact')
   returnShopping()
   return true
  }
  if(k==='workItem'&&roles.includes(current())){
   const info=main.querySelector('.wsSelected')
   const item=Number(id)
   const same=info.dataset.item===id
   info.dataset.item=same?'':id
   info.hidden=same
   info.innerHTML=same?'':'<b>'+esc(goods[item][1])+'</b><small>'+esc(brands[goods[item][0]])+' · '+price(goods[item][2])+'</small>'
   main.querySelectorAll('.wsGrid button').forEach(b=>b.setAttribute('aria-expanded',String(!same&&b.dataset.a===a)))
   if(!same)info.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'nearest'})
   return true
  }
  if(k==='workJump'){
   jump(id);return true
  }
  return false
 }
 function home(){
  if(current()==='author')return authorDesk.render(title())
  const extra=authorDesk.brandPage(title());if(extra)return extra
  const r=current(),author=r==='author',d=read(r),p=profileData(r+':0')
  const stats=author?[[p.publications.length,'Публикации'],[p.items.length,'Товары'],[p.followers.toLocaleString('ru'),'Подписчики']]:[[p.items.length,'Товары'],[p.videos.length,'Видео'],[p.followers.toLocaleString('ru'),'Подписчики']]
  const details=(id,text,body)=>'<details id="'+id+'" '+(state[r].open?.includes(id)?'open':'')+'><summary>'+text+icon('down')+'</summary>'+body+'</details>'
  const note='<label>Личная заметка<textarea rows="3" maxlength="500" placeholder="Видна только в этом кабинете">'+esc(d.note||'')+'</textarea></label><small role="status">'+(d.note?'Черновик сохранён':'Заметка доступна только вам')+'</small>'
  return '<div class="wsHome"><div class="wsTop"><h1>'+title()+'</h1>'+btn('workBuy','К покупкам','wsReturn')+'</div>'+
   '<div class="wsBio">'+avatar(r)+'<div><b>'+label[r]+'</b><small>@'+esc(p.handle)+'</small></div></div>'+
   '<div class="wsStats">'+stats.map(([v,t])=>'<div><b>'+v+'</b><small>'+t+'</small></div>').join('')+'</div>'+
   authorDesk.tasksButton()+exchange.brief()+'<div class="bzLaunch">'+btn('make:biz:sku','Мои товары'+icon('forward'))+btn('make:biz:people','Поиск блогеров'+icon('forward'))+btn('make:biz:offer','Предложить товар','cta')+'</div>'+
   '<section id="wsShelf"><h2>'+(author?'Моя витрина':'Мои товары')+'</h2><div class="wsGrid">'+p.items.slice(0,3).map(i=>btn('workItem:'+i,pic(i)+'<b>'+price(goods[i][2])+'</b>','',goods[i][1])).join('')+'</div><div class="wsSelected" hidden></div></section>'+
   details('wsNote',author?'Заметка к рекомендации':'Заметка к запросу',note)+
   details('wsInfo','О профиле','<p>'+esc(p.bio)+'</p><small>Переписка видна только вам.</small>')+'</div>'
 }
 function navItems(){
  const author=current()==='author'
  return [['top','house','Главная'],['wsShelf','bag','Товары'],['wsNote','plus','Написать заметку'],['wsReview','inbox','Входящие'],['wsInfo','user','О профиле']]
 }
 function select(id){
  for(const b of nav.children){
   const yes=b.dataset.a==='workJump:'+id
   b.classList.toggle('sel',yes)
   if(yes)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current')
  }
 }
 function workNav(){
  if(current()==='author')return authorDesk.bind()
  authorDesk.brandNav()
  const el=main.querySelector('#wsNote textarea')
  if(el)el.oninput=()=>{
   el.parentNode.nextElementSibling.textContent=personalWrite(key(current()),{note:el.value})?'Черновик сохранён':'Не удалось сохранить'
  }
 }
 function jump(id){
  const target=id==='top'?main.querySelector('.wsHome'):document.getElementById(id)
  if(!target)return
  if(target.tagName==='DETAILS')target.open=true
  if(id==='wsNote')target.querySelector('textarea').focus({preventScroll:true})
  if(id==='top')main.scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'})
  else target.scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'})
  state[current()].tab=id;select(id)
 }
 function snapshot(){
  state.author.desk=authorDesk.state()
  remember()
  const editing=dlg.open&&dlg.querySelector('.wsChoices')&&dlg.dataset.application
  const login=dlg.open&&pending?.action?.startsWith('workApply:')?pending.action.split(':')[1]:null
  return {...state,apply:editing||login||null}
 }
 function resume(saved){
  if(roles.includes(saved?.apply)&&(route.startsWith('account')||route.startsWith('studio:')))action('workApply:'+saved.apply)
 }
 function restore(saved){
  if(!saved)return
  authorDesk.restore(saved.author?.desk)
  for(const id of ['buyer',...roles])if(saved[id])Object.assign(state[id],saved[id])
 }
 return {title,action,allowed,personal,home,nav:workNav,snapshot,restore,resume}
})()

// One local creator, separate from the brand and from private shopping data.
const authorDesk=(()=>{
  function privatePosts(d){
  if(!d.logs.some((t,n)=>t.file&&t.uid&&(ownPost(base+n)||personalRead('screen.'+t.uid,null))))return ''
  return '<details class="pt ptPosts"><summary>Проверка и доступ</summary><small>Закрытый показ по ссылке. Управление копиями доступно и после архивирования.</small>'+
   d.logs.map((t,n)=>!t.file||((!visible(base+n)||d.edits[base+n]?.deleted)&&!personalRead('screen.'+t.uid,null))?'':dual('screen:'+n,esc((t.caption||'Публикация').slice(0,55))+icon('forward'),'sheetJump')).reverse().join('')+'</details>'
 }
 function screenPost(n){
  const d=data(),t=d.logs[+n],j=base+(+n)
  if(!t?.file||!t.uid)return
  const slot='screen.'+t.uid
  if(!ownPost(j)&&!personalRead(slot,null))return
  screening.manage({...t,caption:posts[j][2],items:posts[j][3]},()=>fileEntry(t.file),slot)
 }
 const accountRows=()=>calculate(30,preview).lines.map(l=>({...l,id:'s'+l.ago,name:goods[l.i][1],date:dateLabel(l.ago),paid:l.ago>=10?l.earned:0}))
 function wallet(r){
  const lines=accountRows(),sum=k=>lines.reduce((s,l)=>s+l[k],0)
  return '<details class="dbPanel trialPayout"><summary>Баланс и выплаты'+icon('down')+'</summary><p>За 30 дней · вывод отключён.</p>'+
   pair('На проверке',rub(sum('waiting')))+pair('Начислено до возвратов',rub(sum('gross')))+pair('Корректировки',(sum('adjusted')?'−':'')+rub(sum('adjusted')))+pair('Выплачено',rub(sum('paid')))+pair('Доступный остаток',rub(sum('earned')-sum('paid')),'dbNet')+
   '<p>В остатке только подтверждённые покупки за вычетом возвратов и выплат. Образцы в расчёт не входят.</p>'+dual('fin:history','История операций','soft')+'</details>'
 }
 function finance(op,id){
  if(tab!=='stats'||report!=='money')return
  const key=deskStorage+'.amountClaims',tickets=personalRead(key,{})||{}
  const list=accountRows(),item=list.find(x=>x.id===id)
  const show=(title,h)=>panel(title,'<div class="pt">'+h+'</div>')
  if(op==='history')return show('История операций','<small>За 30 дней · без перечисления денег</small>'+(list.map(x=>dual('fin:row:'+x.id,'<span>'+esc(x.name)+'<small>'+x.date+' · '+(tickets[x.id]?'Есть обращение':x.waiting?'На проверке':x.paid?'Выплата':x.adjusted?'Корректировка':'Начисление')+'</small></span><b>'+rub(x.earned||x.waiting)+'</b>','ptLine')).join('')||'<p>Операций пока нет.</p>'))
  if(!item)return
  const x=item
  if(['refund','rate','total'].includes(op)&&!tickets[id]){
   tickets[id]={date:Date.now(),reason:{refund:'Возврат',rate:'Комиссия',total:'Сумма выплаты'}[op]}
   if(!personalWrite(key,tickets))return
  }
  const q=tickets[id]
  show('Расчёт по покупке','<b>'+esc(x.name)+'</b><small>'+x.date+'</small>'+
   pair('Товар',price(x.unit)+' × '+x.qty)+pair('Комиссия LORECO',x.rate+'%')+pair('Ваша доля комиссии',x.share+'%')+
   pair('На проверке',rub(x.waiting))+pair('Начисление',rub(x.gross))+pair('Возврат',rub(-x.adjusted||0))+pair('Выплата',rub(x.paid))+pair('Остаток',rub(x.earned-x.paid),'dbNet')+
   (q?'<p role="status">Обращение · '+esc(q.reason)+' · '+new Date(q.date).toLocaleDateString('ru')+'. Сохранено в профиле, без отправки.</p>':'<details><summary>Оспорить сумму</summary><small>Обращение сохранится без отправки.</small>'+['refund','rate','total'].map((k,n)=>dual('fin:'+k+':'+id,['Возврат','Комиссия','Сумма выплаты'][n],'soft')).join('')+'</details>')+dual('fin:history','К истории','soft'))
 }

 const base=posts.length,assetMap=new Map(),cache=new Map(),tabs=['home','items','create','mail','mine']
 const samples={photo:[0,2,9],video:[5,7,6]}
 let tab='home',kind='photo',report='reach',days=7,scope='all',q='',message='',busy=false
 let archived=[],pending=Promise.resolve(),dbPromise
 const empty=()=>({logs:[],requests:{},drafts:{}})
 // Local, isolated preview fixture. Never overwrite an existing demo account's threads.
 const sampleQueue=location.hostname==='127.0.0.1'&&new URLSearchParams(location.search).get('example')==='queue'
 const applicant=new URLSearchParams(location.search).get('example')==='pilot'
 const preview=applicant?'new':new URLSearchParams(location.search).get('example')
 const isolated=['launch','scale','flow','new','clicks','review','insights','goods','samples','results','edit'].includes(preview)
 const dashboard=preview==='dashboard'||preview==='insights'
 const examples=preview==='results'||preview==='samples'||preview==='goods'||dashboard||new URLSearchParams(location.search).get('example')==='offers'
 const deskStorage=applicant?'trial.creator.v1':isolated?'preview.'+preview+'.v1':dashboard?'preview.dashboard.v1':examples?'preview.offers.v1':sampleQueue?'preview.queue.v1':'author.v1'
 function queueExample(){
  const d=normalize(empty()),indices=goods.map((g,i)=>g&&g[0]===0?i:-1).filter(i=>i>=0),now=Date.now()
  for(let n=1;n<=2500;n++){
   const id='demo'+n,at=now-n*60000,task='Пример №'+n+' · Предлагаем познакомиться с товаром.'
   d.threads[id]={id,i:indices[(n-1)%indices.length],type:'offer',phase:'offered',at,unread:n%3?'author':'',task,lines:[['brand',task,at]]}
  }
  d.threads.sDemo={id:'sDemo',i:0,type:'sample',phase:'sent',format:'photo',fit:'M',place:0,at:now,lines:[['brand','Образец отправлен.',now]]}
  d.drafts.photo={sample:0,items:[0],caption:'Образ на выходные'}
  return d
 }
 const save=d=>personalWrite(deskStorage,d)
 function data(){
  let d=personalRead(deskStorage,null)
  if(!d&&['flow','scale'].includes(preview)&&workspace.allowed('brand')){d=preview==='scale'?stressSeed():seedFlow();save(d)}
  if(!d&&examples&&workspace.allowed('author')){
   d=normalize(empty())
   if(['samples','results'].includes(preview)){
    for(const [i,phase,delivered] of [[2,'approved',false],[4,'sent',false],[5,'sent',true],[8,'received',true]]){
     const id='pack'+i,at=Date.now()-i*60000
     const status=phase==='approved'?'Запрос одобрен. Выберите пункт выдачи.':phase==='received'?'Образец получен.':delivered?'Образец доставлен в пункт выдачи.':'Образец в пути.'
     d.threads[id]={id,i,type:'sample',phase,at,delivered,place:phase==='approved'?null:0,fit:purchase.sizeOf(i)?skuSizes(i).find(s=>stock(i,s)>0):'',lines:[['brand',status,at]]}
    }
   }
   if(preview==='goods'){
    d.requests[5]='ready';d.requests[24]='ready';d.requests[4]='pending'
    d.box={saved:[0,5,1,8,4],removed:[24],visibility:{},links:[],seq:1}
   }
   if(['insights','results'].includes(preview)){d.requests[4]='ready';d.requests[5]='ready'}
   if(dashboard)d.threads.package1={id:'package1',type:'sample',i:2,phase:'sent',delivered:true,fit:'M',format:'photo',place:0,at:Date.now(),unread:'author',lines:[['brand','Образец доставлен. Подтвердите получение, когда заберёте его.',Date.now()]]}
   goods.forEach((g,i)=>{
    const id='preview'+i,at=Date.now()-i*60000,task=invitation(i)
    d.threads[id]={id,i,type:'offer',invitesSample:isMuse(i)&&[0,4,9].includes(i),phase:'offered',at,unread:'author',task,lines:[['brand',task,at]]}
   })
   save(d)
  }
  if(!d&&sampleQueue&&workspace.allowed('author')){d=queueExample();save(d)}
  return normalize(d||empty())
 }

 const draft=d=>d.drafts[kind]||{sample:samples[kind][0],items:[],caption:''}
 const state=()=>({tab,kind,report,days,scope,q,view})
 function restore(s){
  if(!s)return
  if(s.view)Object.assign(view,s.view)
  if(tabs.includes(s.tab)||['sample','stats','tasks'].includes(s.tab))tab=s.tab
  if(s.kind==='video')kind=s.kind
  if(s.report==='money')report=s.report
  if(s.days===30)days=30
  if(['all','pending','ready'].includes(s.scope))scope=s.scope
  q=s.q||''
 }
 const getDB=()=>dbPromise??=new Promise((resolve,reject)=>{
  const r=indexedDB.open('loreco.creator.files',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('files')
  r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result)
 })
 async function fileEntry(key,value){
  if(vault.active){if(value&&value.file.byteLength>1500000&&!data().mediaV1)throw Error('Откройте «Создать» и подтвердите синхронизацию.');return vault.file(key,value)}
  const db=await getDB()
  return new Promise((resolve,reject)=>{
   const t=db.transaction('files',value===undefined?'readonly':'readwrite'),s=t.objectStore('files')
   const r=value===undefined?s.get(key):value===null?s.delete(key):s.put(value,key)
   t.oncomplete=()=>resolve(r.result);t.onabort=()=>reject(t.error)
  })
 }
 async function hydrate(key){
  if(cache.has(key))return
  const saved=await fileEntry(key)
  if(!saved)return
  const src=URL.createObjectURL(new Blob([saved.file],{type:saved.type}))
  cache.set(key,{src,bytes:saved.file.byteLength,cover:saved.cover?URL.createObjectURL(new Blob([saved.cover],{type:'image/jpeg'})):src})
 }
 function load(){
  if(!workspace.allowed('author'))return
  const d=data()
  syncPosts(d)
  archived=d.logs.map((item,n)=>{
   const id=base+n
   posts[id]=[0,posts[item.sample][1],item.caption,item.items];posts[id].uid=item.uid||"legacy-"+id
   if(item.kind==='video'&&!clips.includes(id))clips.push(id)
   return id
  }).reverse().filter(visible)
  const all=[...d.logs,...Object.values(d.drafts),...Object.values(d.savedPersonal||{})].filter(i=>i.file)
  const bind=()=>d.logs.forEach((i,n)=>{
   if(cache.has(i.file))assetMap.set(base+n,cache.get(i.file))
   else if(i.file)assetMap.set(base+n,{cover:'',src:''})
  })
  bind()
  pending=Promise.allSettled([...new Set(all.flatMap(keysOf))].map(hydrate)).then(bind)
 }
  function syncRow(){
  if(!vault.active)return ''
  return '<div class="mediaSync"><span role="status" data-cloud-state>'+esc(vault.stats())+'</span>'+btn('make:retryMedia','Повторить','syncRetry')+'</div>'
 }
 function publicationOptions(t,movie){
  const media=cache.get(t.file),size=media?.bytes
  const label=t.quality==='compact'?'480p':t.quality==='hd'?'720p':'Исходное'
  const placement=(id,name)=>ca('Audience:'+id,name,'mediaChoice').replace('<button','<button aria-pressed="'+((t.placement||'feed')===id)+'"')
  return '<div class="syncOptions" data-file="'+esc(t.file)+'">'+
   (movie?ca('Process:choose','Качество видео','mediaQuality','Качество видео<span>'+label+(size?' · '+(size/1048576).toFixed(1).replace('.',',')+' МБ':'')+'</span>'+icon('forward')):'')+
   '<h3>Где показывать</h3><div class="mediaChoices">'+placement('feed','Лента и профиль')+placement('profile','Только профиль')+'</div>'+
   '<p class="mediaHint">'+(vault.active?'Доступно только на устройствах с ключом профиля.':'Публикацию увидите только вы в этом браузере.')+'</p>'+syncRow()+'</div>'
 }
 async function processDraft(v){
  if(kind!=='video'||stage!=='publish'||saving)return
  const t=mediaSettings()
  if(v==='choose'){
   tools(titleBar('Качество видео')+'<p>Исходники сохранятся. После обработки проверьте обложку и субтитры. Оставьте вкладку открытой до завершения.</p>'+
    ca('Process:hd','720p · Выше детализация','ccRow')+
    ca('Process:compact','480p · Меньше размер кадра','ccRow')+
    '<p>До двух минут. Обработка занимает примерно столько же времени, сколько длится видео.</p>')
   return
  }
  if(!['hd','compact'].includes(v))return
  const j=beginWork('Проверяем видео…')
  try{
   const list=partsFor(t).map(c=>({...c}))
   await readDurations(list);checkJob(j)
   parts=list;job=null;saving=false
   await applyCuts(false,false,v)
  }catch(e){if(j.cancelled)return;job=null;saving=false;resetCut();closeTools();notice(mediaFailure(e))}
 }
 const status=(text)=>{const e=main.querySelector('.crStatus');if(e)e.textContent=text}
 const iconBar='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"><path d="M5 20v-6M12 20V4M19 20V9"/></svg>'
 const section=(cmd,label,active)=>'<button data-a="make:'+cmd+'" aria-pressed="'+active+'">'+label+'</button>'
 const sampleURL=id=>'a/'+posts[id][1]
 const product=i=>pic(i)+'<span><small>'+esc(brands[goods[i][0]])+'</small><b>'+esc(goods[i][1])+'</b><strong>'+price(goods[i][2])+'</strong></span>'
 const approved=(d,i)=>linked(0,i)&&(exchange.matches(i)&&!!exchange.live()?.grants?.[i]||exchange.live()?.tickets.some(t=>t.i===i&&t.phase==='received')||Object.values(d.threads).some(x=>x.type==='offer'&&x.i===i&&['accepted','done','archive','deleted'].includes(x.phase))||Object.values(d.threads).some(t=>t.type==='sample'&&t.i===i&&t.phase==='received')||[0,1,8].includes(i)||d.requests[i]==='ready')
 // A separate capture session keeps tracks and unsaved hardware state out of navigation snapshots.
 let stage='camera',intent=false,lastTab='home',facing='environment',mic=true,delay=0,track=0
 let current=null,session=0,writer=null,clock=0,elapsed=0,down=0,sound=null,saving=false
 const stop=s=>s?.getTracks().forEach(t=>t.stop())
 const tunes=['Без музыки','Летний двор','В движении','Свет в окне']
 const paths={
  flip:'M3 11a9 9 0 0 1 15-5l3 3m0-6v6h-6M21 13a9 9 0 0 1-15 5l-3-3m0 6v-6h6',
  gallery:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm-2 14 6-6 5 5 3-3 4 4M16 7a1.2 1.2 0 1 0 0 2.4A1.2 1.2 0 1 0 16 7',
  note:'M9 18V5l11-2v13M9 9l11-2M9 18a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0m11-2a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8',
  timer:'M10 2h4m-2 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16m0 4v4l3 2M18 8l2-2',
  drafts:'M4 4q0-2 2-2h8l6 6v12q0 2-2 2H6q-2 0-2-2Zm10-2v6h6M8 13h8m-8 4h5',
  mute:'M3 3l18 18M9 5a3 3 0 0 1 6 0v6M5 11a7 7 0 0 0 12 5m2-5v1M12 18v4m-4 0h8',
  sound:'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8m3-11q7 7 0 14',
  pause:'M8 5v14m8-14v14',resume:'M6 4v16l13-8Z'
 }
 const cg=k=>paths[k]?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>':icon(k)
 const ca=(k,label,c='',body=esc(label))=>btn('make:cc'+k,body,c,label)
 const ci=(k,label,s)=>ca(k,label,'ccCircle',cg(s))
 const qx=s=>main.querySelector(s)
 const notice=text=>{const el=qx('.ccNotice');if(el)el.textContent=text}
 let photoTune=null
 const endTune=()=>{stopPhoto();if(sound){sound.stop();sound=null}}
 // Three short original instrument loops, generated locally. No remote catalogue.
 let ctx
 const loops=new Map()
 function playTune(n,offset=0,volume=.48){
  endTune()
  if(!n||!window.AudioContext)return
  ctx??=new AudioContext();ctx.resume().catch(()=>{})
  if(!loops.has(n)){
   const bpm=[0,92,120,76][n],step=30/bpm,rate=22050
   const b=ctx.createBuffer(1,Math.round(32*step*rate),rate),out=b.getChannelData(0)
   const seq=[[0,4,7,11,9,7,4,2],[0,7,3,10,7,3,5,7],[0,7,12,14,12,7,9,4]][n-1]
   for(let i=0;i<32;i++){
    const root=[0,-3,-5,-7][i>>3],freq=220*2**((seq[i%8]+root)/12)
    for(let j=0;j<step*rate*2;j++){
     const p=(Math.round(step*i*rate)+j)%out.length,t=j/rate,x=t*freq*2*Math.PI
     const amp=Math.min(1,t*70)*Math.exp(-5*t)*Math.min(1,(step*2-t)*40)
     out[p]+=.26*(Math.sin(x)+.22*Math.sin(2*x))*amp
     if(i%2===0)out[p]+=.20*Math.sin(t*2*Math.PI*110*2**(root/12))*amp
     if(n!==3&&i%4===0)out[p]+=.28*Math.sin(2*Math.PI*(46*t+2.6*(1-Math.exp(-38*t))))*Math.exp(-14*t)
    }
   }
   loops.set(n,b)
  }
  const src=ctx.createBufferSource(),level=ctx.createGain()
  src.buffer=loops.get(n);src.loop=true;level.gain.value=volume
  src.connect(level).connect(ctx.destination);src.start(0,offset%src.buffer.duration)
  sound=src;src.level=level
 }
 function leaveCapture(){
  stopJob();resetCut();pausedTakes=[];pausing=false;candidate=null
  session++;clearInterval(clock);clearTimeout(down);down=0;endTune()
  if(writer){writer.onstop=null;if(writer.state!=='inactive')writer.stop()}
  writer=null;stop(current);current=null
 }
 function openCamera(){
  leaveCapture();intent=true;stage='camera';redraw(0)
 }
 // A shortcut borrows the creator camera and returns through the buyer checkpoint.
 let borrowed=null,quickStart=''
 let filmOrigin=null
 function replyVideo(r){
  if(!ownPost(r.id)||!dialogue.source({post:r.id,row:r.i})||r.key!==shoppingKey||r.route!==route)return
  filmOrigin=r
  dlg.close();main.inert=nav.inert=false
  if(!r.desk)borrowed={tab:tab==='create'?'home':tab,kind}
  beginQuick('video')
 }
 function filmTarget(){
  return filmOrigin?.key===shoppingKey?{post:filmOrigin.id,row:filmOrigin.i}:null
 }
 function replyOverlay(q,link=false){
  const msg=dialogue.source(q)
  if(!msg)return ''
  const body='<b>В ответ · '+esc(msg[0])+'</b><span>'+esc(msg[1])+'</span>'
  return link?btn('noteSource:'+q.post+':'+q.row,body,'filmQuestion','Перейти к комментарию · '+msg[1]):'<div class="filmQuestion">'+body+'</div>'
 }
 function videoAnswers(d){
  const result=new Map()
  if(!workspace.allowed('author'))return result
  ;(d||data()).logs.forEach((t,n)=>{
   const q=t.responseTo
   if(t.kind==='video'&&q&&visible(base+n)&&dialogue.source(q))result.set(q.post+':'+q.row,base+n)
  })
  return result
 }
 function returnToQuestion(){
  const r=filmOrigin
  filmOrigin=null
  if(!r)return false
  if(r.idea&&r.desk){leaveCapture();intent=false;tab=lastTab==='create'?'mine':lastTab;redraw(0,-1);inspiration.home();return true}
  if(r.desk){leaveCapture();intent=false;tab='mail';redraw(0,-1)}
  else returnBorrowed()
  dialogue.restore(r,true)
  return true
 }

 function shortcut(mode){
  if(!workspace.allowed('author'))return ''
  return ico('shortcut:'+mode,'plus',mode==='video'?'Снять ролик':'Создать публикацию','fastCreate')
 }
 function returnBorrowed(){
  if(filmOrigin)return returnToQuestion()
  if(!borrowed)return false
  tab=borrowed.tab;kind=borrowed.kind;borrowed=null;quickStart=''
  leaveCapture();intent=false;workspace.personal()
  return true
 }
 function cameraShortcut(mode){
  if(!workspace.allowed('author')||dlg.open||!['feed','subs','video'].includes(route.split(':')[0]))return
  borrowed={tab:tab==='create'?'home':tab,kind}
  beginQuick(mode)
 }
 function beginQuick(mode,opts){
  lastTab=tab;kind=mode==='video'?'video':'photo'
  track=0;photoTune=null;mic=true;stage='camera';intent=true;message='';tab='create'
  inspiration.begin(opts)
  quickStart=['drafts','gallery'].includes(mode)?mode:''
  if(borrowed)return workspace.action('workOpen:author')
  redraw(0,1)
 }
 const fastBtn=(name,label,mark='')=>btn('fast:'+name,mark+'<span>'+label+'</span>','sheetLink')
 const eligibleItem=(d,id,i)=>!!goods[i]&&linked(id??0,i)&&!problem(i)&&(approved(d,i)||(id!=null&&liveItems(d,id)?.includes(i)))
 function optionsFor(d,id){
  return [...new Set([...(id==null?[]:liveItems(d,id)||[]),...ids])].filter(i=>eligibleItem(d,id,i))
 }
 function menuQuick(){
  if(route!=='studio:author'||!workspace.allowed('author')||tab==='create')return
  const d=data(),drafts=['video','photo'].filter(k=>d.drafts[k]).length
  panel('Создать','<div class="fastMenu">'+
   fastBtn('video','Снять видео',icon('content'))+
   fastBtn('photo','Сделать фото','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/></svg>')+
   fastBtn('gallery','Загрузить из галереи',cg('gallery'))+
   fastBtn('drafts',drafts?'Продолжить черновик · '+drafts:'Черновики',cg('drafts'))+
   fastBtn('goods','Создать с товаром',icon('bag'))+btn('idea:home',icon('save')+'Идеи','sheetLink')+'</div>')
 }
 function quickAction(mode,value){
  if(route!=='studio:author'||!workspace.allowed('author')||tab==='create'||!dlg.open)return
  const d=data(),i=Number(value)
  if(['video','photo','drafts','gallery'].includes(mode))return beginQuick(mode)
  if(mode==='menu')return menuQuick()
  if(mode==='goods'){
   const items=optionsFor(d,null)
   return panel('Выберите товар','<div class="fastList">'+(items.map(n=>btn('fast:product:'+n,product(n),'fastSku')).join('')||'<p>Пока нет доступных товаров. Откройте раздел «Товары», чтобы добавить первый.</p>')+'</div>','fast:menu')
  }
  if(!eligibleItem(d,null,i))return
  if(mode==='product'){
   return panel('Создать с товаром','<div class="fastSku">'+product(i)+'</div>'+['photo','video'].map(k=>fastBtn('with'+k+':'+i,(d.drafts[k]?'В черновик · ':'Создать · ')+(k==='photo'?'Пост':'Видео'),k==='photo'?cg('gallery'):icon('content'))).join(''),'fast:goods')
  }
  if(mode!=='withphoto'&&mode!=='withvideo')return
  const k=mode.slice(4),t=d.drafts[k]??={sample:samples[k][0],items:[],caption:''}
  if(!t.items.includes(i))t.items.push(i)
  if(!save(d))return panel('Товар не добавлен','<p>Не удалось сохранить черновик.</p>','fast:goods')
  kind=k;change('create')
 }
 function ownPost(id){
  return workspace.allowed('author')&&Number.isInteger(id)&&mine(id)&&visible(id)&&!data().edits[id]?.deleted
 }
 function ownerActions(id){
  if(!ownPost(id))return ''
  const pinned=data().pins?.includes(id)
  const row=(a,title)=>btn('owner:'+a+':'+id,title+icon('forward'),'sheetJump')
  return '<div class="ownerTools"><small>Моя публикация</small><div class="ownerMetrics">'+row('stats','Статистика')+row('money','Доход')+'</div>'+
   (id>=base?btn('make:screen:'+(id-base),'Проверка и доступ'+icon('forward'),'sheetJump'):'')+row('edit','Изменить описание')+row('goods','Изменить товары')+row('pin',pinned?'Открепить':'Закрепить в профиле')+row('archive','В архив')+'</div>'
 }
 function ownerAction(cmd,id){
  if(!dlg.open||!ownPost(id))return
  const d=data(),parent='more:'+id
  const problemPanel=msg=>panel('Моя публикация','<p>'+esc(msg)+'</p>',parent)
  if(cmd==='stats'||cmd==='money'){
   const row=reportData()?.rows.find(r=>r.id===id),cash=cmd==='money'
   const content=row?(cash?postBody(row):'<div class="chNumbers">'+statsStrip(row)+'</div><p>'+esc(posts[id][2])+'</p>'):(cash?'<p>За этот период нет данных о выкупах.</p>':'<p>Комментарии · '+discussionCount(id)+'</p><p>Данные о просмотрах и переходах пока недоступны.</p>')
   return panel(cash?'Доход':'Статистика','<div class="ownerReport creator"><small>За '+days+' дней</small>'+offlineText()+content+'</div>',parent)
  }
  if(cmd==='edit'){
   panel('Описание','<form class="fastEdit"><label>Подпись<textarea rows="5" maxlength="300" required>'+esc(posts[id][2])+'</textarea></label><small role="alert"></small><button class="cta">Сохранить</button></form>',parent)
   const form=dlg.querySelector('.fastEdit')
   form.onsubmit=e=>{
    e.preventDefault()
    const caption=form.querySelector('textarea').value.trim()
    if(!caption){form.querySelector('small').textContent='Добавьте подпись';return}
    const fresh=data()
    if(!ownPost(id))return
    if(id<base)(fresh.edits[id]??={}).caption=caption
    else fresh.logs[id-base].caption=caption
    commitOwner(fresh)
   }
   return
  }
  if(cmd==='goods'){
   const before=liveItems(d,id).slice(),selected=new Set(before)
   const list=[...new Set([...before,...optionsFor(d,id)])]
   panel('Товары в публикации','<form class="fastGoods"><p>Выберите вещи, которые есть в кадре.</p>'+list.map(i=>'<label class="fastSku">'+product(i)+'<input type="checkbox" value="'+i+'" '+(selected.has(i)?'checked':'')+'></label>').join('')+'<small role="alert"></small><button class="cta">Сохранить</button></form>',parent)
   const form=dlg.querySelector('.fastGoods')
   form.onsubmit=e=>{
    e.preventDefault()
    const fresh=data(),items=[...form.querySelectorAll('input:checked')].map(n=>Number(n.value))
    if(!ownPost(id))return
    if(liveItems(fresh,id).join()!=before.join())return problemPanel('Список товаров изменился. Откройте его ещё раз.')
    if(!recheckCatalog()||items.some(i=>!selected.has(i)&&!eligibleItem(fresh,id,i))){form.querySelector('small').textContent='Товар недоступен. Проверьте список.';return}
    const box=boxOf(fresh)
    for(const from of before.filter(i=>!items.includes(i))){
     if(onStore(fresh,from))box.visibility[from]=true
     ;(box.changes??=[]).push({id,from,to:null,at:Date.now()})
    }
    for(const i of items.filter(i=>!selected.has(i)))if(!onStore(fresh,i))box.visibility[i]=false
    if(id<base)(fresh.edits[id]??={}).items=items
    else{
     const log=fresh.logs[id-base];log.items=items
     if(log.marks)for(const i of before)if(!items.includes(i))delete log.marks[i]
    }
    commitOwner(fresh)
   }
   return
  }
  if(cmd==='pin'){
   const pins=d.pins||[],was=pins.includes(id)
   if(!was&&pins.length>=3)return problemPanel('Уже закреплены три публикации. Сначала открепите одну.')
   d.pins=was?pins.filter(j=>j!==id):[id,...pins]
   if(!save(d))return problemPanel('Не удалось сохранить изменения.')
   return panel(was?'Публикация откреплена':'Закреплено в профиле',btn('close','Готово','cta'))
  }
  if(cmd==='archive')return panel('Убрать в архив?','<p>Публикация исчезнет из ленты и профиля. Её можно вернуть в разделе «Архив».</p>'+btn('owner:confirm:'+id,'Убрать в архив','cta')+btn(parent,'Отмена','soft'),parent)
  if(cmd==='confirm'){
   d.pins=d.pins?.filter(j=>j!==id)
   ;(d.edits[id]??={}).hidden=true
   publishNotice(d,id,'Публикация в архиве')
   commitOwner(d,true)
  }
  function commitOwner(next,archive=false){
   if(!save(next))return problemPanel('Не удалось сохранить изменения.')
   const frame=checkpoint()
   load()
   if(archive&&/^(video|post):/.test(route))return resumeFrame(stack.pop()||['feed',0])
   resumeFrame(frame)
  }
 }
 function captureBack(){
  if(vault.active&&!data().mediaV1&&stage==='camera'){if(returnBorrowed())return true;leaveCapture();change('home');return true}
  if(saving)return true
  if(qx('.ccSheet:not([hidden])')){const cuts=parts.length;closeTools();if(cuts){resetCut();redraw(0)}return true}
  if(writer||down){cancelTake();switchTake();return true}
  if(pausedTakes.length){tools('<h3>Удалить снятые дубли?</h3>'+ca('Keep','Продолжить съёмку','ccRow')+ca('DiscardTakes','Удалить дубли','ccRow'));return true}
  if(stage==='publish'){stage='edit';redraw(0,-1);return true}
  if(stage==='edit'){openCamera();return true}
  if(returnBorrowed())return true
  leaveCapture();intent=false;change(lastTab==='create'?'home':lastTab);return true
 }
 function capture(d){
  const t=draft(d),movie=kind==='video',media=t.file&&cache.get(t.file)
  const top=ci('Back','Назад',stage==='camera'?'close':'back')
  const selectedTrack=stage==='camera'?(movie?track:photoTune?.track):t.track
  const note=ca('Music',selectedTrack?'Изменить музыку · '+tunes[selectedTrack]:'Добавить музыку','ccPill',cg('note')+'<span>'+esc(selectedTrack?tunes[selectedTrack]:'Музыка')+'</span>')
  const status='<p role="status" class="ccNotice"></p>'
  const sheet='<div class="ccSheet" hidden></div>'
  const mode=(v,name)=>ca('Mode:'+v,name,'ccMode').replace('<button','<button aria-pressed="'+(kind===v)+'"')
  if(stage==='camera'||!media){
   stage='camera'
   const exists=Object.values(d.drafts).some(x=>x.file||x.items?.length||x.caption)
   return '<section class="cc ccCamera"><div class="ccStage"><video id="ccLive" playsinline muted autoplay></video><div class="ccShade"></div>'+replyOverlay(filmTarget())+inspiration.hint()+
    '<header>'+top+note+ci('Flip','Сменить камеру','flip')+'</header>'+
    '<div class="ccTools">'+(movie?ci('Mic',mic?'Выключить микрофон':'Включить микрофон',mic?'mic':'mute'):'')+ca('Timer','Таймер','ccCircle',delay?delay+' с':cg('timer'))+'</div>'+
    '<div class="ccHelp" hidden></div><output id="ccTime"></output>'+status+
    '<div class="ccBar">'+ca('Gallery','Галерея','ccSide',cg('gallery')+'<span>Галерея</span>')+
    ca('Take',movie?'Начать запись':'Снять фото','ccShutter '+(movie?'isVideo':''),'<span></span>').replace('<button','<button disabled')+
    ca('Drafts','Черновики','ccSide',cg('drafts')+'<span>Черновики'+(exists?' •':'')+'</span>')+
    ca('Pause','Пауза','cutPause',cg('pause')+'<span>Пауза</span>')+ca('DoneTakes','Готово','cutDone')+ca('UndoTake','Убрать дубль','cutUndo',cg('back')+'<span>Убрать</span>')+'</div></div>'+
    '<div class="ccModes">'+(filmOrigin?'<b>Видеоответ</b>':mode('photo','Фото')+mode('video','Видео'))+'</div>'+
    '<input hidden multiple id="ccUpload" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime">'+sheet+'</section>'
  }
  const preview=movie?'<video id="ccMovie" playsinline preload="auto" loop poster="'+media.cover+'" src="'+media.src+'"></video>':galleryMarkup(t)||'<img class="ccImage" alt="Снимок" src="'+media.src+'">'
  if(stage==='edit')return '<section class="cc ccEdit"><div class="ccStage">'+preview+textLayers(t)+replyOverlay(t.responseTo)+'<div class="ccShade"></div>'+
    '<header>'+top+note+ci('Save','Сохранить черновик','drafts')+'</header>'+
    (movie?ca('Play','Воспроизвести','ccPlay',cg('resume')):'')+status+'</div>'+editorButtons(movie,t)+'<div class="ccFoot">'+
    (movie?ca('Cover','Обложка','ccPill',cg('gallery')+'Обложка'):ca('Retake','Переснять','ccPill'))+ca('Next','Далее','ccNext','Далее'+icon('forward'))+'</div>'+sheet+'</section>'
  return '<section class="cc ccPublish"><header>'+top+'<b>Новая публикация</b>'+ci('Save','Сохранить черновик','drafts')+'</header>'+
   replyOverlay(t.responseTo)+'<div class="ccCaption">'+ca('Edit',movie?'Выбрать обложку':'Изменить фото','ccTile','<img alt="" src="'+media.cover+'"><span>'+(movie?'Обложка':'Фото')+'</span>')+
   '<div class="crEntry"><textarea aria-label="Описание" maxlength="300" placeholder="О чём публикация?">'+esc(t.caption||'')+'</textarea><div>'+ca('Hash','Хэштег','ccHash','# Хэштег')+'<small class="crCount">'+(t.caption||'').length+' / 300</small></div></div></div>'+
   (t.offer?'<p class="crTip">Товар от '+esc(brands[goods[d.threads[t.offer].i][0]])+' · '+esc(goods[d.threads[t.offer].i][1])+(d.savedPersonal?.[kind]?' · Личный черновик вернётся после публикации':'')+'</p>':'')+
   '<div class="cutIdeas"></div>'+ca('People',t.people?.length?'Отмечены · '+t.people.map(i=>authors[i]).join(', '):'Отметить людей','cutNames')+
   '<div class="ccProductHead"><h3>Товары'+(t.items.length?' · '+t.items.length:'')+'</h3>'+dual('attach',icon('plus')+' Добавить','ccAdd')+'</div>'+
   t.items.map(i=>'<div class="crProduct">'+product(i).replace('</strong></span>','</strong>'+placeProduct(t,i)+'</span>')+(t.offer&&d.threads[t.offer]?.i===i?'<small>Из предложения</small>':ico('make:remove:'+i,'close','Убрать '+goods[i][1]))+'</div>').join('')+
   (!t.items.length?'<p>Можно опубликовать без товаров.</p>':'')+
   ca('EditMusic',t.track?'Изменить музыку':'Добавить музыку','ccMusicRow',cg('note')+esc(t.track?tunes[t.track]:'Добавить музыку')+icon('forward'))+
   publicationOptions(t,movie)+'<p class="mediaHint">'+(t.track?'Музыка доступна только для личного просмотра. Уберите трек для закрытого показа.':'Для закрытого показа откройте «Профиль → Проверка и доступ».')+'</p><p class="ccNotice crStatus" role="status"></p><div class="ccActions">'+ca('Save','В черновики','trSoft')+dual('publish','Опубликовать','cta')+'</div>'+sheet+'</section>'
 }
 function camHelp(text){
  const el=qx('.ccHelp');if(!el)return
  el.hidden=false;el.innerHTML='<b>Камера недоступна</b><p>'+esc(text)+'</p>'+ca('Retry','Попробовать ещё','ccNext')+ca('Gallery','Выбрать из галереи','ccPill')+ca('Example','Выбрать готовый материал','ccExample')
 }
 async function startCamera(){
  const live=qx('#ccLive')
  if(!live)return
  const token=++session,movie=kind==='video'
  const own=()=>token===session&&live.isConnected
  if(!intent||document.hidden){camHelp('Камеру можно включить снова или выбрать готовый файл.');return}
  intent=false
  notice('Открываем камеру…')
  try{
   const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:720}},audio:false})
   if(!own()){stop(stream);return}
   current=stream;live.srcObject=stream
   live.style.transform=facing==='user'?'scaleX(-1)':''
   await live.play()
   if(!own())return
   notice('')
   const take=qx('.ccShutter')
   if(movie&&(!window.MediaRecorder||!window.MediaStream)){
    notice('Запись недоступна. Выберите готовое видео.');return
   }
   if(movie&&mic){
    try{
     const a=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
     if(!own()){stop(a);return}
     a.getAudioTracks().forEach(x=>stream.addTrack(x))
    }catch{
     if(!own())return
     mic=false
     const b=qx('[data-a="make:ccMic"]');b.innerHTML=cg('mute');b.setAttribute('aria-label','Включить микрофон')
     notice('Микрофон недоступен. Можно записать без звука.')
    }
   }
   if(own()){
    take.disabled=false
    stream.getVideoTracks()[0].onended=()=>{if(own()){leaveCapture();take.disabled=true;camHelp('Камера отключилась. Повторите попытку.')}}
   }
  }catch(e){
   if(!own())return
   leaveCapture();notice('')
   camHelp(e.name==='NotAllowedError'?'Разрешите доступ в настройках браузера или выберите файл.':'Проверьте доступ к камере или загрузите готовый файл.')
  }
 }
 const picture=canvas=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error()),'image/jpeg',.91))
 function frame(v,limit=1600){
  if(!v.videoWidth)throw Error('Кадр пока недоступен')
  const c=document.createElement('canvas'),f=Math.min(limit/Math.max(v.videoWidth,v.videoHeight),1)
  c.width=Math.round(v.videoWidth*f);c.height=Math.round(v.videoHeight*f)
  c.getContext('2d').drawImage(v,0,0,c.width,c.height)
  return picture(c)
 }
 function tick(t){return String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0')}
 function cancelTake(){
  clearTimeout(down);down=0;clearInterval(clock)
  if(writer){writer.onstop=null;if(writer.state!=='inactive')writer.stop();writer=null}
  endTune();qx('.ccCamera')?.classList.remove('recording')
  if(qx('#ccTime'))qx('#ccTime').textContent=''
  qx('.ccShutter')?.setAttribute('aria-label',kind==='photo'?'Снять фото':'Начать запись')
 }
 async function takePicture(now=false){
  if(writer){if(writer.state==='recording')writer.stop();return}
  if(down){cancelTake();return}
  const video=qx('#ccLive')
  if(!video||!current||saving)return
  if(delay&&!now){
   let n=delay;const count=()=>{qx('#ccTime').textContent=n--;down=setTimeout(()=>{if(n)count();else{down=0;qx('#ccTime').textContent='';takePicture(true)}},1000)}
   count();return
  }
  try{
   if(kind==='photo'){
    const token=session,pic=await frame(video)
    if(token===session)await importTake(pic,'photo')
    return
   }
   const chunks=[],token=session
   const mime=['video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(m=>MediaRecorder.isTypeSupported(m))
   const rec=writer=new MediaRecorder(current,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:3000000})
   let size=0
   rec.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);size+=e.data.size;if(size>37e6&&rec.state==='recording')rec.stop()}}
   rec.onerror=()=>{cancelTake();notice('Запись прервалась. Попробуйте ещё раз.')}
   rec.onstop=()=>{
    if(token!==session)return
    onTake(new Blob(chunks,{type:rec.mimeType.split(';')[0]}))
   }
   notice('');rec.start(400);elapsed=Date.now()
   qx('.ccCamera').classList.remove('waitingTake');qx('.ccCamera').classList.add('recording');qx('.ccShutter').setAttribute('aria-label','Остановить запись')
   const update=()=>{const seconds=(Date.now()-elapsed)/1000;qx('#ccTime').textContent='● '+tick(seconds);if(seconds>=60&&rec.state==='recording')rec.stop()}
   update();clock=setInterval(update,200)
   if(track&&!mic)playTune(track)
  }catch{cancelTake();notice('Не удалось начать запись. Попробуйте загрузить видео.')}
 }
 let candidate=null,returnFocus=null
 function tools(body){
  const el=qx('.ccSheet');if(!el)return
  if(el.hidden)returnFocus=document.activeElement
  el.hidden=false;el.setAttribute('role','dialog');el.setAttribute('aria-modal','true')
  el.innerHTML='<div class="ccPanel">'+body+'</div>'
  if(vault.active)vault.display();for(const child of el.parentElement.children)if(child!==el)child.inert=true
  el.onclick=e=>{if(e.target===el&&!saving)captureBack()}
  el.querySelector('button')?.focus({preventScroll:true})
 }
 function closeTools(){
  endTune();candidate=null
  const el=qx('.ccSheet');if(!el)return
  qx('#ccMovie')?.pause()
  for(const child of el.parentElement.children)child.inert=false
  el.hidden=true;el.innerHTML=''
  if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true})
 }
 async function importTake(file,type,ok=false){
  if(saving||!file)return
  const initial=data().drafts[type]
  if(initial?.file&&!ok){
   candidate={file,type}
   tools('<h3>Заменить файл в черновике?</h3><p>Описание и товары сохранятся. Старая запись будет заменена.</p>'+ca('Keep','Оставить прежний','ccRow')+ca('Replace','Заменить файл','ccRow'))
   return
  }
  const token=session,owner=shoppingKey
  let k
  saving=true;notice('Сохраняем…')
  try{
   if(!/^(photo|video)$/.test(type))throw Error()

   const poster=await validate(file,type)
   if(token!==session||owner!==shoppingKey)return
   k=crypto.randomUUID()
   await fileEntry(k,{file:await file.arrayBuffer(),type:file.type,cover:poster?await poster.arrayBuffer():null})
   await hydrate(k)
   if(token!==session||owner!==shoppingKey||!workspace.allowed('author')){discard(k);return}
   const d=data(),prev=d.drafts[type]
   if(prev?.file!==initial?.file)throw Error('Черновик изменился. Откройте его заново.')
   const source=d.drafts[kind]
   const t=prev||{sample:samples[type][0],items:source&&!source.file&&!source.offer?[...source.items]:[],caption:''}
   const old=keysOf(t)
   Object.assign(t,{file:k,cuts:null,quality:'',needsJoin:false,headline:'',marks:{},cues:[],...initialMusic(type,prev),coverAt:0})
   inspiration.attach(t,d)
   if(filmOrigin)t.responseTo=filmTarget()
   else if(stage==='camera')delete t.responseTo
   d.drafts[type]=t
   if(!save(d))throw Error('Не удалось сохранить черновик.')
   cleanSources(old)
   leaveCapture();kind=type;stage='edit';redraw(0,1)
  }catch(e){
   if(k)discard(k)
   if(token===session)notice(e?.message&&/^[А-ЯЁ]/.test(e.message)?e.message:'Не удалось открыть файл. Выберите другой.')
  }finally{saving=false}
 }
 function titleBar(name){return '<div class="ccPanelTop"><h3>'+name+'</h3>'+ci('Keep','Закрыть','close')+'</div>'}
 function draftList(){
  const d=data()
  const list=['photo','video'].map(k=>{
   const t=d.drafts[k]
   if(!t)return ''
   const media=cache.get(t.file)
   return ca('Open:'+k,'Открыть '+(k==='video'?'видео':'фото'),'ccRow',(media?'<img src="'+media.cover+'" alt="">':cg('drafts'))+'<span>'+(k==='video'?'Видео':'Фото')+'<small>'+esc(t.caption||'Без описания')+'</small></span>'+icon('forward'))
  }).join('')
  tools(titleBar('Черновики')+syncRow()+(list||'<p>Здесь появятся ваши фото и видео.</p>'))
 }
 const mediaSettings=()=>draft(data())
 function initialMusic(type,previous){
  if(type==='video')return {track,level:.48,start:0}
  const chosen=photoTune||previous
  return {track:chosen?.track||0,level:chosen?.level??.48,start:chosen?.start||0}
 }
 function listen(v,t){
  if(!v)return
  v.volume=t.original??1
  if(t.track)playTune(t.track,(t.start||0)+(v.currentTime||0),t.level??.48)
 }
 function pauseEdit(){
  const v=qx('#ccMovie');if(v)v.pause()
  endTune()
 }
 function showMusic(){
  pauseEdit()
  const photo=kind==='photo',camera=stage==='camera'&&!photo,t=stage==='camera'?initialMusic(kind):mediaSettings()
  let selected=t.track||0
  const slider=(id,name,v,max=100)=>'<label>'+name+'<input type="range" id="'+id+'" value="'+v+'" min="0" max="'+max+'"></label>'
  const body=tunes.map((label,n)=>ca('Song:'+n,label,'ccRow','<span class="ccArt art'+n+'">'+cg(n?'note':'mute')+'</span><span>'+label+(n?'<small>'+['','Спокойно · 92 BPM','Ритмично · 120 BPM','Мягко · 76 BPM'][n]+'</small>':'')+'</span>'+icon('check')).replace('<button','<button aria-pressed="'+(selected===n)+'"')).join('')
  tools(titleBar('Музыка')+'<div class="cutFind"><input type="search" id="songSearch" placeholder="Найти музыку" aria-label="Найти музыку"><button type="button" id="songFav" aria-pressed="false">Избранное</button></div><p class="songEmpty" hidden>Здесь пока нет треков. Измените поиск или фильтр.</p>'+body+(camera?'<p>С музыкой микрофон отключится. Можно включить его вручную.</p>':
   '<div class="ccMix'+(photo?' photoMix':'')+'">'+slider('ccLevel',photo?'Громкость':'Музыка',Math.round((t.level??.48)*100))+(photo?'':slider('ccOriginal','Исходный звук',Math.round((t.original??1)*100)))+slider('ccStart','Начало трека, сек.',t.start||0,7)+'</div>')+ca('UseSong','Готово','ccDark'))
  const panel=qx('.ccPanel')
  setupMusic(panel)
  const read=()=>({track:selected,level:camera ? .48 : +qx('#ccLevel').value/100,original:camera||photo?1:+qx('#ccOriginal').value/100,start:camera?0:+qx('#ccStart').value})
  panel.preview=n=>{
   selected=n
   panel.querySelectorAll('.ccRow').forEach((b,i)=>b.setAttribute('aria-pressed',i===n))
   const opts=read()
   if(photo||camera)playTune(n,opts.start,opts.level)
   else{
    const v=qx('#ccMovie');v.volume=opts.original
    if(v.paused){v.currentTime=0;v.play().catch(()=>notice('Нажмите воспроизведение'))}
    listen(v,opts);if(!n)endTune()
   }
  }
  panel.options=read
  if(!camera)panel.oninput=e=>{
   const opts=read()
   if(e.target.id==='ccStart')panel.preview(selected)
   if(sound)sound.level.gain.value=opts.level
   if(!photo)qx('#ccMovie').volume=opts.original
  }
 }
 async function thumbnails(v,max,strip){
  const reader=document.createElement('video')
  reader.muted=true;reader.playsInline=true;reader.preload='auto'
  try{
   const seek=(evt,fn)=>new Promise((ok,no)=>{
    const timer=setTimeout(no,2800)
    reader.addEventListener(evt,()=>{clearTimeout(timer);ok()},{once:true});fn()
   })
   await seek('loadeddata',()=>{reader.src=v.src})
   for(let i=0;i<9&&strip.isConnected;i++){
    await seek('seeked',()=>{reader.currentTime=Math.min(max,max*(i+.4)/9)})
    const c=document.createElement('canvas');c.width=72;c.height=94
    const w=reader.videoWidth,h=reader.videoHeight,ratio=Math.max(72/w,94/h)
    c.getContext('2d').drawImage(reader,(72-w*ratio)/2,(94-h*ratio)/2,w*ratio,h*ratio)
    strip.append(c)
   }
  }catch{}finally{reader.removeAttribute('src');reader.load()}
 }
 function showCover(){
  pauseEdit()
  const v=qx('#ccMovie')
  if(!v)return
  const t=mediaSettings()
  const render=()=>{
   if(!v.isConnected||!Number.isFinite(v.duration))return notice('Длительность ещё недоступна. Запустите ролик и повторите.')
   const max=Math.max(0,v.duration-.07)
   tools(titleBar('Обложка')+'<div class="cutCrops"><span><canvas width="120" height="160"></canvas>Профиль</span><span><canvas width="108" height="160"></canvas>Лента</span></div><label>Выберите кадр <output id="ccStamp"></output><span class="ccStrip" aria-hidden="true"></span><input id="ccFrame" type="range" min="0" max="'+max+'" step="0.04" value="'+Math.min(t.coverAt||0,max)+'"></label>'+ca('UseCover','Выбрать кадр','ccDark'))
   const slider=qx('#ccFrame')
   slider.oninput=()=>{v.currentTime=+slider.value;qx('#ccStamp').textContent=tick(v.currentTime)+' / '+tick(v.duration)}
   v.addEventListener('seeked',()=>coverCrops(v));slider.oninput();coverCrops(v);thumbnails(v,max,qx('.ccStrip'))
  }
  if(v.duration===Infinity){
   v.addEventListener('durationchange',render,{once:true});v.currentTime=1e8
  }else if(!v.readyState)v.addEventListener('loadeddata',render,{once:true})
  else render()
 }
 async function useCover(){
  const v=qx('#ccMovie'),token=session,owner=shoppingKey
  saving=true
  try{
   if(v.seeking)await new Promise((resolve,reject)=>{const timer=setTimeout(reject,4000);v.addEventListener('seeked',()=>{clearTimeout(timer);resolve()},{once:true})})
   const pic=await frame(v,900),d=data(),t=draft(d),k=t.file,entry=await fileEntry(k)
   if(owner!==shoppingKey||token!==session||!entry)return
   entry.cover=await pic.arrayBuffer()
   await fileEntry(k,entry)
   if(owner!==shoppingKey||token!==session)return
   const m=cache.get(k);URL.revokeObjectURL(m.cover);m.cover=URL.createObjectURL(pic)
   t.coverAt=v.currentTime
   if(!save(d))throw Error()
   closeTools();notice('Обложка сохранена')
  }catch{closeTools();notice('Не получилось сохранить кадр. Попробуйте ещё раз.')}
  finally{saving=false}
 }
 function bindCapture(){
  if(stage==='camera'){
   if(vault.active&&!data().mediaV1){
    tools('<h3>Черновики на ваших устройствах</h3><p>В профиле с ключом фото, видео и исходные дубли до 40 МБ каждый сохраняются на сервере LORECO в зашифрованном виде. Используйте только тестовые материалы. Доступ есть у всех, у кого есть ключ.</p><p>Незавершённые загрузки хранятся сутки. Профиль удаляется через 30 дней без записи. Удалить его раньше можно в настройках синхронизации.</p>'+ca('ApproveFiles','Разрешить синхронизацию','ccDark')+ca('LeaveFiles','Вернуться','ccRow'))
    qx('.ccSheet').onclick=null;return
   }
   if(filmOrigin){
    qx('#ccUpload').accept='video/mp4,video/webm,video/quicktime'
    qx('[data-a="make:ccDrafts"]').style.visibility='hidden'
   }
   qx('#ccUpload').onchange=e=>{
    const files=[...e.target.files];e.target.value=''
    if(!files.length)return
    const type=files[0].type.startsWith('video/')?'video':'photo'
    if(filmOrigin&&files.some(f=>!f.type.startsWith('video/')))return notice('Для ответа выберите видео')
    if(files.length>1)collectFiles(files,type)
    else importTake(files[0],type)
   }
   const entry=quickStart;quickStart=''
   if(entry){intent=false;camHelp('Выберите файл или включите камеру.');qx('.ccHelp b').textContent='Камера на паузе'
    if(entry==='gallery')qx('#ccUpload').click()
    else draftList()
    return
   }
   startCamera();return
  }
  const v=qx('#ccMovie')
  if(v){
   const t=mediaSettings()
   const cue=()=>{if(v.isConnected&&v.paused&&Number.isFinite(v.duration))v.currentTime=Math.min(t.coverAt||.1,v.duration/2)}
   if(v.readyState)cue();else v.addEventListener('loadedmetadata',cue,{once:true})
   v.onplay=()=>{
    const panel=qx('.ccPanel')
    listen(v,panel?.options?.()||mediaSettings())
    const btn=qx('.ccPlay');btn.innerHTML=cg('pause');btn.setAttribute('aria-label','Пауза');btn.classList.add('playing')
   }
   v.onpause=()=>{
    if(!v.isConnected)return
    endTune();const b=qx('.ccPlay');b.innerHTML=cg('resume');b.setAttribute('aria-label','Воспроизвести');b.classList.remove('playing')
   }
   v.onseeked=()=>{if(!v.paused&&v.isConnected)listen(v,qx('.ccPanel')?.options?.()||mediaSettings())}
   return
  }
  const field=qx('.ccCaption textarea')
  setupMaps(mediaSettings())
  if(field)field.oninput=()=>{
   suggestTags(field);const d=data();d.drafts[kind].caption=field.value
   qx('.crCount').textContent=field.value.length+' / 300'
   notice(save(d)?(vault.active?'':'Черновик сохранён'):'Не удалось сохранить описание')
  }
 }
 async function captureAction(cmd,v,d){
  if(cmd==='ApproveFiles'){if(!save({...d,mediaV1:true}))return notice('Не удалось сохранить выбор');openCamera();return}
  if(cmd==='LeaveFiles'){if(returnBorrowed())return;quickStart='';leaveCapture();return change('home')}
  if(cmd==='Audience'){if(!['profile','feed'].includes(v)||!draft(d).file)return;draft(d).placement=v;if(save(d))redraw(main.scrollTop);else notice('Не удалось сохранить выбор');return}
  if(cmd==='Process')return processDraft(v)
  if(cmd==='Abort'&&job)return cutAction(cmd,v,d)
  if(saving)return
  if(['People','PeopleSave','When','Mark','Whole','Tag'].includes(cmd))return detailAction(cmd,v,d)
  if(cmd==='DiscardTakes'){closeTools();pausedTakes=[];return captureBack()}
  if(cmd==='Pause')return pauseRecord()
  if(cmd==='Back')return captureBack()
  if(cmd==='Take')return takePicture()
  if(writer)return
  if(['DoneTakes','UndoTake','UndoEdit','Cuts','Text','Captions','SaveInk','SaveCues','Recognize','ApplyCuts','More','Part','Left','Right','DeletePart','Slide','ConfirmSlide','ReturnParts'].includes(cmd))return cutAction(cmd,v,d)
  if(cmd==='Retry'||cmd==='Retake')return openCamera()
  if(cmd==='Mode'){if(kind===v)return;kind=v;return openCamera()}
  if(cmd==='Flip'){facing=facing==='user'?'environment':'user';return openCamera()}
  if(cmd==='Mic'){mic=!mic;return openCamera()}
  if(cmd==='Timer'){delay=delay===0?3:delay===3?10:0;qx('[data-a="make:ccTimer"]').innerHTML=delay?delay+' с':cg('timer');return}
  if(cmd==='Gallery'){
   cancelTake();leaveCapture()
   qx('.ccShutter').disabled=true
   camHelp('Можно снова включить камеру или выбрать готовый файл.')
   qx('.ccHelp b').textContent='Камера на паузе'
   qx('#ccUpload').click();return
  }
  if(cmd==='Example'){
   const token=session
   try{
    const example=kind==='video'?'a/bouquet-low21.mp4':'a/peonies.jpg'
    const r=await fetch(example);if(!r.ok)throw Error()
    const file=await r.blob()
    if(token===session)return importTake(file,kind)
   }catch{notice('Материал недоступен')}
   return
  }
  if(cmd==='Drafts'){cancelTake();return draftList()}
  if(cmd==='Open'){
   inspiration.begin()
   const t=d.drafts[v]
   if(t?.file&&!cache.get(t.file)){
    try{await hydrate(t.file)}catch{}
    if(!cache.has(t.file)){closeTools();notice('Не удалось получить файл. Проверьте связь и повторите.');return}
   }
   if(!t?.file){closeTools();kind=v;openCamera();return}
   leaveCapture();kind=v;stage='edit';redraw(0);return
  }
  if(cmd==='Keep'){
   if(parts.length){resetCut();closeTools();return redraw(0)}
   pauseEdit();closeTools()
   if(qx('#ccMovie'))qx('#ccMovie').volume=draft(d).original??1
   return
  }
  if(cmd==='Replace'){const entry=candidate;closeTools();if(entry?.files)return collectFiles(entry.files,entry.type,false,true);if(entry)return importTake(entry.file,entry.type,true);return}
  if(cmd==='Save'){
   if(returnBorrowed())return
   leaveCapture();tab='home';message='Черновик сохранён';redraw(0);return
  }
  if(cmd==='Play'){
   const vid=qx('#ccMovie')
   if(!vid.paused)return pauseEdit()
   if(window.AudioContext){ctx??=new AudioContext();ctx.resume().catch(()=>{})}
   return vid.play().catch(()=>notice('Не удалось запустить ролик'))
  }
  if(cmd==='Music'){cancelTake();return showMusic()}
  if(cmd==='Song')return qx('.ccPanel')?.preview?.(+v)
  if(cmd==='UseSong'){
   const opts=qx('.ccPanel').options()
   pauseEdit();closeTools()
   if(stage==='camera'&&kind==='photo'){
    photoTune=opts
    const b=qx('[data-a="make:ccMusic"]')
    b.querySelector('span').textContent=opts.track?tunes[opts.track]:'Музыка'
    b.setAttribute('aria-label',opts.track?'Изменить музыку · '+tunes[opts.track]:'Добавить музыку')
    return
   }
   if(stage==='camera'){track=opts.track;if(track)mic=false;return openCamera()}
   Object.assign(d.drafts[kind],opts)
   if(!save(d))return notice('Не удалось сохранить настройки')
   if(kind==='photo')photoTune=opts
   redraw(stage==='publish'?main.scrollTop:0);return
  }
  if(cmd==='Cover')return showCover()
  if(cmd==='UseCover')return useCover()
  if(cmd==='Next'){if(draft(d).needsJoin)return editCuts();pauseEdit();stage='publish';redraw(0,1);return}
  if(cmd==='EditMusic'&&kind==='photo')return showMusic()
  if(cmd==='Edit'||cmd==='EditMusic'){
   stage='edit';redraw(0,-1)
   if(kind==='video')requestAnimationFrame(()=>{if(qx('#ccMovie'))cmd==='Edit'?showCover():showMusic()})
   return
  }
  if(cmd==='Hash'){
   const field=qx('.ccCaption textarea');field.focus()
   const start=field.selectionStart,space=start&&!/\s$/.test(field.value.slice(0,start))?' ':''
   if(field.value.length+space.length+1<=300)field.setRangeText(space+'#',start,field.selectionEnd,'end')
   field.dispatchEvent(new Event('input'))
  }
 }
 addEventListener('pagehide',leaveCapture)
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)return
  if(job){stopJob();closeTools();resetCut();notice('Операция прервана. Материалы черновика сохранены.')}
  for(const v of main.querySelectorAll('video[data-with-sound]')){v.muted=true;v.dataset.withSound='';const b=v.parentElement.querySelector('.ccAudio');if(b)b.textContent='Включить звук'}
  if(qx('.ccCamera')){cancelTake();leaveCapture();qx('.ccShutter').disabled=true;camHelp('Съёмка остановлена. Вернитесь к камере, когда будете готовы.')}
  pauseEdit()
 })
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&qx('.cc')&&!dlg.open){e.preventDefault();captureBack()}})
 // Only the actively playing publication may own the local soundtrack.
 // A photo has no video element to own playback. Stop the loop when its post leaves view.
 let playingPhoto=null
 function photoPlayer(t,id){
  if(t?.kind!=='photo'||!t.track||!tunes[t.track])return ''
  return btn('ccAudio:'+id,cg('resume'),'ccAudio photoAudio','Включить музыку · '+tunes[t.track]).replace('<button','<button aria-pressed="false"')
 }
 function stopPhoto(){
  if(!playingPhoto)return
  const {button,title,observer,removed}=playingPhoto
  playingPhoto=null;observer.disconnect();removed.disconnect()
  button.setAttribute('aria-pressed','false')
  button.setAttribute('aria-label','Включить музыку · '+title)
  button.querySelector('svg')?.remove()
  button.insertAdjacentHTML('afterbegin',cg('resume'))
 }
 function muteOthers(except){
  for(const video of main.querySelectorAll('video[data-with-sound="yes"]')){
   if(video===except)continue
   video.dataset.withSound='';video.muted=true
   const b=video.parentElement.querySelector('.ccAudio')
   if(b)b.textContent='Включить звук'
  }
 }
 function togglePhoto(t,id){
  const button=qx('.photoAudio[data-a="ccAudio:'+id+'"]')
  if(!button||!t.track||!tunes[t.track])return
  if(playingPhoto?.button===button)return endTune()
  muteOthers()
  playTune(t.track,t.start||0,t.level??.48)
  if(!sound)return
  const title=tunes[t.track],post=button.closest('.mediaBox')
  button.setAttribute('aria-label','Выключить музыку · '+title)
  button.setAttribute('aria-pressed','true')
  button.querySelector('svg')?.remove()
  button.insertAdjacentHTML('afterbegin',cg('pause'))
  const stop=()=>{if(playingPhoto?.button===button)endTune()}
  const observer=new IntersectionObserver(entries=>{
   if(entries.at(-1).intersectionRatio<.2)stop()
  },{threshold:[.2]})
  const removed=new MutationObserver(()=>{if(!button.isConnected||dlg.open)stop()})
  playingPhoto={button,title,observer,removed}
  observer.observe(post)
  removed.observe(main,{childList:true,subtree:true})
  removed.observe(dlg,{attributes:true,attributeFilter:['open']})
 }
 function postSound(id){
  const el=main.querySelector('video[data-id="'+id+'"]'),t=id<base?{track:inspiration.song(id),kind:isClip(id)?'video':'photo'}:data().logs[id-base]
  if(t?.kind==='photo')return togglePhoto(t,id)
  if(!el||!t)return
  muteOthers(el);if(playingPhoto)endTune()
  if(el.dataset.withSound==='yes'){
   el.dataset.withSound='';el.muted=true;endTune()
  }else{
   if(window.AudioContext){ctx??=new AudioContext();ctx.resume().catch(()=>{})}
   el.dataset.withSound='yes';el.muted=false
   if(el.paused)el.play().catch(()=>{})
   else listen(el,t)
  }
  const b=el.parentElement.querySelector('.ccAudio')
  if(b)b.textContent=el.dataset.withSound?'Выключить звук':'Включить звук'
 }
 for(const evt of ['playing','pause','seeked','ended'])document.addEventListener(evt,e=>{
  const v=e.target
  if(v.tagName!=='VIDEO'||!v.dataset.withSound)return
  if(v.paused||v.ended||document.hidden)return endTune()
  const t=+v.dataset.id<base?{track:inspiration.song(+v.dataset.id)}:data().logs[+v.dataset.id-base]
  if(t){v.muted=false;listen(v,t)}
 },true)
 const hashWord=/(^|[\s(.,!?])#([\p{L}\p{N}_]{1,64})(?![\p{L}\p{N}_])/gu
 function taggedCaption(text,id){
  const t=id>=base?data().logs[id-base]:null
  const people=(t?.people||[]).filter(i=>authors[i]&&!isBlocked(i)).map(i=>btn('author:'+i,'@'+esc(authors[i]),'ccTopic')).join(' ')
  return (people?people+' ':'')+esc(text).replace(hashWord,(_,start,word)=>start+btn('ccTopic:'+word,'#'+word,'ccTopic'))
 }
 function openTopic(word){
  if(!/^[\p{L}\p{N}_]{1,64}$/u.test(word))return
  const match=word.toLowerCase()
  const list=[...new Set([...archived.filter(inFeed),...feedOrder])].filter(j=>visible(j)&&!concealed.has(j)&&!isBlocked(posts[j]?.[0])&&[...String(posts[j]?.[2]||'').matchAll(hashWord)].some(m=>m[2].toLowerCase()===match))
  panel('#'+esc(word),gallery(list))
 }
 // Source files remain immutable. Drafts describe the non-destructive cut list.
 let parts=[],atPart=0,pausedTakes=[],pausing=false,addMode=false,job=null
 const partsFor=t=>t.cuts?.length?t.cuts:t.file?[{key:t.file,photo:kind==='photo',start:0}]:[]
 const keysOf=t=>[t?.file,...(t?.cuts||[]).map(c=>c.key)].filter(Boolean)
 const stillUsed=k=>{
  const d=data()
  return [...d.logs,...Object.values(d.drafts),...Object.values(d.savedPersonal||{})].some(t=>keysOf(t).includes(k))
 }
 function cleanSources(keys){
  for(const k of new Set(keys))if(!stillUsed(k))discard(k)
 }
 function stopJob(){
  if(!job)return
  const j=job;job=null;j.cancelled=true
  j.abort?.();saving=false
 }
 const failCut=s=>{throw Error(s)}
 function checkJob(j){
  if(j!==job||j.cancelled||j.owner!==shoppingKey||j.token!==session||!workspace.allowed('author'))failCut('Операция отменена')
 }
 const seconds=v=>Number(v||0).toFixed(1).replace('.',',')+' с'
 function waitEvent(obj,event,trigger,limit=11000){
  return new Promise((ok,no)=>{
   let timer
   function done(e){
    clearTimeout(timer);obj.removeEventListener(event,done);obj.removeEventListener('error',done)
    if(e?.type===event)ok();else no(Error('Не удалось прочитать файл. Выберите другой.'))
   }
   obj.addEventListener(event,done);obj.addEventListener('error',done)
   timer=setTimeout(done,limit);trigger()
  })
 }
 async function loadPart(c){
  await hydrate(c.key)
  const src=cache.get(c.key)?.src
  if(!src)failCut('Файл недоступен. Добавьте его заново.')
  if(c.photo){
   const image=new Image();image.src=src;await image.decode()
   c.duration??=3;c.end??=c.duration
   return image
  }
  const v=document.createElement('video')
  v.preload='auto';v.playsInline=true;v.muted=true
  await waitEvent(v,'loadeddata',()=>{v.src=src;v.load()})
  if(!Number.isFinite(v.duration)){
   await waitEvent(v,'durationchange',()=>{v.currentTime=1e8})
  }
  if(!Number.isFinite(v.duration)||v.duration<.1)failCut('Не удалось определить длину видео')
  c.duration=v.duration;c.end=Math.min(c.end??v.duration,v.duration)
  if(Math.abs(v.currentTime-c.start)>.001)await waitEvent(v,'seeked',()=>{v.currentTime=c.start})
  return v
 }
 const dropMedia=v=>{if(v instanceof HTMLVideoElement){v.pause();v.removeAttribute('src');v.load()}}
 async function readDurations(list){
  for(const c of list)if(!c.duration)dropMedia(await loadPart(c))
 }
 async function putMedia(file,type){

  const poster=await validate(file,type),key=crypto.randomUUID()
  await fileEntry(key,{file:await file.arrayBuffer(),type:file.type,cover:poster?await poster.arrayBuffer():null})
  try{await hydrate(key)}catch(e){discard(key);throw e}
  return key
 }
 function mediaFailure(e){
  return e?.message&&/^[А-ЯЁ]/.test(e.message)?e.message:'Не удалось обработать файл. Попробуйте другой.'
 }
 function progress(text){
  const n=job?.output||qx('#cutStatus')
  if(n)n.textContent=text
 }
 function beginWork(label){
  const j=job={token:session,owner:shoppingKey}
  saving=true;pauseEdit()
  tools('<h3 id="cutStatus" role="status">'+label+'</h3>'+ca('Abort','Отмена','ccRow'))
  return j
 }
 async function collectFiles(files,type,append=false,ok=false){
  if(!files.length||saving)return
  const old=data().drafts[type]
  if(!append&&old?.file&&!ok){
   candidate={files,type}
   tools('<h3>Заменить материалы черновика?</h3><p>Описание и товары сохранятся.</p>'+ca('Keep','Отмена','ccRow')+ca('Replace','Заменить материалы','ccRow'))
   return
  }
  const j=beginWork('Проверяем файлы…'),created=[]
  try{
   const list=append?parts.map(c=>({...c})):[]
   if(files.length+list.length>10)failCut('Выберите до 10 файлов.')
   if(files.some(f=>!f.type.startsWith(type==='photo'?'image/':'video/')))failCut('Выберите только фотографии или только видео.')
   for(const f of files){
    checkJob(j)
    const key=await putMedia(f,type);created.push(key)
    list.push({key,start:0,photo:type==='photo'})
   }
   await readDurations(list);checkJob(j)
   if(append)rememberCut()
   parts=list;atPart=append?parts.length-1:0
   job=null;saving=false
   if(append){pendingKeys.push(...created);showCuts();return}
   const d=data(),prev=d.drafts[type]
   if(prev?.file!==old?.file)failCut('Черновик изменился. Откройте его заново.')
   const source=d.drafts[kind]
   const t=prev||{sample:samples[type][0],items:source&&!source.file&&!source.offer?[...source.items]:[],caption:''}
   const outdated=keysOf(t)
   Object.assign(t,{file:list[0].key,cuts:list,quality:'',...initialMusic(type,prev),original:1,coverAt:0,cues:[],marks:{},headline:'',needsJoin:type==='video'&&list.length>1})
   inspiration.attach(t,d)
   if(filmOrigin)t.responseTo=filmTarget()
   else if(stage==='camera')delete t.responseTo
   d.drafts[type]=t
   if(!save(d))failCut('Не удалось сохранить черновик.')
   cleanSources(outdated)
   leaveCapture();kind=type;stage='edit';redraw(0,1)
   if(type==='video')await editCuts()
  }catch(e){
   cleanSources(created)
   if(j.cancelled)return
   job=null;saving=false;closeTools();notice(mediaFailure(e))
  }
 }
 let pendingKeys=[],undoList=[]
 function rememberCut(){
  undoList.push({parts:parts.map(c=>({...c})),atPart})
  if(undoList.length>30)undoList.shift()
  const b=qx('.cutUndoEdit');if(b)b.disabled=false
 }
 function resetCut(){
  undoList=[];const orphan=pendingKeys;pendingKeys=[];parts=[];atPart=0
  if(orphan.length)cleanSources(orphan)
 }
 function drawFit(c,m){
  const w=m.videoWidth||m.naturalWidth,h=m.videoHeight||m.naturalHeight
  if(!w||!h)return
  const s=Math.min(c.canvas.width/w,c.canvas.height/h)
  c.fillStyle='#111';c.fillRect(0,0,c.canvas.width,c.canvas.height)
  c.drawImage(m,(c.canvas.width-w*s)/2,(c.canvas.height-h*s)/2,w*s,h*s)
 }
 // iOS and desktop share the same canvas renderer. Mix native clip audio into one track.
 async function renderSequence(list,j,compact=false){
  const cn=document.createElement('canvas')
  if(!cn.captureStream||!window.MediaRecorder)failCut('Браузер не поддерживает сборку видео. Откройте последнюю версию Safari или Chrome.')
  const total=list.reduce((s,c)=>s+c.end-c.start,0)
  if(total>120.05||total<.25)failCut('Выберите от 0,3 до 120 секунд.')
  const movies=!list[0].photo,loaded=[],chunks=[]
  let stream,rec,ac,raf,finish,aborted,timer
  try{
   let output
   if(movies){
    ac=new AudioContext();await ac.resume()
    output=ac.createMediaStreamDestination()
   }
   for(const c of list){
    checkJob(j)
    const m=await loadPart(c)
    loaded.push(m)
    if(movies){const node=ac.createMediaElementSource(m);node.connect(output);m.muted=false}
   }
   checkJob(j)
   const first=loaded[0],vertical=(first.videoHeight||first.naturalHeight)>=(first.videoWidth||first.naturalWidth)
   const small=compact?480:720,large=compact?854:1280;cn.width=vertical?small:large;cn.height=vertical?large:small
   const brush=cn.getContext('2d',{alpha:false})
   drawFit(brush,first)
   stream=cn.captureStream(25)
   if(output)stream.addTrack(output.stream.getAudioTracks()[0])
   const mime=['video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(s=>MediaRecorder.isTypeSupported(s))
   rec=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),videoBitsPerSecond:compact?900000:2150000})
   const complete=new Promise((ok,no)=>{
    finish=ok;rec.onstop=ok;rec.onerror=()=>no(Error('Браузер прервал сборку. Попробуйте снова.'))
   })
   complete.catch(()=>{})
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
   rec.start(500)
   let covered=0
   for(let i=0;i<loaded.length;i++){
    checkJob(j)
    const el=loaded[i],c=list[i],span=c.end-c.start
    drawFit(brush,el)
    if(movies)await el.play()
    const start=performance.now()
    await new Promise((ok,no)=>{
     j.abort=()=>no(Error('Отмена'))
     timer=setTimeout(()=>no(Error('Видео остановилось. Оставьте вкладку открытой и повторите.')),(span+10)*1000)
     let percent=-1
     const loop=()=>{
      if(j.cancelled||rec.state!=='recording')return no(Error('Сборка остановлена.'))
      const t=movies?el.currentTime-c.start:(performance.now()-start)/1000
      drawFit(brush,el)
      const n=Math.max(0,Math.min(99,Math.floor((covered+t)/total*100)))
      if(n!==percent){percent=n;progress('Собираем видео · '+n+'%')}
      if(t>=span-.015||el.ended){clearTimeout(timer);return ok()}
      raf=requestAnimationFrame(loop)
     }
     loop()
    })
    if(movies)el.pause()
    covered+=span
   }
   rec.stop();await complete
   checkJob(j)
   if(!chunks.length)failCut('Видео не сохранилось. Попробуйте ещё раз.')
   return new Blob(chunks,{type:rec.mimeType.split(';')[0]})
  }finally{
   clearTimeout(timer);cancelAnimationFrame(raf)
   if(rec?.state==='recording')rec.stop()
   loaded.forEach(dropMedia);stop(stream);ac?.close().catch(()=>{});j.abort=null
  }
 }
 async function editCuts(){
  pauseEdit();resetCut()
  const token=session,t=mediaSettings()
  const clone=partsFor(t).map(x=>({...x}))
  try{
   await readDurations(clone)
   if(token!==session||!qx('.ccEdit'))return
   parts=clone;atPart=0;showCuts()
  }catch(e){notice(mediaFailure(e))}
 }
 function showCuts(){
  const c=parts[atPart],photo=c.photo,n=parts.length
  const arrow=(v,label,off)=>ca(v,label,'cutMove').replace('<button','<button '+(off?'disabled':''))
  const strip=parts.map((p,i)=>ca('Part:'+i,'Материал '+(i+1),'cutThumb','<img src="'+cache.get(p.key).cover+'" alt=""><b>'+(i+1)+'</b>').replace('<button','<button aria-pressed="'+(i===atPart)+'"')).join('')
  const range=(id,name,min,max,value)=>'<label>'+name+' <output>'+seconds(value)+'</output><input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="0.1" value="'+value+'"></label>'
  tools(titleBar(photo?(kind==='video'?'Слайды':'Карусель'):'Монтаж')+
   '<div class="cutStrip">'+strip+ca('More','Добавить','cutMore',icon('plus'))+'</div>'+
   '<input hidden multiple type="file" id="cutMore" accept="'+(photo?'image/jpeg,image/png,image/webp':'video/mp4,video/webm,video/quicktime')+'">'+
   '<div class="cutMoves">'+ca('UndoEdit','Отменить правку','cutUndoEdit','↶').replace('<button','<button '+(undoList.length?'':'disabled'))+arrow('Left','Левее',!atPart)+arrow('DeletePart','Убрать',n<=1)+arrow('Right','Правее',atPart===n-1)+'</div>'+
   (photo?range('hold','Время в слайд-шоу',1,7,c.end):range('fromCut','Начало',0,c.duration,c.start)+range('toCut','Конец',0,c.duration,c.end))+
   '<p id="cutInfo" aria-live="polite"></p>'+
   (photo&&kind==='photo'?ca('Slide','Собрать слайд-шоу','ccRow slideMake',cg('note')+'Слайд-шоу с музыкой'):'')+
   ca('ApplyCuts',photo&&kind==='photo'?'Сохранить порядок':'Применить монтаж','ccDark'))
  const chosen=qx('.cutThumb[aria-pressed=true]')
  chosen.parentElement.scrollLeft=Math.max(0,chosen.offsetLeft-60)
  const vid=qx('#ccMovie')
  if(photo){
   const gallery=qx('.ccStage .cutGallery')
   if(gallery){gallery.innerHTML=parts.map((p,i)=>'<img alt="Фото '+(i+1)+'" src="'+cache.get(p.key).src+'">').join('');gallery.scrollLeft=atPart*gallery.clientWidth;gallery.nextElementSibling.textContent=(atPart+1)+' / '+n}
   const img=qx('.ccImage');if(img)img.src=cache.get(c.key).src
   if(vid){vid.pause();vid.removeAttribute('src');vid.poster=cache.get(c.key).src;vid.load()}
  }else if(vid){
   vid.pause();vid.muted=true;vid.removeAttribute('poster');vid.src=cache.get(c.key).src
   vid.onloadedmetadata=()=>{vid.currentTime=c.start||.04}
   vid.onloadeddata=()=>{if(vid.duration===Infinity)vid.currentTime=c.start||.04}
  }
  const info=()=>{
   const t=mediaSettings()
   qx('#cutInfo').textContent=(atPart+1)+' из '+n+' · '+seconds(parts.reduce((s,k)=>s+k.end-k.start,0))+
   (photo?' · Первый кадр станет обложкой.':t.cues?.length?' · После монтажа проверьте субтитры.':' · Всего до 2 минут.')
  }
  info()
  qx('#cutMore').onchange=e=>collectFiles([...e.target.files],photo?'photo':'video',true)
  for(const input of qx('.ccPanel').querySelectorAll('input[type=range]'))input.oninput=()=>{
   if(!input.dataset.touched){rememberCut();input.dataset.touched='yes'}
   input.onchange=()=>{delete input.dataset.touched}
   const which=input.id
   if(which==='hold')c.end=+input.value
   else{
    if(which==='fromCut')c.start=Math.max(0,Math.min(+input.value,c.end-.25))
    else c.end=Math.min(c.duration,Math.max(c.start+.25,+input.value))
    input.value=which==='fromCut'?c.start:c.end
    vid.currentTime=which==='fromCut'?c.start:Math.max(0,c.end-.05)
   }
   input.previousElementSibling.textContent=seconds(which==='fromCut'?c.start:c.end)
   info()
  }
 }
 function alignCues(oldParts,list,cues=[]){
  const offsets=new Map();let t=0
  for(const c of oldParts){offsets.set(c.key,t-c.start);t+=c.end-c.start}
  t=0;const out=[]
  for(const c of list){
   const from=offsets.get(c.key)+c.start,to=from+c.end-c.start
   for(const cue of cues)if(cue.start<to&&cue.end>from)out.push({text:cue.text,start:t+Math.max(0,cue.start-from),end:t+Math.min(cue.end,to)-from})
   t+=c.end-c.start
  }
  return out
 }
 async function applyCuts(slides=false,confirmed=false,quality='hd'){
  const d=data(),old=d.drafts[kind],prev=d.drafts[slides?'video':kind]
  if(!parts.length||!old?.file)return
  if(slides&&kind!=='video'&&prev&&!confirmed){
   tools('<h3>Заменить черновик видео?</h3><p>Фото останутся в карусели. Текущий черновик видео будет заменён.</p>'+ca('ReturnParts','Отмена','ccRow')+ca('ConfirmSlide','Заменить видео','ccDark'))
   return
  }
  const list=parts.map(c=>({...c})),exportVideo=slides||kind==='video'
  const j=beginWork('Готовим материалы…')
  let key
  try{
   if(exportVideo)key=await putMedia(await renderSequence(list,j,quality==='compact'),'video')
   checkJob(j)
   const live=data(),target=slides?'video':kind
   if(live.drafts[target]?.file!==prev?.file||live.drafts[kind]?.file!==old.file)failCut('Черновик изменился. Откройте его снова.')
   const t=slides?{...old,sample:samples.video[0],track:old.track||1,level:old.track?old.level??.48:.48,start:old.track?old.start||0:0}:live.drafts[kind]
   if(slides){if(prev?.offer)failCut('Сначала завершите черновик с товаром бренда.');delete t.offer;live.drafts.photo.cuts=list;live.drafts.photo.file=list[0].key}
   t.cues=exportVideo&&!slides?alignCues(partsFor(old),list,t.cues):[]
   if(slides){
    t.marks={}
    for(const [id,mark] of Object.entries(old.marks||{})){
     let from=0
     for(const c of list){if(c.key===mark.key)t.marks[id]={start:from,end:from+c.end};from+=c.end}
    }
   }else if(exportVideo){
    for(const [id,r] of Object.entries(t.marks||{})){
     const range=alignCues(partsFor(old),list,[r])[0]
     if(range)t.marks[id]={start:range.start,end:range.end}
     else delete t.marks[id]
    }
   }else for(const [id,r] of Object.entries(t.marks||{}))if(!list.some(x=>x.key===r.key))delete t.marks[id]
   t.file=key||list[0].key;t.cuts=list;t.coverAt=0;t.needsJoin=false;t.quality=quality
   live.drafts[target]=t
   if(!save(live))failCut('Недостаточно места для черновика.')
   kind=target;job=null;saving=false;resetCut()
   cleanSources([...keysOf(prev),...keysOf(old)])
   redraw(0);notice(slides?'Слайд-шоу готово. Музыку можно изменить.':'Изменения сохранены')
  }catch(e){
   if(key)cleanSources([key])
   if(j.cancelled)return
   job=null;saving=false;closeTools();resetCut();redraw(0);notice(mediaFailure(e))
  }
 }
 function galleryMarkup(t){
  const list=t.cuts||[]
  if(list.length<2)return ''
  return '<div class="cutDeck"><div class="cutGallery" tabindex="0" aria-label="Фотографии">'+list.map((c,i)=>'<img draggable="false" alt="Фото '+(i+1)+' из '+list.length+'" src="'+(cache.get(c.key)?.src||'')+'">').join('')+'</div><span class="cutCount">1 / '+list.length+'</span></div>'
 }
 document.addEventListener('scroll',e=>{
  const el=e.target
  if(el.classList?.contains('cutGallery'))syncMoments(el,Math.round(el.scrollLeft/el.clientWidth),0)
  if(el.classList?.contains('cutGallery'))el.nextElementSibling.textContent=(Math.round(el.scrollLeft/el.clientWidth)+1)+' / '+el.children.length
 },true)
 function photoDeck(id){
  if(id<base)return ''
  const t=data().logs[id-base]
  return t?.kind==='photo'?galleryMarkup(t):''
 }
 function textLayers(t){
  if(!t?.headline&&!t?.cues?.length)return ''
  return '<div class="cutInk" aria-hidden="true">'+(t.headline?'<span class="cutHeadline '+(t.position==='middle'?'mid':'')+'">'+esc(t.headline)+'</span>':'')+'<span class="cutCaption" hidden></span></div>'
 }
 function postInk(id){if(id<base)return isClip(id)?'':photoPlayer({kind:'photo',track:inspiration.song(id)},id);const t=data().logs[id-base];return textLayers(t)+replyOverlay(t?.responseTo,true)+productMoments(t)+photoPlayer(t,id)}
 const cueSources=new WeakMap()
 function subtitleTime(v){
  if(v.dataset.id)syncMoments(v,-1,v.currentTime)
  const label=v.parentElement?.querySelector('.cutCaption')
  if(!label)return
  if(!cueSources.has(v)){
   const t=v.id==='ccMovie'?mediaSettings():data().logs[+v.dataset.id-base]
   cueSources.set(v,t?.cues||[])
  }
  const cue=cueSources.get(v).find(c=>c.start<=v.currentTime&&v.currentTime<c.end)
  label.hidden=!cue;label.textContent=cue?.text||''
 }
 for(const name of ['timeupdate','seeked','loadeddata'])document.addEventListener(name,e=>{
  if(e.target.tagName==='VIDEO')subtitleTime(e.target)
 },true)
 function textEdit(){
  pauseEdit()
  const t=mediaSettings()
  tools(titleBar('Текст в кадре')+'<label>Надпись<textarea id="inkText" rows="2" maxlength="100" placeholder="Например, три образа на лето">'+esc(t.headline||'')+'</textarea></label>'+
   '<label>Расположение<select id="inkPos"><option value="top">Сверху</option><option value="middle" '+(t.position==='middle'?'selected':'')+'>По центру</option></select></label>'+ca('SaveInk','Готово','ccDark'))
 }
 function captionPanel(cues=mediaSettings().cues||[],msg=''){
  pauseEdit()
  tools(titleBar('Субтитры')+'<p>Распознавание русской речи на устройстве. Первая загрузка около 50 МБ. Звук не отправляется на сервер.</p>'+
   ca('Recognize',cues.length?'Распознать заново':'Распознать речь','cutSpeech')+'<p class="cutWarning" role="status">'+esc(msg)+'</p>'+
   '<div class="cutLines">'+cues.map((c,i)=>'<label data-from="'+c.start+'" data-until="'+c.end+'">'+tick(c.start)+' – '+tick(c.end)+'<textarea maxlength="160" rows="2" aria-label="Фраза '+(i+1)+'">'+esc(c.text)+'</textarea></label>').join('')+'</div>'+
   (cues.length?'<p>Проверьте слова. Чтобы убрать фразу, удалите её текст.</p>'+ca('SaveCues','Сохранить субтитры','ccDark'):''))
 }
 function loadEngine(){
  if(window.Vosk)return Promise.resolve()
  return new Promise((ok,no)=>{
   const script=document.createElement('script');script.src='vosk-008.js'
   script.onload=ok;script.onerror=()=>no(Error('Нет доступа к распознаванию. Проверьте сеть.'))
   document.head.append(script)
  })
 }
 function makePhrases(words){
  const lines=[];let line
  for(const w of words){
   if(!line||w.start-line.end>.65||w.end-line.start>3.3||line.text.length+w.word.length>36){
    line={start:w.start,end:w.end,text:w.word};lines.push(line)
   }else{line.end=w.end;line.text+=' '+w.word}
  }
  for(let n=0;n<lines.length;n++)lines[n].end=Math.min(lines[n+1]?.start??Infinity,Math.max(lines[n].start+.65,lines[n].end+.2))
  return lines
 }
 async function transcribe(samples,j){
  progress('Загружаем русскую модель…')
  await loadEngine();checkJob(j)
  const model=new Vosk.Model(new URL('speech-ru-022.tar.gz',location.href).href,-1)
  try{
   await new Promise((ok,no)=>{
    const timeout=setTimeout(()=>no(Error('Модель не загрузилась. Проверьте сеть.')),120000)
    j.abort=()=>{clearTimeout(timeout);no(Error('Отмена'))}
    model.on('error',()=>{clearTimeout(timeout);no(Error('Не удалось загрузить модель.'))})
    model.on('load',msg=>{clearTimeout(timeout);msg.result?ok():no(Error('Не удалось открыть модель.'))})
   })
   checkJob(j)
   const rec=new model.KaldiRecognizer(16000);rec.setWords(true)
   return await new Promise((ok,no)=>{
    const words=[];let offset=0,final=false,timer
    const fail=()=>{clearTimeout(timer);no(Error('Распознавание остановлено. Попробуйте снова.'))}
    j.abort=fail
    const next=()=>{
     clearTimeout(timer)
     if(j.cancelled)return fail()
     if(final){rec.remove();ok(makePhrases(words));return}
     timer=setTimeout(fail,60000)
     if(offset>=samples.length){final=true;rec.retrieveFinalResult();return}
     const chunk=samples.slice(offset,offset+16000)
     offset+=chunk.length
     progress('Распознаём · '+Math.round(offset/samples.length*100)+'%')
     rec.acceptWaveformFloat(chunk,16000)
    }
    rec.on('result',m=>{words.push(...(m.result.result||[]));next()})
    rec.on('partialresult',next);rec.on('error',fail);next()
   })
  }finally{model.terminate();j.abort=null}
 }
 async function autoCaption(){
  const t=mediaSettings(),j=beginWork('Читаем звуковую дорожку…')
  let cues,reason=''
  try{
   if(t.needsJoin)failCut('Сначала примените монтаж.')
   const entry=await fileEntry(t.file)
   const audio=new OfflineAudioContext(1,16000,16000)
   let buffer
   try{buffer=await audio.decodeAudioData(entry.file.slice(0))}catch{failCut('Нет доступной звуковой дорожки. Проверьте запись и формат видео.')}
   checkJob(j)
   if(buffer.duration>180)failCut('Для субтитров выберите фрагмент до трёх минут.')
   const samples=new Float32Array(buffer.length)
   for(let k=0;k<buffer.numberOfChannels;k++){
    const channel=buffer.getChannelData(k)
    for(let i=0;i<channel.length;i++)samples[i]+=channel[i]/buffer.numberOfChannels
   }
   if(!samples.some(x=>Math.abs(x)>.001))failCut('Запись без звука. Включите микрофон при съёмке.')
   cues=await transcribe(samples,j);checkJob(j)
   if(!cues.length)failCut('Речь не найдена. Попробуйте запись с более чётким голосом.')
  }catch(e){reason=mediaFailure(e)}
  if(j.cancelled)return
  job=null;saving=false;captionPanel(cues?.length?cues:t.cues,reason)
 }
 function editorButtons(movie,t){
  const isSlides=t.cuts?.[0]?.photo
  return '<div class="cutBar">'+ca('Cuts',movie&&!isSlides?'Монтаж':movie?'Слайды':'Карусель','cutButton')+ca('Text','Текст','cutButton')+
   (movie&&!isSlides?ca('Captions','Субтитры','cutButton'):'')+'</div>'
 }
 function pauseRecord(){
  if(!writer||writer.state!=='recording')return
  pausing=true;writer.stop()
 }
 function switchTake(){
  const screen=qx('.ccCamera')
  if(!screen)return
  screen.classList.toggle('waitingTake',!!pausedTakes.length)
  const count=pausedTakes.length
  qx('.ccShutter').setAttribute('aria-label',count?'Продолжить запись':'Начать запись')
  notice(count?'Дублей снято · '+count:'')
 }
 async function onTake(blob){
  const pause=pausing;pausing=false;cancelTake()
  if(!blob.size){switchTake();notice('Слишком короткий дубль. Попробуйте ещё раз.');return}
  pausedTakes.push(blob)
  if(pause&&pausedTakes.length<10)return switchTake()
  return finishTakes()
 }
 async function finishTakes(){
  const list=pausedTakes.slice()
  if(!list.length)return
  if(list.length===1)await importTake(list[0],'video')
  else await collectFiles(list,'video')
  if(qx('.ccCamera'))switchTake()
 }
 async function cutAction(cmd,v,d){
  const t=draft(d)
  if(cmd==='Pause')return pauseRecord()
  if(cmd==='DoneTakes')return finishTakes()
  if(cmd==='UndoTake'){pausedTakes.pop();return switchTake()}
  if(cmd==='Abort'){stopJob();closeTools();resetCut();if(stage==='edit')redraw(0);else switchTake();return}
  if(cmd==='Cuts')return editCuts()
  if(cmd==='Text')return textEdit()
  if(cmd==='Captions')return captionPanel()
  if(cmd==='Recognize')return autoCaption()
  if(cmd==='SaveInk'||cmd==='SaveCues'){
   if(cmd==='SaveInk'){t.headline=qx('#inkText').value.trim();t.position=qx('#inkPos').value}
   else t.cues=[...qx('.cutLines').children].map(x=>({start:+x.dataset.from,end:+x.dataset.until,text:x.querySelector('textarea').value.trim()})).filter(c=>c.text)
   if(save(d))redraw(0);else{closeTools();notice('Не удалось сохранить изменения.')}
   return
  }
  if(cmd==='More')return qx('#cutMore').click()
  if(cmd==='ApplyCuts')return applyCuts()
  if(cmd==='Slide'||cmd==='ConfirmSlide')return applyCuts(kind==='photo',cmd==='ConfirmSlide')
  if(cmd==='UndoEdit'&&undoList.length){const prev=undoList.pop();parts=prev.parts;atPart=prev.atPart}
  if(['DeletePart','Left','Right'].includes(cmd))rememberCut()
  if(cmd==='Part')atPart=+v
  if(cmd==='DeletePart'&&parts.length>1){parts.splice(atPart,1);atPart=Math.min(atPart,parts.length-1)}
  if(cmd==='Left'||cmd==='Right'){
   const next=atPart+(cmd==='Left'?-1:1)
   if(parts[next]){[parts[atPart],parts[next]]=[parts[next],parts[atPart]];atPart=next}
  }
  if(parts.length)showCuts()
 }
 // The media, people and product selections belong to the same local draft.
 const hashIdeas=['образ','стиль','находки','красота','лето','дом','распаковка','уход']
 function suggestTags(field){
  const box=qx('.cutIdeas'),m=field.value.slice(0,field.selectionStart).match(/(?:^|\s)#([\p{L}\p{N}_]*)$/u)
  if(!box)return
  box.innerHTML=m?hashIdeas.map((v,i)=>v.startsWith(m[1].toLowerCase())?ca('Tag:'+i,'#'+v,'cutChoice'):'').join(''):''
 }
 function mapLabel(t,i){
  const marker=t.marks?.[i]
  if(!marker)return kind==='video'?'Выбрать время':'Выбрать фото'
  if(marker.key)return 'Фото '+(partsFor(t).findIndex(c=>c.key===marker.key)+1)
  return seconds(marker.start)+' – '+seconds(marker.end)
 }
 function setupMaps(t){
  const box=qx('.ccPublish')
  if(!box)return
  box.querySelectorAll('[data-placement]').forEach(sel=>sel.onchange=()=>{
   const d=data(),current=draft(d)
   current.marks??={}
   const i=sel.dataset.placement
   if(sel.value)current.marks[i]={key:sel.value}
   else delete current.marks[i]
   if(!save(d)){notice('Не удалось сохранить отметку');sel.value=t.marks?.[i]?.key||''}
  })
 }
 function placeProduct(t,i){
  if(kind==='photo'){
   if(!(t.cuts?.length>1))return ''
   return '<select class="cutPlacement" aria-label="Где показан товар" data-placement="'+i+'"><option value="">Все фото</option>'+t.cuts.map((p,n)=>'<option value="'+esc(p.key)+'" '+(t.marks?.[i]?.key===p.key?'selected':'')+'>Фото '+(n+1)+'</option>').join('')+'</select>'
  }
  return ca('When:'+i,mapLabel(t,i),'cutWhen')
 }
 async function detailAction(cmd,v,d){
  const t=draft(d),i=+v
  if(cmd==='Tag'){
   const f=qx('.ccCaption textarea'),end=f.selectionStart,pos=f.value.lastIndexOf('#',end)
   if(pos>=0&&f.value.length-(end-pos)+hashIdeas[i].length+2<=300){
    f.focus();f.setRangeText('#'+hashIdeas[i]+' ',pos,end,'end');f.dispatchEvent(new Event('input'))
   }
   return
  }
  if(cmd==='People'){
   tools(titleBar('Отметить людей')+'<p>Отметки видны только вам. Уведомления не отправляются.</p>'+authors.map((a,n)=>n&&!isBlocked(n)?'<label class="cutPerson"><input type="checkbox" value="'+n+'" '+(t.people?.includes(n)?'checked':'')+'>'+esc(a)+'</label>':'').join('')+ca('PeopleSave','Готово','ccDark'))
   return
  }
  if(cmd==='PeopleSave')t.people=Array.from(qx('.ccPanel').querySelectorAll(':checked'),el=>+el.value)
  if(cmd==='When'){
   const token=session
   let length
   try{const c={key:t.file,start:0};dropMedia(await loadPart(c));length=c.duration}catch(e){return notice(mediaFailure(e))}
   if(token!==session||!qx('.ccPublish'))return
   const r=t.marks?.[i]||{start:0,end:length}
   const time=(id,label,num)=>'<label>'+label+'<output>'+seconds(num)+'</output><input id="'+id+'" type="range" step=".1" min="0" max="'+length+'" value="'+num+'"></label>'
   tools(titleBar('Товар в ролике')+'<p>'+esc(goods[i][1])+'</p><video muted playsinline preload="auto" class="cutWatch" src="'+cache.get(t.file).src+'"></video>'+time('markStart','С',r.start)+time('markEnd','До',r.end)+ca('Whole:'+i,'Весь ролик','ccRow')+ca('Mark:'+i,'Сохранить время','ccDark'))
   const start=qx('#markStart'),end=qx('#markEnd'),movie=qx('.cutWatch')
   movie.onloadedmetadata=()=>{movie.currentTime=r.start}
   for(const el of [start,end])el.oninput=()=>{
    el.value=el===start?Math.min(+start.value,+end.value-.2):Math.max(+end.value,+start.value+.2)
    movie.currentTime=+el.value;el.previousElementSibling.textContent=seconds(el.value)
   }
   return
  }
  if(cmd==='Mark'||cmd==='Whole'){
   t.marks??={}
   if(cmd==='Mark')t.marks[i]={start:+qx('#markStart').value,end:+qx('#markEnd').value}
   else delete t.marks[i]
  }
  if(save(d))redraw(main.scrollTop)
  else{closeTools();notice('Не удалось сохранить изменения')}
 }
 function productTime(id,i){
  // First clear views of the bag and shirt in the bundled flower-shop clip.
  if(id===5)return i===1?2:i===0?4:null
  const t=id>=base?data().logs[id-base]:null,m=t?.marks?.[i]
  return t?.kind==='video'&&Number.isFinite(m?.start)&&m.start>=0&&m.end>m.start?m.start:null
 }
 function productMoments(t){
  if(!t?.marks)return ''
  let body=''
  for(const i of t.items){
   const r=t.marks[i]
   if(!r)continue
   const frame=r.key?t.cuts?.findIndex(x=>x.key===r.key):-1
   const visible=r.key?frame===0:r.start===0
   body+='<span data-frame="'+frame+'" data-start="'+(Number(r.start)||0)+'" data-end="'+(Number(r.end)||0)+'" '+(visible?'':'hidden')+'>'+btn('quick:'+i,esc(shortNames[i]),'cutLink')+'</span>'
  }
  return body?'<div class="cutLinks">'+body+'</div>':''
 }
 function syncMoments(el,frame,time){
  const node=el.closest('.mediaBox,.slide')?.querySelector('.cutLinks')
  if(node)for(const n of node.children)n.hidden=frame>=0?frame!==+n.dataset.frame:time<+n.dataset.start||time>=+n.dataset.end
 }
 function setupMusic(panel){
  const fav=new Set(data().likedTunes||[]),search=panel.querySelector('#songSearch'),only=panel.querySelector('#songFav')
  let filter=false
  const rows=Array.from(panel.querySelectorAll('.ccRow'))
  const refresh=()=>{
   rows.forEach((row,k)=>{
    row.parentNode.hidden=!!(filter&&!fav.has(k)||!row.textContent.toLowerCase().includes(search.value.trim().toLowerCase()))
    const star=row.nextElementSibling
    if(star){star.textContent=fav.has(k)?'♥':'♡';star.setAttribute('aria-pressed',String(fav.has(k)))}
   })
   panel.querySelector('.songEmpty').hidden=rows.some(row=>!row.parentNode.hidden)
  }
  for(const [k,row] of rows.entries()){
   const line=document.createElement('div');line.className='cutSong'
   row.before(line);line.append(row)
   if(!k)continue
   const star=document.createElement('button');star.type='button';star.setAttribute('aria-label','В избранное · '+tunes[k])
   line.append(star)
   star.onclick=()=>{
    const d=data(),liked=fav.has(k)
    liked?fav.delete(k):fav.add(k);d.likedTunes=[...fav]
    if(!save(d)){liked?fav.add(k):fav.delete(k);notice('Не удалось сохранить избранное')}
    refresh()
   }
  }
  search.oninput=refresh;only.onclick=()=>{filter=!filter;only.setAttribute('aria-pressed',String(filter));refresh()};refresh()
 }
 function coverCrops(v){
  const thumb=qx('.cutCrops')
  if(!thumb||v.seeking||!v.videoWidth)return
  for(const c of thumb.querySelectorAll('canvas')){
   const ratio=Math.max(c.width/v.videoWidth,c.height/v.videoHeight)
   const w=v.videoWidth*ratio,h=v.videoHeight*ratio
   c.getContext('2d').drawImage(v,(c.width-w)/2,(c.height-h)/2,w,h)
  }
 }
 function create(d){return capture(d)}
 // The personal list, public storefront and composer have independent selections.
 function boxOf(d){
  return d.box??={saved:[],removed:[],visibility:{},links:[],seq:1}
 }
 function boxState(){
  return view.box??={page:'list',mode:'catalog',filter:'all',query:'',y:0,pick:null}
 }
 // Public shelves are built from an explicit list, never from bookmarks or private ideas.
 const shelves=(d=data())=>boxOf(d).publicGroups??(preview==='new'?[]:peopleInfo[0][3])
 const ordered=(list,order=[])=>[...new Set([...order.filter(i=>list.includes(i)),...list])]
 function testCompose(i){
  const d=data()
  if(!approved(d,i)||problem(i))return socialNotice('Проверьте доступность товара')
  keepItem(d,i)
  const t=d.drafts.photo||{sample:0,items:[],caption:''}
  t.items=[...new Set([...t.items,i])];d.drafts.photo=t
  if(save(d)){kind='photo';change('create')}
 }
 let editing=null
 function editor(cmd,id,dir){
  if(route!=='studio:author'||tab!=='mine')return
  const d=data(),box=boxOf(d),all=shelves(d).map(([n,l,c])=>[n,[...l],c??l[0]])
  const group=editing?.group,index=+id,items=profileData('author:0').items
  const button=(key,val,c='soft',aria='')=>btn('display:'+key,val,c,aria)
  const move=(list,pos,delta)=>{
   if(![-1,1].includes(delta)||!Object.hasOwn(list,pos)||!Object.hasOwn(list,pos+delta))return
   ;[list[pos],list[pos+delta]]=[list[pos+delta],list[pos]]
  }
  if(cmd==='my'){
   dismissPanel();view.box={page:'list',mode:'my',filter:'all',query:'',fromProfile:true};return change('items')
  }
  if(cmd==='preview'){dismissPanel();return go('author:0:shop')}
  if(cmd==='share'){
   const snapshot=encodeURIComponent(JSON.stringify([items,all]))
   return showProfileLink('Витрина',location.origin+location.pathname+'#author:0?show='+snapshot,'Ссылка содержит текущие товары, обложки и названия подборок. После изменений отправьте новую ссылку.','display:main')
  }
  if(cmd==='edit'||cmd==='new'){
   const row=cmd==='new'?['',[],null]:all[index]
   if(!row)return
   editing={group:cmd==='new'?-1:index,name:row[0],items:row[1],cover:row[2],original:JSON.stringify(all)}
  }
  const edit=editing
  const saveAll=()=>{box.publicGroups=all;return save(d)}
  if(['order','sort','hide'].includes(cmd)){
   if(cmd==='sort')move(all,index,+dir)
   if(cmd==='order'){move(items,index,+dir);box.publicOrder=items}
   if(cmd==='hide'&&items.includes(index))box.visibility[index]=false
   if(!saveAll())return
  }
  if(cmd==='remove')return panel('Удалить подборку?',button('erase','Удалить подборку','cta')+button('continue','Отмена'),'display:continue')
  if(edit&&['toggle','cover','shift','save','erase'].includes(cmd)){
   const field=dlg.querySelector('#groupName')
   if(field)edit.name=field.value
   if(edit.original!==JSON.stringify(all))return panel('Подборки изменились','<p>Откройте актуальную версию.</p>'+button('main','Обновить'))
   if(cmd==='toggle'&&goods[index]){
    if(edit.items.includes(index))edit.items=edit.items.filter(i=>i!==index)
    else if(approved(d,index)&&!problem(index))edit.items.push(index)
    if(!edit.items.includes(edit.cover))edit.cover=edit.items[0]
   }
   if(cmd==='shift')move(edit.items,index,+dir)
   if(cmd==='cover'&&edit.items.includes(index))edit.cover=index
   if(cmd==='erase'&&group>=0){all.splice(group,1);if(!saveAll())return;cmd='main'}
   if(cmd==='save'){
    const name=edit.name.trim()
    const why=!name?'Введите название':!edit.items.length?'Добавьте хотя бы один товар':all.some(([s],n)=>group!==n&&clean(s)===clean(name))?'Название уже занято':group<0&&all.length>=12?'Можно создать до 12 подборок':''
    if(why){dlg.querySelector('.exError').textContent=why;field.focus();return}
    all[group<0?all.length:group]=[name,edit.items,edit.cover]
    if(!saveAll())return
    cmd='main'
   }
  }
  const arrows=(j,list,act,name)=>'<div class="exArrows">'+(j?button(act+':'+j+':-1','↑','exUp','Выше · '+name):'')+(j+1<list.length?button(act+':'+j+':1','↓','exUp','Ниже · '+name):'')+'</div>'
  const y=dlg.querySelector('.sheetContent')?.scrollTop||0
  if(!edit||['main','sort','order','hide'].includes(cmd)){
   editing=null
   panel('Моя витрина','<div class="exBody">'+button('preview','Посмотреть как покупатель','cta')+button('share','Ссылка на витрину')+
    '<h3>Подборки</h3>'+all.map(([n,l,c],j)=>'<div class="exFlex">'+button('edit:'+j,pic(c)+'<span>'+esc(n)+'<small>'+quantity(l.length)+'</small></span>','exRow')+arrows(j,all,'sort',n)+'</div>').join('')+
    button('new','Добавить подборку')+'<h3>Товары на витрине</h3>'+items.map((i,j)=>'<div class="exFlex"><div class="exRow">'+pic(i)+'<span>'+esc(goods[i][1])+button('hide:'+i,'Скрыть','exText')+'</span></div>'+arrows(j,items,'order',goods[i][1])+'</div>').join('')+
    button('my','Управлять товарами')+'<small>Подборки показываются отдельно от списка товаров. Личные закладки и идеи видны только вам.</small></div>')
  }else{
   const l=edit.items
   panel(edit.group<0?'Новая подборка':'Изменить подборку','<div class="exBody"><label>Название<input id="groupName" maxlength="42" value="'+esc(edit.name)+'" placeholder="Например, на каждый день"></label><p role="alert" class="exError"></p>'+
    '<small>Нажмите на фото, чтобы выбрать обложку.</small>'+l.map((i,j)=>'<div class="exFlex">'+button('cover:'+i,pic(i)+'<span>'+esc(goods[i][1])+'<small>'+(i===edit.cover?'✓ Обложка':'Выбрать обложкой')+'</small></span>','exRow')+arrows(j,l,'shift',goods[i][1])+button('toggle:'+i,'×','exUp','Убрать · '+goods[i][1])+'</div>').join('')+
    '<h3>Добавить товары</h3>'+ids.filter(i=>!l.includes(i)&&approved(d,i)&&!problem(i)).map(i=>button('toggle:'+i,pic(i)+'<span>'+esc(goods[i][1])+'</span>＋','exRow')).join('')+
    button('save','Сохранить подборку','cta')+(edit.group>=0?button('remove','Удалить подборку','exDanger'):'')+'</div>','display:main')
  }
  if(['toggle','cover','shift','sort','order','hide'].includes(cmd))requestAnimationFrame(()=>{
   const el=dlg.querySelector('.sheetContent');if(el)el.scrollTop=y
   const target=[...dlg.querySelectorAll('[data-a]')].find(b=>b.dataset.a==='display:'+cmd+':'+(index+(+dir||0))+(dir?':'+dir:''))
   target?.focus({preventScroll:true})
  })
 }
 function storefront(list){
  if(!workspace.allowed('author'))return list
  const visibility=boxOf(data()).visibility
  return ordered([...new Set([...ids.filter(i=>visibility[i]===true),...list])].filter(i=>visibility[i]!==false&&linked(0,i)),boxOf(data()).publicOrder)
 }
 function onStore(d,i){
  return boxOf(d).visibility[i]??(applicant?[]:feedOrder).concat(d.logs.map((_,n)=>base+n)).some(id=>mine(id)&&visible(id)&&liveItems(d,id)?.includes(i)&&linked(id,i))
 }
 function inMy(d,i){
  const b=boxOf(d)
  return !b.removed.includes(i)&&(b.saved.includes(i)||d.requests[i]!=null||approved(d,i)&&preview!=='new'||activeIds(d).some(id=>liveItems(d,id)?.includes(i)))
 }
 function keepItem(d,i){
  const b=boxOf(d)
  b.removed=b.removed.filter(x=>x!==i)
  b.saved=[i,...b.saved.filter(x=>x!==i)]
 }
 function offerCount(d){
  let count=0
  eachTask(d,'author',g=>{if(g==='offer')count++})
  return count
 }
 const phaseNames={find:'Ищем бренд',ask:'Ждём карточку',clarify:'Нужно уточнение',ready:'Карточка готова',no:'Бренд не подключился',local:'Сохранено'}
 function itemRow(d,i){
  const known=approved(d,i),wait=d.requests[i]==='pending',issue=problem(i)
  const uses=activeIds(d).filter(id=>liveItems(d,id)?.includes(i))
  const shown=onStore(d,i)
  const status=issue||(wait?'Ждём карточку':known?uses.length?publicationCount(uses.length):shown?'На витрине':'Можно рекомендовать':d.threads['c'+i]?.phase==='declined'?'Бренд отказал':isMuse(i)?'Можно запросить карточку':'Карточка не подключена')
  return {id:String(i),i,name:goods[i][1],brand:brands[goods[i][0]],known,wait,issue,uses,shown,status,ready:known&&!issue}
 }
 function asRow(d,l){
  return {...l,status:phaseNames[l.state],uses:[],wait:['find','ask','clarify'].includes(l.state)}
 }
 const productURL=i=>location.origin+location.pathname+'#item:'+i
 function normalLink(s){
  try{
   const u=new URL(s.trim())
   if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.')&&u.hostname!=='localhost'||u.href.length>1800)return null
   for(const k of [...u.searchParams.keys()])if(/^(utm_.+|gclid|fbclid|yclid|_openstat)$/i.test(k))u.searchParams.delete(k)
   u.searchParams.sort()
   const internal=u.origin===location.origin&&u.pathname.replace(/\/?(index\.html)?$/,'')===location.pathname.replace(/\/?(index\.html)?$/,'')
   if(internal){
    const m=/^#item:(\d+)$/.exec(u.hash)
    if(!m||!goods[+m[1]])return null
    return {i:+m[1],url:productURL(+m[1])}
   }
   if(u.pathname==='/'&&!u.search&&!u.hash)return null
   if(u.pathname.length>1)u.pathname=u.pathname.replace(/\/$/,'')
   return {url:u.href}
  }catch{return null}
 }
 function findRow(d,id){
  const l=boxOf(d).links.find(l=>l.id===id)
  return l?asRow(d,l):goods[+id]&&id!==''?itemRow(d,+id):null
 }
 function availableSample(d,i){return (isMuse(i)||exchange.matches(i))&&!exchange.pending(i)&&!problem(i,true)&&skuSizes(i).some(z=>capacity(d,i,z).allowed)}
 function catalogMatch(d,r,f={}){
  if(skus[r.i]?.removed)return false
  const i=r.i,[brand]=goods[i],cost=f.size?itemRate(i,f.size):goods[i][2]
  return (!f.category||categoryName(i)===f.category)&&(!f.brand||brands[brand]===f.brand)&&(!f.picks?.length||f.picks.includes(brand))
   &&(!f.low||cost>=+f.low)&&(!f.high||cost<=+f.high)
   &&(!f.size||(!r.issue||f.sample)&&purchase.sizeOf(i)&&skuSizes(i).includes(f.size)&&stock(i,f.size,!!f.sample)>0)
   &&(!f.sample||availableSample(d,i)&&!liveSample(d,i)&&(!f.size||capacity(d,i,f.size).allowed>0))&&(!f.ready||r.ready)
 }
 function filterTitle(f={}){
  const n=Object.values(f).filter(x=>Array.isArray(x)?x.length:x).length
  return n?'Фильтры · '+n:'Фильтры'
 }
 function catalogFilters(g){
  const f=g.options||{}
  const select=(k,title,values)=>'<label>'+title+'<select name="'+k+'"><option value="">Все</option>'+values.map(v=>'<option '+(v===f[k]?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>'
  const priceField=(k,text)=>'<label>'+text+', ₽<input name="'+k+'" inputmode="numeric" maxlength="8" value="'+esc(f[k]||'')+'"></label>'
  const check=(k,text)=>'<label class="scCheck"><input type="checkbox" name="'+k+'" '+(f[k]?'checked':'')+'>'+text+'</label>'
  return '<details class="scFilters" '+(g.expanded?'open':'')+'><summary><b>'+filterTitle(f)+'</b>'+icon('down')+'</summary><form id="scFilters">'+
   select('category','Категория',[...new Set(ids.map(categoryName))])+select('brand','Бренд',[...new Set(ids.map(i=>brands[goods[i][0]]))].sort())+
   priceField('low','Цена от')+priceField('high','Цена до')+select('size','Размер в наличии',purchase.sizes)+
   check('ready','Можно рекомендовать сразу')+check('sample','Можно запросить образец')+
   '<button type="submit" class="cta">Показать</button>'+dual('glReset','Сбросить','trSoft').replace('<button','<button type="button"')+'</form></details>'
 }
 function bindCatalog(g){
  const form=main.querySelector('#scFilters')
  if(!form)return
  const details=form.parentElement
  details.ontoggle=()=>{g.expanded=details.open}
  const update=()=>{
   for(const key of ['low','high'])form.elements[key].value=form.elements[key].value.replace(/\D/g,'')
   g.options={...Object.fromEntries(new FormData(form)),picks:form.elements.brand.value?[]:g.options?.picks||[]}
   if(form.elements.brand.value)main.querySelectorAll('.brandStrip button').forEach(x=>x.setAttribute('aria-pressed','false'))
   details.querySelector('b').textContent=filterTitle(g.options)
   const list=main.querySelector('.glList')
   list.innerHTML=listRows(data())
   form.querySelector('.cta').textContent='Показать · '+list.querySelectorAll('.glRow').length
   rememberShoppingPage()
  }
  form.oninput=update
  form.onsubmit=e=>{e.preventDefault();update();details.open=g.expanded=false;details.querySelector('summary').focus();main.scrollTop=0}
 }
 function sampleStatus(t){
  if(t.issue)return 'Проблема с доставкой'
  if(t.phase==='sent'&&t.delivered)return 'Можно забрать'
  return ({received:'Получено',declined:'Бренд отказал',cancelled:'Запрос отменён'})[t.phase]||phases[t.phase]
 }
 function sampleRows(d,g,search){
  const rows=Object.values(d.threads).filter(t=>t.type==='sample'&&canSeeThread(t,'author')&&
   !!g.history===!active(t)&&clean([brands[goods[t.i][0]],goods[t.i][1],sampleStatus(t),spec[t.i][0]].join(' ')).includes(search)).sort((a,b)=>b.at-a.at)
  const content=rows.map(t=>{
   const note=t.phase==='approved'&&t.place==null?'Выберите пункт выдачи':t.phase==='received'?decisionText(t):!t.issue&&t.place!=null&&active(t)?points[t.place]:t.lines.at(-1)?.[1]
   return dual('thread:'+t.id,pic(t.i)+'<span class="glText"><small>'+esc(brands[goods[t.i][0]])+'</small><b>'+esc(goods[t.i][1])+'</b><strong>'+esc(sampleStatus(t))+'</strong><span>'+esc(note||'')+'</span></span>'+icon('forward'),'glRow scRow')
  }).join('')
  return content||'<div class="glEmpty"><h3>'+(search?'Образцов не найдено':g.history?'История пока пуста':'Нет активных запросов')+'</h3>'+(search?dual('glReset','Сбросить поиск','trSoft'):dual('glFindSamples','Найти образец','trSoft'))+'</div>'
 }
 function listRows(d){
  const g=boxState(),b=boxOf(d),search=clean(g.query),ref=normalLink(g.query)
  if(g.mode==='samples'){
   const paired=exchange.tickets(search,!!g.history)
   return (g.history||search?'':exchange.updates())+paired+(paired&&!Object.values(d.threads).some(t=>t.type==='sample'&&!!g.history===!active(t))?'':sampleRows(d,g,search))
  }
  if(g.mode==='offers'){
   const q=clean(g.query),policy=offerPolicy(d),offers=Object.values(d.threads).filter(t=>t.type==='offer'&&t.phase==='offered'&&canSeeThread(t,'author')&&!policy(t)?.concealed&&clean([brands[goods[t.i][0]],goods[t.i][1]].join(' ')).includes(q)).sort((a,b)=>policy(b).rank-policy(a).rank||b.at-a.at)
   const head=dual('glOffers','Все предложения · '+countText(offerCount(d))+icon('forward'),'glOffers')
   const rows=exchange.offers(q)+offers.slice(0,6).map(t=>dual('thread:'+t.id,pic(t.i)+'<span class="glText"><small>'+esc(brands[goods[t.i][0]])+'</small><b>'+esc(goods[t.i][1])+'</b><span>'+offerKind(t)+'</span></span>'+icon('forward'),'glRow')).join('')
   return head+(rows||'<p class="glEmpty">'+(q?'Ничего не найдено':'Новых предложений пока нет')+'</p>')
  }
  const existing=[...new Set([...b.saved,...ids])].filter(i=>goods[i])
  const rows=existing.filter(i=>g.mode==='catalog'||g.mode==='my'&&inMy(d,i)).map(i=>itemRow(d,i))
  if(g.mode==='my')rows.unshift(...b.links.map(l=>asRow(d,l)))

  const filtered=rows.filter(r=>{
   if(g.mode==='catalog'&&!catalogMatch(d,r,g.options)||g.pick&&!r.ready)return false
   if(g.filter==='ready'&&!r.ready||g.filter==='waiting'&&!r.wait||g.filter==='posts'&&!r.uses.length||g.filter==='store'&&!r.shown||g.filter==='out'&&!r.issue)return false
   if(ref)return ref.i!=null?r.i===ref.i:r.url===ref.url||b.aliases?.[ref.url]===r.i&&r.i!=null
   return !search||clean([r.brand,r.name,r.url,r.i!=null?'LR-'+(r.i+1):'',r.i!=null?spec[r.i]?.[0]:''].join(' ')).includes(search)
  })
  if(!filtered.length){
   const first=!g.query&&g.mode==='my'&&g.filter==='all'&&!g.pick
   return '<div class="glEmpty"><h3>'+(first?'Какая вещь у вас уже есть?':'Товаров не найдено')+'</h3><p>'+(first?'Сохраните ссылку на вещь из магазина или выберите её в каталоге.':g.pick?'Нужна доступная карточка товара.':'Попробуйте другой запрос или измените фильтр.')+'</p>'+
   (first||ref&&!g.pick?dual('glLink','Добавить по ссылке','cta'):dual('glReset','Сбросить фильтры','trSoft'))+'</div>'
  }
  return filtered.map(r=>{
   const chosen=g.pick?.includes(r.i),current=g.pick&&draft(d).items.includes(r.i)
   const sample=g.mode==='catalog'&&!g.pick&&liveSample(d,r.i)
   const terms=r.ready&&exampleSales.find(l=>l[2]===r.i)
   const earning=terms&&terms[7]!=null&&terms[8]!=null?saleSplit(goods[r.i][2],1,terms[7],terms[8]).reward:0
   const line=sample?sampleStatus(sample):r.status+(g.mode==='catalog'&&!g.pick&&availableSample(d,r.i)?' · Есть образец':'')
   if(!g.pick&&g.mode==='catalog'){
    const t=exchange.pending(r.i)
    const label=t?'Заявка №'+t.id:sample?sampleStatus(sample):availableSample(d,r.i)?'Запросить на тест':exchange.matches(r.i)||isMuse(r.i)?sampleReason(d,r.i):r.issue||(exchange.live()?'Без подключения':'Связать кабинеты')
    return dual('glCard:'+r.id,pic(r.i)+'<small>'+esc(r.brand)+'</small><b>'+esc(r.name)+'</b><strong>'+skuLabel(r.i)+'</strong><span>'+esc(label)+'</span>','glRow marketTile')
   }
   const cover=r.i==null?'<span class="glBlank">'+icon('bag')+'</span>':pic(r.i)
   const copy='<span class="glText"><small>'+esc(r.brand)+'</small><b>'+esc(r.name)+'</b>'+(r.i==null?'':'<strong>'+price(goods[r.i][2])+'</strong>')+'<span class="'+(r.issue?'glWarn':'')+'">'+esc(current?'Уже в черновике':line)+'</span>'+(earning&&!sample&&!g.pick?'<span class="glEarn">≈ '+rub(Math.round(earning*100))+' за выкуп</span>':'')+'</span>'
   return dual((g.pick?'glCheck:':'glCard:')+r.id,cover+copy+(g.pick?'<span class="glBox">'+(chosen||current?icon('check'):'')+'</span>':icon('forward')),'glRow').replace('<button','<button '+(g.pick?'aria-pressed="'+!!(chosen||current)+'" '+(current?'disabled':''):''))
  }).join('')
 }
 function listBody(d){
  const g=boxState(),picking=!!g.pick,offers=picking?0:offerCount(d)
  const title=g.fromProfile?dual('glBack',icon('back')+'В профиль','chReturn')+'<h2>Мои товары</h2>'+dual('glLink','Добавить по ссылке'):picking?dual('glBack',icon('back')+'В черновик','chReturn')+'<h2>Выберите товары</h2>':'<div class="glTitle"><h2>Товары</h2>'+btn('make:glLink',icon('plus')+'По ссылке','glPlus','Добавить по ссылке')+'</div>'
  const tabs=picking?[['my','Мои'],['catalog','Каталог']]:g.fromProfile?[]:[['catalog','Каталог'],['offers','Предложения'],['samples','Заявки']]
  const strip=g.mode==='catalog'&&!picking?'<div class="brandStrip">'+brands.map((b,i)=>section('glBrand:'+i,esc(b),!!g.options?.picks?.includes(i))).join('')+'</div>':''
  const filters=[['all','Все'],['ready','Можно рекомендовать'],['waiting','Ждут ответа'],['posts','В публикациях'],['store','На витрине'],['out','Недоступны']]
  return title+'<div class="crFind">'+icon('search')+'<input id="glQuery" aria-label="Поиск товаров" type="search" maxlength="1800" placeholder="'+(g.mode==='samples'?'Товар, бренд или статус':'Товар, бренд или ссылка')+'" value="'+esc(g.query)+'"></div>'+
   (tabs.length?'<div class="crSeg glTabs">'+tabs.map(([k,t])=>section('glMode:'+k,t,k===g.mode)).join('')+'</div>':'')+strip+
   (g.mode==='samples'||g.mode==='offers'?exchange.brief():'')+
   (g.mode==='catalog'?catalogFilters(g):g.mode==='samples'?'<div class="glFilters">'+section('glHistory:no','Активные',!g.history)+section('glHistory:yes','История',!!g.history)+'</div>':'')+
   (!picking&&g.mode==='my'&&Object.values(d.threads).some(t=>t.type==='offer')?dual('glOffers','Предложения брендов <strong>'+countText(offers)+'</strong>'+icon('forward'),'glOffers'):'')+
   (!picking&&g.mode==='my'?'<div class="glFilters">'+filters.map(([k,t])=>section('glFilter:'+k,t,k===g.filter)).join('')+'</div>':'')+
   '<div class="crList glList '+(g.mode==='catalog'&&!picking?'marketGrid':'')+'">'+listRows(d)+'</div>'+
   (picking?'<div class="glDock"><button class="cta" data-a="make:glAttach" '+(g.pick.length?'':'disabled')+'>Прикрепить'+(g.pick.length?' · '+g.pick.length:'')+'</button></div>':'')
 }
 const glBack=label=>dual('glBack',icon('back')+label,'chReturn')
 function entryBody(d){
  const g=boxState(),f=g.form
  const match=f.match!=null?itemRow(d,f.match):null
  const fields='<label>Название товара<input name="model" maxlength="100" value="'+esc(f.name||'')+'" placeholder="Например, рубашка свободного кроя"></label><label>Бренд<input name="maker" maxlength="60" value="'+esc(f.brand||'')+'" placeholder="Название бренда"></label><label>Цвет или вариант · по желанию<input name="variant" maxlength="64" value="'+esc(f.variant||'')+'"></label>'
  return glBack(f.edit?'К товару':'К товарам')+'<h2>Добавить по ссылке</h2><form id="glForm" novalidate>'+
   '<label>Ссылка на товар<input name="url" type="url" inputmode="url" autocomplete="off" autocapitalize="none" maxlength="1800" placeholder="https://…" value="'+esc(f.url)+'"></label>'+
   (!f.checked?'<p>Скопируйте ссылку на конкретную вещь из LORECO, магазина или маркетплейса.</p>'+dual('glExample','Выбрать товар LORECO','glTextAction').replace('<button','<button type="button"'):'')+
   (match?'<h3>Проверьте модель и цвет</h3><div class="glPreview">'+product(match.i)+'</div><p>'+esc(spec[match.i][0])+' · '+esc(spec[match.i][1])+' · LR-'+(match.i+1)+'</p>':
   f.checked?'<p>Точного совпадения по ссылке нет. Укажите название и бренд, чтобы проверить каталог.</p>'+fields:'')+
   '<p class="glError" role="alert"></p><button class="cta" type="submit">'+(match?'В мои товары':f.checked?'Проверить и сохранить':'Проверить ссылку')+'</button>'+
   '<p class="glNote">'+(match?'Товар останется в личном списке. Вы сами решаете, когда его рекомендовать.':'Ссылки и данные сохраняются в вашем профиле. Команда LORECO и бренд не получат заявку.')+'</p></form>'
 }
 // Demo attribution by post and SKU. Each transition belongs to exactly one product.
 // Keep this independent of the current tags, including edits after the sale.
 function itemMetrics(report,i){
  const lines=report.lines.filter(l=>l.i===i)
  const clicks=report.rows.reduce((total,row)=>{
   const allocation=({0:{0:row.clicks},2:{8:row.clicks},5:{0:320,1:188},7:{0:row.clicks},9:{0:row.clicks}})[row.id]
   return total+(allocation?.[i]||0)
  },0)
  return {...sums(lines),clicks,review:lines.reduce((n,l)=>n+l.review,0),returns:lines.reduce((n,l)=>n+l.back,0),lines}
 }
 function productHead(i,title){
  return glBack(boxState().homeY!=null?'На главную':'К товару')+'<h2>'+title+'</h2><div class="rsProduct">'+reportPhoto(i)+'<span><small>'+esc(brands[goods[i][0]])+'</small><b>'+esc(goods[i][1])+'</b></span></div>'
 }
 function performanceBody(i){
  const report=reportData(),a=report&&itemMetrics(report,i)
  const head=productHead(i,'Результат товара')+
   '<div class="crSeg rsPeriod">'+section('glDays:7','7 дней',days===7)+section('glDays:30','30 дней',days===30)+'</div>'+offlineText()
  if(!report)return head
  const metric=(key,label,money=false)=>'<div class="rsMetric" data-value="'+key+'"><span>'+label+'</span><strong>'+ (money?rub(a[key]):countText(a[key]))+'</strong></div>'
  const posts=[...new Set(a.lines.map(l=>l.id))].map(id=>{
   const subset=a.lines.filter(l=>l.id===id)
   return '<div class="rsMetric"><span>'+esc(titleOf(id))+'</span><strong>'+rub(sums(subset).earned)+'</strong></div>'
  }).join('')
  return head+'<p class="rsHint">'+dateLabel(days)+' — '+dateLabel(1)+' · Полные дни</p>'+
   '<section class="rsTotal"><span>Ваш доход</span><b data-value="earned">'+rub(a.earned)+'</b>'+metric('waiting','На проверке',true)+'</section>'+
   '<div class="rsValues">'+metric('clicks','Переходы')+metric('qty','Заказано, шт.')+metric('sold','Выкуплено, шт.')+metric('returns','Возвраты, шт.')+metric('review','На проверке, шт.')+'</div>'+
   (posts?'<h3>Доход по публикациям</h3>'+posts:'<p class="rsHint">'+(a.clicks?'Переходы есть, заказов пока нет.':'За этот период нет переходов и заказов.')+'</p>')+
   '<p class="rsHint">Доход указан за вычетом возвратов. При замене товара его история сохраняется.</p>'
 }
 function collectionRows(i){
  return shelves().map(([title,list],index)=>({title,list,index})).filter(c=>c.list.includes(i))
 }
 function placementCount(r){return r.uses.length+Number(r.shown)+collectionRows(r.i).length}
 function resultLinks(r){
  const report=reportData(),totals=report&&itemMetrics(report,r.i)
  const row=(cmd,title,note)=>dual(cmd,'<span><b>'+title+'</b><small>'+note+'</small></span>'+icon('forward'),'rsNav')
  const count=placementCount(r),labels=[r.uses.length?publicationCount(r.uses.length):'',r.shown?'На витрине':'',collectionRows(r.i).length?collectionRows(r.i).length+' '+plural(collectionRows(r.i).length,'подборка','подборки','подборок'):''].filter(Boolean)
  return '<div class="rsNavList">'+row('glPlaces','Где используется',count?labels.join(' · '):'Пока нет размещений')+
   row('glResult','Результат товара',totals?rub(totals.earned)+' за '+days+' дней':'Сводка недоступна')+'</div>'
 }
 function stockAction(d,i){
  const watching=!!boxOf(d).watch?.[i]
  if(!watching&&problem(i)!=='Нет в наличии')return ''
  return '<div class="rsWatch"><p>'+(watching?(problem(i)?'Ждём поступления. Статус обновится на главной.':'Товар снова доступен.'):'Ссылки останутся на месте. Сообщим на главной, когда товар появится.')+'</p>'+
   dual('glWatch',watching?problem(i)?'Перестать ждать':'Понятно':'Ждать поступления','trSoft')+'</div>'
 }
 function changesFor(d,i){
  const events=(boxOf(d).changes||[]).filter(e=>e.from===i||e.to===i)
  if(!events.length)return ''
  return '<h3>История ссылок</h3>'+events.slice().reverse().map(e=>'<div class="rsEvent"><b>'+esc(titleOf(e.id))+'</b><span>'+esc(goods[e.from][1])+(e.to==null?' · Ссылка убрана':' → Аналог · '+esc(goods[e.to][1]))+'</span><small>'+new Date(e.at).toLocaleDateString('ru')+'</small></div>').join('')
 }
 function placementBody(d,i){
  const r=itemRow(d,i),groups=collectionRows(i),g=boxState()
  const link=(cmd,label,sub)=>dual(cmd,'<span><b>'+esc(label)+'</b><small>'+sub+'</small></span>'+icon('forward'),'rsNav')
  const rows=r.uses.map(id=>{
   const analog=isAnalog(id,i)
   const controls=!r.issue?'':!connected()?'<p class="rsHint">Для изменения ссылки нужна сеть.</p>':
    g.removeId===id?'<div class="rsConfirm"><b>Убрать ссылку из этой публикации?</b><p>Сама публикация и её статистика сохранятся.</p>'+dual('glDropNow:'+id,'Убрать ссылку','trDanger')+dual('glDropCancel:'+id,'Отмена','trSoft')+'</div>':
    view.swap?.id===id?pickerBody(d,id,i):'<div class="rsButtons">'+(alternatives(d,id,i).length?dual('swap:'+id,'Выбрать аналог','trSoft'):'')+dual('glDrop:'+id,'Убрать ссылку','trDanger')+'</div>'
   return '<div class="rsUsage">'+dual('view:'+id,'<span class="chThumb">'+reportCover(id)+'</span><span><small>'+(isClip(id)?'Видео':'Пост')+(analog?' · Аналог':'')+'</small><b>'+esc(titleOf(id))+'</b></span>'+icon('forward'),'paPost')+controls+'</div>'
  }).join('')
  return productHead(i,'Где используется')+(r.issue?'<p class="rsHint">'+esc(r.issue)+'</p>':'')+stockAction(d,i)+
   (rows?'<h3>Публикации</h3>'+rows:'<p class="rsHint">В действующих публикациях ссылок нет.</p>')+
   (r.shown||groups.length?'<h3>В профиле</h3>':'')+(r.shown?link('glShow','Витрина','Открыть товар на витрине'):'')+
   groups.map(c=>link('glSet:'+c.index,c.title,'Подборка · '+quantity(c.list.length))).join('')+changesFor(d,i)
 }
 function jumpToPlacement(i,cmd,v){
  if(cmd==='glSet'&&!collectionRows(i).some(c=>c.index===+v))return
  const target=cmd==='glShow'?'author:0:shop':'set:author:0:'+v
  go(target)
  requestAnimationFrame(()=>{
   if(route!==target)return
   const tile=main.querySelector('.profileGrid [data-a="item:'+i+'"]')
   if(tile){tile.focus({preventScroll:true});tile.scrollIntoView({block:'center'});tile.classList.add('rsTarget')}
  })
 }
 function storeChange(d,id,from,to){
  const before=liveItems(d,id),show=to!=null&&onStore(d,to),shown=onStore(d,from)
  const items=to==null?before.filter(i=>i!==from):before.map(i=>i===from?to:i)
  if(id<base)(d.edits[id]??={}).items=items
  else d.logs[id-base].items=items
  const box=boxOf(d)
  box.changes??=[]
  if(shown)box.visibility[from]=true
  box.changes.push({id,from,to,at:Date.now()})
  if(to!=null&&box.visibility[to]==null&&!show)box.visibility[to]=false
  return save(d)
 }
 let tagHistory=[]
 function isAnalog(id,i){
  return tagHistory.findLast(e=>e.id===id&&(e.from===i||e.to===i))?.to===i
 }
 function placementAction(cmd,v,d,g,i,y){
  if(cmd==='glResult'||cmd==='glPlaces'){
   g.cardY=y;g.child=cmd;g.page=cmd==='glPlaces'?'places':'result'
   g.removeId=null;view.swap=null;view.issue=null
   return glRefresh('glBack',0,1)
  }
  if(cmd==='glDays'){
   days=+v===30?30:7;return glRefresh('glDays:'+days,y)
  }
  if(cmd==='glShow'||cmd==='glSet')return jumpToPlacement(i,cmd,v)
  if(cmd==='glDropCancel'){g.removeId=null;return glRefresh('glDrop:'+v,y)}
  if(!recheckCatalog()){
   g.removeId=null;message='Данные товара изменились. Проверьте цену и наличие.'
   return glRefresh()
  }
  if(cmd==='glWatch'){
   const watch=boxOf(d).watch??={}
   if(watch[i])delete watch[i]
   else if(problem(i)==='Нет в наличии')watch[i]=true
   if(!save(d))message='Не удалось сохранить'
   return glRefresh('glWatch',y)
  }
  const id=+v
  if(!connected()||!shortages(d).get(i)?.includes(id)){message='Проверьте наличие и подключение к сети.';g.removeId=null;return glRefresh()}
  if(cmd==='glDrop'){view.swap=null;g.removeId=id;return glRefresh('glDropCancel:'+v,y)}
  if(cmd==='glDropNow'&&g.removeId===id){
   g.removeId=null
   if(!storeChange(d,id,i,null)){message='Не удалось убрать ссылку';return glRefresh()}
   load();message='Ссылка убрана из публикации «'+titleOf(id).slice(0,55)+'»'
   return glRefresh('glBack')
  }
 }
 function detailBody(d){
  const g=boxState(),r=findRow(d,g.id),back=glBack('К товарам')
  if(!r)return back+'<p>Товар удалён из списка.</p>'
  const i=r.i,b=boxOf(d),external=i==null,saved=external||inMy(d,i)
  const remove=g.confirm?'<div class="glConfirm"><p>Убрать из личного списка? Публикации, витрина и заявки сохранятся.</p>'+dual('glRemove','Убрать из моих','trSoft')+dual('glCancel','Отмена','trSoft')+'</div>':dual('glAsk','Убрать из моих','glTextAction')
  const title='<div class="glLead">'+(external?'<span class="glBlank">'+icon('bag')+'</span>':pic(i))+'<div><small>'+esc(r.brand)+'</small><h2>'+esc(r.name)+'</h2>'+(external?'':'<strong>'+price(goods[i][2])+'</strong>')+'</div></div>'
  if(external){
   const demo='<details class="glDemo"><summary>Статусы запроса'+icon('down')+'</summary><p>Выбор меняет статус только в этом профиле.</p>'+['find','ask','clarify','no','local'].map(k=>section('glStatus:'+k,phaseNames[k],r.state===k)).join('')+'</details>'
   const sent=d.flowLinks?.find(l=>l.linkId===g.id&&l.url===r.url)
   const request=clean(r.brand)==='muse'?(sent?'<p>'+esc(sent.result||'Передано MUSE')+'</p>'+ (Number.isInteger(sent.target)?dual('glCard:'+sent.target,'Открыть найденный товар'):''):dual('glToBrand','Передать ссылку MUSE в этом браузере')):r.state==='find'?'<p>Ожидает подключения бренда в LORECO</p>':dual('glHold','Оставить запрос в LORECO','trSoft')
   return back+title+request+'<h3>'+esc(r.status)+'</h3><p>'+esc(r.variant||'')+'</p><p class="glUrl">'+esc(r.url)+'</p><p>'+(sent?'Ссылка доступна в этом браузере.':r.state==='local'?'Ссылка сохранена только в вашем профиле. Запрос бренду не отправлялся.':''+esc(r.note||''))+'</p>'+dual('glEdit',r.state==='clarify'?'Уточнить данные':'Изменить данные','trSoft')+demo+remove
  }
  const sizes=skuSizes(i).filter(s=>stock(i,s)>0),sample=liveSample(d,i)
  const canSample=availableSample(d,i)
  const terms=exampleSales.find(line=>line[2]===i)
  const estimate=terms&&terms[7]!=null&&terms[8]!=null?saleSplit(goods[i][2],1,terms[7],terms[8]):null
  const math=estimate?'<b>≈ '+rub(Math.round(estimate.reward*100))+'</b><small>Ваша доля — '+terms[8]+'% от комиссии LORECO</small>':'<p>Сумма появится, когда будут известны ставка и ваша доля.</p>'
  const badge=r.known?'Карточка готова':r.wait?'Ждём карточку':r.issue?'Не подключена':r.status
  const add=dual('glKeep','В мои товары','cta')
  const compose=g.compose?'<div class="glKinds">'+['photo','video'].map(k=>dual('glCompose:'+k,(d.drafts[k]?'В черновик · ':'Создать · ')+(k==='video'?'Видео':'Пост'),'trSoft')).join('')+'</div>':dual('glStart','Создать публикацию','cta')
  const action=!saved?add:r.ready?compose:r.wait?dual('glWithdraw','Отозвать запрос','trSoft'):!r.known&&isMuse(i)&&!r.issue?dual('glRequest','Запросить карточку','cta'):''
  const placement=saved&&(r.ready||r.shown)?dual('glStore',r.shown?'Убрать с витрины':'Добавить на витрину','trSoft'):''

  const linkedRequest=exchange.matches(i)
  const testAction=linkedRequest?exchange.action('card:'+i,exchange.pending(i)?'Открыть заявку':'Запросить на тест','cta'):
   sample||canSample?dual('sample:'+i+':order',sample?'К заявке на образец':'Запросить на тест','cta'):
   !isMuse(i)&&!r.issue?!exchange.live()?exchange.action('connect:'+goods[i][0],'Связать кабинет · '+esc(brands[goods[i][0]])):'<p>Сейчас подключён другой бренд.</p>':''
  return back+title+testAction+
   '<div class="glFacts">'+pair('Карточка',badge==='Карточка готова'?'Готова':esc(badge))+pair('Для покупателей',esc(r.issue||'В наличии'))+
   pair('Вариант',esc(spec[i][0]))+(edition[i]?skuSizes(i).map(z=>pair(z||'Цена',price(itemRate(i,z)))).join(''):'')+(purchase.sizeOf(i)&&sizes.length?pair('Размеры',esc(sizes.join(' · '))):'')+
   pair('Образец',exchange.pending(i)?'Заявка №'+exchange.pending(i).id:sample?esc(sampleStatus(sample)):canSample?'По запросу':isMuse(i)||linkedRequest?sampleReason(d,i):!isMuse(i)&&!exchange.live()&&!r.issue?'После подключения':'Недоступен')+'</div>'+
   (purchase.sizeOf(i)&&!r.issue&&sizes.length<skuSizes(i).length?'<p class="rsSizes">Нет размеров '+esc(skuSizes(i).filter(s=>!sizes.includes(s)).join(', '))+'. В наличии '+esc(sizes.join(', '))+'.</p>':'')+
   resultLinks(r)+
   '<details class="glMoney"><summary><span>Доход за выкуп'+math+'</span>'+icon('down')+'</summary>'+
   (estimate?pair('Комиссия LORECO · '+terms[7]+'%',rub(Math.round(estimate.commission*100)))+pair('Ваша доля · '+terms[8]+'%',rub(Math.round(estimate.reward*100))):'')+
   '<p>Блогеру полагается 50–70% комиссии LORECO. В первые три месяца после запуска у участников пилота доля 70%. Итог зависит от цены после скидок, подтверждения покупки и возвратов.</p></details>'+
   '<div class="glActions">'+action+(g.mode==='my'?placement:'')+'</div>'+
   (r.shown?btn('author:0:shop','Посмотреть витрину'+icon('forward'),'glNavigate'):'')+

   (!r.known&&isMuse(i)?'<p>Запрос виден только в кабинете MUSE.</p>':'')+
   (saved?remove:'')
 }
 function catalog(d){
  const g=boxState()
  return '<div class="gl gl-'+g.page+'">'+(g.page==='places'?placementBody(d,+g.id):g.page==='result'?performanceBody(+g.id):g.page==='card'?detailBody(d):g.page==='entry'?entryBody(d):listBody(d))+'</div>'
 }
 function glRefresh(key='',y=0,dir=0){
  redraw(y,dir)
  requestAnimationFrame(()=>{
   if(tab!=='items')return
   const focused=key&&main.querySelector('[data-a="make:'+CSS.escape(key)+'"]')
   if(focused)focused.focus({preventScroll:true})
   if(key.startsWith('glBrand:'))focused?.scrollIntoView({block:'nearest',inline:'nearest'})
   const selected=main.querySelector('.glFilters [aria-pressed=true]')
   if(selected)selected.parentNode.scrollLeft=Math.max(0,selected.offsetLeft-28)
  })
 }
 function glReturn(){
  const g=boxState()
  message='';g.confirm=g.compose=false
  if(['places','result'].includes(g.page)){
   if(view.swap){view.swap=null;glRefresh('',main.scrollTop);return true}
   if(g.removeId!=null){g.removeId=null;glRefresh('',main.scrollTop);return true}
   if(g.homeY!=null){
    const y=g.homeY;view.issue=+g.id;delete view.box;tab='home';redraw(y,-1);return true
   }
   g.page='card';view.issue=null;glRefresh(g.child,g.cardY||0,-1);return true
  }
  if(g.page==='entry'&&g.form?.edit){g.page='card';delete g.form;glRefresh('glEdit');return true}
  if(g.page!=='list'){g.page='list';delete g.form;glRefresh(g.caller||'glLink',g.y||0,-1);return true}
  if(g.pick){view.box=g.previous;tab='create';redraw(g.editorY||0,-1);return true}
  if(g.fromProfile){delete view.box;change('mine');return true}
  return false
 }
 function openCard(id,note=''){
  const g=boxState()
  if(g.page==='list'){g.caller='glCard:'+id;g.y=main.scrollTop}
  g.id=String(id);g.page='card';g.confirm=g.compose=false;delete g.form
  message=note;glRefresh('glBack',0,1)
 }
 function entrySubmit(form){
  const g=boxState(),f=g.form,d=data(),b=boxOf(d),url=normalLink(form.elements.url.value)
  const fail=(label,field='url')=>{form.querySelector('.glError').textContent=label;form.elements[field].focus()}
  if(!url)return fail('Нужна полная ссылка на товар, начиная с https://')
  const dup=b.links.find(l=>l.url===url.url&&l.id!==f.edit)
  if(dup)return openCard(dup.id,'Вещь уже в вашем списке')
  const existing=url.i??b.aliases?.[url.url]
  if(existing!=null&&inMy(d,existing))return openCard(existing,'Вещь уже в вашем списке')
  if(!f.checked||f.url!==url.url){
   Object.assign(f,{url:url.url,checked:true,match:existing??null})
   glRefresh();return
  }
  if(f.match==null){
   const name=form.elements.model.value.trim(),brand=form.elements.maker.value.trim(),variant=form.elements.variant.value.trim()
   if(!name)return fail('Укажите название товара','model')
   if(!brand)return fail('Укажите бренд','maker')
   Object.assign(f,{name,brand,variant})
   const exact=ids.filter(i=>clean(goods[i][1])===clean(name)&&clean(brands[goods[i][0]])===clean(brand)&&(!variant||clean(spec[i][0])===clean(variant)))
   if(exact.length===1){f.match=exact[0];glRefresh();return}
   const id=f.edit||'x'+b.seq++
   b.links=[{id,url:url.url,name,brand,variant,state:'local'},...b.links.filter(l=>l.id!==id)]
   if(!save(d))return fail('Не удалось сохранить. Проверьте память браузера.')
   return openCard(id,'Товар сохранён. Управление в профиле → «Моя витрина»')
  }
  const i=f.match
  if(!goods[i])return fail('Проверьте ссылку ещё раз')
  keepItem(d,i)
  if(url.i==null)(b.aliases??={})[url.url]=i
  if(f.edit)b.links=b.links.filter(l=>l.id!==f.edit)
  if(!save(d))return fail('Не удалось сохранить. Проверьте память браузера.')
  openCard(i,'Товар сохранён. Управление в профиле → «Моя витрина»')
 }
 function bindGoods(){
  const g=boxState(),input=main.querySelector('#glQuery'),form=main.querySelector('#glForm')
  bindCatalog(g)
  if(input)input.oninput=()=>{
   g.query=input.value;main.querySelector('.glList').innerHTML=listRows(data());rememberShoppingPage()
  }
  if(form){
   form.onsubmit=e=>{e.preventDefault();entrySubmit(form)}
   form.elements.url.oninput=()=>{
    if(g.form.checked){
     g.form.checked=false;g.form.match=null;form.querySelector('button[type=submit]').textContent='Проверить ссылку'
     for(const n of form.querySelectorAll('.glPreview,h3,label:not(:first-child),p:not(.glError):not(.glNote)'))n.hidden=true
    }
   }
  }
  const active=main.querySelector('.glFilters [aria-pressed=true]')
  if(active)active.parentNode.scrollLeft=Math.max(0,active.offsetLeft-28)
 }
 function goodsAction(cmd,v,d){
  const g=boxState(),b=boxOf(d),i=+g.id,y=main.scrollTop
  message=''
  const commit=(note,key='',pos=0)=>{
   if(!save(d)){message='Не удалось сохранить изменения';return glRefresh()}
   message=note;glRefresh(key,pos)
  }
  if(cmd==='glBack')return glReturn()
  if(['glPlaces','glResult','glDays','glSet','glShow','glWatch','glDrop','glDropCancel','glDropNow'].includes(cmd)&&goods[i])return placementAction(cmd,v,d,g,i,y)
  if(cmd==='glHistory'){g.history=v==='yes';return glRefresh('glHistory:'+v)}
  if(cmd==='glFindSamples'){Object.assign(g,{mode:'catalog',filter:'all',options:{sample:'on'},query:'',expanded:false});return glRefresh('glMode:catalog')}
  if(cmd==='glBrand'){
   const f=g.options??={},l=f.picks||[]
   f.picks=l.includes(+v)?l.filter(i=>i!==+v):[...l,+v];f.brand=''
   return glRefresh('glBrand:'+v)
  }
  if(cmd==='glMode'||cmd==='glReset'){
   if(cmd==='glReset'){g.options={};g.expanded=false}
   if(cmd==='glMode'){g.mode=v;g.expanded=false}
   g.query='';g.filter='all';return glRefresh('glMode:'+g.mode)
  }
  if(cmd==='glFilter'){g.filter=v;return glRefresh('glFilter:'+v)}
  if(cmd==='glOffers'){
   Object.assign(queueState('author'),{fromGoods:true,editRules:false,concealed:false,group:'offer',unread:false,query:'',index:0,order:'priority',scroll:0,focus:'',homeY:y})
   view.author='';return change('tasks')
  }
  if(cmd==='glCard')return openCard(v)
  if(cmd==='glLink'||cmd==='glEdit'){
   if(cmd==='glLink'){g.y=y;g.caller='glLink';g.form={url:normalLink(g.query)?.url||''}}
   else {const l=b.links.find(l=>l.id===g.id);if(!l)return;g.form={...l,edit:l.id,checked:true}}
   g.page='entry';return glRefresh('glBack',0,1)
  }
  if(cmd==='glExample'){
   const free=ids.find(n=>!inMy(d,n)&&approved(d,n)&&!problem(n))??ids.find(n=>isMuse(n)&&!inMy(d,n)&&!problem(n))??0
   const el=main.querySelector('#glForm input')
   el.value=productURL(free);el.focus();return
  }
  if(cmd==='glCheck'&&g.pick){
   const n=+v
   if(!goods[n]||!approved(d,n)||problem(n)||draft(d).items.includes(n))return
   g.pick=g.pick.includes(n)?g.pick.filter(k=>k!==n):[...g.pick,n]
   return glRefresh('glCheck:'+v,y)
  }
  if(cmd==='glAttach'&&g.pick||cmd==='glCompose'&&goods[i]){
   if(!recheckCatalog()){message='Остатки изменились. Проверьте товары ещё раз.';g.pick=g.pick?.filter(n=>!problem(n))||null;return glRefresh()}
   const selected=cmd==='glAttach'?g.pick:[i]
   if(!selected.length||selected.some(n=>!approved(d,n)||problem(n))){message='Проверьте доступность товара';return glRefresh()}
   const k=cmd==='glAttach'?kind:v
   if(!['photo','video'].includes(k))return
   const t=d.drafts[k]||{sample:samples[k][0],items:[],caption:''}
   t.items=[...new Set([...t.items,...selected])]
   d.drafts[k]=t
   if(!save(d)){message='Не удалось обновить черновик';return glRefresh()}
   kind=k;g.compose=false
   if(g.pick)return glReturn()
   return change('create')
  }
  if(g.page!=='card')return
  if(cmd==='glHold'){
   const l=b.links.find(l=>l.id===g.id)
   if(!l||l.state==='find')return
   l.state='find';l.note='Запрос сохранён в профиле. Передачи бренду пока нет.'
   return commit(l.note)
  }
  if(cmd==='glToBrand'){
   const l=b.links.find(l=>l.id===g.id)
   if(!l||clean(l.brand)!=='muse'||d.flowLinks?.some(x=>x.linkId===l.id&&x.url===l.url))return
   d.flowLinks??=[];d.flowLinks.push({url:l.url,name:l.name,by:authors[0],linkId:l.id})
   return commit('Ссылка передана')
  }
  if(cmd==='glStatus'){
   const link=b.links.find(l=>l.id===g.id)
   const notes={local:'',find:'Уточняем, кто выпускает вещь.',ask:'Бренду предложено оформить карточку.',clarify:'Уточните цвет или вариант модели.',no:'Вещь останется в вашем списке. Можно выбрать другую.'}
   if(!link||!Object.hasOwn(notes,v))return
   link.state=v;link.note=notes[v]
   return commit('')
  }
  if(cmd==='glAsk'||cmd==='glCancel'){g.confirm=cmd==='glAsk';return glRefresh(g.confirm?'glCancel':'glAsk',y)}
  if(cmd==='glRemove'&&g.confirm){
   if(goods[i]){b.saved=b.saved.filter(n=>n!==i);if(!b.removed.includes(i))b.removed.push(i)}
   else b.links=b.links.filter(l=>l.id!==g.id)
   if(!save(d)){message='Не удалось убрать товар';return glRefresh()}
   return glReturn()
  }
  if(!goods[i])return
  if(cmd==='glKeep'){
   keepItem(d,i)
   return commit('Товар сохранён. Управление в профиле → «Моя витрина»')
  }
  if(['glStart','glCompose','glRequest'].includes(cmd)&&!recheckCatalog()){message='Цена или наличие изменились. Проверьте товар ещё раз.';return glRefresh()}
  if(cmd==='glStart'){if(problem(i))return glRefresh();g.compose=true;return glRefresh('glCompose:photo',y)}
  if(cmd==='glStore'){
   if(!recheckCatalog()){message='Данные товара изменились';return glRefresh()}
   const show=!onStore(d,i)
   if(show&&(!approved(d,i)||problem(i)))return glRefresh()
   b.visibility[i]=show
   return commit(show?'Добавлено на витрину':'Убрано с витрины','glStore')
  }
  if(['glRequest','glWithdraw'].includes(cmd)&&isMuse(i)&&!approved(d,i)){
   if(cmd==='glRequest'){
    if(d.requests[i]==='pending'||problem(i))return
    keepItem(d,i);d.requests[i]='pending';cardEvent(d,i,'pending')
   }else{delete d.requests[i];cardEvent(d,i,'cancelled')}
   return commit(cmd==='glRequest'?'Запрос сохранён':'Запрос отозван')
  }
 }
 // All public changes and their conversation are committed in one local snapshot.
 const catalogIds=()=>goods.map((_,i)=>i).filter(i=>goods[i][0]===0)
 const fields=['Стиль','Книги','Красота','Дом']
 // Only explicit color families in the preview catalog. The item id is never inferred from a name.
 const mcState=()=>view.merch??={q:'',tab:'all',f:{},i:null}
 const mcButton=(key,html,cls='',label='')=>btn('make:mc:'+key,html,cls,label)
 const mcCode=(i,z)=>edition[i]?.options[z]?.code||article(i)+(z?'-'+z:'')
 const mcKey=v=>clean(String(v)).replace(/[\s–—-]/g,'')
 const mcCategory=i=>({0:'Рубашки',4:'Рубашки',5:'Рубашки',24:'Рубашки',2:'Юбки',8:'Футболки'})[i]||categoryName(i)
 const mcFamily=i=>edition[i]?.family??seedFamily(i)
 const seedFamily=i=>['flow','scale'].includes(preview)&&!exchange.live()&&[4,24].includes(i)?4:i
 const mcItems=()=>firstBrand()?catalogIds().filter(i=>i>=baseCount||debut().published&&i===debut().i):exchange.live()?goods.map((_,i)=>i).filter(i=>exchange.matches(i)):catalogIds()
 const mcTotal=(rows,key)=>rows.reduce((n,r)=>n+r[key],0)
 const mcFilters=f=>Object.values(f).flat().filter(Boolean).length
 function mcData(d){
  const items=mcItems(),room=exchange.live(),records=room?room.tickets:Object.values(d.threads).filter(t=>t.type==='sample')
  const sales=room?linkedLines():firstBrand()?profileLines().filter(r=>r.created>=debut().published):mxReport(true).s.items.filter(l=>l.orders)
  const requests=new Map(),waiting=new Set(),used=new Map()
  for(const t of records){
   if(t.phase==='pending'){requests.set(t.i,(requests.get(t.i)||0)+1);waiting.add(mcCode(t.i,t.fit??t.size??''))}
   if(['approved','ready','sent','delivered','received'].includes(t.phase)){
    const code=mcCode(t.i,t.fit??t.size??'')
    used.set(code,(used.get(code)||0)+1)
   }
  }
  const families=new Map()
  for(const i of items){
   const id=mcFamily(i)
   if(!families.has(id))families.set(id,[])
   const variants=skuSizes(i).map((z,n)=>{
    const code=mcCode(i,z),c=capacity(d,i,z,used.get(code)||0)
    return {...c,code,z,n,i}
   })
   const pending=requests.get(i)||0,archived=!!skus[i]?.removed
   const low=variants.find(v=>!v.free&&waiting.has(v.code)&&v.physical>0)||variants.find(v=>v.free===1)||variants.find(v=>!v.free&&v.physical>0)||variants.find(v=>!v.free&&waiting.has(v.code))
   const free=mcTotal(variants,'free'),test=mcTotal(variants,'available')
   const amount=mcTotal(sales.filter(l=>l.i===i),'amount')
   const priority=!free?4:low?3:pending?2:0
   families.get(id).push({id,i,name:goods[i][1],color:color(i),cost:goods[i][2],category:mcCategory(i),variants,pending,free,test,amount,archived,low,priority})
  }
  return [...families.values()]
 }
 function mcMatches(group,state){
  const {q,tab,f}=state,needle=mcKey(q)
  const has=(key,value)=>!f[key]?.length||f[key].includes(value)
  return group.flatMap(r=>{
   if(r.archived!==(tab==='archive')||!has('category',r.category)||!has('color',r.color))return []
   if(tab==='attention'&&!r.priority||f.requests&&!r.pending)return []
   const name=mcKey(r.name+' '+r.color+' '+article(r.i))
   const found=r.variants.filter(v=>(name.includes(needle)||mcKey(v.code).includes(needle))&&has('size',v.z)
    &&(!f.sale||(f.sale==='yes')===(v.free>0&&!saleStatus(r.i)))&&(!f.test||(f.test==='yes')===(v.available>0)))
   return found.length?[{...r,found}]:[]
  })
 }
 function mcRows(d,groups,state){
  const models=groups.map(g=>mcMatches(g,state)).filter(g=>g.length).map(g=>{
   const head=g.reduce((a,r)=>r.priority>a.priority?r:a),costs=g.flatMap(r=>r.found.map(v=>itemRate(r.i,v.z))),pending=mcTotal(g,'pending')
   const free=mcTotal(g,'free'),test=mcTotal(g,'test'),amount=mcTotal(g,'amount')
   const prices=price(Math.min(...costs))+(Math.max(...costs)>Math.min(...costs)?' – '+price(Math.max(...costs)):'')
   return {g,head,prices,pending,free,amount,test}
  })
  const sort=state.f.sort
  models.sort((a,b)=>(sort==='free'?a.free-b.free:sort==='amount'?b.amount-a.amount:sort==='requests'?b.pending-a.pending:
   b.head.priority-a.head.priority||b.pending-a.pending)||a.head.id-b.head.id)
  return models
 }
 function mcList(d){
  const state=mcState(),{q,f,tab}=state
  const groups=mcData(d),models=mcRows(d,groups,state),links=d.flowLinks?.filter(r=>!r.result).length||0
  const drafts=(d.cardDrafts||[]).map((l,n)=>({...l,n}))
  if(firstBrand()&&debut().draft)drafts.unshift({n:-1,name:debut().title||'Первая карточка'})
  const tabs=[['all','Все'],['attention','Нужны действия'],['draft','Черновики']]
  const empty=()=>'<div class="mcEmpty"><h3>Ничего не найдено</h3>'+mcButton('reset','Сбросить фильтры','soft')+'</div>'
  const bar='<div class="mcTabs" role="group" aria-label="Показать товары">'+tabs.map(([k,label])=>'<button data-a="make:mc:tab:'+k+'" aria-pressed="'+(tab===k)+'">'+label+'</button>').join('')+'</div>'
  const clear=mcFilters(f)||tab==='archive'?mcButton('reset',(tab==='archive'?'Архив · ':'')+'Сбросить фильтры ×','mcClear'):''
  if(tab==='draft'){
   const visible=drafts.filter(l=>mcKey(l.name).includes(mcKey(q)))
   return bar+(visible.map(l=>mcButton('draft:'+l.n,'<span>'+esc(l.name||'Без названия')+'<small>Продолжить оформление</small></span>'+icon('forward'),'mcLine')).join('')||(q?empty():'<div class="mcEmpty">Черновиков пока нет</div>'))
  }
  const incoming=links&&!q&&tab!=='archive'&&!mcFilters(f)?fl('open:links','<span>Заявки по ссылкам</span><b>'+links+'</b>'+icon('forward'),'mcLine'):''
  const cards=models.map(({g,head:r,prices,pending,free,amount,test})=>{
   const low=r.low,exact=r.found.find(v=>v.z&&mcKey(v.code)===mcKey(q))
   const note=saleStatus(r.i)|| (exact?exact.z+' · Свободно '+exact.free+' · На тест '+exact.available:!r.free?'Нет свободных единиц':low?(low.z?'Размер '+low.z+' · ':'')+(low.free?'последняя штука':low.physical?'в резерве':'нет в наличии'):pending?'Заявки на тест · '+pending:!test?'Тест недоступен':'')
   const caption=g.length>1&&!edition[r.i]?'Рубашка из хлопка':r.name
   const tag=f.sort==='amount'?'Оборот · '+rub(amount):f.sort==='requests'?'Заявки · '+pending:note
   return mcButton('open:'+r.i,pic(r.i)+'<span><b>'+esc(caption)+'</b><small>'+article(r.i)+(g.length>1?' · '+g.length+' цвета':' · '+esc(r.color))+'</small><strong>'+prices+'</strong>'+
    (tag?'<small class="mcNote">'+esc(tag)+'</small>':'')+'</span><span class="mcQty">'+(r.archived?'':free+' шт.')+icon('forward')+'</span>','mcProduct')
  }).join('')
  return bar+clear+incoming+(cards||(!groups.length&&!q&&!clear?'<div class="mcEmpty"><h3>Добавьте первый товар</h3>'+mcButton('add','Добавить товар','cta')+'</div>':tab==='attention'&&!q&&!clear?'<div class="mcEmpty">Сейчас всё в порядке</div>':empty()))
 }
 function mcFilterPanel(d){
  const state=mcState(),f=state.f,groups=mcData(d),all=groups.flat()
  function chips(key,label,values){
   return values.length?'<fieldset><legend>'+label+'</legend>'+values.map(v=>'<label><input type="checkbox" name="'+key+'" value="'+esc(v)+'" '+(f[key]?.includes(v)?'checked':'')+'><span>'+esc(v)+'</span></label>').join('')+'</fieldset>':''
  }
  const values=key=>[...new Set(all.map(r=>r[key]))]
  const select=(key,label,opts)=>'<label>'+label+'<select name="'+key+'">'+Object.entries(opts).map(([k,v])=>'<option value="'+k+'" '+(f[key]===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'
  const check=(name,title,on)=>'<label class="mcCheck"><input type="checkbox" name="'+name+'" '+(on?'checked':'')+'>'+title+'</label>'
  panel('Фильтры и сортировка','<form id="mcFilters" class="mcForm">'+select('sort','Сначала',{'':'Срочные',requests:'Больше новых заявок',free:'Меньше свободных единиц',amount:'Выше оборот'})+
   chips('category','Категория',values('category'))+chips('color','Цвет',values('color'))+chips('size','Размер',purchase.sizes.filter(z=>all.some(r=>r.variants.some(v=>v.z===z))))+
   select('sale','В продаже',{'':'Все',yes:'Есть в наличии',no:'Нет свободных единиц'})+select('test','На тест',{'':'Все',yes:'Можно запросить',no:'Недоступно'})+
   check('requests','С новыми заявками',f.requests)+check('archive','Только архив',state.tab==='archive')+
   '<div class="mcFoot"><button type="button" data-a="make:mc:reset" class="soft">Сбросить</button><button class="cta" type="submit"></button></div></form>')
  const form=dlg.querySelector('#mcFilters')
  function next(){
   const fd=new FormData(form),f={}
   for(const k of ['size','category','color'])f[k]=fd.getAll(k)
   for(const k of ['sort','sale','test','requests'])f[k]=fd.get(k)||''
   return {...state,f,tab:fd.has('archive')?'archive':state.tab==='attention'?'attention':'all'}
  }
  form.onchange=()=>{form.querySelector('.cta').textContent='Показать · '+mcRows(d,groups,next()).length}
  form.onchange()
  form.onsubmit=e=>{e.preventDefault();Object.assign(state,next());dismissPanel();repaint()}
 }
 function mcPage(d){
  const s=mcState(),i=s.i
  const head=(title,control='',back=false)=>'<div class="mcHead">'+(back?mcButton('back',icon('back'),'','Назад'):'')+'<h2>'+title+'</h2>'+control+'</div>'
  const wrap=html=>'<section class="mc">'+flowSync()+html+'</section>'
  const group=mcData(d).find(g=>g.some(r=>r.i===i))
  if(i==null||!group)return wrap(head('Товары',mcButton('add',icon('plus'),'','Добавить товар'))+
   '<div class="mcSearch"><label>'+icon('search')+'<input id="mcQ" type="search" maxlength="80" placeholder="Название или артикул" aria-label="Название или артикул" value="'+esc(s.q)+'"></label>'+
   mcButton('filters',icon('filter')+(mcFilters(s.f)?'<i></i>':''),'','Фильтры и сортировка')+'</div><div id="mcList">'+mcList(d)+'</div>')
  const r=group.find(v=>v.i===i),n=verifiedReviews(i).length
  const top=head(article(i),mcButton('menu','<span aria-hidden="true">•••</span>','','Действия с товаром'),true)
  const row=(op,name,hint)=>mcButton(op,'<span>'+name+'</span><small>'+hint+'</small>'+icon('forward'),'mcLine')
  const choices=group.length>1?'<div class="mcColors">'+group.map(a=>'<button data-a="make:mc:color:'+a.i+'" aria-pressed="'+(a.i===i)+'">'+pic(a.i)+esc(a.color)+'</button>').join('')+'</div>':''
  const info='<div class="mcHero">'+pic(i)+'<div><h3>'+esc(r.name)+'</h3><strong>'+price(r.cost)+'</strong><small>'+esc(r.color)+' · '+(saleStatus(i)||(r.free?'В продаже':'Нет в наличии'))+'</small></div></div>'+choices
  const primary=r.archived?mcButton('archive','Вернуть из архива','cta'):skus[i]?.hidden?mcButton('sale','Вернуть в продажу','cta'):!r.free?mcButton('sizes','Проверить остатки','cta'):r.low?mcButton('sizes:'+r.low.n,'Проверить '+(r.low.z?'размер '+r.low.z:'остаток'),'cta'):r.pending?mcButton('pending','Разобрать заявки','cta'):mcButton('offer','Предложить блогеру','cta')
  return wrap(top+info+primary+(!primary.includes('make:mc:offer')&&!r.archived?row('offer','Предложить блогеру',''):'')+row('sizes','Размеры и остатки',r.free+' шт.')+row('test','Тестирование',modelMode(d,i)==='invite'?'По приглашению':paused(d,i)?'Пауза':r.test+' шт.')+
   row('requests','Заявки',r.pending?'Новые · '+r.pending:'История')+row('sales','Публикации и продажи',rub(r.amount))+(n?row('reviews','Отзывы',n):''))
 }
 // Drafts belong to the signed-in workspace. Published colours keep their numeric ids.
 function mcDraft(d,n,copy,edit){
  if(exchange.live())return panel('Связанный каталог','<p>Новые карточки доступны в личном каталоге. Здесь можно менять остатки связанных товаров.</p>')
  if(!recheckCatalog())return socialNotice('Карточка изменилась. Откройте ещё раз.')
  if(n>=0&&d.cardDrafts?.[n]?.source!=null&&!d.cardDrafts[n].colors)copy=d.cardDrafts[n].source
  const source=edit??copy
  const family=source==null?[]:mcItems().filter(k=>mcFamily(k)===mcFamily(source))
  const list=d.cardDrafts||[]
  if(edit!=null)n=list.findIndex(a=>a.colors?.some(c=>c.id===edit))
  const old=list[n],key=old?.key||crypto.randomUUID(),uid=old?.uid||crypto.randomUUID()
  let revision=old?.revision,locked=false,working=false,form
  const blank=(z)=>({on:false,code:'A'+crypto.randomUUID().slice(0,8).toUpperCase()+(z?'-'+z:''),rate:'',qty:'0',fit:''})
  const sizes=cat=>cat==='clothes'?purchase.sizes:['']
  const signature=i=>JSON.stringify([skus[i]?.revision,skus[i]?.price,skus[i]?.stock,skus[i]?.hidden,skus[i]?.removed,skus[i]?.ended])
  const make=(i,category)=>{
   const c=edition[i],known=i!=null,keep=known&&edit!=null
   const options={}
   for(const z of sizes(category)){
    const row=blank(z)
    row.on=known?skuSizes(i).includes(z):!z||z==='M'
    if(known){
     row.rate=String(itemRate(i,z))
     row.fit=z?measure(i,z):''
     if(keep){
      row.code=mcCode(i,z)
      row.qty=String(skus[i]?.stock[z]??stock(i,z,true))
     }
    }
    options[z]=row
   }
   return {id:keep?i:null,stamp:keep?signature(i):'',shade:known?color(i):'',photos:known?[...(c?.photos||[skus[i]?.photo||i])]:[],options}
  }
  const category=categories.find(a=>a[3].includes(source))?.[0]||'clothes'
  const card=old?.colors?structuredClone(old):{...old,key,uid,name:old?.name??(source==null?'':goods[source][1]),category,
   description:source==null?'':spec[source][2],material:source==null?'':spec[source][1],care:source==null?'':spec[source][3],
   colors:family.length?family.map(i=>make(i,category)):[make(null,category)],step:0,index:Math.max(0,family.indexOf(source)),copy:copy!=null}
  if(old?.cost&&!old.colors)Object.values(card.colors[0].options).find(o=>o.on).rate=String(old.cost)
  let author=false
  const fail=t=>{if(form?.isConnected){const o=form.querySelector('output');o.textContent=t;o.scrollIntoView({block:'nearest'})}return false}
  function persist(){
   const fresh=data(),cards=fresh.cardDrafts??=[],at=cards.findIndex(x=>x.key===key)
   if(locked||revision!==cards[at]?.revision||exchange.live()||route!=='studio:brand')return fail('Черновик изменился. Откройте его заново.')
   card.revision=crypto.randomUUID()
   cards[at<0?cards.length:at]=card
   if(!save(fresh))return fail('Не удалось сохранить. Удалите лишние фотографии и повторите.')
   revision=card.revision
   if(main.querySelector('#mcList'))main.querySelector('#mcList').innerHTML=mcList(fresh)
   return true
  }
  const safe=t=>typeof t==='string'&&t.trim()&&!/[<>&"]/.test(t)
  function issues(){
   const errors=[],seen=new Set(),codes=new Set(),used=new Set(card.colors.map(c=>c.id))
   for(const i of mcItems())if(!used.has(i))for(const z of edition[i]?Object.keys(edition[i].options):skuSizes(i))codes.add(mcKey(mcCode(i,z)))
   if(!safe(card.name)||!safe(card.description)||!safe(card.material)||card.care&&!safe(card.care))errors.push('Заполните название, описание и материал. Уберите символы < > & и прямые кавычки.')
   for(const [j,c] of card.colors.entries()){
    const title=c.shade.trim()||'Цвет '+(j+1),tag=mcKey(title)
    if(!safe(c.shade)||seen.has(tag))errors.push(title+' · укажите уникальный цвет')
    seen.add(tag)
    if(!c.photos.length)errors.push(title+' · добавьте фото')
    if(!Object.values(c.options).some(o=>o.on))errors.push(title+' · выберите размер')
    for(const [z,o] of Object.entries(c.options)){
     const label=title+' '+z+' · '
     if(!o.on){if(c.id!=null)codes.add(mcKey(o.code));continue}
     if(!sizes(card.category).includes(z))errors.push(label+'проверьте категорию')
     if(!/^[а-яёa-z0-9._-]{1,32}$/iu.test(o.code)||!mcKey(o.code)||codes.has(mcKey(o.code)))errors.push(label+'нужен уникальный артикул')
     codes.add(mcKey(o.code))
     if(!/^[1-9]\d{0,5}$/.test(o.rate))errors.push(label+'цена от 1 до 999 999 ₽')
     if(!/^\d{1,2}$/.test(o.qty))errors.push(label+'остаток от 0 до 99 шт.')
     if(z&&!safe(o.fit))errors.push(label+'укажите мерки')
    }
   }
   return errors
  }
  function publish(){
   if(working||locked||card.step!==2||!form.isConnected||issues().length)return
   if(!recheckCatalog()||card.colors.some(c=>c.id!=null&&signature(c.id)!==c.stamp))return fail('Остатки или цена изменились. Сверьте товар и начните правку заново.')
   if(!persist())return
   const fresh=data(),next={...skus}
   let seq=goods.length
   const group=card.colors[0].id??seq
   if(Object.values(next).some(x=>x.submission===uid))return fail('Эта карточка уже опубликована.')
   for(const c of card.colors){
    const i=c.id??seq++,existing=next[i]||{},options={},inventory={}
    for(const [z,o] of Object.entries(c.options)){
     options[z]={on:o.on,code:o.code,rate:o.on?+o.rate:existing.sheet?.options[z]?.rate||existing.price||0,fit:o.fit}
     inventory[z]=o.on?+o.qty:0
    }
    const active=Object.entries(options).filter(([,o])=>o.on),live=active.filter(([z])=>inventory[z]>0)
    const cost=Math.min(...(live.length?live:active).map(([,o])=>o.rate))
    const sheet={family:group,uid:goods[i]?.uid||'sku-'+crypto.randomUUID(),name:card.name.trim(),category:card.category,description:card.description.trim(),material:card.material.trim(),care:card.care,shade:c.shade.trim(),photos:c.photos,options}
    next[i]={...existing,sheet,price:cost,stock:inventory,photo:'',title:sheet.name,detail:'',revision:crypto.randomUUID(),submission:uid}
    if(c.id==null&&!fresh.paused.includes(i))fresh.paused.push(i)
   }
   fresh.cardDrafts=fresh.cardDrafts.filter(a=>a.key!==key)
   for(const link of fresh.flowLinks||[])if(link.target===key){link.target=group;link.result='Карточка · '+article(group)}
   locked=true
   try{
    const prior=skuRaw
    vault.local.setItem(skuKey,JSON.stringify(next))
    if(!save(fresh)){
     if(prior==null)vault.local.removeItem(skuKey);else vault.local.setItem(skuKey,prior)
     locked=false;return fail('Не удалось сохранить изменения.')
    }
   }catch{locked=false;return fail('Мало места. Удалите лишние фотографии.')}
   restoreWatch()
   if(firstBrand()&&!debut().published)personalWrite('brand.launch.v1',{published:Date.now(),i:group,title:card.name,cost:next[group].price})
   dismissPanel()
   view.page='sku';view.brand=''
   Object.assign(mcState(),{q:'',f:{},tab:'all',i:card.colors[card.index].id??group})
   repaint()
  }
  const button=(cmd,text,cls='',on)=>'<button type="button" class="'+cls+'" data-ed="'+cmd+'" '+(on==null?'':'aria-pressed="'+on+'"')+'>'+text+'</button>'
  const field=(name,label,value,max,mode='',fixed=false)=>'<label>'+label+'<input name="'+name+'" maxlength="'+max+'" value="'+esc(value)+'" '+(mode?'inputmode="numeric"':'')+(fixed?' readonly':'')+'></label>'
  function render(){
   const c=card.colors[card.index],editing=card.colors[0].id!=null
   const tabs='<div class="edTabs">'+card.colors.map((x,j)=>button('color:'+j,esc(x.shade||'Цвет '+(j+1)),'',card.index===j)).join('')+(card.step===1?button('plus','+ Цвет'):'')+'</div>'
   let html=''
   if(!card.step){
    html=(card.url?'<small>'+esc(card.url)+'</small>':'')+
     field('name','Название',card.name,64)+'<label>Категория<select name="category" '+(editing?'disabled':'')+'>'+categories.map(([v,t])=>'<option value="'+v+'" '+(v===card.category?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>'+
     '<label>Описание<textarea rows="3" name="description" maxlength="400">'+esc(card.description)+'</textarea></label>'+
     field('material',card.category==='clothes'?'Состав':'Материал или состав',card.material,96)+field('care',card.category==='clothes'?'Уход · по желанию':'Особенности · по желанию',card.care,120)
   }else if(card.step===1){
    html=tabs+field('shade','Цвет',c.shade,32,'',c.id!=null)+
     '<div class="edPhotos">'+c.photos.map((m,k)=>'<div>'+button('cover:'+k,galleryPic(m)+'<small>'+(k?'На обложку':'Обложка')+'</small>')+button('drop:'+k,'Убрать')+'</div>').join('')+
     (c.photos.length<4?'<label>+ Фото<input name="photo" type="file" accept="image/*" multiple></label>':'')+'</div>'+
     (card.category==='clothes'?'<b>Размеры</b><div class="edTabs">'+sizes(card.category).map(z=>button('size:'+z,z,'',c.options[z].on)).join('')+'</div>':'')+
     Object.entries(c.options).filter(([,o])=>o.on).map(([z,o])=>'<fieldset><legend>'+(z?'Размер '+z:'Вариант')+'</legend>'+
      field('code:'+z,'Артикул',o.code,32,'',c.id!=null&&skuSizes(c.id).includes(z))+'<div class="edPair">'+field('rate:'+z,'Цена, ₽',o.rate,6,'numeric')+field('qty:'+z,'Остаток, шт.',o.qty,3,'numeric')+'</div>'+
      (z?field('fit:'+z,'Мерки, см',o.fit,96):'')+'</fieldset>').join('')+
     (c.id==null&&card.colors.length>1?button('remove','Удалить цвет','soft'):'')
   }else{
    const errors=issues(),previewState=data()
    html='<div class="edTabs">'+button('buyer','Покупатель','',!author)+button('author','Блогер','',author)+'</div>'+tabs+
     '<div class="edHero">'+(c.photos.length?galleryPic(c.photos[0]):'')+'<div><b>'+esc(card.name)+'</b><small>'+esc(c.shade)+'</small><p>'+esc(card.material)+'</p></div></div><p>'+esc(card.description)+'</p>'+
     (author?'<small>Публикация по желанию. Оплата и компенсация пока не настроены.</small>':'')+
     card.colors.map(x=>Object.entries(x.options).map(([z,o])=>{
      const was=x.id!=null&&skuSizes(x.id).includes(z),prior=was?itemRate(x.id,z):0
      if(!o.on&&!was)return ''
      const p=x.id==null?null:capacity(previewState,x.id,z)
      const left=Math.max(0,+o.qty-(p?p.reserved+p.used:0))
      const status=!o.on?'Будет снят':!left?'Нет в наличии':author?(x.id==null||paused(previewState,x.id)||p.pause||!p.left||skus[x.id]?.removed||skus[x.id]?.ended?'Тест приостановлен':'Можно запросить'):saleStatus(x.id)||'В продаже'
      return '<div class="edSummary"><span>'+esc(x.shade)+' '+z+'<small>'+esc(o.code)+(z&&o.on?'<br>'+esc(o.fit):'')+'</small></span><span>'+(o.on?(prior&&prior!==+o.rate?price(prior)+' → ':'')+(+o.rate?price(+o.rate):'—'):'')+'<small>'+status+(o.on&&left>0&&Number.isInteger(left)?' · '+left+' шт.':'')+'</small></span></div>'
     }).join('')).join('')+
     (errors.length?'<div class="edErrors" role="alert">'+errors.map(t=>'<p>'+esc(t)+'</p>').join('')+'</div>':(editing?'<small>Цены в заказах и условия заявок сохранятся. В корзине потребуется подтвердить новую цену.</small>':'<small>Заявки на тест можно включить в разделе «Тестирование».</small>')+button('publish',editing?'Сохранить изменения':'Опубликовать','cta'))
   }
   const title=['О товаре','Цвета и остатки','Проверка'][card.step]
   panel(title+' · '+(card.step+1)+'/3','<form id="mcDraft" class="mcForm">'+html+'<output role="status"></output>'+
    (card.step<2?button('next',card.step?'Проверить':'Продолжить','cta'):'')+
    (card.step?button('prev','Назад','soft'):'')+button('save','В черновики')+(editing?button('cancel','Отменить правки'):'')+'</form>')
   form=dlg.querySelector('#mcDraft')
   form.onsubmit=e=>e.preventDefault()
   form.oninput=e=>{
    const input=e.target,[field,z]=input.name.split(':'),value=input.value
    if(field==='photo')return
    if(field==='category'){
     if(card.category===value)return
     if((value==='clothes')!==(card.category==='clothes'))for(const x of card.colors)x.options=make(null,value).options
     card.category=value
    }else if(field==='shade'){
     c.shade=value
     form.querySelector('[data-ed="color:'+card.index+'"]').textContent=value||'Цвет '+(card.index+1)
    }
    else if(z!=null)c.options[z][field]=value
    else card[field]=value
    persist()
   }
   form.onchange=async e=>{
    if(e.target.name!=='photo')return
    working=true
    const current=form
    try{
     for(const file of [...e.target.files].slice(0,4-c.photos.length)){
      const url=URL.createObjectURL(file)
      try{
       const img=new Image();img.src=url;await img.decode()
       if(!current.isConnected)return
       const scale=Math.min(1,800/Math.max(img.width,img.height)),canvas=document.createElement('canvas')
       canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
       canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
       c.photos.push(canvas.toDataURL('image/jpeg',.76))
       if(!persist()){c.photos.pop();return}
      }finally{URL.revokeObjectURL(url)}
     }
     render()
    }catch{fail('Не удалось прочитать фото. Выберите другой файл.')}finally{working=false}
   }
   form.onclick=e=>{
    const b=e.target.closest('[data-ed]')
    if(!b||locked||working||!form.isConnected)return
    const [op,k]=b.dataset.ed.split(':')
    if(op==='publish')return publish()
    if(op==='save'||op==='cancel'){
     if(op==='save'&&!persist())return
     if(op==='cancel'){
      const fresh=data()
      if(!fresh.cardDrafts?.some(x=>x.key===key&&x.revision===revision))return
      fresh.cardDrafts=fresh.cardDrafts.filter(x=>x.key!==key)
      if(!save(fresh))return
     }
     dismissPanel();view.page='sku';view.brand='';Object.assign(mcState(),{i:null,tab:op==='save'?'draft':'all',q:'',f:{}});return repaint()
    }
    if(op==='plus'){card.index=card.colors.length;card.colors.push(make(null,card.category))}
    if(op==='remove'){card.colors.splice(card.index,1);card.index=0}
    if(op==='next'||op==='prev')card.step+=op==='next'?1:-1
    if(op==='buyer'||op==='author')author=op==='author'
    if(op==='size')c.options[k].on=!c.options[k].on
    if(op==='drop')c.photos.splice(+k,1)
    if(op==='cover')c.photos.unshift(...c.photos.splice(+k,1))
    if(op==='color')card.index=+k
    const top=dlg.scrollTop
    if(!persist())return
    render()
    if(['size','drop','cover'].includes(op))dlg.scrollTop=top
   }
  }
  render()
  if(copy!=null||old&&!old.uid)persist()
 }
 function mcAction(op,v,d){
  const s=mcState(),i=s.i
  if(op==='tab'||op==='reset'){
   if(dlg.open)dismissPanel()
   if(op==='reset'||v==='draft'||s.tab==='archive')Object.assign(s,{q:'',f:{}})
   s.tab=v||'all';s.i=null;return repaint()
  }
  if(op==='filters')return mcFilterPanel(d)
  if(op==='add'||op==='draft'){
   if(firstBrand()&&op==='draft'&&+v===-1)return enter('setup')
   return mcDraft(d,op==='draft'?+v:-1)
  }
  if(op==='back'){
   s.i=null;repaint(s.y||0)
   requestAnimationFrame(()=>main.querySelector('[data-a="make:mc:open:'+s.from+'"]')?.focus({preventScroll:true}));return
  }
  if(['open','color'].includes(op)&&mcItems().includes(+v)){
   if(op==='open')Object.assign(s,{y:main.scrollTop,from:+v})
   s.i=+v
   const n=skuSizes(s.i).findIndex(z=>z&&mcKey(mcCode(s.i,z))===mcKey(s.q))
   if(op==='open'&&n>=0){s.i=null;return flowAction('mcSize',v+'-'+n,d)}
   repaint()
   requestAnimationFrame(()=>main.querySelector('.mcHead button')?.focus({preventScroll:true}));return
  }
  if(i==null||!mcItems().includes(i))return
  const local=!exchange.live()
  if(op==='menu'){
   return panel('Действия с товаром','<div class="mcForm">'+mcButton('edit','Изменить товар','soft')+mcButton('preview','Карточка покупателя','soft')+mcButton('copy','Создать копию','soft')+
    (local?(skus[i]?.removed?'':mcButton('sale',skus[i]?.hidden?'Вернуть в продажу':'Скрыть из продажи','soft'))+mcButton('archive',skus[i]?.removed?'Вернуть из архива':'В архив','soft'):mcButton('edit','Управлять доступностью','soft'))+'</div>')
  }
  if(op==='test')return rulesPanel(d,i)
  if(op==='access')return setRules(d,i)
  if(op==='copy')return mcDraft(d,-1,i)
  if(local&&['archive','sale','toggle'].includes(op)){
   if(!recheckCatalog())return socialNotice('Проверьте обновлённую карточку')
   const was=!!skus[i]?.removed,hidden=!!skus[i]?.hidden,off=paused(d,i)
   const orders=purchase.orders.filter(o=>o.items.some(l=>l.id===i&&['transit','requested'].includes(l.status))).length
   const invites=Object.values(d.threads).filter(t=>t.i===i&&t.type==='sample'&&(active(t)||['ready','delivered','issue'].includes(t.phase))).length
   const stockInfo=skuSizes(i).map(z=>{
    const c=capacity(d,i,z)
    const physical=skus[i]?.stock[z]??c.physical
    return pair(z||'Остаток',price(itemRate(i,z))+' · '+Math.max(0,physical-c.used-c.reserved)+' шт.'+(c.pause?' · без теста':''))
   }).join('')
   const [title,hint,cmd]=op==='toggle'?[off?'Возобновить заявки':'Приостановить заявки','Продажи и текущие заявки сохранятся.', 'pause:'+Number(off)]:
    op==='sale'?[hidden?'Вернуть в продажу':'Скрыть из продажи','Покупатели '+(hidden?'снова смогут заказать доступные размеры.':'увидят статус по старым ссылкам.')+' Настройки теста сохранятся.','hide:'+Number(hidden)]:
    [was?'Вернуть из архива':'Переместить в архив',was?'Проверьте цену и доступность. '+(hidden?'Продажи останутся скрыты. ':'Доступные варианты вернутся в продажу. ')+(off?'Выдача на паузе.':'Заявки возобновятся в пределах лимита.'):'Покупки и новые заявки будут закрыты. По старым ссылкам останется карточка со статусом.', 'confirm:'+Number(was)]
   return panel(title+'?','<div class="mcForm"><b>'+esc(goods[i][1])+' · '+esc(color(i))+'</b><p>'+hint+'</p>'+(was?stockInfo+'<small>Тестирование без оплаты и обязательной публикации. Компенсация не настроена.</small>':'')+pair('Открытые заказы',orders)+pair('Заявки на тест',invites)+'<small>Действующие заказы, заявки и история сохранятся.</small>'+mcButton(cmd,title,'cta')+'</div>')
  }
  if(local&&dlg.open&&['confirm','hide','pause'].includes(op)){
   const status=op==='confirm'?'removed':'hidden'
   if(!recheckCatalog()||(op==='pause'?paused(d,i):!!skus[i]?.[status])!==!!+v)return socialNotice('Товар изменился. Проверьте данные.')
   if(op==='pause'){dismissPanel();return action('make:pause:'+i)}
   const sku=mcSku(i);sku[status]=!+v
   try{vault.local.setItem(skuKey,JSON.stringify({...skus,[i]:sku}))}catch{return warnStorage()}
   restoreWatch();dismissPanel()
   if(op==='confirm'){s.i=null;s.tab='all'}
   return repaint()
  }
  if(op==='sales'){
   const rows=exchange.live()?linkedLines():firstBrand()?profileLines().filter(r=>r.created>=debut().published):mxReport(true).s.items.filter(l=>l.orders)
   const here=rows.filter(l=>l.i===i)
   const ids=(firstBrand()?[]:posts).flatMap((p,j)=>visible(j)&&!isBlocked(p[0])&&liveItems(d,j)?.includes(i)?[j]:[])
   return panel('Публикации и продажи','<div class="mcForm"><p>'+esc(exchange.live()?'Переданные продажи':firstBrand()?'С момента публикации':mxReport(true).s.label)+'</p>'+mxLine('Оборот',rub(mcTotal(here,'amount')))+mxLine('Выкуплено',mcTotal(here,'sold')+' шт.')+mxLine('Возвраты',mcTotal(here,'back')+' шт.')+
    '<h3>Публикации с товаром</h3>'+(ids.map(j=>mcButton('post:'+j,esc(authors[posts[j][0]])+' · '+(isClip(j)?'Ролик':'Пост')+' №'+(j+1)+icon('forward'),'mcLine')).join('')||'<p>Публикаций пока нет</p>')+'</div>')
  }
  if(dlg.open)dismissPanel()
  if(op==='post'&&visible(+v))return go((isClip(+v)?'video:':'post:')+v)
  if(op==='edit')return local?mcDraft(d,-1,null,i):editSku(i)
  if(op==='reviews')return brandReviewList(i)
  if(op==='preview')return go('item:'+i)
  
  if(op==='offer')return exchange.matches(i)?exchange.handle('pair:card:'+i):action('make:choose:'+i)
  if(op==='sizes')return flowAction('mcSize',i+'-'+(v??''),d)
  if(op==='requests'||op==='pending')return flowAction(op,i,d)
 }
 function mcSku(i){
  return {...{price:goods[i][2],photo:''},...skus[i],stock:{...(skus[i]?.stock||Object.fromEntries(skuSizes(i).map(z=>[z,stock(i,z,true)])))}}
 }
 function mcBind(){
  const q=main.querySelector('#mcQ')
  if(q){
   q.oninput=()=>{
    mcState().q=q.value
    main.querySelector('#mcList').innerHTML=mcList(data())
    rememberShoppingPage()
   }
   q.onkeydown=e=>{if(e.key==='Enter'){q.blur();const matches=main.querySelectorAll('.mcProduct');if(matches.length===1)matches[0].click()}}
  }
  for(const el of main.querySelectorAll('.flPlan')){
   const inputs=el.querySelectorAll('input')
   el.dataset.start=mcStamp(mcValues(inputs),+el.dataset.used)
   el.oninput=()=>{
    const {physical,reserved,limit,pause}=mcValues(inputs),used=+el.dataset.used
    const free=Math.max(0,physical-reserved-Number(el.dataset.held))
    const test=pause||el.querySelector('select').value==='inherit'&&el.dataset.off==='true'?0:Math.max(0,Math.min(free,limit-used))
    el.dataset.dirty='1'
    el.querySelector('output').textContent=reserved>physical?'Резерв больше остатка':'После сохранения · свободно '+free+' · на тест '+test
   }
  }
 }
 function mcValues(inputs){return {mode:inputs[0].closest('.flPlan').querySelector('select').value,physical:+inputs[3].value,reserved:+inputs[0].value,limit:+inputs[1].value,pause:inputs[2].checked}}
 function mcStamp(c,used){
  return [c.physical,c.reserved,c.limit,c.pause?'Пауза':c.mode==='invite'?'Приглашение':c.mode==='open'?'Все':'По модели',used].join(' / ')
 }
 function mcConflict(el,d,i,z){
  const c=capacity(d,i,z),now=mcStamp(c,c.used)
  el.querySelector('output').innerHTML='Данные изменились. Склад / резерв / лимит / заявки / выдано<br>Было · '+esc(el.dataset.start)+'<br>Сейчас · '+esc(now)+'<br>Введено · '+esc(mcStamp(mcValues(el.querySelectorAll('input')),c.used))+fl('refreshSize', 'Загрузить текущие значения','soft')
 }
 async function mcSave(n,s,show){
  const i=s.i,z=skuSizes(i)[n],el=main.querySelector('.flPlan[data-index="'+n+'"]')
  if(!el||z==null||el.dataset.busy)return
  const fields=el.querySelectorAll('input'),error=message=>el.querySelector('output').textContent=message
  if([...fields].some(a=>!a.reportValidity()))return
  const {physical,...plan}=mcValues(fields)
  if(plan.reserved>physical)return error('Резерв не может быть больше остатка')
  if(!connected()||exchange.health())return error('Обновите данные при подключении к сети')
  const apply=async()=>{
   if(!el.isConnected||route!=='studio:brand'||exchange.staff())return
   const d=data(),current=recheckCatalog(),c=capacity(d,i,z),shared=exchange.matches(i)
   if(!current||mcStamp(c,c.used)!==el.dataset.start||+el.dataset.rev!==(exchange.live()?.rev||0)||shared!==(el.dataset.shared==='true'))return mcConflict(el,d,i,z)
   if(physical<c.held+plan.reserved)return error('Уже одобрено '+c.held+' шт. Уменьшите резерв.')
   if(shared){
    const result=await exchange.savePlan(i,z,plan,+el.dataset.rev,physical===c.physical?undefined:physical)
    if(result==='conflict'&&el.isConnected)return mcConflict(el,d,i,z)
    if(el.isConnected&&result!=='saved')error('Обновите данные и повторите попытку')
    return
   }
   if(!isMuse(i)||skus[i]?.removed)return error('Сначала верните товар в продажу')
   const previous=skuRaw,changed=c.physical!==physical
   if(changed){
    const sku=mcSku(i);sku.stock[z]=physical
    if(edition[i]){
     const live=skuSizes(i).filter(k=>sku.stock[k])
     sku.price=Math.min(...(live.length?live:skuSizes(i)).map(k=>itemRate(i,k)))
    }
    try{vault.local.setItem(skuKey,JSON.stringify({...skus,[i]:sku}))}catch{return warnStorage()}
   }
   d.flowPlans??={};d.flowPlans[i]??={};d.flowPlans[i][z]=plan
   if(!save(d)){
    if(changed){if(previous==null)vault.local.removeItem(skuKey);else vault.local.setItem(skuKey,previous)}
    return
   }
   if(changed)restoreWatch()
   show(s,main.scrollTop,'make:fl:plan:'+n);socialNotice('Изменения сохранены')
  }
  el.dataset.busy='1';s.variant=n
  try{if(navigator.locks)await navigator.locks.request('loreco.sku.write',apply);else await apply()}finally{delete el.dataset.busy}
 }

 const brandMenu=[['home','house','Главная'],['sku','bag','Товары'],['orders','parcel','Заказы'],['people','people','Блогеры'],['profile','user','Профиль']]
 const page=()=>view.page||(new URLSearchParams(location.search).get('section')==='products'?'sku':'home')
 const accessNames={open:'Открыто для заявок',invite:'Только по приглашению',pause:'Пауза'}
 function modelMode(d,i){
  if(exchange.matches(i))return exchange.live().items[i]?.pause?'pause':exchange.live().access?.[i]||'open'
  return d.paused.includes(i)?'pause':d.access?.[i]||'open'
 }
 const paused=(d,i)=>modelMode(d,i)==='pause'
 const inviteFor=(d,i)=>Object.values(d.threads).find(t=>mcFamily(t.i)===mcFamily(i)&&t.type==='offer'&&t.invitesSample&&!t.sampleKey&&!t.authorIndex&&['accepted','offered'].includes(t.phase))
 function gate(d,i,z){
  const plan=(exchange.matches(i)?exchange.live().plans:d.flowPlans)?.[i]?.[z]
  return plan?.pause?'pause':plan?.mode&&plan.mode!=='inherit'?plan.mode:modelMode(d,i)
 }
 function rulesPanel(d,i){
  const shared=exchange.matches(i),mode=modelMode(d,i)
  const group=shared?[i]:mcItems().filter(n=>mcFamily(n)===mcFamily(i))
  const choices=Object.entries(accessNames).map(([k,v])=>'<label class="spChoice"><input type="radio" name="access" value="'+k+'" '+(k===mode?'checked':'')+'>'+v+'</label>').join('')
  const count=flowItems(d).groups.history.filter(t=>group.includes(t.i)&&['pending','approved','ready','sent','delivered'].includes(t.stage)).length
  panel('Тестирование','<div class="mcForm spAccess"><b>'+esc(goods[i][1])+'</b><small>'+(group.length>1?'Все цвета модели':'Правило модели')+'</small>'+choices+
   '<small>Для отдельных вариантов действуют свои настройки. Продажи и открытые заявки сохранятся · '+count+'</small>'+
   mcButton('access','Сохранить','cta')+mcButton('sizes','По цвету и размеру','soft')+
   (shared?'':mcButton('toggle',mode==='pause'?'Возобновить заявки':'Приостановить заявки','soft'))+'</div>')
  dlg.querySelector('.spAccess').dataset.rev=String(exchange.live()?.rev||0)
 }
 function setRules(d,i){
  const box=dlg.querySelector('.spAccess'),mode=box?.querySelector('input:checked')?.value
  if(!Object.hasOwn(accessNames,mode))return
  if(exchange.matches(i)){
   if(+box.dataset.rev!==exchange.live().rev)return rulesPanel(d,i)
   dismissPanel();return exchange.setAccess(i,mode)
  }
  for(const j of mcItems().filter(n=>mcFamily(n)===mcFamily(i))){
   (d.access??={})[j]=mode
   d.paused=d.paused.filter(k=>k!==j)
   if(mode==='pause')d.paused.push(j)
  }
  if(save(d)){dismissPanel();repaint(main.scrollTop)}
 }
 // Keep the sale path independent of the sample quota.
 let stockCache,stockSource
 function saleFree(i,z,n){
  if(!n||!isMuse(i)&&!exchange.mine(i))return n
  if(exchange.mine(i)&&!exchange.state().duty)return exchange.free(i,z,n)
  const raw=vault.local.getItem(shoppingKey+'.'+deskStorage)
  if(stockSource!==raw||!stockCache){
   const d=personalRead(deskStorage,{})
   stockCache=new Map()
   for(const [key,plans] of Object.entries(d.flowPlans||{}))for(const [size,plan] of Object.entries(plans))stockCache.set(key+'-'+size,plan.reserved||0)
   for(const t of Object.values(d.threads||{}))if(t.type==='sample'&&heldSample(t)){
    const key=t.i+'-'+(t.fit||'')
    stockCache.set(key,(stockCache.get(key)||0)+1)
   }
   stockSource=raw
  }
  return Math.max(0,n-(stockCache.get(i+'-'+z)||0))
 }
 function heldSample(t){return ['ready','approved'].includes(t.phase)||!t.issued&&['sent','received','delivered'].includes(t.phase)}
 function debitLocal(rows){
  const prev=skuRaw,next=JSON.parse(prev||'{}')
  let changed=false
  for(const {id,size,quantity} of rows){
   if(!isMuse(id)||exchange.mine(id))continue
   if(stock(id,size)<quantity)throw Error('stock')
   if(!next[id])next[id]=mcSku(id)
   next[id].stock[size]-=quantity;changed=true
  }
  if(changed)vault.local.setItem(skuKey,JSON.stringify(next))
  return ()=>{if(changed){if(prev==null)vault.local.removeItem(skuKey);else vault.local.setItem(skuKey,prev)}}
 }

 const clean=s=>s.trim().toLowerCase().replaceAll('ё','е').replace(/^@/,'')
 function brandNav(){
  nav.dataset.studio='brand'
  nav.setAttribute('aria-label','Разделы бренда')
  if(exchange.staff()){
   nav.innerHTML=btn('pair:reload',icon('house'),'sel','Обновить задачи')+btn('workspace',icon('user'),'','Мои профили')
   return
  }
  nav.innerHTML=brandMenu.map(([k,ic,label])=>'<button aria-label="'+esc(label)+'" data-a="make:biz:'+k+'" '+((page()==='flow'&&['sku','orders','people'].includes(view.flow?.from)?view.flow.from:['tasks','metrics','flow'].includes(page())?'home':page()==='offer'?'people':page())===k?'class="sel" aria-current="page"':'')+'>'+icon(ic)+(k==='inbox'&&unread(data(),'brand')?'<i class="trDot" aria-label="Есть новые сообщения"></i>':'')+'</button>').join('')
  bindTrio()
 }
 function enter(k,y=0){
  view.page=k
  if(k==='inbox'){view.brand='';view.brandFilter='all'}
  go(route,true,y,1)
 }
 function brandPage(title){
  if(exchange.staff())return exchange.staffHome()
  if(page()==='profile')return ''
  const d=data()
  return '<div class="wsHome creator biz"><div class="wsTop"><h1>'+title+'</h1>'+btn('workBuy','К покупкам','wsReturn')+btn('make:biz:inbox',icon('inbox')+(unread(d,'brand')?'<i class="trDot"></i>':''),'mxInbox','Входящие')+'</div>'+(
   page()==='sku'?mcPage(d):firstBrand()&&['home','setup'].includes(page())?launchPage():['home','orders','metrics'].includes(page())?mxBrand(d):
   page()==='flow'?flowPage(d):page()==='tasks'?taskPage(d,'brand'):page()==='inbox'?brand():page()==='offer'?brief(d):
   '<h2>Блогеры</h2><div class="fl">'+fl('open:history','Заявки и переписка'+icon('forward'),'flRow')+fl('open:offers','Предложения'+icon('forward'),'flRow')+'</div><div class="crFind">'+icon('search')+'<input id="bizSearch" type="search" maxlength="64" aria-label="Поиск" value="'+esc(view[page()+'Query']||'')+'" placeholder="'+'Имя, ник или тема'+'"></div><div id="bizList">'+directory(d)+'</div>')+'</div>'
 }
 function directory(d){
  const q=clean(view.peopleQuery||''),filter=view.peopleFilter||'all'
  const labels=[['all','Все'],['fav','Избранные'],['demo','С кабинетом']]
  const tabs='<div class="crFilters">'+labels.map(([k,l])=>section('segment:'+k,l,k===filter)).join('')+'</div>'
  const rows=authors.map((a,i)=>i).filter(i=>clean([authors[i],fields[i],...peopleInfo[i].slice(0,3)].join(' ')).includes(q)&&(filter==='all'||(filter==='fav'?d.stars.includes(i):i===0))).map(i=>{
   const fav=d.stars.includes(i)
   return '<article><div class="bzPerson"><button data-a="make:person:'+i+'">'+img(faces[i],'ava')+'<span><b>'+esc(authors[i])+'</b><small>'+fields[i]+' · '+peopleInfo[i][1].toLocaleString('ru')+' подписчиков</small></span></button>'+btn('make:star:'+i,fav?'★':'☆',fav?'starred':'',fav?'Убрать из избранных':'В избранные')+'</div><p>'+esc(peopleInfo[i][2])+'</p>'+(i?dual('begin:'+i,'Предложить товар','trText'):dual('begin','Предложить сотрудничество','cta'))+'</article>'
  })
  return tabs+'<p class="crTip">Ответ можно проверить в кабинете Анны.</p>'+(rows.join('')||'<p>Здесь пока пусто</p>'+dual('resetBiz','Сбросить фильтры'))
 }
 function brief(d){
  const f=d.brief,author=f.authorIndex||0
  return '<h2>Предложить товар</h2><div class="bzPerson">'+img(faces[author],'ava')+'<div><b>'+authors[author]+'</b><small>@'+peopleInfo[author][0]+'</small></div></div>'+
   '<form id="bizForm" data-author="'+author+'"><label>Товар<select name="item">'+(firstBrand()?[debut().i]:catalogIds()).map(i=>'<option value="'+i+'" '+(i===f.i?'selected':'')+'>'+esc(goods[i][1])+'</option>').join('')+'</select></label>'+
   '<label>Предложение<select name="offerKind"><option value="card">Предложить товар</option><option value="sample" '+(f.invitesSample?'selected':'')+'>Предложить на тест</option></select></label>'+
   '<label>Сообщение блогеру<textarea name="task" maxlength="400" rows="3" placeholder="Чем интересен товар?">'+esc(f.task)+'</textarea></label>'+
   '<small>Блогер сам выбирает вариант и решает, публиковать ли рекомендацию.</small>'+
   '<div class="saleNote"><b>Как считается комиссия</b><span>Бренд платит LORECO за подтверждённые покупки. Вознаграждение блогера входит в комиссию.</span></div>'+
   '<p role="status"></p>'+dual('invite','Отправить предложение','cta')+'</form>'
 }
 function readBrief(el){
  const f=new FormData(el)
  return {authorIndex:+el.dataset.author,i:Number(f.get('item')),invitesSample:f.get('offerKind')==='sample',task:f.get('task').trim()}
 }
 function bindBrand(){
  const q=main.querySelector('#bizSearch'),form=main.querySelector('#bizForm')
  if(q)q.oninput=()=>{view[page()+'Query']=q.value;main.querySelector('#bizList').innerHTML=directory(data())}
  if(form){
   form.onsubmit=e=>e.preventDefault()
   form.oninput=()=>{const d=data();d.brief=readBrief(form);form.querySelector('p').textContent=save(d)?'':'Черновик не сохранён'}
  }
 }
 function categoryName(i){return categories.find(c=>c[3].includes(i))?.[1]||'Товар'}
 function offerNote(t,b){
  const lead=b?'Блогер сам решает, рекомендовать ли товар.':'Отвечать необязательно. Вы сами решаете, публиковать ли рекомендацию.'
  return '<div class="saleNote"><b>'+offerKind(t)+' · '+esc(categoryName(t.i))+' · Цена '+price(goods[t.i][2])+'</b><span>'+lead+'</span>'+
   '<span>'+(b?'Вознаграждение блогера входит в комиссию LORECO за подтверждённую покупку.':'За подтверждённые покупки по вашей рекомендации вы получаете 50–70% комиссии LORECO.')+'</span></div>'
 }
 function offerKind(t){return t.invitesSample?'Предложение образца':'Карточка товара'}
 function offerActions(t,b,button){
  if(t.sampleKey&&data().threads[t.sampleKey])return dual('thread:'+t.sampleKey,'Открыть образец и историю','cta')
  if(t.phase==='offered'&&b)return button('revoke','Отозвать предложение','trDanger')
  if(!b&&['offered','accepted'].includes(t.phase)){
   const state=data(),live=liveSample(state,t.i),invite=t.invitesSample
   const sample=invite||t.phase==='accepted'&&isMuse(t.i)?live||availableSample(state,t.i)?dual('sample:'+t.i+':order',live?'К заявке на образец':'Запросить образец',invite?'cta':'trSoft'):'<small>Образцы сейчас недоступны</small>':''
   const add=t.phase==='offered'?button('agree','Добавить в товары',invite?'trSoft':'cta'):button('material','Создать пост','trSoft')+button('materialVideo','Создать видео','trSoft')
   return sample+add+button('saveOffer',t.pinned?'Убрать из сохранённых':'Сохранить предложение')+button('discuss','Обсудить с брендом')+(t.phase==='offered'?button('reject','Отказаться','trDanger'):'')
  }
  if(t.phase==='done'&&visible(t.post))return dual('view:'+t.post,'Посмотреть результат','cta')
  return ''
 }
 function offerRows(d,r,state,rows){
  if(r!=='author'||state.concealed||!state.fromGoods)return rows
  const byId=new Map(rows.filter(row=>row.group==='offer').map(row=>[row.item.id,row]))
  const list=[]
  for(const item of Object.values(d.threads)){
   if(item.type!=='offer'||!canSeeThread(item,r))continue
   const row=byId.get(item.id)
   if(item.phase==='offered'&&!row)continue
   list.push(row||{group:['declined','cancelled','deleted','archive'].includes(item.phase)?'archive':'accepted',item,at:item.at,priority:0})
  }
  return list
 }
 function business(cmd,v,d){
  const b=channel()==='brand',i=Number(v),t=d.threads[v]
  if(['agree','reject','revoke','material','materialVideo'].includes(cmd)){
   if(t?.type!=='offer'||view[channel()]!==v)return true
   if(['material','materialVideo'].includes(cmd)&&!b&&t.phase==='accepted'){
    kind=cmd==='materialVideo'?'video':'photo'
    const old=d.drafts[kind]
    if(old&&old.offer!==v){
     if(old.offer){warn('Сначала завершите черновик другого предложения');return true}
     d.savedPersonal??={};d.savedPersonal[kind]=old;delete d.drafts[kind]
    }
    const draftItem=d.drafts[kind]||{sample:samples[kind][0],items:[],caption:''}
    if(!draftItem.items.includes(t.i))draftItem.items.push(t.i)
    d.drafts[kind]={...draftItem,offer:v}
    if(save(d))change('create')
    return true
   }
   if(t.phase!=='offered'||b!==(cmd==='revoke')||cmd==='material'||cmd==='materialVideo')return true
   

   if(cmd==='agree'&&d.requests[t.i]==='pending'){
    d.requests[t.i]='ready'
    cardEvent(d,t.i,'ready')
   }
   if(cmd==='agree')keepItem(d,t.i)
   t.phase=b?'cancelled':cmd==='agree'?'accepted':'declined'
   
   event(t,channel(),b?'Предложение отозвано.':cmd==='agree'?'Товар добавлен.':'Предложение отклонено.')
   if(save(d))repaint()
   return true
  }
  if(!b)return false
  if(cmd==='thread'&&page()==='offer')view.page='inbox'
  if(cmd==='biz'&&(['inbox','offer'].includes(v)||brandMenu.some(([k])=>k===v))){nav.classList.remove('compact');if(v==='sku')mcState().i=null;enter(v);return true}
  if(cmd==='segment'||cmd==='resetBiz'){
   if(cmd==='resetBiz')view[page()+'Query']=''
   view[page()+'Filter']=v||'all';repaint();return true
  }
  if(cmd==='person'&&authors[i]){go('author:'+i);return true}
  if(cmd==='star'&&authors[i]){d.stars=d.stars.includes(i)?d.stars.filter(j=>j!==i):[...d.stars,i];if(save(d))repaint(main.scrollTop);return true}
  if(cmd==='begin'){d.brief.authorIndex=Number.isInteger(i)&&authors[i]?i:0;if(!save(d))return true;if(firstBrand()&&!debut().published){enter('setup');return true}if(firstBrand()&&debut().published){d.brief.i=debut().i;if(!save(d))return true}enter('offer');return true}
  if(isMuse(i)){
   if(cmd==='inspect'){go('item:'+i);return true}

   if(cmd==='pause'){if(exchange.matches(i)){exchange.handle('pair:card:'+i);return true}const stop=paused(d,i);for(const n of mcItems().filter(j=>mcFamily(j)===mcFamily(i))){if(d.access)delete d.access[n];d.paused=d.paused.filter(j=>j!==n);if(!stop)d.paused.push(n)};if(save(d))repaint(main.scrollTop);return true}
   if(cmd==='choose'){d.brief.i=i;if(save(d)){view.peopleQuery='';view.peopleFilter='all';enter('people')}return true}
  }
  if(cmd!=='invite')return false
  const form=main.querySelector('#bizForm')
  if(!form)return true
  const f=readBrief(form)
  function error(field,text){form.querySelector('p').textContent=text;form.elements.namedItem(field)?.focus();return true}
  if(!isMuse(f.i))return error('item','Выберите товар MUSE')
  if(skus[f.i]?.removed||skus[f.i]?.ended)return error('item','Карточка недоступна')
  if(!f.task)f.task=invitation(f.i)
  const previous=Object.values(d.threads).find(x=>mcFamily(x.i)===mcFamily(f.i)&&(x.authorIndex??0)===f.authorIndex&&(!x.name||x.authorIndex!=null)&&
    (x.type==='sample'&&active(x)||x.type==='offer'&&(x.phase==='offered'||x.phase==='accepted'&&(!x.invitesSample&&!f.invitesSample||x.invitesSample&&!x.sampleKey))))
  if(previous){
   form.querySelector('p').innerHTML='Уже есть предложение или заявка на эту вещь. '+dual('thread:'+previous.id,'Открыть диалог','trText')
   return true
  }
  if(f.invitesSample&&!skuSizes(f.i).some(z=>capacity(d,f.i,z).available))return error('item','Нет доступных вариантов для теста')
  const offer=thread(d,'o'+d.next++,'offer',f.i,'offered')
  if(f.authorIndex)offer.name=authors[f.authorIndex]
  Object.assign(offer,f)
  event(offer,'brand',f.task.trim())
  delete d.brief
  view.page='inbox';view.brandFilter='all';showThread(d,offer.id);return true
 }

 const view={group:'published',sample:0,author:'',brand:'',edit:null,confirm:null,filter:'all',brandFilter:'all',fromY:0}
 const channel=()=>route==='studio:brand'?'brand':'author'
 const seeds=posts.map(p=>p[2])
 const hidden=new Set()
 const visible=id=>!hidden.has(id)
 const isMuse=i=>goods[i]?.[0]===0
 const mine=id=>posts[id]?.[0]===0
 const dual=(key,text,c='trSoft')=>btn('make:'+key,text,c)
 const pill=(a,label,on)=>section(a,label,on)
 const phases={offered:'Ждёт ответа',accepted:'Товар добавлен',done:'Опубликовано',pending:'На рассмотрении',approved:'Одобрено',sent:'В пути',received:'Получен',cancelled:'Отозван',declined:'Отказ',ready:'Карточка доступна',published:'В ленте',archive:'В архиве',deleted:'Удалено'}
 const active=t=>t&&['pending','approved','sent'].includes(t.phase)
 const liveSample=(d,i)=>Object.values(d.threads).find(t=>!t.name&&t.type==='sample'&&mcFamily(t.i)===mcFamily(i)&&active(t))
 const unread=(d,r)=>{const policy=offerPolicy(d);return Object.values(d.threads).some(t=>t.unread===r&&canSeeThread(t,r)&&!(r==='author'&&policy(t)?.concealed))}
 function invitation(i){return 'Предлагаем товар «'+goods[i][1]+'». Если хотите узнать о нём больше, напишите нам.'}
 function normalize(d){
  // Keep conversations and product choices. Old placement prices are not commission terms.
  if(d.offerRules)delete d.offerRules.min
  if(d.brief){delete d.brief.fee;delete d.brief.days;delete d.brief.format}
  for(const t of Object.values(d.threads||{})){
   if(t.type!=='offer')continue
   delete t.fee;delete t.days;delete t.format
   if(examples&&/^preview[0-9]+$/.test(t.id)&&goods[t.i]&&t.lines[0]?.[0]==='brand'){
    t.task=invitation(t.i);t.lines[0][1]=t.task
   }
  }
  d.paused??=[];d.stars??=[];d.brief??={i:0,task:''}
  d.edits??={};d.forms??={};d.threads??={};d.next??=1
  if(!d.threads.welcome)d.threads.welcome={id:'welcome',type:'card',i:0,phase:'ready',at:0,lines:[['brand','Карточка голубой рубашки доступна. Если хотите снять примерку, запросите образец.']]}
  for(const [i,status] of Object.entries(d.requests)){
   if(!isMuse(+i))continue
   if(status==='pending'&&approved(d,+i)){d.requests[i]='ready';cardEvent(d,+i,'ready')}
   else if(!d.threads['c'+i])cardEvent(d,+i,status)
  }
  for(const t of Object.values(d.threads)){
   if(t.type==='offer'&&t.post!=null){
    const e=d.edits[t.post]
    t.phase=e?.deleted?'deleted':e?.hidden?'archive':'done'
   }
  }
  return d
 }
 const profileOnly=new Set()
 const inFeed=id=>!profileOnly.has(id)
 function syncPosts(d){
  profileOnly.clear();d.logs.forEach((post,n)=>{if(post.placement==='profile')profileOnly.add(base+n)})
  hidden.clear();tagHistory=d.box?.changes||[]
  for(let id=0;id<base;id++)if(mine(id)){
   posts[id][2]=d.edits[id]?.caption??seeds[id]
   posts[id][3]=liveItems(d,id).slice()
  }
  for(const [id,e] of Object.entries(d.edits))if(e.hidden||e.deleted)hidden.add(+id)
 }
 function thread(d,id,type,i,phase){
  const t=d.threads[id]??={id,type,i,lines:[]}
  t.phase=phase;return t
 }
 function event(t,by,text){
  t.lines.push([by,text,Date.now()]);t.at=Date.now();t.unread=by==='brand'?'author':'brand'
 }
 function cardEvent(d,i,phase){
  if(!isMuse(i))return
  const t=thread(d,'c'+i,'card',i,phase)
  event(t,phase==='ready'?'brand':'author',phase==='ready'?'Карточка передана. Можно добавить товар в публикацию.':phase==='pending'?'Запрашиваю карточку для рекомендации.':'Запрос карточки отозван.')
 }
 function publishNotice(d,id,text){
  const items=id<base?posts[id][3]:d.logs[id-base]?.items
  if(!items?.some(isMuse))return
  const offer=d.threads[d.logs[id-base]?.offer]
  if(offer&&offer.post===id&&id<d.logs.length+base&&text!=='Публикация вышла в ленте')event(offer,'author',text)
  const e=d.edits[id]
  if(offer&&offer.post===id)offer.phase=e?.deleted?'deleted':e?.hidden?'archive':'done'
  const t=thread(d,'p'+id,'post',items.find(isMuse),e?.deleted?'deleted':e?.hidden?'archive':'published')
  t.post=id;event(t,'author',text)
 }
 function library(d){
  const group=view.group,pins=d.pins||[]
  const list=[...d.logs.map((_,i)=>base+i).reverse(),...(applicant?[]:feedOrder.filter(mine))].filter(id=>!d.edits[id]?.deleted&&(group==='archive')===hidden.has(id)&&(group!=='clips'||isClip(id)))
  sorted(list,pins)
  let html='<h2 class="bioSr">Мои публикации</h2><div class="profileTabs bioTabs">'+[['published','Все'],['clips','Ролики'],['drafts','Черновики'],['archive','Архив']].map(([k,t])=>pill('group:'+k,t,k===group)).join('')+'</div>'
  if(group==='drafts'){
   const drafts=['photo','video'].filter(k=>d.drafts[k])
   return html+(drafts.map(k=>{
    const v=d.drafts[k]
    return '<div class="trRow">'+(cache.has(v.file)?'<img class="photo" alt="" src="'+cache.get(v.file).cover+'">':scene(v.sample))+'<div><b>'+(k==='photo'?'Пост':'Видео')+'</b><p>'+esc(v.caption||'Без подписи')+'</p>'+dual('draft:'+k,'Продолжить','trText')+'</div></div>'
   }).join('')||'<p>Здесь появятся ваши незавершённые посты и видео.</p>'+dual('create','Создать публикацию','cta'))
  }
  return html+(list.length?'<div class="postGrid bioGrid">'+list.map((id,n)=>{
   const clip=isClip(id),text=posts[id][2],m=posts[id][3].some(isMuse),arch=hidden.has(id)
   const open=view.edit===id,editing=view.confirm===id
   const pinned=pins.includes(id),label=(pinned?'Закреплено. ':'')+(clip?'Ролик. ':'Пост. ')+text
   return btn('make:manage:'+id,scene(id)+(clip?icon('content'):'')+(pinned?pinMark:''),'trPost tile',label).replace('<button','<button aria-expanded="'+open+'"')+
    (open?'<div class="trTools bioTools" style="grid-row:'+(Math.floor(n/3)+2)+'"><div class="bioLine"><b>'+(clip?'Ролик':'Пост')+(!inFeed(id)?' · Только профиль':'')+'</b>'+ico('make:manage:'+id,'close','Свернуть')+'</div>'+(arch?
      dual('restore:'+id,inFeed(id)?'Вернуть в ленту':'Вернуть в профиль')+(id>=base?dual('destroy:'+id,editing?'Подтвердить удаление':'Удалить','trDanger'):''):
      '<label>Подпись<textarea id="trCaption" maxlength="300">'+esc(text)+'</textarea></label>'+(id>=base?'<label>Где показывать<select id="postPlace" class="cutPlacement"><option value="feed">Лента и профиль</option><option value="profile" '+(!inFeed(id)?'selected':'')+'>Только профиль</option></select></label>':'')+dual('revise:'+id,'Сохранить','cta')+dual('pinPost:'+id,pinned?'Открепить':'Закрепить в профиле')+dual('archive:'+id,'В архив')+(m?dual('discuss:'+id,'Обсудить с MUSE','trText'):'')+dual('view:'+id,'Посмотреть','trText'))+'<small role="status">'+(editing?'Файл и подпись будут удалены с устройства.':'')+'</small></div>':'')
  }).join('')+'</div>':'<p class="bioEmpty">'+(group==='clips'?'Здесь появятся ваши ролики.':group==='archive'?'В архиве пока нет публикаций.':'У вас пока нет публикаций.')+'</p>')
 }
 const sampleVersion='trial-1'
 function sampleTerms(version){
  return '<div class="scTerms trialTerms">'+
   '<b>'+(version===sampleVersion?'Условия заявки':'Ранее созданная заявка')+'</b>'+
   (version===sampleVersion?'Оплата и компенсация пока не настроены. ':'Условия при создании не фиксировались. ')+
   'Деньги не списываются, товар не отправляется. Публикация по желанию.'+
   '<details><summary>Получение и возврат'+icon('down')+'</summary>После одобрения можно выбрать пункт выдачи. Пока не определено, остаётся ли вещь у блогера, кто оплачивает пересылку и в какой срок возможен возврат.'+
   '<b>Брак или не подошёл размер</b>После получения сообщите о проблеме в этой заявке. Бренд увидит сообщение в переписке.</details></div>'
 }
 function sampleForm(d){
  const i=view.sample,f=d.forms[i]||{},hasSize=!!purchase.sizeOf(i)
  const fit=f.fit||boxState().options?.size
  const variants=mcItems().filter(x=>mcFamily(x)===mcFamily(i)&&availableSample(d,x))
  const colors=variants.length>1?'<div class="spGroups"><b>Цвет</b><div>'+variants.map(x=>'<button data-a="make:pickShade:'+x+'" aria-pressed="'+(x===i)+'">'+esc(color(x))+'</button>').join('')+'</div></div>':''
  return '<div class="trTitle">'+ico('make:toItems','back','Назад')+'<h2>Запрос образца</h2></div><div class="crProduct">'+product(i)+'</div>'+
   colors+'<form id="trForm"><p>Вариант · '+esc(spec[i][0])+'</p>'+(hasSize?'<h3>Размер</h3><div class="trSizes">'+skuSizes(i).map(s=>'<label><input type="radio" name="fit" value="'+s+'" '+(fit===s&&capacity(d,i,s).allowed?'checked ':'')+(!capacity(d,i,s).allowed?'disabled':'')+'><span>'+s+'</span></label>').join('')+'</div>':'')+
   '<label>Комментарий · по желанию<textarea name="note" rows="2" maxlength="320" placeholder="Например, вопрос о размере">'+esc(f.note||'')+'</textarea></label>'+sampleTerms(sampleVersion)+'<p role="status"></p>'+dual('submitSample:'+i,'Сохранить заявку','cta')+'</form>'
 }
 function formValue(form){
  const v=new FormData(form)
  return {fit:v.get('fit')||'',note:String(v.get('note')||'').trim()}
 }
 function decisionText(t){
  return ({later:'Решить позже',skip:'Без рекомендации',draft:'Перешли к созданию публикации'})[t.decision]||'Решите, хотите ли рекомендовать товар'
 }
 function sampleControls(t,b,button){
  let html=''
  if(t.phase==='approved'&&t.place==null){
   html+=b?'<p>Блогер выбирает пункт выдачи.</p>':'<label class="scPlace">Пункт выдачи<select id="scPlace"><option value="">Выберите пункт</option>'+points.map((v,i)=>'<option value="'+i+'">'+esc(v)+'</option>').join('')+'</select></label>'+button('choosePoint','Подтвердить пункт','cta')
  }
  if(t.phase==='sent'){
   if(t.issue)html+='<p>Уточните детали в переписке.</p>'+button('resolveIssue','Проблема решена')
   else if(!b)html+=button('reportIssue','Проблема с доставкой')
  }
  if(!b&&t.phase==='received'){
   html+='<p>'+decisionText(t)+'</p>'
   if(!problem(t.i))html+=button('compose','Рекомендовать','cta')
   else html+='<small>'+esc(problem(t.i))+'</small>'
   if(t.decision!=='later')html+=button('later','Решить позже')
   if(t.decision!=='skip')html+=button('skip','Не рекомендовать')
   if(!t.productIssue)html+='<details class="trialHelp"><summary>Проблема с товаром'+icon('down')+'</summary>'+button('fitIssue','Не подошёл размер')+button('defectIssue','Есть повреждение')+'</details>'
  }
  if(t.phase==='received'&&t.productIssue)html+='<p>'+esc(t.productIssue)+' · обсудите решение в переписке.</p>'+button('closeProductIssue','Проблема решена')
  return html
 }
 function threadExtras(cmd,t,d,r){
  if(!t||view[r]!==t.id)return false
  const b=r==='brand'
  if(!b&&cmd==='saveOffer'&&t.type==='offer'){
   t.pinned=!t.pinned
  }else if(cmd==='discuss'){
   main.querySelector('#trReply')?.focus();return true
  }else if(t.type!=='sample')return false
  else if(!b&&['fitIssue','defectIssue'].includes(cmd)&&t.phase==='received'&&!t.productIssue){
   t.productIssue=cmd==='fitIssue'?'Не подошёл размер':'Есть повреждение'
   event(t,r,t.productIssue+'. Подскажите, что делать с образцом.')
  }else if(cmd==='closeProductIssue'&&t.phase==='received'&&t.productIssue){
   t.productIssue='';event(t,r,'Вопрос по образцу решён.')
  }else if(cmd==='choosePoint'&&!b&&t.phase==='approved'&&t.place==null){
   const el=main.querySelector('#scPlace')
   if(!el?.value||!points[+el.value]){warn('Выберите пункт выдачи');el?.focus();return true}
   t.place=+el.value;event(t,r,'Пункт выдачи выбран · '+points[t.place])
  }else if(cmd==='reportIssue'&&!b&&t.phase==='sent'&&!t.issue){
   t.issue=true;event(t,r,'Возникла проблема с доставкой. Нужна помощь.')
  }else if(cmd==='resolveIssue'&&t.phase==='sent'&&t.issue){
   t.issue=false;event(t,r,'Проблема с доставкой решена.')
  }else if(['later','skip'].includes(cmd)&&!b&&t.phase==='received')t.decision=cmd
  else return false
  if(save(d))repaint(main.scrollTop)
  return true
 }
 function rememberSampleOrigin(){
  if(tab==='items'||tab==='sample'&&view.sampleFrom==='items')view.sampleOrigin={y:tab==='items'?main.scrollTop:view.fromY}
 }
 function returnToSamples(){
  const from=view.sampleOrigin
  view.author='';view.sampleOrigin=null;tab='items'
  glRefresh(from.key||'',from.y,-1);return true
 }
 function caption(t){return (t.type==='offer'?offerKind(t):t.type==='post'?'Публикация':t.type==='sample'?'Образец':'Карточка')+' · '+goods[t.i][1]}
 const keyFilter=r=>r==='brand'?'brandFilter':'filter'
 function inbox(d,r='author'){
  const filter=view[keyFilter(r)],policy=offerPolicy(d),all=Object.values(d.threads).filter(t=>canSeeThread(t,r)&&!(r==='author'&&policy(t)?.concealed)).sort((a,b)=>b.at-a.at)
  const opened=all.find(t=>t.id===view[r])
  if(opened)return threadBody(opened,r)
  const rows=all.filter(t=>filter==='all'||(filter==='new'?t.unread===r:filter===t.type))
  const mailPage=view[r+'MailPage']??={index:0},pager=pageControls(mailPage,rows.length,'mailStep')
  return '<h2>Входящие</h2><div class="crFilters trFilters bzFilters">'+[['all','Все'],['new','Новые'],['sample','Образцы'],['post','Посты'],['offer','Предложения']].map(([k,n])=>pill('filter:'+k,n,filter===k)).join('')+'</div>'+
   pager+(rows.slice(mailPage.index*queueSize,(mailPage.index+1)*queueSize).map(t=>'<button class="trMail" data-a="make:thread:'+t.id+'">'+pic(t.i)+'<span><b>'+(t.unread===r?'<i></i>':'')+esc(caption(t))+'</b><small>'+(r==='brand'?'Анна':esc(brands[goods[t.i][0]]))+' · '+(t.type==='sample'?sampleStatus(t):r==='author'&&t.phase==='offered'?'Входящее':phases[t.phase])+'</small><span>'+esc(t.lines.at(-1)[1])+'</span></span>'+icon('forward')+'</button>').join('')||'<p>Здесь пока нет сообщений.</p>'+dual('filter:all','Все сообщения'))+pager 
 }
 function threadBody(t,r){
  const b=r==='brand',k=t.id,s=t.phase,sample=t.type==='sample'
  const button=(cmd,text,style='trSoft')=>dual(cmd+':'+k,text,style)
  let controls=t.type==='offer'?offerActions(t,b,button):''
  if(s==='pending'&&b)controls+=(sample?button('accept','Одобрить образец','cta'):dual('approve:'+t.i,'Передать карточку','cta'))+button('decline','Отказать с причиной','trDanger')
  if(!b&&(s==='pending'||s==='approved'))controls+=button('cancelThread','Отозвать запрос','trDanger')
  if(b&&s==='approved'&&t.place!=null)controls+=button('ship','Отметить отправку','cta')
  if(b&&sample&&s==='sent'&&!t.delivered&&!t.issue)controls+=button('delivered','Отметить доставку','trSoft')
  if(!b&&s==='sent'&&t.delivered&&!t.issue)controls+=button('receive','Подтвердить получение','cta')
  if(sample)controls+=sampleControls(t,b,button)
  if(!b&&s==='ready')controls+=button('compose','Создать с товаром','cta')
  if(!b&&sample&&['declined','cancelled'].includes(s)&&(!paused(data(),t.i)||liveSample(data(),t.i)))controls+=dual('sample:'+t.i+':order','Запросить снова')
  if(!b&&t.type==='card'&&t.i===0){
   const state=data(),live=liveSample(state,t.i)
   controls+=live?dual('thread:'+live.id,'К заявке на образец'):paused(state,t.i)?'<small>Выдача образцов на паузе</small>':dual('sample:0:order','Запросить образец')
  }
  if(t.type==='post'&&s==='published')controls+=dual('view:'+t.post,'Открыть публикацию','cta')
  return '<div class="trTitle">'+ico('make:threads','back',inQueue(r)?'Вернуться к задачам':!b&&view.sampleOrigin?'Назад к товарам':'Ко всем сообщениям')+'<h2>'+(b?esc(t.name||'Анна Миронова'):esc(brands[goods[t.i][0]]))+'</h2></div>'+
   '<div class="trSubject">'+pic(t.i)+'<div><b>'+esc(caption(t))+'</b><small>'+(sample?sampleStatus(t):!b&&s==='offered'?'Входящее':phases[s])+'</small></div></div>'+
   (b?flowInfo(data(),t):'')+(t.type==='offer'?offerNote(t,b):'')+
   (sample?'<p>'+esc([spec[t.i][0],t.fit,points[t.place]].filter(Boolean).join(' · '))+'</p>'+(t.snapshot?'<p>На момент заявки · '+esc(t.snapshot.code)+' · '+price(t.snapshot.price)+'</p>':'')+sampleTerms(t.terms):'')+
   '<div class="trHistory">'+t.lines.map(([actor,txt,time])=>'<div class="'+(actor===r?'own':'')+'"><small>'+(actor===r?'Вы':actor==='brand'?esc(brands[goods[t.i][0]]):esc(t.name||'Анна'))+(time?' · '+new Date(time).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'')+'</small><p>'+esc(txt)+'</p></div>').join('')+'</div>'+
   (s==='deleted'?'':'<div class="trReply"><textarea aria-label="Сообщение" id="trReply" maxlength="400" rows="1" placeholder="Написать сообщение">'+esc(t[r+'Draft']||'')+'</textarea>'+ico('make:send:'+k,'up','Отправить сообщение')+'</div>')+'<small role="status"></small><div class="trControls">'+controls+'</div>'
 }
 function brand(){return '<section id="wsReview" class="creator trInbox">'+inbox(data(),'brand')+'</section>'}
 function bindTrio(){
  bindBrand();bindQueue();bindFlow();if(channel()==='brand'){outBind();mcBind()}
  const currentData=data(),opened=currentData.threads[view[channel()]];if(main.querySelector('.trHistory')&&opened?.unread===channel()){opened.unread='';save(currentData)}
  const form=main.querySelector('#trForm'),reply=main.querySelector('#trReply'),r=channel(),key=view[r]
  if(form){
   form.onsubmit=e=>e.preventDefault()
   form.oninput=()=>{const d=data();d.forms[view.sample]=formValue(form);form.querySelector('[role=status]').textContent=save(d)?'':'Не удалось сохранить'}
  }
  if(reply)reply.oninput=()=>{
   const d=data(),t=d.threads[key]
   if(t){t[r+'Draft']=reply.value;if(!save(d))warn('Не удалось сохранить')}
  }
 }
 function warn(text){
  const s=main.querySelector('#trForm [role=status],.trReply + small,.trTools [role=status]')
  if(s)s.textContent=text
 }
 function repaint(y=0){
  go(route,true,y,0)
  if(channel()==='brand')requestAnimationFrame(()=>main.querySelector('#wsReview')?.scrollIntoView({block:'start'}))
 }
 function showThread(d,id){
  const r=channel(),t=d.threads[id]
  if(!t)return
  if(t.unread===r)t.unread=''
  if(!save(d))return
  if(r==='author'&&t.type==='sample'){
   rememberSampleOrigin()
   if(view.sampleOrigin)view.sampleOrigin.key=boxState().page==='card'?'sample:'+t.i+':order':'thread:'+id
   if(tab==='sample'&&view.sampleFrom==='tasks')tab='tasks'
  }
  view[r]=id
  if(!inQueue(r)){if(r==='author'){tab='mail';message=''}else view.page='inbox'}
  repaint()
 }
 function brandBack(){if(page()==='sku'&&mcState().i!=null){mcAction('back',null,data());return true}if(page()==='flow'){flowAction('back',null,data());return true}if(page()==='metrics'){mxAction('back');return true}if(inQueue('brand'))return view.brand?returnTasks('brand'):leaveTasks('brand');if(page()!=='home'&&!(page()==='inbox'&&view.brand)){enter('home');return true}if(!view.brand)return false;view.brand='';repaint();return true}
 function homeReturn(){
  view.resultId=null
  tab='home';message='';redraw(view.overviewY||0,-1)
  requestAnimationFrame(()=>main.querySelector('[data-a="make:'+CSS.escape(view.overviewFrom||'analytics')+'"]')?.focus({preventScroll:true}))
 }
 function closeView(){
  if(tab==='create')return captureBack()
  if(tab==='items'&&glReturn())return true
  if(tab==='home'&&view.swap){issueAction('swapCancel',null,data());return true}
  if(tab==='home'&&view.issue!=null){issueAction('issue',view.issue,data());return true}
  if(tab==='tasks'){
   const s=queueState('author')
   if(s.editRules)return finishRules()
   if(view.author)return returnTasks('author')
   if(s.concealed)return offerActionsInQueue('visibleOffers',s)
   message='';return leaveTasks('author')
  }
  if(tab==='stats'){homeReturn();return true}
  if(tab==='mail'&&view.author&&view.sampleOrigin)return returnToSamples()
  if(tab==='mail'&&view.author){view.author='';redraw(0);return true}
  if(tab==='sample'){tab=['mail','tasks'].includes(view.sampleFrom)?view.sampleFrom:'items';redraw(view.fromY,-1);return true}
  if(tab==='mine'&&view.edit!==null){view.edit=view.confirm=null;redraw();return true}
  return false
 }
 function handle(a,cmd,v,d){
  const i=Number(v),r=channel(),b=r==='brand',t=d.threads[v]
  if(threadExtras(cmd,t,d,r))return true
  if(b&&page()==='flow'&&cmd==='thread'&&t){flowAction('thread',v,d);return true}
  if(!b&&cmd==='threads'&&tab==='mail'&&view.sampleOrigin)return returnToSamples()
  if(!b&&tabs.includes(cmd))view.sampleOrigin=null
  if(queueActions(cmd,v,d,r))return true
  if(business(cmd,v,d))return true
  if(cmd==='mail'&&!b||b&&cmd==='biz'&&v==='inbox')view[r+'MailPage']={index:0}
  if(cmd==='mail'&&!b)view.filter='all'
  if(cmd==='mailStep'){const p=view[r+'MailPage']??={index:0};p.index+=+v;repaint();return true}
  if(cmd==='filter'){view[r+'MailPage']={index:0};view[keyFilter(r)]=v;view[r]='';repaint();return true}
  if(cmd==='threads'){view[r]='';repaint();return true}
  if(cmd==='thread'&&t){if(tab==='items'&&t.type==='offer')view.sampleOrigin={y:main.scrollTop};showThread(d,v);return true}
  if(cmd==='view'&&visible(i)&&mine(i)){go((isClip(i)?'video:':'post:')+i);return true}
  if(['send','decline','accept','ship','delivered','receive','cancelThread','compose'].includes(cmd)){
   if(!t||view[r]!==v||t.phase==='deleted')return true
   const note=main.querySelector('#trReply')?.value.trim()
   if(cmd==='send'||cmd==='decline'){
    if(!note){warn(cmd==='send'?'Напишите сообщение':'Укажите причину отказа в сообщении');main.querySelector('#trReply')?.focus();return true}
    if(cmd==='decline'){
     if(!b||t.phase!=='pending')return true
     t.phase='declined'
     if(t.type==='card')delete d.requests[t.i]
    }
    t[r+'Draft']='';event(t,r,(cmd==='decline'?'Отказ. ':'')+note)
   }else if(!b&&cmd==='cancelThread'&&['pending','approved'].includes(t.phase)){
    t.phase='cancelled';if(t.type==='card')delete d.requests[t.i]
    event(t,r,'Запрос отозван.')
   }else if(cmd==='compose'&&!b&&['ready','received'].includes(t.phase)){
    if(t.type==='sample'){if(problem(t.i))return true;t.decision='draft'}
    const dr=draft(d)
    if(!d.drafts[kind])dr.items=[t.i]
    else if(!dr.items.includes(t.i))dr.items.push(t.i)
    d.drafts[kind]=dr
    if(save(d))change('create')
    return true
   }else if(t.type==='sample'){
    if(cmd==='accept'&&b&&t.phase==='pending'){
     if(!recheckCatalog()||!capacity(d,t.i,t.fit||'',null,t).allowed){warn('Нет доступного остатка на тест. Проверьте размер и лимит.');return true}
     t.phase='approved';event(t,r,'Образец одобрен.')}
    else if(cmd==='ship'&&b&&t.phase==='approved'&&t.place!=null){
     const c=capacity(d,t.i,t.fit||'')
     if(!recheckCatalog()||c.physical-c.reserved<c.held){warn('Перед отправкой сверьте остаток.');return true}
     const sku=mcSku(t.i);sku.stock[t.fit||'']--
     if(sku.stock[t.fit||'']<0)return true
     const old=skuRaw
     try{vault.local.setItem(skuKey,JSON.stringify({...skus,[t.i]:sku}))}catch{warnStorage();return true}
     t.issued=true;t.phase='sent';event(t,r,'Образец отправлен.')
     if(!save(d)){if(old==null)vault.local.removeItem(skuKey);else vault.local.setItem(skuKey,old);return true}
     restoreWatch();repaint();return true}
    else if(cmd==='delivered'&&b&&t.phase==='sent'&&!t.delivered&&!t.issue){
     t.delivered=true;event(t,r,'Образец доставлен. Подтвердите получение, когда заберёте его.')
    }
    else if(cmd==='receive'&&!b&&t.phase==='sent'&&t.delivered&&!t.issue){
     t.phase='received';keepItem(d,t.i);event(t,r,'Образец получен.')
     if(d.requests[t.i]==='pending'){d.requests[t.i]='ready';cardEvent(d,t.i,'ready')}
    }else return true
   }else return true
   if(save(d)){repaint();requestAnimationFrame(()=>main.querySelector('.trHistory')?.lastElementChild?.scrollIntoView({block:'center'}))}
   return true
  }
  if(b)return false
  if(tabs.includes(cmd)){if(inQueue('author')){view.author='';queueState('author').editRules=false;message=''}view.edit=view.confirm=null;if(cmd==='mine')view.group='published';if(cmd==='mail')view.author='';return false}
  if(cmd==='pickShade'&&tab==='sample'&&mcFamily(i)===mcFamily(view.sample)&&availableSample(d,i)){
   view.sample=i;redraw(0);return true
  }
  if(cmd==='sample'&&a.endsWith(':order')&&exchange.matches(i)){exchange.handle('pair:card:'+i);return true}
  if(cmd==='sample'&&a.endsWith(':order')&&isMuse(i)){
   const current=liveSample(d,i)
   if(current)showThread(d,current.id)
   else if(problem(i,true)){message='Образец сейчас недоступен';redraw(0)}
   else if(!availableSample(d,i)){message=sampleReason(d,i);redraw(0)}
   else{const from=d.threads[view.author];view.fromOffer=from?.type==='offer'&&from.i===i&&['accepted','offered'].includes(from.phase)?from.id:null;view.sample=i;view.fromY=main.scrollTop;view.sampleFrom=tab;change('sample')}
   return true
  }
  if(cmd==='toItems'){closeView();return true}
  if(cmd==='submitSample'&&tab==='sample'&&i===view.sample&&isMuse(i)){
   if(!recheckCatalog()){message='Цена или наличие изменились. Проверьте товар ещё раз.';redraw(0);return true}
   const f=formValue(main.querySelector('#trForm')),current=liveSample(d,i)
   if(current){showThread(d,current.id);return true}
   if(problem(i,true)){warn('Образец сейчас недоступен');return true}
   if(!availableSample(d,i)){warn(sampleReason(d,i));return true}
   if(purchase.sizeOf(i)&&(!purchase.sizes.includes(f.fit)||!stock(i,f.fit,true))){warn('Выберите доступный размер');main.querySelector('#trForm input:enabled')?.focus();return true}
   if(!capacity(d,i,f.fit).allowed){warn('Этот вариант недоступен для теста. Выберите другой.');return true}
   const req=thread(d,'s'+d.next++,'sample',i,'pending')
   const from=inviteFor(d,i)||d.threads[view.fromOffer]
   if(from?.type==='offer'&&mcFamily(from.i)===mcFamily(i)&&!from.sampleKey&&['accepted','offered'].includes(from.phase)){
    req.invited=!!from.invitesSample;from.sampleKey=req.id;from.phase='accepted';req.lines=from.lines.slice()
   }
   view.fromOffer=null
   Object.assign(req,f,{snapshot:{price:itemRate(i,f.fit),color:color(i),code:mcCode(i,f.fit),version:skus[i]?.revision||'base'},terms:sampleVersion,due:Date.now()+48*3600000});event(req,r,'Запрашиваю образец.'+(f.note?' '+f.note:''))
   delete d.forms[i];view.filter='all';showThread(d,req.id);return true
  }
  if(tab!=='mine')return false
  if(cmd==='group'){view.group=v;view.edit=view.confirm=null;redraw(0);return true}
  if(cmd==='draft'&&d.drafts[v]){kind=v;change('create');return true}
  if(!mine(i)||d.edits[i]?.deleted)return false
  if(cmd==='manage'){
   view.edit=view.edit===i?null:i;view.confirm=null;redraw()
   requestAnimationFrame(()=>main.querySelector('.bioTools')?.scrollIntoView({block:'nearest'}))
   return true
  }
  if(cmd==='pinPost'&&view.edit===i&&!hidden.has(i)){
   const pins=d.pins||[],was=pins.includes(i)
   if(!was&&pins.length>=3){warn('Уже закреплены три публикации. Сначала открепите одну.');return true}
   d.pins=was?pins.filter(id=>id!==i):[i,...pins]
   if(save(d)){view.edit=null;message=was?'Публикация откреплена':'Публикация закреплена';redraw(0)}
   return true
  }
  if(view.edit!==i)return false
  const edit=d.edits[i]??={}
  let notice,file
  if(cmd==='discuss'){
   if(!d.threads['p'+i])publishNotice(d,i,'Хочу обсудить публикацию.')
   showThread(d,'p'+i);return true
  }
  if(cmd==='revise'){
   const text=main.querySelector('#trCaption')?.value.trim()
   if(!text){warn('Добавьте подпись');return true}
   if(i<base)edit.caption=text
   else{d.logs[i-base].caption=text;d.logs[i-base].placement=qx('#postPlace')?.value==='profile'?'profile':'feed'}
   notice=i>=base?'Публикация обновлена':'Подпись обновлена'
  }else if(cmd==='archive'||cmd==='restore'){
   if(cmd==='archive')d.pins=d.pins?.filter(id=>id!==i)
   edit.hidden=cmd==='archive';notice=edit.hidden?'Публикация в архиве':inFeed(i)?'Публикация возвращена в ленту':'Публикация возвращена в профиль'
  }else if(cmd==='destroy'&&i>=base&&edit.hidden){
   if(view.confirm!==i){view.confirm=i;redraw();return true}
   edit.deleted=true;const log=d.logs[i-base];file=keysOf(log);delete log.file;delete log.cuts;delete log.cues;delete log.headline;log.caption=''
   notice='Публикация удалена'
  }else return false
  publishNotice(d,i,notice)
  if(save(d)){if(file){assetMap.delete(i);cleanSources(file)}load();view.edit=view.confirm=null;message=notice;redraw(0)}
  return true
 }
 function requestCount(d){return ids.filter(i=>liveSample(d,i)||d.requests[i]==='pending').length}
 window.addEventListener('storage',e=>{
  if(e.key!==shoppingKey+'.'+deskStorage||!workspace.allowed('author'))return
  load()
  if(route==='studio:brand'||route==='studio:author'&&['home','tasks','mail','mine','items'].includes(tab)){
   if(main.querySelector('#offerRules,.flPlan[data-dirty]')||dlg.open&&route==='studio:brand')return;else if(main.querySelector('#taskQuery:focus'))main.querySelector('#taskQuery').refreshRows?.();else if(!main.querySelector('input:focus,textarea:focus,#trCaption'))go(route,true,main.scrollTop,0)
  }
 })

 // Both desks read one illustrative order cohort. Samples and device purchases never enter it.
 const outBtn=(k,v,c='outLink')=>dual('out:'+k,v,c)
 function profileLines(){
  return demoEntries(true,0).filter(r=>validCredit(r.c,{id:r.item})).map(r=>{
   const c=r.c,a=c.author??-1,post=c.post??-1
   return {id:post,author:a,i:r.item,sold:r.received,qty:r.qty,back:r.back,held:r.held,voided:r.voided,
    name:post<0?'':(c.video?'Ролик':'Публикация')+' №'+(post+1),kind:c.kind,creditSource:c,created:r.created,
    amount:Math.round(r.turnover*100),orders:1,commission:Math.round(r.commission*100)}
  })
 }
 function linkedLines(){
  const room=exchange.live()
  if(!room?.sales||room.role!=='brand')return []
  return Object.values(room.sales).map(l=>({
   id:-1,i:l.i,author:0,linked:true,sold:l.received,qty:l.qty,held:l.held,back:l.back,
   amount:Math.round(l.price*100)*l.received,commission:l.fee,orders:1
  }))
 }
 function resultTable(model,details=false,actual=null){
  const local=actual!==null,x=mxState(true),key=x.group||'sku',rows=local?actual:model.s.items.filter(t=>t.orders)
  const groups={sku:'Товары',author:'Блогеры',post:'Публикации'}
  const eligible=rows.filter(r=>key==='sku'||(r.author>=0&&(key==='author'||r.id>=0)))
  const sum=(items,k)=>items.reduce((n,l)=>n+(l[k]||0),0)
  const buckets=new Map()
  for(const l of eligible){
   const id=key==='author'?l.author:key==='sku'?l.i:l.id
   if(!buckets.has(id))buckets.set(id,[])
   buckets.get(id).push(l)
  }
  const ranked=[...buckets].map(([id,items])=>({id,items,amount:sum(items,'amount'),sold:sum(items,'sold'),back:sum(items,'back')}))
   .filter(t=>details||t.amount>0).sort((a,b)=>b.amount-a.amount||b.sold-a.sold||a.id-b.id)
  const buttons=Object.entries(groups).map(([k,label])=>mxChoice('group',k,label,key===k)).join('')
  const skipped=sum(rows,'amount')-sum(eligible,'amount')
  const linked=local&&actual.some(r=>r.linked)
  const heading=linked?'Переданные продажи':local?'Покупки профиля':details?'Источники продаж':'Что приносит продажи'
  const idBase=(local?'orders':'period')+key
  const cards=ranked.slice(0,details||local?ranked.length:3).map(({id,items,amount,sold,back})=>{
   const sku=key==='sku',author=key==='author',title=sku?goods[id][1]:author?authors[id]:items[0].name
   const valid=key==='post'&&posts[id]&&posts[id][0]===items[0].author&&visible(id)&&!isBlocked(items[0].author)&&(!local||!items[0].creditSource.uid||items[0].creditSource.uid===posts[id].uid)
   const image=sku?reportPhoto(id):author?img(faces[id],'ava'):valid?reportCover(id):icon('content')
   const closed=sold+back,rate=closed?mxPct(sold*100/closed)+'%':'—'
   const result=author?'<p>'+(closed<3?'Пока мало данных для повторного предложения.':'Из '+closed+' вещей после возвратов у покупателей осталось '+sold+' ('+rate+').')+'</p>':''
   const products=[...new Set(items.map(r=>r.i))]
   const actions=sku?fl('variant:'+id,'Проверить размеры','soft'):author?outBtn('again:'+id,'Предложить другой товар','soft'):valid?outBtn('post:'+id,'Открыть публикацию','soft'):'<p>Публикация недоступна</p>'
   const lines=items.map(l=>'<li><span>'+esc(goods[l.i][1])+'<small>'+(l.linked?esc(authors[l.author]+' · без публикации'):l.creditSource?byName(l.creditSource):l.author<0?'Без рекомендации':esc(authors[l.author]+' · '+(l.id<0?'Витрина':l.name)))+'</small></span><span>'+l.sold+' шт.<small>'+rub(l.amount)+'</small></span></li>').join('')
   return '<details id="'+idBase+id+'" class="outRank" name="outRanks"><summary><span class="chThumb">'+image+'</span><span>'+esc(title)+'<small>Выкуплено · '+sold+' шт.</small></span><strong>'+rub(amount)+'</strong>'+icon('down')+'</summary>'+
    mxLine('Выкуплено',sold+' шт.')+mxLine('Возвраты',back+' шт.')+((sum(items,'held')+sum(items,'review'))?mxLine('На проверке',(sum(items,'held')+sum(items,'review'))+' шт.'):'')+result+'<ul>'+lines+'</ul>'+actions+
    (!sku&&products.length===1?fl('variant:'+products[0],'Проверить размеры','outLink'):'')+'</details>'
  }).join('')
  return '<section class="mxList outResults"><h3>'+heading+'</h3><small>'+(linked?'За всё время · по данным блогера':local?'За всё время · покупки в этом профиле':model.s.label)+'</small><div class="mxGroup" role="group" aria-label="Рейтинг">'+buttons+'</div>'+
   (cards||'<p>Пока нет подтверждённых продаж.</p>')+
   (details&&skipped?'<p>'+(key==='post'?'Без привязки к публикации':'Без рекомендации')+' · '+rub(skipped)+'</p>':'')+
   (!details&&!local?outBtn('all','Все результаты'+icon('forward'),'mxLink'):'')+'</section>'
 }
 function brandLeaders(model){
  const shared=linkedLines(),rows=shared.length?shared:profileLines()
  if(!rows.length)return resultTable(model)
  const actual=view.outLocal===true
  return '<div class="outChoice">'+mxChoice('source','period','За период',!actual)+mxChoice('source','profile',shared.length?'От блогера':'Покупки профиля',actual)+'</div>'+resultTable(model,actual,actual?rows:null)
 }
 function outMark(){
  const row=main.querySelector('.outRank[open]')
  if(row)view.outReturn={id:row.id,y:main.scrollTop,page:page()}
 }
 function outRestore(){
  const mark=view.outReturn
  if(!mark||mark.page!==page())return
  const row=main.querySelector('#'+CSS.escape(mark.id))
  if(!row)return
  delete view.outReturn;row.open=true
  requestAnimationFrame(()=>{main.scrollTop=mark.y;row.querySelector('summary')?.focus({preventScroll:true})})
 }
 function outAction(op,v,d){
  const id=+v
  if(op==='all'){
   const x=mxState(true)
   x.y=main.scrollTop;x.key='amount';enter('metrics')
   requestAnimationFrame(()=>main.querySelector('.outResults h3')?.scrollIntoView({block:'start'}))
   return
  }
  if(op==='post'&&posts[id]&&visible(id)){
   outMark();return go((isClip(id)?'video:':'post:')+id)
  }
  if(op==='again'&&authors[id]){
   outMark()
   const mark=view.outReturn
   const rows=mark?.id.startsWith('orders')?(linkedLines().length?linkedLines():profileLines()):mxReport(true).s.items
   const seen=new Set(rows.filter(r=>r.orders&&r.author===id).map(r=>r.i))
   const options=catalogIds().filter(i=>!seen.has(i)&&!problem(i)&&!paused(d,i))
   if(!options.length)return socialNotice('Других доступных товаров нет')
   const old=d.reoffers?.[id]
   return panel('Предложить другой товар','<div class="outProposal"><h3>'+esc(authors[id])+'</h3><label>Товар<select id="outProduct">'+options.map(i=>'<option value="'+i+'" '+(old?.i===i?'selected':'')+'>'+esc(goods[i][1])+'</option>').join('')+'</select></label><label>Сообщение<textarea id="outNote" rows="3" maxlength="400">'+esc(old?.note||'')+'</textarea></label><p>Решение о публикации остаётся за блогером.</p>'+outBtn('prepare:'+id,id===0?'К предложению':'Сохранить черновик','cta')+(id!==0?'<small>У этого автора нет подключённого кабинета.</small>':'')+'</div>')
  }
  if(op==='prepare'&&authors[id]&&dlg.open){
   const i=+dlg.querySelector('#outProduct')?.value,note=dlg.querySelector('#outNote')?.value.trim()
   if(!isMuse(i)||problem(i))return socialNotice('Проверьте доступность товара')
   d.reoffers??={};d.reoffers[id]={i,note}
   if(id===0)d.brief={i,task:note,invitesSample:false}
   if(!save(d))return
   dismissPanel()
   if(id===0)return enter('offer')
   socialNotice('Черновик предложения сохранён');return
  }
  return launchAction(op,v,d)
 }
 function stressSeed(){
  const d=seedFlow()
  for(let j=52;j<2500;j++){
   const i=[0,2,8][j%3],id='bulk'+j,at=Date.now()-j*2000
   d.threads[id]={id,i,type:'sample',phase:'pending',at,fit:['M','S','L','XS'][j%4],terms:sampleVersion,name:'Автор '+(j+1),due:at+172800000,lines:[['author','Запрашиваю образец.',at]]}
  }
  return d
 }
 const firstBrand=()=>preview==='launch'&&!exchange.live()
 const debut=()=>personalRead('brand.launch.v1',{})
 function launchEvent(type,i){
  if(!firstBrand()||!signedIn)return
  const card=debut()
  if(!card.published||i!==card.i)return
  card[type]=(card[type]||0)+1
  personalWrite('brand.launch.v1',card)
 }
 function launchPage(){
  const c=debut(),i=c.i??0
  const title=page()==='sku'?'Товары':'Главная'
  if(page()==='setup'){
   return '<div class="outStart">'+outBtn('home',icon('back')+'Назад','chReturn')+'<h2>Первая карточка</h2><form id="outForm">'+
    '<label>Модель<select name="model">'+catalogIds().map(n=>'<option value="'+n+'" '+(n===i?'selected':'')+'>'+esc(goods[n][1])+'</option>').join('')+'</select></label>'+
    '<div id="outImage">'+reportPhoto(i)+'</div>'+
    '<label>Название<input name="title" required maxlength="64" value="'+esc(c.title??goods[i][1])+'"></label>'+
    '<label>Цена, ₽<input type="number" required min="1" max="999999" name="cost" inputmode="numeric" value="'+esc(c.cost??goods[i][2])+'"></label>'+
    '<label>Количество каждого размера<input name="qty" type="number" required min="1" max="99" inputmode="numeric" value="'+esc(c.qty??1)+'"></label><small>После публикации можно изменить остатки для каждого размера.</small>'+
    '<span id="outError" role="status"></span>'+outBtn('save','Сохранить черновик','soft')+outBtn('publish','Опубликовать в профиле','cta')+'</form></div>'
  }
  const top='<div class="outStart"><h2>'+title+'</h2>'
  if(!c.published)return top+'<div class="outIntro">'+(c.draft?reportPhoto(i):icon('bag'))+'<h3>'+(c.draft?'Продолжить оформление':'Добавьте первый товар')+'</h3><p>'+(c.draft?esc(c.title||goods[i][1]):'Выберите модель, укажите цену и остатки. Затем можно предложить вещь блогеру.')+'</p>'+outBtn('create',c.draft?'Продолжить черновик':'Создать карточку','cta')+'</div></div>'
  const rows=profileLines().filter(r=>r.i===i&&r.created>=c.published)
  const orders=new Set(demoEntries(true,0).filter(r=>r.item===i&&r.created>=c.published).map(r=>r.order)).size
  const gross=rows.reduce((n,r)=>n+r.amount,0)
  return top+flowCard('variant:'+i,c.title,price(skus[i]?.price??c.cost)+' · '+article(i),i)+
   outBtn('product','Открыть карточку покупателя'+icon('forward'),'mxLink')+
   '<h3>С момента публикации</h3>'+mxLine('Просмотры',countText(c.views||0))+mxLine('Добавления в корзину',countText(c.adds||0))+mxLine('Заказы',countText(orders))+(gross?mxLine('Оборот',rub(gross))+resultTable(null,true,rows):'')+
   fl('variant:'+i,'Настроить выдачу на тест','soft')+dual('biz:people','Найти блогеров','cta')+'</div>'
 }
 function bindLaunch(){
  const form=main.querySelector('#outForm')
  if(!form)return
  form.onsubmit=e=>e.preventDefault()
  form.elements.model.onchange=()=>{
   const i=+form.elements.model.value
   form.elements.title.value=goods[i][1];form.elements.cost.value=goods[i][2]
   main.querySelector('#outImage').innerHTML=reportPhoto(i)
  }
 }
 function launchAction(op,v,d){
  if(!firstBrand())return
  if(op==='home')return enter('home')
  if(op==='create')return enter('setup')
  if(op==='product'&&debut().published)return go('item:'+debut().i)
  const form=main.querySelector('#outForm')
  if(!form||!['save','publish'].includes(op))return
  const f=form.elements,i=+f.model.value
  const c={i,title:f.title.value.trim(),cost:f.cost.value,qty:f.qty.value,draft:true}
  if(!isMuse(i)||debut().published)return
  if(op==='publish'){
   if(!form.reportValidity())return
   if(!c.title){f.title.focus();return}
   c.cost=Number(c.cost);c.qty=Number(c.qty);c.published=Date.now();c.draft=false
   if(!recheckCatalog())return socialNotice('Изменились остатки. Откройте карточку заново.')
   const next={...skus,[i]:{price:c.cost,photo:'',stock:Object.fromEntries(skuSizes(i).map(z=>[z,c.qty])),title:c.title}}
   try{vault.local.setItem(skuKey,JSON.stringify(next))}catch{return warnStorage()}
   if(!personalWrite('brand.launch.v1',c)){
    if(skuRaw==null)vault.local.removeItem(skuKey);else vault.local.setItem(skuKey,skuRaw)
    return
   }
   restoreWatch()
  }else if(!personalWrite('brand.launch.v1',c))return
  enter('home')
 }
 function syncBadge(){
  const stamp=reportTime?when(reportTime):''
  if(!connected())return offlineText()+outBtn('refresh','Попробовать снова')
  if(!reportTime||Date.now()-reportTime>60000)return '<div class="flSync" role="status">'+(stamp?'Данные на '+stamp:'Нет свежих данных')+outBtn('refresh','Обновить')+'</div>'
  return ''
 }
 function outBind(){
  outRestore();bindLaunch()
  const block=main.querySelector('#outStatus')
  if(!block)return
  const update=()=>{if(block.isConnected)block.innerHTML=syncBadge()}
  const timer=setTimeout(update,Math.max(0,61000-(Date.now()-reportTime)))
  const controller=new AbortController()
  for(const name of ['online','offline'])addEventListener(name,update,{signal:controller.signal})
  const observer=new MutationObserver(()=>{if(!block.isConnected){observer.disconnect();controller.abort();clearTimeout(timer)}})
  observer.observe(main,{childList:true})
 }

 const mxLabels={earned:'Доход',amount:'Оборот',net:'После комиссии',orders:'Заказы',sold:'Выкуплено',back:'Возвраты',views:'Просмотры',clicks:'Переходы',qty:'Заказано',review:'На проверке',commission:'Комиссия',linked:'От блогеров'}
 const mxValue=(key,n)=>['earned','amount','net','commission','linked'].includes(key)?rub(n):countText(n)+(['sold','back','qty','review'].includes(key)?' шт.':'')
 const mxPct=n=>(Math.round(n*10)/10||0).toLocaleString('ru',{maximumFractionDigits:1})
 function mxDiff(key,n,p){
  if(n===p)return 'Без изменений'
  if(!p)return '+'+mxValue(key,n)
  const delta=Math.abs((n-p)*100/p)
  return (n>p?'+':'−')+(delta<0.05?'менее 0,1':mxPct(delta))+'%'
 }
 function mxState(b){
  const x=view[b?'mxBrand':'mxAuthor']??={n:7,key:b?'amount':'earned',group:b?'sku':'post'}
  if(!b&&x.n!==days)Object.assign(x,{n:days,weekly:false,offset:0,at:0})
  return x
 }
 function mxRows(b){
  const full=!['clicks','review','new'].includes(preview)
  const w=localSnapshot?.[7]||calculate(7,preview),mo=localSnapshot?.[30]||calculate(30,preview),rows=[]
  const sales=full?exampleSales.map(lineResult):mo.lines
  const names=new Map(mo.rows.map(r=>[r.id,r.name]))
  names.set(3,'В галерее')
  names.set(-1,'Без рекомендации')
  if(b&&full){
   // Extra brand orders from another author and from direct catalog visits.
   for(const [ago,id,i,qty,back] of [[1,3,8,3,0],[1,-1,2,2,0],[2,-1,0,3,0],[3,3,8,2,0],[4,-1,4,4,1],[5,3,8,6,1],[6,-1,2,3,0],[7,3,8,4,0],[9,-1,2,5,0],[13,3,8,3,0],[16,-1,4,4,0],[19,3,8,2,0],[26,-1,0,5,1],[33,-1,4,4,0],[42,3,8,6,0],[57,-1,2,2,0]]){
    sales.push(lineResult([ago,id,i,goods[i][2],qty,back,0,35,id<0?0:60]))
   }
  }
  const add=(ago,id,i,values)=>{
   if(b&&!isMuse(i))return
   rows.push({ago,id,i,name:names.get(id),author:id<0?-1:posts[id][0],...values})
  }
  sales.forEach(l=>add(l.ago,l.id,l.i,{...l,orders:1}))
  // Allocate the example traffic in integer counts. Preserve the original 7/30-day and comparison totals.
  function traffic(id,i,start,weights,views,clicks){
   const total=weights.reduce((a,v)=>a+v,0)
   if(!total)return
   let cursor=0
   weights.forEach((weight,j)=>{
    const part=n=>Math.round(n*(cursor+weight)/total)-Math.round(n*cursor/total)
    if(weight)add(start+weights.length-1-j,id,i,{views:part(views),clicks:part(clicks)})
    cursor+=weight
   })
  }
  for(const r of w.rows){
   if(r.id===5){
    traffic(5,0,1,w.bars,4605,254)
    traffic(5,1,1,w.bars,4605,254)
   }else traffic(r.id,r.id===2?8:0,1,w.bars,r.views,r.clicks)
  }
  if(full){
   traffic(9,0,8,mo.bars.slice(16,23),w.prior.views,w.prior.clicks)
   traffic(9,0,15,mo.bars.slice(0,16),mo.views-w.views-w.prior.views,mo.clicks-w.clicks-w.prior.clicks)
   const older=Array.from({length:30},(_,j)=>4+j%7)
   traffic(0,0,31,older,22000,930)
   traffic(5,1,31,older,mo.prior.views-22000,mo.prior.clicks-930)
   if(b)traffic(3,8,1,Array.from({length:60},(_,j)=>2+j%6),47580,3520)
  }
  return rows
 }
 // Isolate traffic from the financial ledger. Aggregate confirmed amounts with the wallet reducer.
 function mxSum(rows){
  const lines=rows.filter(r=>r.orders===1)
  const sum=(items,key)=>items.reduce((s,line)=>s+(line[key]||0),0)
  const totals=sums(lines)
  return {...totals,orders:lines.length,net:totals.amount-totals.commission,
   back:sum(lines,'back'),review:sum(lines,'review'),linked:sum(lines.filter(r=>r.id>=0),'amount'),
   views:sum(rows,'views'),clicks:sum(rows,'clicks')}
 }
 const mxDate=(a,len)=>len===1?dateLabel(a):dateLabel(a+len-1)+' – '+dateLabel(a)
 function mxSlice(rows,a,len){
  const take=start=>rows.filter(r=>r.ago>=start&&r.ago<start+len)
  const items=take(a)
  return {items,now:mxSum(items),prior:mxSum(take(a+len)),label:mxDate(a,len),prev:mxDate(a+len,len),a,len}
 }
 function mxReport(b){
  const x={...mxState(b)},rows=mxRows(b),step=x.weekly?7:1,offset=x.offset||0
  const bars=[]
  for(let a=1+offset;a<=x.n&&bars.length<(x.weekly?5:7);a+=step)bars.unshift(mxSlice(rows,a,Math.min(step,x.n-a+1)))
  if(b?page()==='home':tab==='home')x.key=b?'amount':'earned'
  const s=bars.find(t=>t.a===x.at)||mxSlice(rows,1,x.n)
  return {x,b,bars,s}
 }
 function mxChoice(op,val,label,on){
  return '<button data-a="make:mx:'+op+':'+val+'" aria-pressed="'+!!on+'">'+label+'</button>'
 }
 function mxHead(b,deep){
  const x=mxState(b)
  const periods=[7,30].map(n=>b?mxChoice('range',n,n+' дней',x.n===n):section(String(n),n+' дней',days===n)).join('')
  return '<div class="chHeading"><h2>'+(deep?'Аналитика':'Главная')+'</h2><div class="chPeriod" role="group" aria-label="Период">'+periods+'</div></div>'
 }
 function mxChart(model,deep){
  const {x,b,bars,s}=model,{now,prior}=s,k=x.key
  const max=Math.max(1,...bars.map(t=>t.now[k]))
  const plots=bars.map(t=>{
   const label=t.label+' · '+mxValue(k,t.now[k])
   const d=new Date(reportTime||Date.now());d.setDate(d.getDate()-t.a)
   return '<button aria-pressed="'+(x.at===t.a)+'" data-a="make:mx:bar:'+t.a+'" aria-label="'+esc(label)+'"><i style="height:'+Math.max(3,Math.round(66*t.now[k]/max))+'px"></i><span>'+(x.weekly?((d.getDate()<10?'0':'')+d.getDate()+'.'+String(d.getMonth()+1).padStart(2,'0')):d.getDate())+'</span></button>'
  }).join('')
  const step=(dir,label,disabled)=>'<button data-a="make:mx:page:'+dir+'" aria-label="'+label+'" '+(disabled?'disabled':'')+'>'+icon(dir==='older'?'back':'forward')+'</button>'
  const pager=x.n===30&&!x.weekly?'<div class="mxPager">'+step('older','Раньше',x.offset>=28)+mxDate(1+(x.offset||0),bars.length)+step('later','Позже',!x.offset)+'</div>':''
  const detail=b?'mx:open:amount':'mx:open:earned'
  const choices=b?['amount','orders','sold','back','net','linked']:['earned','views','clicks','sold','amount','back']
  const options='<div class="mxChoices">'+choices.map(key=>mxChoice('metric',key,mxLabels[key],key===k)).join('')+'</div>'
  const group='<div class="mxGroup">'+mxChoice('unit','days','По дням',!x.weekly)+mxChoice('unit','weeks','По неделям',x.weekly)+'</div>'
  const drill=x.weekly&&x.at?dual('mx:drill','Показать дни · '+s.label+icon('forward'),'mxLink'):''
  const controls='<div class="mxControls">'+group+(x.at?dual('mx:clear','Весь период','mxClear'):'')+'</div>'
  const lead='<span>'+mxLabels[k]+' · '+s.label+'</span><b>'+mxValue(k,now[k])+'</b><small>'+mxDiff(k,now[k],prior[k])+' к '+s.prev+'</small>'
  const heading=deep?'<div class="mxRead" aria-live="polite">'+lead+'</div>':dual(detail,lead+icon('forward'),'mxRead')
  const foot=(b?[['net','После комиссии'],['linked','По рекомендациям']]:[['amount','Оборот'],['waiting','На проверке']]).map(([key,label])=>'<span>'+label+'<strong>'+rub(key==='waiting'?s.items.reduce((n,i)=>n+(i.waiting||0),0):now[key])+'</strong></span>').join('')
  return '<section class="mx" aria-label="Динамика">'+(deep?options:'')+controls+'<div class="mxInk dbHero">'+heading+'<div class="mxPlot" role="group" aria-label="Выберите '+(x.weekly?'неделю':'день')+'">'+plots+'</div>'+pager+
   (deep?'':'<div class="dbSplit">'+foot+'</div>')+'</div>'+
   (x.weekly?'<div class="mxCaption">Дата конца недели · первый столбец за 2 дня</div>':'')+
   drill+(deep?'':dual(b?'mx:open:amount':'analytics','Аналитика'+icon('forward'),'mxLink')+'<div class="mxQuick">'+choices.slice(1,4).map(key=>dual('mx:open:'+key,'<b>'+countText(now[key])+'</b>'+mxLabels[key],'mxQuickItem')).join('')+'</div>')+'</section>'
 }
 function mxBreakdown({x,s,b}){
  if(b)return resultTable({x,s},true)
  const groups={sku:'Товары',post:'Публикации'}
  if(b)groups.author='Блогеры'
  const key=x.group,rows=new Map()
  for(const r of s.items){
   const id=key==='sku'?r.i:key==='author'?r.author:r.id
   if(!rows.has(id))rows.set(id,[])
   rows.get(id).push(r)
  }
  const metric=x.key
  const list=Array.from(rows,([id,items])=>{
   const totals=mxSum(items)
   const title=id===-1?'Без рекомендации':key==='sku'?goods[id][1]:key==='author'?authors[id]:items[0].name
   const image=id===-1?icon('bag'):key==='sku'?reportPhoto(id):key==='author'?img(faces[id],'ava'):reportCover(id)
   return {title,totals,image,items}
  }).sort((a,c)=>c.totals[metric]-a.totals[metric]||c.totals.amount-a.totals.amount)
  return '<section class="mxList"><h3>'+mxLabels[metric]+' · '+s.label+'</h3><div class="mxGroup">'+Object.entries(groups).map(([k,label])=>mxChoice('group',k,label,key===k)).join('')+'</div>'+
   list.map(({title,totals:t,image,items})=>'<details><summary><span class="chThumb">'+image+'</span><span>'+esc(title)+'</span><strong>'+mxValue(metric,t[metric])+'</strong>'+icon('down')+'</summary>'+
   mxLine('Выкуплено',mxValue('sold',t.sold))+mxLine('Оборот',rub(t.amount))+mxLine(b?'После комиссии':'Доход',rub(b?t.net:t.earned))+
   items.filter(i=>i.orders).map(l=>'<p>'+dateLabel(l.ago)+' · '+esc(goods[l.i][1])+' × '+l.qty+'<br>'+esc(l.name)+' · '+price(l.unit)+' за штуку<br>Выкуплено '+l.sold+(l.back?' · Возврат '+l.back:'')+(l.review?' · На проверке '+l.review:'')+'<br>Комиссия '+l.rate+'% · '+rub(l.commission)+'<br>'+(b?'После комиссии '+rub(l.amount-l.commission):'Ваша доля '+l.share+'% от комиссии · '+rub(l.earned))+'</p>').join('')+'</details>').join('')+(list.length?'':'<p>За это время данных нет.</p>')+'</section>'
 }
 const mxLine=(label,value,diff='')=>'<div class="mxLine"><span>'+label+'</span><strong>'+value+'</strong>'+(diff?'<small>'+diff+'</small>':'')+'</div>'
 function mxDetails(b){
  const model=mxReport(b),{s}=model,{now,prior}=s
  const ratio=(v,a,z)=>v[z]?100*v[a]/v[z]:null
  function conversion(label,a,z){
   const value=ratio(now,a,z),last=ratio(prior,a,z)
   const delta=value==null||last==null?'—':Math.abs(value-last)<0.05?'0 п. п.':(value>last?'+':'')+mxPct(value-last)+' п. п.'
   return mxLine(label,value==null?'—':mxPct(value)+'%',delta)
  }
  const row=k=>mxLine(mxLabels[k],mxValue(k,now[k]),mxDiff(k,now[k],prior[k]))
  const sales=s.items.filter(l=>l.orders&&(!['sold','back','net','amount','earned','linked'].includes(model.x.key)||(model.x.key==='linked'?l.id>=0&&l.amount>0:model.x.key==='net'?l.amount>l.commission:l[model.x.key]>0)))
  const orders=sales.length?'<details class="mxOrders"><summary>Заказы по показателю · '+sales.length+'</summary>'+sales.map(l=>'<p><b>'+dateLabel(l.ago)+' · '+esc(goods[l.i][1])+'</b><br>'+esc(l.id<0?l.name:authors[l.author]+' · '+l.name)+'<br>'+price(l.unit)+' × '+l.qty+' · Выкуплено '+l.sold+(l.back?' · Возврат '+l.back:'')+(l.review?' · На проверке '+l.review:'')+'<br>Оборот '+rub(l.amount)+' · Комиссия '+rub(l.commission)+'<br>'+(b?'После комиссии '+rub(l.amount-l.commission):'Доход '+rub(l.earned))+'</p>').join('')+'</details>':''
  const prev=mxValue(model.x.key,prior[model.x.key])
  return '<div class="mxDeep">'+mxHead(b,true)+mxChart(model,true)+
   '<p>Для сравнения · '+s.prev+' · '+prev+'</p><h3>'+(b?'От заказа до выкупа':'От просмотра до выкупа')+'</h3><p>'+s.label+' по сравнению с '+s.prev+'</p>'+
   (b?row('orders'):row('views')+row('clicks')+conversion('Переходы из просмотров','clicks','views')+row('orders')+conversion('Заказы из переходов','orders','clicks'))+
   row('qty')+row('sold')+conversion('Доля выкупа','sold','qty')+row('review')+row('back')+orders+
   '<details class="flMethod"><summary>Как считаем показатели</summary><p>Для знакомства с аналитикой используются условные данные за полные дни по времени устройства. Считаем по дате заказа. Доля выкупа — выкупленные вещи за вычетом возвратов среди всех заказанных. Изменение долей указано в процентных пунктах. Прочерк означает, что нет базы для расчёта.</p></details>'+
   '<h3>Расчёт за период</h3>'+row('amount')+row('commission')+(b?row('net')+row('linked')+conversion('Доля оборота от блогеров','linked','amount'):row('earned'))+
   '<p>'+(b?'Остаток после комиссии указан до других расходов. Вознаграждение блогера уже включено в комиссию.':'Ваш доход составляет 50–70% от комиссии LORECO по подтверждённым покупкам. Текущая доля — 70%.')+' Образцы не входят в продажи.</p>'+
   mxBreakdown(model)+'</div>'
 }
 function mxAction(op,v){
  const b=route==='studio:brand',x=mxState(b)
  const reset=()=>Object.assign(x,{offset:0,at:0})
  if(op==='open'){
   if(Object.hasOwn(mxLabels,v))x.key=v
   if(!b){
    view.overviewFrom='mx:open:'+v;view.overviewY=main.scrollTop;view.resultId=null;report='reach';change('stats')
    requestAnimationFrame(()=>main.querySelector('.chReturn')?.focus({preventScroll:true}))
    return
   }
   x.y=main.scrollTop;enter('metrics')
   requestAnimationFrame(()=>main.querySelector('.chReturn')?.focus({preventScroll:true}))
   return
  }
  if(op==='back'&&b){enter('home',x.y||0);requestAnimationFrame(()=>main.querySelector('.mxRead')?.focus({preventScroll:true}));return}
  if(op==='queue'&&b)return queueActions('tasks',v,data(),'brand')
  if(op==='source'&&b)view.outLocal=v==='profile'
  if(op==='metric'&&Object.hasOwn(mxLabels,v))x.key=v
  if(op==='group'&&['author','sku','post'].includes(v))x.group=v
  if(op==='bar')x.at=x.at===+v?0:+v
  if(op==='page'){x.offset=Math.min(28,Math.max(0,(x.offset||0)+(v==='older'?7:-7)));x.at=0}
  if(op==='drill'){x.offset=x.at-1;x.weekly=false;x.at=x.offset+1}
  if(op==='clear')x.at=0
  if(op==='range'){x.n=v==='30'?30:7;x.weekly=x.n===30;reset()}
  if(op==='unit'&&x.weekly!==(v==='weeks')){
   const selected=x.at
   x.weekly=v==='weeks'
   if(x.weekly){x.n=30;if(!b)days=30}
   reset()
   if(selected){x.at=1+7*Math.floor((selected-1)/7);if(!x.weekly)x.offset=x.at-1}
  }
  const y=main.scrollTop
  go(route,true,y,0)
  requestAnimationFrame(()=>{
   const node=main.querySelector('[data-a="make:mx:'+op+(v?':'+v:'')+'"]:not(:disabled)')||main.querySelector('.mxPlot button')
   node?.focus({preventScroll:true})
  })
 }
 // Scope the high-volume example to its own storage key, outside both live and regular test desks.
 function seedFlow(){
  const d=normalize(empty()),now=Date.now()
  const first=['Алиса','Вера','София','Диана','Арина','Лиза','Дарья','Полина']
  const last=['Белова','Смирнова','Соколова','Иванова','Крылова','Ильина','Савина']
  for(let j=0;j<52;j++){
   const i=j<40?0:j<49?2:8,id='in'+j,at=now-(52-j)*2100000
   d.threads[id]={id,i,type:'sample',phase:'pending',at,fit:['M','S','L','XS'][j%4],terms:sampleVersion,
    name:first[j%8]+' '+last[Math.floor(j/8)],due:at+172800000,units:(j*7+13)%48,returns:j%4,lines:[['author','Хочу попробовать эту вещь. Подскажите, есть ли мой размер?',at]]}
  }
  d.threads.packed={id:'packed',i:4,type:'sample',phase:'approved',place:0,fit:'S',name:'Виктория Серова',at:now,terms:sampleVersion,lines:[['author','Запрашиваю образец.',now-4000],['brand','Образец одобрен.',now-3000],['author','Пункт выдачи выбран.',now]]}
  d.flowPlans={0:{M:{reserved:4,limit:2,pause:false}}}
  d.flowLinks=[{url:'https://example.org/muse/linen',name:'Льняная рубашка',by:'Лиза Крылова'},{url:'https://example.org/muse/linen',name:'Льняная рубашка',by:'Вера Белова'}]
  return d
 }
 const flowLabel={ship:'К отправке',issues:'Проблемы с образцами',returns:'Возвраты',request:'Заявки на тест',replies:'Вопросы и сообщения',links:'Товары по ссылкам',stock:'Заканчиваются размеры',cards:'Проверить карточки',offers:'Исходящие предложения',history:'Все образцы',inventory:'Остатки и лимиты'}
 const flowStage={pending:'Ждёт ответа',approved:'Ждём пункт выдачи',ready:'К отправке',sent:'В пути',delivered:'В пункте выдачи',received:'Получен',cancelled:'Отозван',declined:'Отказ',issue:'Есть проблема'}
 const article=i=>'LC-'+String(i+1).padStart(4,'0')
 const fl=(k,html,c='flRow')=>dual('fl:'+k,html,c)
 const flowState=()=>view.flow??={kind:'root',stack:[]}
 const when=n=>new Date(n).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
 function capacity(d,i,z,usedCount,ticket){
  const shared=exchange.matches(i),room=shared?exchange.live():null
  const plan=(shared?room.plans:d.flowPlans)?.[i]?.[z]||{}
  const physical=stock(i,z,true),reserved=plan.reserved||0,limit=plan.limit??5
  const list=(shared?room.tickets:Object.values(d.threads)).filter(t=>t.i===i&&(t.fit??t.size??'')===z&&(shared||t.type==='sample'))
  const used=usedCount??list.filter(t=>['approved','ready','sent','delivered','received'].includes(t.phase)).length
  const held=list.filter(heldSample).length
  const free=Math.max(0,physical-reserved-held),left=Math.max(0,limit-used)
  const mode=gate(d,i,z)
  const blocked=mode==='pause'||skus[i]?.ended||skus[i]?.removed
  const invited=shared?exchange.invited(i):ticket?!!ticket.invited:!!inviteFor(d,i)
  const available=blocked?0:Math.min(free,left)
  return {physical,reserved,used,held,free,left,limit,pause:!!plan.pause,mode:plan.mode||'inherit',available,allowed:mode==='invite'&&!invited?0:available}
 }
 function sampleReason(d,i){
  const sizes=skuSizes(i)
  if(skus[i]?.removed)return 'Снят с продажи'
  if(skus[i]?.ended)return 'Выдача приостановлена'
  if(sizes.every(z=>gate(d,i,z)==='pause'))return 'Приём заявок на паузе'
  if(sizes.some(z=>gate(d,i,z)==='invite'&&capacity(d,i,z).available))return 'Только по приглашению бренда'
  return 'Нет доступных вариантов'
 }
 function flowItems(d){
  const room=exchange.live(),catalog=room?goods.map((_,j)=>j).filter(j=>exchange.matches(j)):catalogIds()
  const list=[],groups={};for(const k in flowLabel)groups[k]=[]
  const add=(t,remote)=>{
   const size=t.fit??t.size??'',problem=t.productIssue||({fit:'Размер',defect:'Брак',delivery:'Доставка'}[t.issue])||(t.issue?'Доставка':'')
   const stage=problem?'issue':t.phase==='approved'&&t.place!=null?'ready':t.delivered&&t.phase==='sent'?'delivered':t.phase
   const row={t,i:t.i,stage,problem,size,remote,id:t.id,name:remote?'Блогер по коду':t.name||authors[0],due:t.due*(remote?1000:1)}
   list.push(row)
   if(stage==='ready')groups.ship.push(row)
   else if(problem)groups.issues.push(row)
   else if(stage==='pending')groups.request.push(row)
   else if(!remote&&t.unread==='brand')groups.replies.push(row)
  }
  for(const t of Object.values(d.threads)){
   if(room&&t.name)continue
   if(t.id==='welcome'||!isMuse(t.i)||t.phase==='deleted')continue
   if(t.type==='sample')add(t,false)
   else if(t.type==='offer')groups.offers.push(t)
   else if(t.phase==='pending'||t.unread==='brand')groups.replies.push(t)
  }
  if(room){
   room.tickets.forEach(t=>add(t,true))
   for(const k of Object.keys(room.offers))groups.offers.push({i:+k,remote:true})
  }
  groups.history=list
  groups.returns=demoEntries(true,0).filter(r=>r.held>0)
  for(const i of catalog){
   const sizes=skuSizes(i),low=sizes.filter(z=>capacity(d,i,z).free<=1&&(skus[i]&&!(i===0&&z==='XL'&&!edition[i]&&!skus[i].stock.XL)||d.flowPlans?.[i]?.[z]||exchange.live()?.plans?.[i]?.[z]||stock(i,z)===1))
   if(skus[i]?.removed||skus[i]?.ended||sizes.every(z=>stock(i,z)===0))groups.cards.push({i})
   else if(low.length)groups.stock.push({i,low})
   groups.inventory.push({i})
  }
  groups.links=(d.flowLinks||[]).filter(l=>!l.result)
  const active=Object.keys(flowLabel).slice(0,8).filter(k=>groups[k].length)
  return {active,groups,total:active.reduce((n,k)=>n+groups[k].length,0)}
 }
 function flowSync(){
  const status=exchange.health()
  return status?'<div class="flSync" role="status">'+esc(status)+btn('pair:reload','Обновить','flRetry')+'</div>':''
 }
 const flowCount=(k,rows)=>fl('open:'+k,'<span>'+flowLabel[k]+'</span><b>'+rows.length+'</b>'+icon('forward'))
 function flowSummary(d){
  const {groups,active,total}=flowItems(d)
  return '<div class="fl">'+dual('tasks','<b>Все задачи</b><span class="tqCount">'+total+'</span>'+icon('forward'),'tqButton'+(total?' hasTasks':''))+flowSync()+
   active.slice(0,2).map(k=>flowCount(k,groups[k])).join('')+'</div>'
 }
 function flowCard(key,title,subtitle,i){
  return fl(key,(i!=null?'<span class="chThumb">'+reportPhoto(i)+'</span>':'')+'<span><b>'+esc(title)+'</b><small>'+esc(subtitle)+'</small></span>'+icon('forward'),'flRow flCard')
 }
 function flowSearch(s){
  const options=(obj,val)=>Object.entries(obj).map(([v,n])=>'<option value="'+v+'" '+(v===val?'selected':'')+'>'+esc(n)+'</option>').join('')
  return '<div class="flFilters"><input type="search" aria-label="Товар, артикул или блогер" id="flQuery" maxlength="80" placeholder="Товар, артикул или блогер" value="'+esc(s.q||'')+'"><select id="flSize" aria-label="Размер">'+options({'':'Все размеры',...Object.fromEntries(purchase.sizes.map(z=>[z,z]))},s.size)+'</select><select id="flStage" aria-label="Статус">'+options({'':'Все статусы',...flowStage},s.status)+'</select></div>'
 }
 function sizeGroups(d,s){
  if(s.i==null)return ''
  const family=mcFamily(s.i),all=flowItems(d).groups.history.filter(x=>mcFamily(x.i)===family&&(!s.status||s.status===x.stage))
  const counts=new Map()
  for(const row of all){
   const key=row.i+'-'+row.size
   counts.set(key,(counts.get(key)||0)+1)
  }
  const group=mcItems().filter(i=>mcFamily(i)===family)
  return '<div class="spGroups">'+group.map(i=>{
   const sizes=[...new Set([...skuSizes(i),...all.filter(x=>x.i===i).map(x=>x.size)])]
   const picks=sizes.filter(z=>counts.has(i+'-'+z)).map(z=>'<button data-a="make:fl:batch:'+i+'-'+z+'" aria-pressed="'+(s.i===i&&s.size===z)+'">'+(z||'Все')+' · '+counts.get(i+'-'+z)+'</button>').join('')
   return picks?'<b>'+esc(color(i))+'</b><div>'+picks+'</div>':''
  }).join('')+'</div>'
 }
 function shipments(d){
  const list=flowItems(d).groups.history.filter(r=>r.t.point!=null||r.t.place!=null).filter(r=>['ready','sent','delivered','issue','received'].includes(r.stage))
  return list.length?'<div class="fl spShip">'+list.map(r=>flowCard((r.remote?'remote:':'thread:')+r.id,'Блогеру · '+r.name,[goods[r.i][1],color(r.i),r.size,flowStage[r.stage]].filter(Boolean).join(' · '),r.i)).join('')+'</div>':''
 }
 function historyFor(t){
  if(t.name)return 'За всё время · выкуплено '+(t.units??'—')+' шт. · возвраты '+(t.returns??'нет данных')
  const rows=demoEntries(false,0).filter(e=>e.c.brand===goods[t.i][0])
  const sum=k=>rows.reduce((n,r)=>n+(r[k]||0),0)
  return 'У бренда за всё время · выкуплено '+sum('received')+' шт. · возвраты '+sum('back')+' шт.'
 }
 function flowResults(d,s){
  const q=clean(s.q||'').replace(/[- ]/g,'')
  const matches=flowItems(d).groups.history.filter(r=>(s.i==null||r.i===s.i)&&(!s.size||s.size===r.size)&&(!s.status||s.status===r.stage)&&clean([goods[r.i][1],article(r.i),r.name].join(' ')).replace(/[- ]/g,'').includes(q))
   .sort((a,b)=>(a.due||Infinity)-(b.due||Infinity)||a.id.toString().localeCompare(b.id.toString()))
  const batchSize=10,byProduct=s.i==null
  const products=byProduct?[...new Set(matches.map(r=>r.i))]:[]
  const total=byProduct?products.length:matches.length
  const end=Math.max(0,Math.ceil(total/batchSize)-1)
  s.index=Math.min(s.index||0,end)
  const offset=s.index*batchSize
  const rows=byProduct?products.slice(offset,offset+batchSize).map(i=>{
   const batch=matches.filter(t=>t.i===i)
   return flowCard('item:'+i,goods[i][1],article(i)+' · Заявок '+batch.length+(batch[0].due&&batch[0].stage==='pending'?' · до '+when(batch[0].due):''),i)
  }):matches.slice(offset,offset+batchSize).map(r=>{
   const c=capacity(d,r.i,r.size,null,r.t)
   return flowCard((r.remote?'remote:':'thread:')+r.id,r.name,[r.size,r.problem||flowStage[r.stage],r.stage==='pending'?(c.allowed?'На тест '+c.allowed+' шт.':'Нет на тест'):'',r.stage==='pending'&&r.due?'До '+when(r.due):''].filter(Boolean).join(' · '))
  })
  const pages=end?'<div class="flPages">'+(s.index?fl('prev','Назад','flRetry'):'<span></span>')+'<span>'+(s.index+1)+' из '+(end+1)+'</span>'+(s.index<end?fl('next','Далее','flRetry'):'<span></span>')+'</div>':''
  return rows.length?sizeGroups(d,s)+pages+rows.join('')+(pages&&rows.length>5?pages:''):'<p>По этим условиям заявок нет.</p>'+fl('reset','Сбросить фильтры','soft')
 }
 function flowStock(d,i){
  const plans=skuSizes(i)
  return '<div class="mcVariant">'+pic(i)+'<span>'+esc(color(i))+' · '+article(i)+'</span></div>'+plans.map((z,n)=>{
   const c=capacity(d,i,z)
   const postsHere=posts.map((p,j)=>p[3].includes(i)&&visible(j)?authors[p[0]]+' · №'+(j+1):'').filter(Boolean)
   return '<details class="flVariant" '+(flowState().variant===n?'open':'')+'><summary><b>'+(z||'Один размер')+'</b><span>Свободно '+c.free+' · На тест '+c.available+'</span>'+icon('down')+'</summary>'+
    '<p>'+esc(mcCode(i,z))+' · '+price(itemRate(i,z))+'</p><p>На складе '+c.physical+' · В резерве '+c.reserved+'<br>Ожидают отправки '+c.held+' · Использовано '+c.used+' · Остаток лимита '+c.left+'</p>'+
    (c.free<2?'<p class="flWarn">'+(c.free?'Осталась последняя единица.':'Размер закончился.')+' Проверьте остаток или выберите другой размер.'+(!c.free&&postsHere.length?'<br>Публикации с товаром · '+esc(postsHere.join(', ')):'')+'</p>':'')+
    '<div class="flPlan" data-shared="'+exchange.matches(i)+'" data-off="'+(paused(d,i)||!!skus[i]?.ended)+'" data-held="'+c.held+'" data-used="'+c.used+'" data-rev="'+(exchange.live()?.rev||0)+'" data-index="'+n+'"><label class="spMode">Доступ<select aria-label="Доступ к варианту">'+[['inherit','По модели'],['open','Открыто для заявок'],['invite','По приглашению']].map(([v,t])=>'<option value="'+v+'" '+(v===c.mode?'selected':'')+'>'+t+'</option>').join('')+'</select></label><label>Резерв, шт.<input type="number" min="0" max="'+c.physical+'" required inputmode="numeric" value="'+c.reserved+'"></label><label>Лимит на тест<input type="number" min="0" max="99" required inputmode="numeric" value="'+c.limit+'"></label><label><input type="checkbox" '+(c.pause?'checked':'')+'>Пауза для новых заявок</label><label>На складе, шт.<input type="number" min="0" max="99" required inputmode="numeric" value="'+c.physical+'"></label><small>'+mcCode(i,z)+'</small><output role="status"></output>'+fl('plan:'+n,'Сохранить','soft')+'</div></details>'
  }).join('')+(exchange.matches(i)?btn('pair:card:'+i,'Сверить остаток','soft'):btn('skuEdit:'+i,'Сверить остаток','soft'))
 }
 function flowLinks(d){
  const links=d.flowLinks||[]
  return links.map((l,j)=>{
   const other=links.find(v=>v.url===l.url&&v.result)
   const exact=catalogIds().filter(i=>clean(goods[i][1])===clean(l.name))
   const sorted=[...exact,...catalogIds().filter(i=>!exact.includes(i))]
   return '<article><b>'+esc(l.name)+'</b><p>'+esc(l.by)+' · '+esc(l.url)+'</p>'+(l.result?'<p>'+esc(l.result)+'</p>'+((d.cardDrafts||[]).some(a=>a.key===l.target)?fl('resume:'+j,'Продолжить оформление','flRetry'):''):other?fl('merge:'+j,'Подтвердить совпадение · '+esc(other.result),'soft'):'<label>Сопоставить с товаром<select id="flProduct'+j+'">'+(exact.length===1?'':'<option value="">Выберите товар</option>')+sorted.map(i=>'<option value="'+i+'">'+esc(goods[i][1])+' · '+esc(color(i))+' · '+article(i)+'</option>').join('')+'</select></label>'+fl('link:'+j,'Привязать карточку','soft')+fl('draft:'+j,'Создать черновик','flRetry'))+'</article>'
  }).join('')||'<p>Ссылок от блогеров пока нет.</p>'
 }
 function flowPage(d){
  const s=flowState(),{kind:k,i}=s,{active,groups}=flowItems(d)
  if(k==='thread'&&d.threads[s.key])return threadBody(d.threads[s.key],'brand')
  const title=i!=null?goods[i][1]:flowLabel[k]||'Все задачи'
  const top='<div class="fl"><div class="flTitle">'+btn('make:fl:back',icon('back'),'','Назад')+'<h2>'+esc(title)+'</h2></div>'+flowSync()
  let body=''
  if(k==='root')body=(active.length?active.map(g=>flowCount(g,groups[g])).join(''):'<p>Сейчас задач нет</p>')+'<h3>Работа с товарами</h3>'+['history','inventory','offers','links'].filter(g=>!active.includes(g)).map(g=>flowCount(g,groups[g])).join('')+dual('biz:offer','Предложить товар','soft')
  else if(k==='variant')body=flowStock(d,i)
  else if(k==='links')body=flowLinks(d)
  else if(k==='returns')body=groups.returns.map(r=>'<article><b>'+esc(r.name)+'</b><p>'+esc(r.stage)+'</p></article>').join('')+demoSales(true)
  else if(['inventory','cards','stock'].includes(k))body=groups[k].map(r=>flowCard('variant:'+r.i,goods[r.i][1],r.low?'Проверить · '+r.low.join(', '):article(r.i)+' · Остатки по вариантам',r.i)).join('')
  else if(['replies','offers'].includes(k))body=groups[k].map(r=>r.remote?btn('pair:card:'+r.i,esc(goods[r.i][1]),'soft'):flowCard('thread:'+r.id,goods[r.i][1],(r.name||authors[0])+' · '+(phases[r.phase]||'Сообщение'),r.i)).join('')+(k==='offers'?dual('biz:offer','Предложить товар','soft'):'')
  else body=(i!=null?fl('variant:'+i,article(i)+' · Проверить размеры'+icon('forward'),'flRow'):'')+flowSearch(s)+'<div id="flResults">'+flowResults(d,s)+'</div>'
  return top+(body||'<p>Здесь пока пусто.</p>')+'</div>'
 }
 function flowInfo(d,t){
  if(t.type!=='sample')return ''
  const c=capacity(d,t.i,t.fit||'',null,t)

  return '<div class="fl"><p>'+esc(color(t.i))+' · '+esc(t.fit||'Один размер')+' · Свободно '+c.free+' · На тест '+c.allowed+(t.due&&t.phase==='pending'?'<br>Ответ до '+when(t.due):'')+'<br>'+esc(historyFor(t))+'</p>'+
   (t.phase==='pending'&&c.allowed<2?'<p class="flWarn">'+(c.allowed?'Последняя единица этого размера':'Сейчас этот размер недоступен')+'</p>'+fl('variant:'+t.i,'Проверить размеры','soft'):'')+'</div>'
 }
 function bindFlow(){
  const q=main.querySelector('#flQuery'),s=view.flow
  if(!q||!s)return
  const size=main.querySelector('#flSize'),status=main.querySelector('#flStage')
  q.oninput=size.onchange=status.onchange=()=>{
   Object.assign(s,{q:q.value,size:size.value,status:status.value,index:0})
   main.querySelector('#flResults').innerHTML=flowResults(data(),s)
   rememberShoppingPage()
  }
 }
 function flowAction(op,v,d){
  const s=flowState(),inside=page()==='flow'
  function show(next,y=0,focus=''){
   view.flow=next;view.page='flow';view.brand=next.kind==='thread'?next.key:''
   go(route,true,y,0)
   requestAnimationFrame(()=>{
    const node=(focus&&main.querySelector('[data-a="'+CSS.escape(focus)+'"]'))||main.querySelector('.flTitle button,.trTitle button')
    node?.focus({preventScroll:true})
   })
  }
  const push=next=>{
   const {stack,...last}=s
   const frame={...last,y:main.scrollTop,focus:op==='tasks'?'make:tasks':'make:fl:'+op+':'+v}
   const frames=inside?[...stack,frame]:[]
   show({...next,stack:frames,from:inside?s.from:page(),homeY:inside?s.homeY:main.scrollTop,fromThread:inside?s.fromThread:view.brand,origin:inside?s.origin:frame.focus})
  }
  if(op==='back'){
   const stack=s.stack.slice(),prev=stack.pop()
   if(prev)return show({...prev,stack},prev.y,prev.focus)
   view.brand=s.fromThread||'';enter(s.from||'home',s.homeY||0)
   requestAnimationFrame(()=>main.querySelector('[data-a="'+CSS.escape(s.origin||'make:tasks')+'"]')?.focus({preventScroll:true}));return
  }
  if(op==='mcSize'){
   const [item,n]=v.split('-')
   push({kind:'variant',i:+item,variant:n===''?null:+n})
   if(n!=='')requestAnimationFrame(()=>main.querySelector('.flVariant[open] summary')?.scrollIntoView({block:'center'}))
   return
  }
  if(op==='refreshSize')return show(s,main.scrollTop)
  if(op==='requests'||op==='pending')return push({kind:'history',i:+v,status:op==='pending'?'pending':'',index:0})
  if(op==='tasks')return push({kind:'root'})
  if(op==='open'&&Object.hasOwn(flowLabel,v))return push({kind:v,status:({request:'pending',ship:'ready',issues:'issue'})[v]||''})
  if(op==='variant'&&goods[+v]){if(!inside)outMark();return push({kind:'variant',i:+v})}
  if(op==='batch'){
   const [id,z]=v.split('-')
   if(!mcItems().includes(+id)||mcFamily(+id)!==mcFamily(s.i))return
   return push({kind:s.kind,i:+id,status:s.status,size:z,index:0,q:''})
  }
  if(op==='item')return push({kind:s.kind,q:s.q,size:s.size,status:s.status,i:+v,index:0})
  if(op==='remote')return exchange.handle('pair:ticket:'+v)
  if(op==='thread'){
   const t=d.threads[v]
   if(!t||!isMuse(t.i))return
   if(t.unread==='brand'){t.unread='';if(!save(d))return}
   return push({kind:'thread',key:v})
  }
  if(op==='prev'||op==='next'||op==='reset'){
   if(op==='reset')Object.assign(s,{index:0,q:'',status:'',size:''})
   else s.index+=op==='prev'?-1:1
   return show(s)
  }
  if(op==='plan'&&s.kind==='variant')return mcSave(+v,s,show)
  if(op==='resume'){
   const idx=d.cardDrafts?.findIndex(a=>a.key===d.flowLinks?.[+v]?.target)
   if(idx>=0)return mcDraft(d,idx)
   return
  }
  if(['link','draft','merge'].includes(op)){
   const l=d.flowLinks?.[+v]
   if(!l||l.result)return
   const prev=d.flowLinks.find(x=>x.url===l.url&&x.result)
   if(prev&&op!=='merge')return show(s,main.scrollTop)
   if(op==='merge'&&prev){l.result=prev.result;l.target=prev.target}
   else if(op==='draft'){
    d.cardDrafts??=[]
    l.target=crypto.randomUUID();l.result='Черновик · '+l.name
    d.cardDrafts.push({key:l.target,name:l.name,url:l.url})
   }else if(op==='link'){
    const value=main.querySelector('#flProduct'+v)?.value;if(!value)return socialNotice('Выберите товар')
    const index=+value
    if(!isMuse(index))return
    l.target=index;l.result=article(index)+' · '+goods[index][1]
   }else return
   if(save(d))show(s,main.scrollTop)
  }
 }

 function mxBrand(d){
  const hasReport=reportData()
  const shortcuts=fl('open:ship','К отправке'+icon('forward'))+fl('open:history','Все образцы'+icon('forward'))
  if(page()==='orders')return '<h2>Заказы</h2><div class="mxDeep"><h3>Покупатели</h3>'+(demoSales(true)||'<p>Заказов пока нет.</p>')+'<h3>Образцы для блогеров</h3>'+shipments(d)+(shortcuts||'<p>Новых заявок и отправлений нет.</p>')+dual('biz:inbox','История переписки'+icon('forward'),'mxLink')+exchange.brief()+'</div>'
  if(page()==='metrics')return dual('mx:back',icon('back')+'Главная','chReturn')+offlineText()+(hasReport?mxDetails(true):'')
  const model=hasReport&&mxReport(true)
  return '<div class="ch">'+mxHead(true,false)+'<div id="outStatus">'+syncBadge()+'</div>'+flowSummary(d)+
   (model?mxChart(model,false)+brandLeaders(model):'')+dual('biz:offer','Предложить товар'+icon('forward'),'mxLink')+exchange.brief()+(exchange.live()?.connected?btn('pair:team','Команда и доступы'+icon('forward'),'mxLink'):'')+'</div>'
 }

 // Illustrative ledger only. All amounts below are in kopecks after per-unit rounding.
 // Day offset, post, SKU, paid unit price, units, returns, pending, rate, share.
 const exampleSales=[
  [1,7,0,4990,1,0,1,35,70],
  [2,5,0,4990,2,1,0,35,70],
  [3,0,0,4990,7,0,0,35,70],
  [4,2,8,2490,2,0,0,35,70],
  [6,5,1,6490,5,0,0,35,70],
  [11,9,0,4990,6,0,0,35,70],
  [23,9,0,4990,4,0,0,35,70],
  [35,0,0,4990,11,0,0,35,70],
  [49,5,1,6490,7,0,0,35,70]
 ]
 const rub=k=>(k/100).toLocaleString('ru-RU',{minimumFractionDigits:k%100?2:0,maximumFractionDigits:2})+' ₽'
 function dateLabel(n){
  const d=new Date(reportTime||Date.now());d.setDate(d.getDate()-n)
  return d.toLocaleDateString('ru-RU',{day:'numeric',month:'short'})
 }
 function lineResult([ago,id,i,unit,qty,back,review,rate,share]){
  const sold=qty-back-review
  const piece=saleSplit(unit,1,rate,share)
  const credit=Math.round(piece.reward*100),commission=Math.round(piece.commission*100)
  return {ago,id,i,unit,qty,back,review,rate,share,sold,credit,
   amount:Math.round(unit*100)*sold,commission:commission*sold,
   earned:credit*sold,waiting:credit*review,adjusted:credit*back,gross:credit*(qty-review)}
 }
 function sums(lines){
  const keys=['qty','sold','amount','commission','earned','waiting','adjusted','gross']
  return Object.fromEntries(keys.map(k=>[k,lines.reduce((n,row)=>n+row[k],0)]))
 }
 // Ordered and confirmed quantities refer to units of the same order cohort.
 function calculate(days,mode){
  const full=!['clicks','review','new'].includes(mode)
  const history=(full?exampleSales:mode==='review'?[[1,0,0,4990,1,0,1,35,70]]:[]).map(lineResult)
  const lines=history.filter(l=>l.ago>=1&&l.ago<=days)
  const olderLines=history.filter(l=>l.ago>days&&l.ago<=days*2)
  const source=full?[[0,'Голубая рубашка',12840,642],[5,'За пионами',9210,508],[2,'Белая футболка',4760,58],[7,'Коралловый пион',3940,202]]:
   mode==='new'?[]:[[0,'Голубая рубашка',420,23]]
  if(full&&days===30)source.push([9,'Рубашка на лето',16020,761])
  const rows=source.map(([id,name,views,clicks])=>{
   const items=lines.filter(l=>l.id===id)
   return {id,name,views,clicks,items,...sums(items)}
  })
  const views=rows.reduce((a,r)=>a+r.views,0),clicks=rows.reduce((a,r)=>a+r.clicks,0)
  const week=full?[2200,3570,2810,4760,6010,4200,7200]:source.length?[0,0,0,0,70,140,210]:Array(7).fill(0)
  const older=full?[420,520,580,630,645,480,450,650,510,840,980,610,890,910,530,660,835,820,570,660,435,670]:Array(22).fill(0)
  const last=16020-older.reduce((s,v)=>s+v,0)
  const past=older.concat(full?last:0)
  const prior={...sums(olderLines),views:!full?0:days===7?past.slice(-7).reduce((s,v)=>s+v,0):36200,
   clicks:!full?0:days===7?241:1520}
  const current=sums(lines)
  const growth=prior.earned?Math.round(100*(current.earned/prior.earned-1)):null
  return {...current,lines,rows,views,clicks,prior,growth,hasOrders:history.length>0,bars:days===30?[...past,...week]:week}
 }
 let reportTime=0,localSnapshot=null,cacheOwner=''
 const connected=()=>navigator.onLine!==false
 function reportData(){
  const key=deskStorage+'.insights.v1'
  if(cacheOwner!==shoppingKey){cacheOwner=shoppingKey;localSnapshot=null}
  if(connected()){
   if(!localSnapshot||Date.now()-localSnapshot.at>60000||new Date(localSnapshot.at).toDateString()!==new Date().toDateString()){
    localSnapshot={at:Date.now(),7:calculate(7,preview),30:calculate(30,preview)}
    personalWrite(key,localSnapshot)
   }
  }else if(!localSnapshot)localSnapshot=personalRead(key,null)
  const snap=localSnapshot
  reportTime=snap?.at||0
  return snap?.[days]||null
 }
 function offlineText(){
  if(connected())return ''
  const stamp=reportTime?new Date(reportTime).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''
  return '<p class="paOffline" role="status">Нет сети. '+(stamp?'Сводка на '+stamp:'Подключитесь к интернету, чтобы загрузить первую сводку.')+'</p>'
 }
 function refreshConnection(){
  if(connected())localSnapshot=null
  if(route==='studio:brand'&&connected()&&!dlg.open&&main.querySelector('#outStatus')&&!reportTime)return repaint(main.scrollTop)
  if(route!=='studio:author'||!(['home','stats'].includes(tab)||tab==='items'&&['card','places','result'].includes(view.box?.page))||dlg.open)return
  if(tab==='items'){view.swap=null;view.box.removeId=null}
  const opened=[...main.querySelectorAll('details')].map(x=>x.open),focused=document.activeElement?.dataset.a
  const y=main.scrollTop
  redraw(y,0)
  requestAnimationFrame(()=>{
   main.querySelectorAll('details').forEach((x,i)=>{if(opened[i])x.open=true})
   main.scrollTop=y
   if(focused)main.querySelector('[data-a="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true})
  })
 }
 for(const e of ['offline','online'])window.addEventListener(e,refreshConnection)
 const windowLabel=offset=>dateLabel(offset+days)+' – '+dateLabel(offset+1)
 const ratio=(a,b)=>b?(100*a/b).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%':'—'
 function changeLabel(a,b){
  if(!b)return '—'
  const diff=Math.round((a-b)*100/b)
  return (diff>0?'+':diff<0?'−':'')+Math.abs(diff)+'%'
 }
 function pathReport(r){
  const metrics=[['views','Просмотры'],['clicks','Переходы к товарам']]
  if(r.hasOrders)metrics.push(['qty','Заказано, шт.'])
  metrics.push(['sold','Выкуплено, шт.'])
  return '<section class="paPath"><h3>От просмотра до выкупа</h3>'+
   '<div class="paDates"><span>Выбранный период<b>'+windowLabel(0)+'</b></span><span>Предыдущий<b>'+windowLabel(days)+'</b></span></div>'+
   '<ol>'+metrics.map(([key,text])=>'<li data-step="'+key+'"><span>'+text+'<small>Было '+countText(r.prior[key])+'</small></span><strong>'+countText(r[key])+'</strong><em>'+changeLabel(r[key],r.prior[key])+'</em></li>').join('')+'</ol>'+
   '<div class="paRatios">'+pair('Переходы от просмотров',ratio(r.clicks,r.views))+
   (r.hasOrders?pair('Выкуплено из заказанного',ratio(r.sold,r.qty)):'')+'</div>'+
   '<details class="dbPanel"><summary>Как считаем показатели'+icon('down')+'</summary>'+
   '<p>Учитываем '+days+' полных дней до вчерашнего включительно. Сравниваем с предыдущими '+days+' днями. При нуле в прошлом периоде изменение не рассчитываем.</p>'+
   '<p>Делим все переходы к товарам на все просмотры за период. Один человек может открыть несколько товаров.</p>'+
   (r.hasOrders?'<p>Считаем штуки в заказах за выбранный период. Для доли выкупа делим подтверждённое количество без возвратов на заказанное. Товары на проверке пока не входят в выкупы.</p>':'<p>Когда появятся данные о заказах, добавим количество заказанных товаров и долю выкупа.</p>')+
   '</details></section>'
 }
 function contextNote(r){
  if(r.sold)return ''
  if(r.waiting)return '<p class="paNote">Покупка на проверке. После подтверждения в доход может войти '+rub(r.waiting)+'.</p>'
  return '<p class="paNote">'+(r.clicks?'Переходы уже есть. Доход появится после первого подтверждённого выкупа.':'Просмотры и переходы появятся после первого полного дня с публикацией.')+'</p>'
 }
 const reportPlaceholder=k=>'<span class="paPlaceholder pic" aria-hidden="true">'+icon(k)+'</span>'
 const reportCover=id=>connected()?scene(id):reportPlaceholder(isClip(id)?'content':'user')
 const reportPhoto=i=>connected()?pic(i):reportPlaceholder('bag')
 // Check active links once per product across published posts, including local uploads.
 const originalItems=posts.map(p=>p[3].slice())
 function problem(i,test=false){
  if(!test&&skus[i]?.hidden)return saleStatus(i)
  if(!goods[i]||skus[i]?.removed)return 'Снят с продажи'
  if(skus[i]?.ended)return 'Рекомендация приостановлена'
  return skuSizes(i).some(size=>stock(i,size,test)>0)?'':'Нет в наличии'
 }
 function liveItems(d,id){
  return id<base?d.edits[id]?.items||originalItems[id]:d.logs[id-base]?.items
 }
 function activeIds(d){
  const existing=preview==='new'?[]:['review','clicks'].includes(preview)?[0]:feedOrder.filter(mine)
  return [...new Set(existing.concat(d.logs.map((_,i)=>base+i)))].filter(id=>!d.edits[id]?.hidden&&!d.edits[id]?.deleted&&posts[id])
 }
 function shortages(d){
  const affected=new Map()
  for(const id of activeIds(d)){
   for(const i of new Set(liveItems(d,id)||[])){
    if(!goods[i]||!problem(i))continue
    if(!affected.has(i))affected.set(i,[])
    affected.get(i).push(id)
   }
  }
  return affected
 }
 const families=[[0,4,5,17,24],[1,15,22],[2,13,23],[3,16,28],[6,20,27],[7,21,29],[8,14],[10,18,26],[12,19,25]]
 function alternatives(d,id,i){
  return (families.find(a=>a.includes(i))||[]).filter(n=>!liveItems(d,id)?.includes(n)&&approved(d,n)&&!problem(n))
 }
 const titleOf=id=>({0:'Голубая рубашка',2:'Белая футболка',5:'За пионами',7:'Коралловый пион',9:'Рубашка на лето'})[id]||posts[id][2]||'Без подписи'
 function pickerBody(d,id,i){
  const options=alternatives(d,id,i),n=view.swap?.n
  if(!options.length)return '<p>Среди ваших товаров пока нет доступной замены.</p>'+dual('all','К товарам')+dual('swapCancel','Закрыть')
  return '<div class="paPick"><b>Замена в одной публикации</b><p>Вещь будет отмечена как аналог. Проверьте цену, фото и подпись перед заменой.</p>'+
   options.map(j=>dual('swapSelect:'+j,product(j)+(j===n?icon('check'):''),'paOption').replace('<button','<button aria-pressed="'+(n===j)+'"')).join('')+
   (options.includes(n)?dual('swapSave','Подтвердить замену на аналог','cta'):'')+dual('swapCancel','Отмена','trSoft')+'</div>'
 }
 function publicationCount(n){
  return n+' '+({one:'публикация',few:'публикации',many:'публикаций'}[new Intl.PluralRules('ru').select(n)]||'публикаций')
 }
 function warnings(d){
  const problems=shortages(d),watch=boxOf(d).watch||{}
  for(const key of Object.keys(watch))if(watch[key]&&goods[+key]&&!problems.has(+key))problems.set(+key,[])
  if(!problems.size)return ''
  return '<section class="paIssues"><h3>Доступность товаров</h3>'+[...problems].map(([i,list])=>{
   const open=view.issue===i,summary=[problem(i)||'Снова в наличии',list.length?publicationCount(list.length):'',watch[i]&&problem(i)?'Ждём поступления':''].filter(Boolean).join(' · ')
   return '<div class="paIssue">'+dual('issue:'+i,reportPhoto(i)+'<span><b>'+esc(goods[i][1])+'</b><small>'+esc(summary)+'</small></span>'+icon('down'),'paToggle').replace('<button','<button aria-expanded="'+open+'"')+
    (open?'<div class="paLinks">'+dual('showLinks:'+i,'Где используется'+icon('forward'),'rsJump')+(skus[i]?.removed?'':btn('item:'+i,'Открыть товар'+icon('forward'),'paLink'))+
     list.map(id=>'<div class="paAffected">'+dual('view:'+id,'<span class="chThumb">'+reportCover(id)+'</span><span>'+esc(titleOf(id))+'</span>'+icon('forward'),'paPost')+
       (!connected()?'<p>Для замены нужна сеть.</p>':view.swap?.id===id?pickerBody(d,id,i):dual('swap:'+id,'Выбрать замену','trSoft').replace('<button','<button aria-label="Выбрать замену · '+esc(titleOf(id))+'"'))+'</div>').join('')+'</div>':'')+'</div>'
  }).join('')+'</section>'
 }
 function issueAction(cmd,n,d){
  const focus=(key,y=main.scrollTop)=>{
   redraw(y,0)
   requestAnimationFrame(()=>{
    const el=main.querySelector('[data-a="make:'+key+'"]')||main.querySelector('.paToggle,.chMetrics')
    el?.focus({preventScroll:true})
    if(el&&(el.getBoundingClientRect().top<main.getBoundingClientRect().top||el.getBoundingClientRect().bottom>nav.getBoundingClientRect().top))el.scrollIntoView({block:'center'})
   })
  }
  message=''
  if(cmd==='issue'){
   view.issue=view.issue===n?null:n;view.swap=null
   return focus('issue:'+n)
  }
  const i=view.issue,id=cmd==='swap'?n:view.swap?.id
  if(cmd==='swapCancel'){view.swap=null;return focus('swap:'+id)}
  if(!connected()||!recheckCatalog()||!shortages(d).get(i)?.includes(id)||cmd==='swapSave'&&view.swap?.price!==goods[view.swap?.n]?.[2]){
   view.swap=null;message='Доступность изменилась. Проверьте товар ещё раз.';return redraw(0)
  }
  if(cmd==='swap'){
   view.swap={id};return focus(alternatives(d,id,i).length?'swapSelect:'+alternatives(d,id,i)[0]:'swapCancel')
  }
  const selected=cmd==='swapSelect'?n:view.swap?.n
  if(!alternatives(d,id,i).includes(selected)){view.swap=null;message='Замена больше недоступна';return redraw(0)}
  if(cmd==='swapSelect'){view.swap.n=selected;view.swap.price=goods[selected][2];return focus('swapSelect:'+selected)}
  if(!storeChange(d,id,i,selected)){message='Не удалось сохранить замену';return redraw(0)}
  view.swap=null;load()
  if(!shortages(d).has(i)&&!boxOf(d).watch?.[i])view.issue=null
  message='Товар заменён в публикации «'+titleOf(id).slice(0,55)+'»'
  redraw(0)
 }
 window.addEventListener('storage',e=>{
  if(e.key===skuKey&&route==='studio:brand'&&!dlg.open&&main.querySelector('.mc,.flVariant')&&!main.querySelector('.flPlan[data-dirty],#mcQ:focus'))go(route,true,main.scrollTop,0)
  if(e.key===skuKey&&route==='studio:author'&&['home','items','sample'].includes(tab))requestAnimationFrame(()=>{
   if(route!=='studio:author'||!['home','items','sample'].includes(tab))return
   if(view.swap||view.box?.removeId!=null){view.swap=null;if(view.box)view.box.removeId=null;message='Цена или наличие изменились. Проверьте товар ещё раз.'}
   redraw()
  })
 })
 const orderTitles={earned:'По доходу',sold:'По выкупам',views:'По просмотрам',clicks:'По переходам'}
 const sortOf=r=>Object.hasOwn(orderTitles,view.rank)?view.rank:r.sold?'earned':'clicks'
 function recRank(r){
  const k=sortOf(r)
  return r.rows.slice().sort((a,b)=>b[k]-a[k]||b.earned-a.earned||b.clicks-a.clicks||a.id-b.id)
 }
 function recButton(row,k){
  const unit=k==='earned'?rub(row.earned):countText(row[k])
  const below=k==='earned'?'Выкуплено · '+row.sold+' шт.':rub(row.earned)+' дохода'
  return dual('reportPost:'+row.id,'<span class="chThumb">'+reportCover(row.id)+'</span><span><b>'+esc(row.name)+'</b><small>'+below+'</small></span><strong>'+unit+'</strong>'+icon('forward'),'chTask chPost')
 }
 function recList(r){
  const k=sortOf(r),rows=recRank(r)
  return '<section class="dbList"><h3>Результаты рекомендаций</h3><div class="dbRanks" role="group" aria-label="Сортировка рекомендаций">'+Object.keys(orderTitles).map((x,i)=>section('rank:'+x,['Доход','Выкупы','Просмотры','Переходы'][i],k===x)).join('')+'</div>'+
    '<div aria-live="polite">'+rows.slice(0,view.more?rows.length:3).map(row=>recButton(row,k)).join('')+'</div>'+
    (rows.length>3?dual('moreResults',view.more?'Свернуть':'Все рекомендации · '+rows.length,'dbMore'):'')+'</section>'
 }
 function statsStrip(r){
  return [['Просмотры',r.views],['Переходы',r.clicks],['Выкуплено',r.sold]].map(([title,n])=>'<span><b>'+countText(n)+'</b>'+title+'</span>').join('')
 }
 function homeNumbers(r){
  const model=mxReport(false)
  return mxChart(model,false)+contextNote(r)+dual('income','Начисления и выплаты'+icon('forward'),'mxLink')+warnings(data())+(model.x.at?mxBreakdown(model):r.rows.length?recList(r):'')
 }
 const countText=n=>n.toLocaleString('ru')
 // Only pending offers participate. Accepting, declining and messaging remain explicit.
 function rulesOf(d){
  const p=d.offerRules||{}
  return {
   cats:categories.map(c=>c[0]).filter(k=>p.cats?.includes(k)),
   favorites:brands.filter(k=>p.favorites?.includes(k)),hide:p.hide!==false}
 }
 function offerPolicy(d,p=rulesOf(d)){
  const byItem=goods.map(([b],i)=>({
   favorite:p.favorites.includes(brands[b]),
   wrong:p.cats.length>0&&!categories.some(([key,,,ids])=>p.cats.includes(key)&&ids.includes(i))
  }))
  return t=>{
   if(t.type!=='offer'||t.phase!=='offered'||!byItem[t.i])return null
   const {wrong,favorite}=byItem[t.i]
   const reason=wrong?'Категория вне вашего выбора':''
   return {concealed:p.hide&&!!reason,reason,favorite,rank:(reason?-0.5:0)+(favorite?0.25:0)}
  }
 }
 const canSeeThread=(t,r)=>r==='brand'&&t.authorIndex!=null||!t.name&&(isMuse(t.i)||r==='author'&&t.type==='offer'&&!!goods[t.i])
 function ruleLinks(d,hidden){
  const p=rulesOf(d),active=p.cats.length||p.favorites.length
  return '<div class="orLinks">'+dual('rules','<b>Правила предложений</b>'+icon('forward'),'orEntry'+(active?' active':''))+
   (hidden?dual('hiddenOffers','Скрытые · '+countText(hidden),'orHidden'):'')+'</div>'
 }
 function rulePanel(d){
  const p=rulesOf(d)
  const chips=(field,values,selection)=>values.map(([key,label])=>'<label><input type="checkbox" name="'+field+'" value="'+esc(key)+'"'+(selection.includes(key)?' checked':'')+'><span>'+esc(label)+'</span></label>').join('')
  return '<div class="tqTop orTop">'+ico('make:rulesBack','back','К задачам')+'<h2 tabindex="-1">Правила предложений</h2></div>'+
   '<form id="offerRules" class="orForm" novalidate>'+
   '<div role="alert" id="orError"></div>'+
   '<fieldset><legend>Категории товаров</legend><p>Выберите товары, которые вам интересны. Если ничего не выбрать, останутся все категории.</p><div class="orChips">'+chips('cats',categories,p.cats)+'</div></fieldset>'+
   '<fieldset><legend>Любимые бренды</legend><p>Сначала покажем товары этих брендов из выбранных категорий.</p><div class="orChips">'+chips('favorites',brands.map(v=>[v,v]),p.favorites)+'</div></fieldset>'+
   '<label class="orToggle"><input type="checkbox" name="hide"'+(p.hide?' checked':'')+'><span>Скрывать другие категории</span></label>'+
   '<p>Скрытые предложения останутся в разделе «Задачи». Брендам не придёт отказ.</p>'+
   '<div class="orPreview" aria-live="polite"></div><div class="orActions"><button type="button" data-a="make:clearRules">Сбросить</button><button type="submit" class="cta">Сохранить</button></div></form>'
 }
 function bindRules(form){
  const error=form.querySelector('#orError'),preview=form.querySelector('.orPreview')
  const d=data(),offers=Object.values(d.threads).filter(t=>t.type==='offer'&&t.phase==='offered')
  function read(){
   const f=new FormData(form)
   return {cats:f.getAll('cats'),favorites:f.getAll('favorites'),hide:f.has('hide')}
  }
  function update(){
   const p=read()
   if(!p){preview.textContent='';return}
   const policy=offerPolicy(d,p),matches=offers.filter(t=>!policy(t).reason).length
   preview.textContent=offers.length?'Подходит '+countText(matches)+' из '+countText(offers.length)+(p.hide?' · Скрыто '+countText(offers.length-matches):' · Видны все'):'Правила применятся к новым предложениям'
  }

  form.oninput=update
  form.clearRules=()=>{

   for(const input of form.querySelectorAll('input[type=checkbox]'))input.checked=input.name==='hide'
   update()
  }
  form.onsubmit=e=>{
   e.preventDefault()
   const p=read()

   const fresh=data()
   fresh.offerRules=p
   if(!save(fresh)){error.textContent='Не удалось сохранить правила. Попробуйте ещё раз.';return}
   finishRules(true)
  }
  update()
 }
 function finishRules(saved=false){
  const s=queueState('author')
  s.editRules=false
  if(saved){Object.assign(s,{group:'all',unread:false,query:'',index:0,order:'priority',concealed:false});message='Правила сохранены'}
  go(route,true,saved?0:s.beforeRules||0,-1)
  requestAnimationFrame(()=>main.querySelector('.orEntry')?.focus({preventScroll:true}))
  return true
 }
 function offerActionsInQueue(cmd,s){
  if(cmd==='rules'){
   s.editRules=true;s.beforeRules=main.scrollTop;message=''
   go(route,true,0,1)
   requestAnimationFrame(()=>main.querySelector('.orTop h2')?.focus({preventScroll:true}))
   return true
  }
  if(cmd==='rulesBack')return finishRules()
  if(cmd==='clearRules'){main.querySelector('#offerRules')?.clearRules();return true}
  if(cmd==='hiddenOffers'){
   s.previous={group:s.group,unread:s.unread,query:s.query,index:s.index,order:s.order,y:main.scrollTop}
   Object.assign(s,{group:'all',unread:false,query:'',index:0,order:'priority',concealed:true})
   message='';go(route,true,0,1)
   return true
  }
  if(cmd==='visibleOffers'){
   Object.assign(s,s.previous||{},{concealed:false})
   go(route,true,s.previous?.y||0,-1)
   requestAnimationFrame(()=>main.querySelector('.orHidden,.orEntry')?.focus({preventScroll:true}))
   return true
  }
  return false
 }
 const queueSize=20
 const taskGroups={author:{all:'Все',attention:'Требуют внимания',offer:'Предложения',sample:'Образцы',reply:'Ответы',draft:'Черновики'},
  brand:{all:'Все',request:'Запросы',ship:'К отправке',post:'Публикации',reply:'Ответы'}}
 function queueState(r){
  const key=r+'Queue'
  return view[key]??={group:'all',unread:false,query:'',order:'priority',index:0,scroll:0,focus:''}
 }
 const inQueue=r=>r==='author'?tab==='tasks':page()==='tasks'
 function taskGroup(t,r){
  if(!canSeeThread(t,r)||t.id==='welcome'||t.phase==='deleted')return ''
  if(r==='brand'){
   if(t.phase==='pending')return 'request'
   if(t.type==='sample'&&t.phase==='approved'&&t.place!=null)return 'ship'
   if(t.type==='sample'&&t.issue)return 'request'
   if(t.unread===r&&(t.type==='post'||t.phase==='done'))return 'post'
  }else{
   if(t.type==='offer'&&t.phase==='offered')return 'offer'

   if(t.type==='sample'&&t.phase==='approved'&&t.place==null)return 'attention'
   if(t.type==='sample'&&t.phase==='sent')return t.delivered&&!t.issue?'attention':'sample'
  }
  return t.unread===r?'reply':''
 }
 function eachTask(d,r,visit,includeHidden=false){
  const policy=offerPolicy(d)
  for(const t of Object.values(d.threads)){
   const group=taskGroup(t,r)
   const info=group==='offer'?policy(t):null
   if(group&&(includeHidden||!info?.concealed))visit(group,t,null,info)
  }
  if(r==='author')for(const kind of ['photo','video']){
   const item=d.drafts[kind]
   if(item&&(item.file||item.items?.length||item.caption?.trim()))visit('draft',item,kind)
  }
 }
 function tasksButton(d,r){
  let n=0
  eachTask(d,r,g=>{if(r==='brand'||g==='attention')n++})
  const mark='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="m8 12 2.6 2.6L16 9"/></svg>'
  return dual('tasks',mark+'<b>Задачи</b>'+(r==='author'?'<span class="dbHint">'+(n?'К выполнению':'Всё в порядке')+'</span>':'')+'<span class="tqCount">'+countText(n)+'</span>'+icon('forward'),'tqButton'+(n?' hasTasks':''))
 }
 function queueData(d,r,concealed=false){
  const list=[]
  eachTask(d,r,(group,item,kind,info)=>{
   if(!!info?.concealed!==concealed)return
   list.push({group,item,kind,priority:group==='attention'?3:['ship','sample'].includes(group)?2:group==='reply'?1:info?.rank||0,reason:info?.reason,at:item.at||0,})
  },true)
  return list
 }
 function taskLabel(row,r){
  const {group,item:t,kind}=row
  if(kind)return [kind==='video'?'Продолжить видео':'Продолжить пост',t.caption||'Черновик','']
  const sender= r==='author'?brands[goods[t.i][0]]:authors[0]
  const title=t.issue?'Проблема с доставкой':({attention:t.phase==='approved'?'Выберите пункт выдачи':'Подтвердите получение',offer:offerKind(t),accepted:'Добавлено',archive:'Архив',sample:'Образец в пути',request:t.type==='sample'?'Запрос образца':'Запрос карточки',ship:'Отправить образец',post:'Публикация',reply:'Новый ответ'})[group]
  const note=t.type==='sample'?sampleStatus(t):t.type==='offer'?(t.pinned&&!row.kind&&r==='author'?'Сохранено · ':'')+categoryName(t.i)+' · Цена '+price(goods[t.i][2]):t.lines.at(-1)?.[1]||''
  return [sender+' · '+title,goods[t.i][1],note]
 }
 function queueRow(row,r){
  const {item:t,kind}=row
  const [title,desc,note]=taskLabel(row,r)
  const key=kind?'continue:'+kind:'thread:'+t.id
  const dot=t.unread===r?'<i class="tqDot" aria-label="Непрочитано"></i>':''
  return dual(esc(key),'<span class="chThumb">'+(kind?icon('content'):pic(t.i))+'</span><span><b>'+dot+esc(title)+'</b><span class="tqSub">'+esc(desc)+'</span>'+(note?'<small>'+esc(note)+'</small>':'')+(row.reason?'<small class="orReason">'+row.reason+'</small>':'')+'</span>'+icon('forward'),'chTask tqRow')
 }
 function pageControls(state,size,prefix){
  const last=Math.max(0,Math.ceil(size/queueSize)-1)
  state.index=Math.max(0,Math.min(last,state.index||0))
  if(size<=queueSize)return ''
  const lo=state.index*queueSize
  const step=(by,k,label)=>btn('make:'+prefix+':'+by,icon(k),'',label).replace('<button','<button'+(state.index+by<0||state.index+by>last?' disabled':''))
  return '<div class="tqPager">'+step(-1,'back','Предыдущая страница')+'<span aria-live="polite">'+countText(lo+1)+'–'+countText(Math.min(size,lo+queueSize))+' из '+countText(size)+'</span>'+step(1,'forward','Следующая страница')+'</div>'
 }
 function queueResults(rows,r){
  const state=queueState(r),q=clean(state.query),shelf=r==='author'&&state.fromGoods&&!state.concealed,groups=shelf?{offer:'Входящие',pinned:'Сохранённые',accepted:'Добавленные',archive:'Архив',all:'Все'}:taskGroups[r]
  const counts={all:0},results=[],words=q.split(/\s+/)
  for(const row of rows){
   if(state.unread&&row.item.unread!==r)continue
   if(q){
    const haystack=row.search??=clean([...taskLabel(row,r),row.item.task,row.item.lines?.at(-1)?.[1]].join(' '))
    if(!words.every(part=>haystack.includes(part)))continue
   }
   counts.all++;counts[row.group]=(counts[row.group]||0)+1
   if(shelf&&row.item.pinned)counts.pinned=(counts.pinned||0)+1
   if(state.group==='all'||row.group===state.group||shelf&&state.group==='pinned'&&row.item.pinned)results.push(row)
  }
  const weight=row=>state.order==='priority'?row.priority:0
  results.sort((a,b)=>state.order==='old'?a.at-b.at:weight(b)-weight(a)||b.at-a.at)
  const filters=Object.entries(groups).filter(([k])=>shelf||k==='all'||counts[k]||k===state.group)
   .map(([key,name])=>section('taskFilter:'+key,name+' <span>'+countText(counts[key]||0)+'</span>',state.group===key)).join('')
  const pager=pageControls(state,results.length,'taskPage')
  const first=state.index*queueSize
  const cards=results.slice(first,first+queueSize).map(row=>queueRow(row,r)).join('')
  const none='<div class="tqBlank" role="status"><b>'+(q?'Ничего не найдено':state.unread?'Нет новых задач':'В этой категории задач нет')+'</b>'+dual('taskReset','Сбросить фильтры','trSoft')+'</div>'
  return '<div class="tqFilters" role="group" aria-label="Категории задач">'+filters+'</div>'+pager+(cards||none)+(results.length-first>6?pager:'')
 }
 function taskPage(d,r='author'){
  if(view[r]&&d.threads[view[r]])return threadBody(d.threads[view[r]],r)
  const state=queueState(r)
  if(r==='author'&&state.editRules)return rulePanel(d)
  if(state.group==='work')state.group='all'
  const off=r==='author'&&state.concealed,shelf=r==='author'&&state.fromGoods&&!off,rows=offerRows(d,r,state,queueData(d,r,!!off))
  const hiddenCount=r==='author'&&!off?queueData(d,r,true).length:0
  const unreadToggle=rows.length?'<button class="tqUnread" data-a="make:taskNew" aria-label="Только непрочитанные" aria-pressed="'+!!state.unread+'">Только новые</button>':''
  const top='<div class="tqTop">'+ico(off?'make:visibleOffers':'make:taskHome','back',off?'К задачам':shelf?'К товарам':'Вернуться на главную')+'<h2>'+(off?'Скрытые':shelf?'Предложения':'Задачи')+'</h2>'+unreadToggle+'</div>'+(off?'<p class="orHelp">Здесь товары из других категорий. Их можно добавить к себе или обсудить с брендом.</p>':r==='author'?ruleLinks(d,hiddenCount):'')
  if(!rows.length&&off)return top+dual('visibleOffers','К задачам','trSoft')
  if(!rows.length&&hiddenCount)return top+'<div class="tqBlank"><b>Все предложения скрыты</b><p>Измените правила или откройте скрытые предложения.</p></div>'
  if(!rows.length)return top+'<div class="tqBlank"><b>Сейчас задач нет</b><p>Здесь появятся '+(r==='author'?'предложения брендов, ответы и черновики.':'запросы блогеров и новые ответы.')+'</p>'+dual('taskHome','На главную','trSoft')+'</div>'
  const opts=[['priority','По приоритету'],['recent','Сначала новые'],['old','Сначала старые']]

  if(!opts.some(([key])=>key===state.order))state.order='priority'
  const search='<div class="tqTools"><div class="crFind">'+icon('search')+'<input id="taskQuery" type="search" autocomplete="off" maxlength="100" placeholder="'+(shelf?'Поиск':'Поиск задач')+'" aria-label="'+(shelf?'Поиск предложений':'Поиск задач')+'"  value="'+esc(state.query)+'"></div><select id="taskOrder" aria-label="Сортировка задач">'+opts.map(([key,label])=>'<option value="'+key+'"'+(key===state.order?' selected':'')+'>'+label+'</option>').join('')+'</select></div>'
  return top+search+'<div class="tqOutput">'+queueResults(rows,r)+'</div>'
 }
 function alignQueue(){
  const bar=main.querySelector('.tqFilters'),active=bar?.querySelector('[aria-pressed=true]')
  if(active)bar.scrollLeft=active.offsetLeft-(bar.clientWidth-active.offsetWidth)/2
 }
 function bindQueue(){
  const form=main.querySelector("#offerRules")
  if(form)return bindRules(form)
  const input=main.querySelector('#taskQuery'),order=main.querySelector('#taskOrder')
  if(!input)return
  const r=channel(),state=queueState(r)
  let rows
  const update=()=>{
   state.index=0;state.query=input.value;state.order=order.value
   main.querySelector('.tqOutput').innerHTML=queueResults(rows??=offerRows(data(),r,state,queueData(data(),r,!!state.concealed)),r)
   main.scrollTop=0;alignQueue();rememberShoppingPage()
  }
  input.refreshRows=()=>{rows=null;update()};input.oninput=update;order.onchange=update
  requestAnimationFrame(alignQueue)
 }
 function returnTasks(r){
  const state=queueState(r)
  view[r]=''
  go(route,true,state.scroll||0,-1)
  requestAnimationFrame(()=>{
   const target=main.querySelector('[data-a="'+CSS.escape(state.focus)+'"]')||main.querySelector('#taskQuery,.tqTop button')
   target?.focus({preventScroll:true})
  })
  return true
 }
 function leaveTasks(r){
  view[r]=''
  if(r==='author'&&queueState(r).fromGoods){
   const s=queueState(r);s.fromGoods=false;tab='items';glRefresh('glOffers',s.homeY||0,-1);return true
  }
  if(r==='author')tab='home';else view.page='home'
  go(route,true,queueState(r).homeY||0,-1)
  requestAnimationFrame(()=>main.querySelector('.tqButton')?.focus({preventScroll:true}))
  return true
 }
 function queueActions(cmd,v,d,r){
  const b=r==='brand'
  if(b&&cmd==='biz'&&v==='inbox')view.brandMailPage={index:0}
  if(cmd==='tasks'){message='';
   const s=queueState(r)
   Object.assign(s,{fromGoods:false,editRules:false,concealed:false,group:b&&['ship','request'].includes(v)?v:'all',unread:false,query:'',index:0,order:'priority',scroll:0,focus:'',homeY:main.scrollTop})
   view[r]=''
   if(b)enter('tasks');else change('tasks')
   return true
  }
  if(!inQueue(r))return false
  const s=queueState(r)
  if(!b&&offerActionsInQueue(cmd,s))return true
  if(!b&&message==='Правила сохранены')message=''
  if(cmd==='taskNew'){
   s.unread=!s.unread;s.index=0
   go(route,true,0,0)
   requestAnimationFrame(()=>main.querySelector('.tqUnread')?.focus({preventScroll:true}))
   return true
  }
  if(cmd==='taskHome'){if(!b)message='';return leaveTasks(r)}
  if(cmd==='threads')return returnTasks(r)
  if(cmd==='thread'&&d.threads[v]){
   if(!view[r]){s.scroll=main.scrollTop;s.focus='make:thread:'+v}
   showThread(d,v);return true
  }
  if(cmd==='continue'&&!b&&['photo','video'].includes(v)&&d.drafts[v]){
   kind=v;change('create');return true
  }
  if(cmd==='taskFilter'||cmd==='taskReset'||cmd==='taskPage'){
   if(cmd==='taskPage')s.index+=Number(v)
   else{
    s.group=cmd==='taskReset'?'all':v
    if(cmd==='taskReset'){s.unread=false;s.query='';s.order='priority'}
    s.index=0
   }
   go(route,true,0,0)
   requestAnimationFrame(()=>main.querySelector('.tqFilters [aria-pressed=true]')?.focus({preventScroll:true}))
   return true
  }
  return false
 }
 function overview(d){
  const summary=reportData()
  const first=preview==='new'&&!activeIds(d).length
  const head='<div class="chHeading"><h2>Главная</h2>'+(first?'':'<div class="chPeriod" role="group" aria-label="Период">'+[7,30].map(n=>section(String(n),n+' дней',days===n)).join('')+'</div>')+'</div>'
  const start='<div class="chFirst"><div class="chStill">'+reportPhoto(0)+reportPhoto(1)+'</div><h3>Первая рекомендация</h3><p>Выберите вещь, которую хотите показать подписчикам. К публикации можно добавить фото или видео.</p>'+dual('all','Выбрать товар','chPrimary')+'</div><p class="chEmpty">После публикации здесь появятся просмотры, переходы к товарам и покупки.</p>'
  return '<div class="ch">'+head+offlineText()+(first?start:tasksButton(d,'author')+(summary?homeNumbers(summary):''))+'</div>'
 }
 const pinMark='<svg class="bioPin" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14 2l8 8-2 2-2-1-4 5v3l-4-3-7 6-1-1 6-7-3-4h3l5-4-1-2z"/></svg>'
 function identity(d){
  if(!workspace.allowed('author'))return {}
  d=d||data()
  const r=applicant?personalRead('apply.author',{}):{}
  const x=d.identity||(applicant?{name:r.name,bio:r.about,handle:'creator'}:{})
  return {
   ...(applicant?{followers:0}:{}),name:x.name||authors[0],handle:x.handle||peopleInfo[0][0],bio:x.bio??peopleInfo[0][2],
   avatar:/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(x.avatar)?x.avatar:'',
   tg:x.tg||'',vk:x.vk||'',pins:Array.isArray(d.pins)?d.pins:[]
  }
 }
 function sorted(list,pins=[]){
  const rank=id=>pins.includes(id)?pins.indexOf(id):pins.length
  return list.sort((a,b)=>rank(a)-rank(b))
 }
 function social(x){
  const links=[['tg','t.me','Telegram'],['vk','vk.com','ВКонтакте']].map(([k,domain,title])=>x[k]&&/^[a-z0-9_.]+$/i.test(x[k])?'<a target="_blank" rel="noopener noreferrer nofollow" href="https://'+domain+'/'+x[k]+'">'+title+' ↗</a>':'').join('')
  return links?'<div class="bioSocial">'+links+'</div>':''
 }
 function portrait(x){
  return x.avatar?'<img class="avatarLarge" src="'+x.avatar+'" alt="">':img(faces[0],'avatarLarge')
 }
 function profile(d){
  const x=profileData('author:0')
  function metric(n,a,b,c){return '<span class="stat"><b>'+n.toLocaleString('ru-RU')+'</b><small>'+plural(n,a,b,c)+'</small></span>'}
  return privatePosts(d)+'<div class="bioHead"><div class="stats">'+portrait(x)+metric(x.publications.length,'пост','поста','постов')+metric(x.followers,'подписчик','подписчика','подписчиков')+metric(x.items.length,'товар','товара','товаров')+'</div><h2>'+esc(x.name)+'</h2><p>'+esc(x.bio)+'</p>'+social(x)+
   '<div class="profileButtons">'+dual('bioEdit','Редактировать','cta')+btn('author:0','Предпросмотр','soft')+ico('make:bioShare','share','Поделиться профилем')+'</div>'+btn('display:main',icon('bag')+'Моя витрина'+icon('forward'),'ideaEntry')+btn('idea:home',icon('save')+'Идеи'+icon('forward'),'ideaEntry')+'</div>'+library(d)
 }
 function editProfile(){
  const x=identity()
  let avatar=x.avatar,small=data().identity?.small||''
  const field=(k,label,max,placeholder)=>'<label>'+label+'<input name="'+k+'" value="'+esc(x[k])+'" maxlength="'+max+'" placeholder="'+placeholder+'" '+(k==='name'?'':'autocapitalize="none" spellcheck="false"')+'></label>'
  panel('Редактировать профиль','<form class="bioForm" autocomplete="off" novalidate><div class="bioPhoto">'+portrait(x)+'<input type="file" hidden accept="image/jpeg,image/png,image/webp,image/heic,image/heif"><button type="button" id="bioPhoto">Изменить фото</button><button type="button" id="bioClear" '+(avatar?'':'hidden')+'>Сбросить</button></div>'+
    field('name','Имя',40,'Как вас зовут')+field('handle','Имя пользователя',24,'anna.mir')+'<small id="bioUrl"></small>'+
    '<label>О себе<textarea name="bio" rows="3" maxlength="160" placeholder="О чём ваши рекомендации">'+esc(x.bio)+'</textarea></label>'+
    field('tg','Telegram',90,'@ник или ссылка на t.me')+field('vk','ВКонтакте',90,'Имя страницы или ссылка на vk.com')+
    '<div role="alert"></div><button type="submit" class="cta">Сохранить</button></form>')
  const f=dlg.querySelector('.bioForm'),el=k=>f.elements.namedItem(k),val=k=>el(k).value.trim(),file=f.querySelector('[type=file]'),photo=f.querySelector('img'),clear=f.querySelector('#bioClear'),saveBtn=f.querySelector('[type=submit]'),error=f.querySelector('[role=alert]')
  const slug=()=>val('handle').replace(/^@/,'').toLowerCase()
  const showUrl=()=>{f.querySelector('#bioUrl').textContent='Ваш ник в ссылке · @'+slug()}
  showUrl();el('handle').oninput=showUrl
  f.querySelector('#bioPhoto').onclick=()=>file.click()
  clear.onclick=()=>{avatar=small='';clear.hidden=true;photo.src='a/'+faces[0];error.textContent=''}
  file.onchange=async()=>{
   const blob=file.files[0];file.value=''
   if(!blob)return
   if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(blob.type)||blob.size>12*1024**2){error.textContent='Выберите фотографию до 12 МБ.';return}
   saveBtn.disabled=clear.disabled=f.querySelector('#bioPhoto').disabled=true
   const url=URL.createObjectURL(blob)
   try{
    error.textContent=''
    const im=new Image();im.src=url;await im.decode()
    const w=im.naturalWidth,h=im.naturalHeight,a=Math.min(w,h)
    function crop(n,q){
     const c=document.createElement('canvas');c.width=c.height=n
     const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,n,n)
     ctx.drawImage(im,(w-a)/2,(h-a)/2,a,a,0,0,n,n)
     return c.toDataURL('image/jpeg',q)
    }
    avatar=crop(384,.83);small=crop(80,.50).split(',')[1]
    photo.src=avatar;photo.alt='';photo.classList.remove('bioBlank');clear.hidden=false
   }catch{error.textContent='Не удалось открыть фотографию. Попробуйте JPEG или PNG.'}
   finally{URL.revokeObjectURL(url);saveBtn.disabled=clear.disabled=f.querySelector('#bioPhoto').disabled=false}
  }
  f.onsubmit=e=>{
   e.preventDefault()
   const invalid=(k,msg)=>{error.textContent=msg;el(k).focus()}
   const name=val('name'),handle=slug(),bio=val('bio')
   if(!name)return invalid('name','Укажите имя.')
   if(!/^[a-z0-9_][a-z0-9_.]{1,22}[a-z0-9_]$/.test(handle)||handle.includes('..'))return invalid('handle','Для ника используйте от 3 до 24 латинских букв, цифр, точек или знаков _.')
   if([...peopleInfo.slice(1),...brandInfo].some(([key])=>key===handle))return invalid('handle','Этот ник уже используется.')
   const tg=val('tg').replace(/^(?:https?:\/\/)?t\.me\//i,'').replace(/^@/,'').replace(/\/$/,'')
   const vk=val('vk').replace(/^(?:https?:\/\/)?(?:www\.|m\.)?vk\.(com|ru)\//i,'').replace(/^@/,'').replace(/\/$/,'')
   if(tg&&!/^[a-z][a-z0-9_]{3,31}$/i.test(tg))return invalid('tg','Проверьте имя или ссылку на t.me.')
   if(vk&&!/^[a-z0-9_][a-z0-9_.]{1,48}[a-z0-9_]$/i.test(vk))return invalid('vk','Проверьте имя или ссылку на vk.com.')
   const d=data()
   d.identity={name,handle,bio,tg,vk,avatar,small}
   if(!save(d)){error.textContent='Не удалось сохранить профиль. Проверьте свободное место.';return}
   dismissPanel();redraw(0);main.querySelector('[data-a="make:bioEdit"]')?.focus({preventScroll:true})
  }
 }
 function shareCard(){
  const x=profileData('author:0'),me=data().identity
  // Explicit public fields only, no vault, private uploads, captions or drafts.
  const ids=x.publications.filter(j=>j<base),pins=x.pins.filter(j=>ids.includes(j))
  const card=[x.name,x.bio,x.tg,x.vk,ids,pins,x.followers]
  const enc=btoa(Array.from(new TextEncoder().encode(JSON.stringify(card)),b=>String.fromCharCode(b)).join(''))
  const url=new URL('p.html',location.href)
  url.hash='@'+x.handle+'/'+(enc+(me?.small?'~'+me.small:'')).replaceAll('/','_').replaceAll('+','-').replaceAll('=','')
  showProfileLink(x.name,url.href,'По ссылке видны имя, фото, описание, соцсети и открытые публикации из каталога. Личные публикации не передаются. Ссылка сохраняет эту версию профиля. После изменений отправьте новую.')
 }
 function pair(label,value,cl=''){
  return '<div class="dbPair '+cl+'"><span>'+label+'</span><strong>'+value+'</strong></div>'
 }
 function lineDetails(l){
  return '<details class="dbLine"><summary>'+reportPhoto(l.i)+'<span><b>'+esc(goods[l.i][1])+'</b><small>'+dateLabel(l.ago)+' · '+(l.review?'На проверке':l.back?'Частичный возврат':'Подтверждено')+'</small></span><strong>'+rub(l.earned)+'</strong>'+icon('down')+'</summary>'+
   '<div class="dbMath">'+pair('Оплачено за шт.',price(l.unit))+pair('Куплено',l.qty+' шт.')+
   (l.back?pair('Возвращено',l.back+' шт. · −'+price(l.back*l.unit)):'')+
   pair('Выкуплено',l.sold+' шт.')+pair('Оборот',rub(l.amount))+pair('Комиссия · '+l.rate+'%',rub(l.commission))+
   pair('Ваша доля · '+l.share+'%',rub(l.earned),'dbNet')+
   (l.back?'<p>Из дохода вычтено '+rub(l.adjusted)+' за возврат. Корректировка уже учтена.</p>':'')+
   (l.waiting?'<p>После подтверждения покупки может быть начислено '+rub(l.waiting)+'. Сейчас сумма не входит в доход.</p>':'')+
   '</div></details>'
 }
 function historyRows(r){
  return r.lines.map(l=>'<div class="dbHistory"><small>'+esc(r.rows.find(x=>x.id===l.id).name)+'</small>'+lineDetails(l)+'</div>').join('')
 }
 function testLedger(){
  const rows=demoEntries(false,0)
  if(!rows.length)return ''
  const total=rows.reduce((n,r)=>n+Math.round(r.reward*100),0)
  const amount=(r,q)=>rub(Math.round(saleSplit(r.unit,q,r.c.fee,r.c.share).reward*100))
  return '<section class="trialLedger"><h3>Покупки через профиль</h3><p>За всё время. Не включены в начисления.</p>'+
   pair('Доля после возвратов',rub(total),'dbNet')+
   rows.map(r=>{
    const {c,order,created,unit,qty,size,stage,held,back,received,voided}=r
    return '<details class="dbPanel trialSale"><summary><span>'+esc(r.name)+(size?' · '+esc(size):'')+'<small>'+byName(c)+'</small></span>'+icon('down')+'</summary>'+
     '<p>Заказ №'+esc(order)+(created?' · '+new Date(created).toLocaleDateString('ru-RU'):'')+'<br>'+esc(stage)+'</p>'+
     pair('Цена в заказе',price(unit)+' × '+qty)+
     (voided?pair('Отменено',String(voided)+' шт.'):'')+
     pair('Доля до возвратов',amount(r,received+back+held))+
     (back?pair('Возврат','−'+amount(r,back)):'')+(held?pair('На проверке',amount(r,held)):'')+
     pair('Оборот к расчёту',price(r.turnover))+pair('Комиссия · '+c.fee+'%',rub(Math.round(r.commission*100)))+
     pair('Ваша доля · '+c.share+'%',rub(Math.round(r.reward*100)),'dbNet')+
     '<p>Условия при оформлении · '+(c.v===1?'ранняя версия':'пилот, версия 1')+'. Из расчёта исключены отмены, возвраты, спорные позиции и товары в пути.</p>'+exchange.push(r)+'</details>'
   }).join('')+'</section>'
 }
 function incomeBody(r){
  const prior=windowLabel(days)
  return '<div class="crBalance dbBalance"><span>Ваш доход за '+days+' дней</span><b>'+rub(r.earned)+'</b><div>'+prior+' <strong>'+rub(r.prior.earned)+'</strong></div></div>'+
   '<div class="dbMoney">'+pair('Оборот по рекомендациям',rub(r.amount))+pair('Комиссия LORECO · 35%',rub(r.commission))+pair('Ваша доля комиссии','70%')+
   pair('На проверке',rub(r.waiting))+'</div>'+
   '<details class="dbPanel"><summary>Начисления и возвраты'+icon('down')+'</summary>'+
   pair('До возвратов',rub(r.gross))+pair('Возвраты',r.adjusted?'−'+rub(r.adjusted):rub(0))+pair('Итого за период',rub(r.earned),'dbNet')+
   '<p>Доход уже учитывает возвраты. Сумма на проверке в него не входит.</p></details>'+
   wallet(r)+
   '<details class="dbPanel explanation"><summary>Как считается доход'+icon('down')+'</summary><p>Вы получаете 50–70% комиссии LORECO за подтверждённые покупки по вашим рекомендациям. В первые три месяца после запуска у участников пилота доля 70%, с четвёртого месяца она зависит от числа подписчиков. Пороги пока не утверждены.</p><p>Покупка засчитывается автору, из чьей рекомендации товар добавили в корзину, в том числе из сохранённого. Смена размера и повторное добавление той же позиции автора не меняют. Прямой поиск в каталоге не учитывается.</p><p>При покупке на 10 000 ₽ и условной ставке 35% комиссия составит 3 500 ₽. Из неё вам начислят 2 450 ₽ до банковских расходов.</p></details>'+
   (exchange.live()?.connected?exchange.action('reports','Сверка с брендом'):'')+testLedger()+'<h3>История начислений</h3>'+(historyRows(r)||'<p class="crTip">За этот период начислений пока нет.</p>')
 }
 function postBody(row){
  return '<section class="dbPost" data-report="'+row.id+'"><div class="dbTitle"><span class="chThumb">'+reportCover(row.id)+'</span><span><b>'+esc(row.name)+'</b><small>'+(isClip(row.id)?'Видео':'Пост')+' · '+days+' дней</small></span></div>'+
   '<div class="crBalance dbBalance"><span>Ваш доход</span><b>'+rub(row.earned)+'</b><div>Оборот <strong>'+rub(row.amount)+'</strong></div></div>'+
   '<div class="chNumbers">'+statsStrip(row)+'</div><h3>Товары в рекомендации</h3>'+
   [...new Set([...row.items.map(l=>l.i),...posts[row.id][3]])].map(i=>{
     const items=row.items.filter(l=>l.i===i),total=sums(items)
     if(!items.length)return '<div class="dbNoSales">'+reportPhoto(i)+'<span>'+esc(goods[i][1])+'<small>Нет выкупов</small></span><strong>0 ₽</strong></div>'
     return '<div class="dbSku">'+(items.length>1?pair('Итого · '+esc(goods[i][1]),rub(total.earned),'dbNet'):'')+items.map(lineDetails).join('')+'</div>'
   }).join('')+'</section>'
 }
 function stats(d){
  const cash=report==='money',r=reportData(),row=r?.rows.find(x=>x.id===view.resultId)
  const top=dual('overview',icon('back')+'Главная','chReturn')+offlineText()
  if(!r)return top
  const period='<div class="crLine"><div class="crFilters">'+section('7','7 дней',days===7)+section('30','30 дней',days===30)+'</div></div>'
  const range='<div class="dbRange">'+windowLabel(0)+'</div>'
  if(row)return top+range+postBody(row)
  return top+(cash?'<div class="crSeg">'+section('reach','Аналитика',false)+section('money','Доход',true)+'</div>'+period+range+incomeBody(r):mxDetails(false)+dual('money','Начисления и выплаты'+icon('forward'),'mxLink'))
 }
 function render(title){
  if(tab==='create')return capture(data())
  return '<div class="wsHome creator"><div class="wsTop"><h1>'+(tab==='mine'?btn('workspace','<span class="bioNick">@'+esc(identity().handle)+'</span>'+icon('down'),'wsTitle','Мои профили'):title)+'</h1>'+btn('workBuy','К покупкам','wsReturn')+'</div>'+
   (message?'<div class="crMessage" role="status">'+esc(message)+(message.startsWith('Опубликовано')?btn('make:show',message==='Опубликовано в профиле'?'В профиль':'В ленту','crLink'):'')+'</div>':'')+
   (tab==='home'&&vault.active?syncRow():'')+(tab==='mail'?btn('commentDesk','Комментарии покупателей','soft'):'')+({tasks:taskPage,home:overview,mine:profile,mail:inbox,sample:sampleForm,create,items:catalog,stats}[tab])(data())+'</div>'
 }
 function bind(){
  if(vault.active)vault.display();authorDesk.bindTrio();nav.dataset.studio='author'
  nav.setAttribute('aria-label','Разделы блогера')
  nav.innerHTML=tabs.map((id,j)=>'<button aria-label="'+['Главная','Товары','Создать','Входящие','Профиль'][j]+'" data-a="make:'+id+'" '+((tab==='sample'?'items':['tasks','stats'].includes(tab)?'home':tab)===id?'class="sel" aria-current="page"':'')+'>'+[icon('house'),icon('bag'),icon('plus'),icon('inbox'),icon('user')][j]+(id==='mail'&&unread(data(),'author')?'<i class="trDot" aria-label="Есть новые сообщения"></i>':'')+'</button>').join('')
  if(tab==='create'){bindCapture();return}
  if(tab==='items')bindGoods()
 }
 function clear(){
  if(!workspace.allowed('author'))return
  try{indexedDB.deleteDatabase('loreco.creator.files')}catch{}
 }
 function discard(k){
  if(!k||data().logs.some(l=>l.file===k))return
  const media=cache.get(k)
  if(media){URL.revokeObjectURL(media.src);URL.revokeObjectURL(media.cover);cache.delete(k)}
  fileEntry(k,null).catch(()=>{})
 }
 async function validate(file,type){
  const movie=type==='video'
  if(file.size>40*1024*1024||!(movie?/^video\/(mp4|webm|quicktime)$/:/^image\/(png|jpeg|webp)$/).test(file.type))throw Error('Выберите '+(movie?'видео MP4, MOV или WebM':'фото JPG, PNG или WebP')+(vault.active?' до 1,5 МБ.':' до 40 МБ.'))
  const url=URL.createObjectURL(file)
  try{
   if(!movie){const im=new Image();im.src=url;await im.decode();return null}
   const v=document.createElement('video')
   v.muted=true;v.playsInline=true
   await new Promise((resolve,reject)=>{
    const timeout=setTimeout(reject,10000)
    v.onloadeddata=()=>{clearTimeout(timeout);resolve()}
    v.onerror=()=>{clearTimeout(timeout);reject()}
    v.src=url;v.load()
   })
   if(v.duration>.1&&Number.isFinite(v.duration))await waitEvent(v,'seeked',()=>{v.currentTime=Math.min(.4,v.duration*.25)},2500).catch(()=>{})
   const canvas=document.createElement('canvas')
   canvas.width=400;canvas.height=Math.min(1100,400*v.videoHeight/v.videoWidth)
   canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height)
   return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85))
  }finally{URL.revokeObjectURL(url)}
 }
 function redraw(y=main.scrollTop,dir=0){
  go('studio:author',true,y,dir)
 }
 function change(to){
  if(to==='create'&&tab!=='create'){
   lastTab=tab==='items'&&view.box?.pick?'home':tab
   if(!['home','mine','items','mail','tasks'].includes(lastTab))lastTab='home'
   const t=draft(data())
   stage=t.file&&cache.has(t.file)?'edit':'camera'
   intent=stage==='camera'
  }
  message='';tab=to;redraw(0,1)
 }
 function action(a,locked=false){
  const [,cmd,value]=a.split(':'),i=Number(value),d=data(),t=draft(d)
  if(!locked&&navigator.locks&&['accept','ship','submitSample','invite','decline','cancelThread'].includes(cmd)){
   const at=route
   navigator.locks.request('loreco.sku.write',()=>{if(at===route)action(a,true)})
   return true
  }
  if(route==='studio:brand'){
   if(exchange.staff())return
   if(cmd==='mc')return mcAction(value,a.split(':')[3],d)
   if(cmd==='out'){
    if(value==='refresh'){if(connected())localSnapshot=null;return repaint(main.scrollTop)}
    return outAction(value,a.split(':')[3],d)
   }
   if(cmd==='tasks')return flowAction('tasks',null,d)
   if(cmd==='threads'&&page()==='flow')return flowAction('back',null,d)
   if(cmd==='fl')return flowAction(value,a.split(':')[3],d)
  }
  if(cmd==='analytics'&&tab==='home')mxState(false).key='earned'
  if(cmd==='mx')return mxAction(value,a.split(':')[3])
  if(route==='studio:author'){
   if(cmd==='fin')return finance(value,a.split(':')[3])
   if(cmd==='screen')return screenPost(value)
   if(tab==='mine'&&cmd==='bioEdit')return editProfile()
   if(tab==='mine'&&cmd==='bioShare')return shareCard()
   if(cmd==='create'&&tab!=='create'){
    return beginQuick('photo')
   }
   if(tab==='create'&&cmd.startsWith('cc'))return captureAction(cmd.slice(2),value,d).catch(()=>notice('Не удалось выполнить действие. Попробуйте снова.'))
   if(tab==='home'&&cmd==='showLinks'&&goods[i]){
    view.box={mode:'my',filter:'all',query:'',page:'places',child:'glPlaces',id:String(i),homeY:main.scrollTop}
    view.swap=null;return change('items')
   }
   if(tab==='items'&&view.box?.page==='places'&&['swap','swapSelect','swapCancel','swapSave'].includes(cmd)){
    view.issue=+view.box.id;view.box.removeId=null;return issueAction(cmd,i,d)
   }
   if(tab==='items'&&cmd.startsWith('gl'))return goodsAction(cmd,value,d)
   if(cmd==='attach'&&tab==='create'){
    const prev=boxState()
    view.box={page:'list',mode:'my',filter:'all',query:'',pick:[],previous:prev,editorY:main.scrollTop}
    return change('items')
   }
   if(tabs.includes(cmd)){
    if(view.box?.pick)view.box=view.box.previous
    if(cmd==='items'&&view.box?.fromProfile){delete view.box;return change('items')}
    if(cmd==='items'&&tab==='items'&&view.box?.page!=='list')return glReturn()
    if(cmd==='items'&&view.box?.page!=='list')delete view.box
   }
   if(tab==='home'&&['issue','swap','swapSelect','swapCancel','swapSave'].includes(cmd))return issueAction(cmd,i,d)
   if(tab==='stats'&&cmd==='overview')return homeReturn()
   if(tab==='home'&&['analytics','income','reportPost'].includes(cmd)){
    view.overviewY=main.scrollTop;view.overviewFrom=a.slice(5)
    view.resultId=cmd==='reportPost'?i:null
    report=cmd==='income'?'money':'reach';change('stats')
    requestAnimationFrame(()=>main.querySelector('.chReturn')?.focus({preventScroll:true}))
    return
   }
   if(tab==='home'&&(cmd==='rank'||cmd==='moreResults')){
    const before=main.querySelector('.dbRanks')?.getBoundingClientRect().top,y=main.scrollTop
    if(cmd==='moreResults')view.more=!view.more
    else if(Object.hasOwn(orderTitles,value))view.rank=value
    redraw(y,0)
    requestAnimationFrame(()=>{
     const node=main.querySelector('.dbRanks')
     if(node&&Number.isFinite(before))main.scrollTop+=node.getBoundingClientRect().top-before
     main.querySelector(cmd==='rank'?'.dbRanks [aria-pressed=true]':'.dbMore')?.focus({preventScroll:true})
    })
    return
   }
   if(tab==='home'&&cmd==='continue'&&['photo','video'].includes(value)&&d.drafts[value]){kind=value;return change('create')}
   if(cmd==='stats'){view.resultId=null;view.overviewY=0;return change('stats')}
  }
  if(handle(a,cmd,value,d))return
  if(cmd==='approve'&&route==='studio:brand'&&goods[i]?.[0]===0&&d.requests[i]==='pending'){
   d.requests[i]='ready';cardEvent(d,i,'ready')
   if(save(d))go(route,true,main.scrollTop,0)
   return
  }
  if(route!=='studio:author')return
  message=''
  if(tabs.includes(cmd)){view.swap=null;return change(cmd)}
  if(cmd==='show'){message='';go(d.logs.at(-1)?.placement==='profile'?'author:0':'feed',true);return}
  if(cmd==='photo'||cmd==='video'){kind=cmd;return redraw(0)}
  if(cmd==='money'||cmd==='reach'){report=cmd;return redraw(0)}
  if(cmd==='7'||cmd==='30'){
   days=+cmd;Object.assign(mxState(false),{offset:0,at:0,weekly:days===30});redraw(0)
   requestAnimationFrame(()=>main.querySelector('[data-a="make:'+days+'"]')?.focus({preventScroll:true}))
   return
  }
  if(cmd==='all'){
   view.box={page:'list',mode:'catalog',query:'',filter:'all',pick:null}
   return change('items')
  }
  if(cmd==='retryMedia'){if(vault.conflict)return vault.show();vault.flush();return}
  if(cmd==='publish'){
   if(tab!=='create'||!t.file||t.file!==qx('.syncOptions')?.dataset.file||d.logs.some(post=>post.file===t.file||post.submission===t.file))return
   if(vault.active&&vault.conflict)return vault.show()
   if(t.responseTo&&(!ownPost(t.responseTo.post)||!dialogue.source(t.responseTo)))return status('Комментарий недоступен. Сохраните ролик в черновики.')
   if(t.responseTo&&videoAnswers(d).has(t.responseTo.post+':'+t.responseTo.row))return status('Видеоответ уже опубликован.')
   if(t.needsJoin)return status('Сначала примените монтаж')
   if(!t.file||stage!=='publish')return status('Добавьте фото или видео')
   if(!recheckCatalog()||t.items.some(n=>problem(n)||!approved(d,n)))return status('Проверьте наличие отмеченных товаров.')
   if(busy||(t.offer&&!t.items.length)||t.items.some(j=>!approved(d,j)))return
   if(t.file&&!cache.has(t.file))return status('Выберите файл заново')
   if(!t.caption.trim()){main.querySelector('textarea').focus();return status('Добавьте подпись к публикации')}
   for(const n of t.items)if(!onStore(d,n))boxOf(d).visibility[n]=false
   const offer=d.threads[t.offer]
   if(offer){
    if(offer.phase!=='accepted'||!t.items.includes(offer.i))return status('Верните товар из предложения в публикацию')
    offer.post=base+d.logs.length;offer.phase='done';event(offer,'author','Рекомендация опубликована.')
   }
   d.logs.push({...t,uid:crypto.randomUUID(),submission:t.file,kind,caption:t.caption.trim()})
   publishNotice(d,base+d.logs.length-1,t.placement==='profile'?'Публикация в профиле':'Публикация вышла в ленте')
   delete d.drafts[kind]
   if(d.savedPersonal?.[kind]){d.drafts[kind]=d.savedPersonal[kind];delete d.savedPersonal[kind]}
   if(!save(d))return
   if(t.responseTo&&dialogue.signed(t.responseTo.post,t.responseTo.row)>=0)signalEvent('videoReply',t.responseTo.post,'Видеоответ на комментарий',identity().name+' · '+t.caption.slice(0,100),{author:0,row:t.responseTo.row})
   load();if(t.placement!=='profile')informReaders(base+d.logs.length-1);if(returnBorrowed())return;tab='home';message=t.placement==='profile'?'Опубликовано в профиле':'Опубликовано · Видно только вам';redraw(0);return
  }
  if(cmd==='sample'&&!busy&&samples[kind].includes(i)){
   const previous=t.file
   if(t.items.length&&!t.offer&&!previous&&t.items.join(',')===posts[t.sample][3].filter(j=>approved(d,j)).join(','))t.items=posts[i][3].filter(j=>approved(d,j))
   delete t.file;t.sample=i
   d.drafts[kind]=t
   if(save(d)){discard(previous);redraw()}
   return
  }
  if(!goods[i])return
  if(cmd==='link'&&approved(d,i)&&!t.items.includes(i))t.items.push(i)
  else if((cmd==='remove'||cmd==='unlink')&&(!t.offer||d.threads[t.offer]?.i!==i))t.items=t.items.filter(j=>j!==i)
  else return
  d.drafts[kind]=t
  if(save(d)){
   if(cmd==='link')return change('create')
   redraw()
  }
 }
 // Reuse local audio and timing only. Camera files, captions and product tags are never copied.
 const inspiration=(()=>{
  const library={0:2,1:1,2:3,3:2,5:2,6:1,7:3}
  // Source cuts measured on the bundled clips. Include the brief end frame in the last shot.
  const patterns={5:[3.75,6.167],6:[3.042,4.041,2.917],7:[5.292,4.625]}
  const can=()=>workspace.allowed('author')
  const shown=id=>!!posts[id]&&visible(id)&&!concealed.has(id)&&!isBlocked(posts[id][0])&&(id<base||can())
  const log=id=>id>=base&&can()?data().logs[id-base]:null
  const song=id=>localLooks?0:library[id]||log(id)?.track||0
  const tempo=['','92 BPM','120 BPM','76 BPM']
  const key=(type,id,row)=>type+':'+id+(row==null?'':':'+row)
  const box=()=>data().inspiration||[]
  const has=k=>box().some(x=>x.key===k)
  const button=(k,label,style='ideaRow')=>btn('idea:'+k,label,style)
  const mark=(k,label='В идеи',style='ideaSave')=>can()?button('keep:'+k,icon(has(k)?'save-on':'save')+'<span>'+(has(k)?'В идеях':label)+'</span>',style):''
  const savedPost=id=>mark(key('post',id),'Сохранить в «Идеи»','sheetLink')
  function plan(id){
   if(!shown(id)||!isClip(id))return
   const t=log(id),cuts=patterns[id]||t?.cuts?.map(c=>+(c.end-c.start).toFixed(3))
   if(!cuts||cuts.length<2||cuts.length>10||cuts.some(n=>!Number.isFinite(n)||n<.1)||cuts.reduce((s,x)=>s+x,0)>120.05)return
   const track=song(id)
   return {cuts,track:tunes[track]?track:0,start:t?.start||0,level:t?.level??.48}
  }
  function menu(id){
   if(!can()||!shown(id))return ''
   return (plan(id)?button('plan:'+id,icon('content')+'Использовать шаблон','sheetLink'):'')+savedPost(id)
  }
  function credit(id){
   const n=song(id)
   return n&&tunes[n]?button('tune:'+id,cg('note')+'<span>'+esc(tunes[n])+'</span>','tuneCredit'):''
  }
  function feedback(msg){
   const status=dlg.querySelector('.ideaStatus')
   if(status)status.textContent=msg
   else socialNotice(msg)
  }
  function tune(id){
   const n=song(id)
   if(!shown(id)||!n||!tunes[n])return
   const liked=can()&&data().likedTunes?.includes(n)
   const list=posts.map((_,i)=>i).filter(i=>i!==id&&shown(i)&&song(i)===n)
   const tiles=list.map(i=>button('open:'+i,scene(i)+'<span>'+esc(authors[posts[i][0]])+'</span>','tuneTile')).join('')
   panel('Музыка','<div class="ideaPanel"><div class="tuneHead">'+button('play:'+id,cg('resume'),'ccArt art'+n+' previewSong')+
    '<div><b>'+esc(tunes[n])+'</b><small>LORECO · '+tempo[n]+'</small></div>'+
    (can()?ico('idea:fav:'+id,liked?'heart-on':'heart',liked?'Убрать из избранного':'Сохранить музыку','tuneFav').replace('<button','<button aria-pressed="'+!!liked+'"'):'')+'</div>'+
    (can()?'<div class="ideaPair">'+mark('music:'+n)+button('use:music:'+n,'Создать с музыкой','cta')+'</div>':'')+
    '<small class="ideaStatus" role="status"></small><h3>С этим треком</h3>'+(tiles?'<div class="tuneGrid">'+tiles+'</div>':'<p>Пока нет других публикаций</p>')+'</div>')
   const play=dlg.querySelector('.previewSong')
   play.setAttribute('aria-label','Прослушать трек')
   play.setAttribute('aria-pressed','false')
   play.onclick=()=>{
    if(play.getAttribute('aria-pressed')==='true'){endTune();return}
    muteOthers();playTune(n,log(id)?.start||0)
    if(!sound)return feedback('Звук недоступен в этом браузере')
    play.setAttribute('aria-label','Пауза');play.setAttribute('aria-pressed','true');play.innerHTML=cg('pause')
    const playing=sound
    const observer=new MutationObserver(()=>{if(!dlg.open||!play.isConnected)stopPreview()})
    function stopPreview(){
     observer.disconnect()
     if(sound===playing)endTune()
     play.setAttribute('aria-label','Прослушать трек');play.setAttribute('aria-pressed','false');play.innerHTML=cg('resume')
    }
    playing.onended=stopPreview
    observer.observe(dlg,{childList:true,subtree:true,attributes:true,attributeFilter:['open']})
   }
  }
  function favourite(id){
   const d=data(),n=song(id),set=new Set(d.likedTunes),liked=set.has(n)
   if(!shown(id)||!n||!tunes[n])return
   if(liked)set.delete(n);else set.add(n)
   d.likedTunes=[...set]
   if(!save(d))return feedback('Не удалось сохранить выбор')
   const b=dlg.querySelector('.tuneFav')
   b.innerHTML=icon(liked?'heart':'heart-on')
   b.setAttribute('aria-label',liked?'Сохранить музыку':'Убрать из избранного')
   b.setAttribute('aria-pressed',String(!liked))
   feedback(liked?'Убрано из избранного':'В избранном редактора')
  }
  function template(id){
   const spec=plan(id)
   if(!spec)return panel('Шаблон недоступен','<p>Выберите другой ролик.</p>')
   const {cuts,track}=spec,duration=cuts.reduce((a,b)=>a+b,0)
   const old=data().drafts.video
   if(old?.offer)return panel('Черновик с товаром','<p>Сначала завершите черновик с товаром бренда. Шаблон можно сохранить в «Идеи».</p>'+savedPost(id))
   const slots=cuts.map((n,i)=>'<label class="clipSlot"><b>'+(i+1)+'</b><span>Выбрать видео<small>От '+(Math.ceil(n*100)/100).toLocaleString('ru')+' с</small></span>'+icon('plus')+'<input type="file" aria-label="Фрагмент '+(i+1)+'" accept="video/mp4,video/webm,video/quicktime"></label>').join('')
   panel('Шаблон ролика','<div class="ideaPanel templatePanel"><div class="templateTop"><b>'+cuts.length+' '+plural(cuts.length,'фрагмент','фрагмента','фрагментов')+' · '+seconds(duration)+'</b>'+mark('post:'+id)+'</div>'+
    '<p>Загрузите свои видео. Обрежем каждый фрагмент с начала до указанной длины.</p><div class="cutMeter">'+cuts.map(x=>'<i style="flex:'+x+'"></i>').join('')+'</div>'+slots+
    (track?'<div class="planTrack">'+cg('note')+esc(tunes[track])+'</div>':'')+
    (old?'<p>После сборки текущий черновик видео будет заменён.</p>':'')+
    '<small class="ideaStatus" role="status"></small><button type="button" class="cta assemble" disabled>'+(old?'Собрать и заменить черновик':'Собрать ролик')+'</button></div>')
   const container=dlg.querySelector('.templatePanel'),inputs=[...container.querySelectorAll('input')],submit=container.querySelector('.assemble')
   const files=[],owner=shoppingKey
   inputs.forEach((input,i)=>input.onchange=()=>{
    const file=input.files[0]
    if(!file)return
    const ok=file.type.startsWith('video/')
    files[i]=ok?file:null
    const label=input.closest('.clipSlot')
    label.querySelector('span').firstChild.textContent=ok?file.name:'Выберите видео'
    label.querySelector('svg').outerHTML=icon(ok?'check':'plus')
    submit.disabled=!inputs.every((_,j)=>files[j])
    feedback('')
   })
   submit.onclick=async()=>{
    if(job||saving||submit.disabled||!can()||owner!==shoppingKey||!plan(id))return
    const current=()=>JSON.stringify(data().drafts.video)===JSON.stringify(old)
    if(!current())return feedback('Черновик изменился. Откройте шаблон снова.')
    if(vault.active&&!data().mediaV1)return feedback('Сначала откройте «Создать» и выберите способ хранения материалов.')
    const j=job={token:session,owner},created=[]
    const observer=new MutationObserver(()=>{if((!dlg.open||!container.isConnected)&&job===j)stopJob()})
    observer.observe(dlg,{attributes:true,attributeFilter:['open'],childList:true,subtree:true})
    submit.disabled=true;inputs.forEach(x=>x.disabled=true)
    const status=container.querySelector('.ideaStatus')
    j.output=status;submit.textContent='Собираем…';status.textContent='Проверяем видео…'
    try{
     const parts=[]
     for(const [i,file] of files.entries()){
      checkJob(j)
      const key=await putMedia(file,'video');created.push(key);checkJob(j)
      const part={key,start:0,photo:false}
      await readDurations([part]);checkJob(j)
      if(part.duration+.002<cuts[i])failCut('Фрагмент '+(i+1)+' слишком короткий. Выберите видео подлиннее.')
      part.end=Math.min(part.duration,cuts[i]);parts.push(part)
     }
     const output=await renderSequence(parts,j)
     checkJob(j)
     const file=await putMedia(output,'video');created.push(file);checkJob(j)
     if(!current()||!plan(id))failCut('Черновик или ролик изменился. Откройте шаблон снова.')
     const d=data()
     d.drafts.video={file,sample:samples.video[0],items:[],caption:'',track,start:spec.start,level:spec.level,original:track?0:1,cuts:parts,cues:[],marks:{},coverAt:0,quality:'hd',needsJoin:false}
     if(!save(d))failCut('Не удалось сохранить видео.')
     observer.disconnect();job=null;cleanSources(keysOf(old||{}))
     enterEditor('video',0,'',true)
    }catch(e){
     if(job===j)job=null
     if(shoppingKey===owner)cleanSources(created)
     status.textContent=j.cancelled?'Сборка отменена':mediaFailure(e)
     submit.textContent=old?'Собрать и заменить черновик':'Собрать ролик';submit.disabled=false;inputs.forEach(x=>x.disabled=false)
    }finally{observer.disconnect()}
   }
  }
  const labels={post:'Формат',item:'Товар',music:'Музыка',question:'Вопрос',note:'Заметка'}
  function title(entry){
   const [type,n,r]=entry.key.split(':'),id=+n
   if(type==='music')return id?tunes[id]:''
   if(type==='question')return shown(id)&&ownPost(id)&&dialogue.source({post:id,row:+r})?.[1]
   if(type==='item')return !skus[id]?.removed&&goods[id]?.[1]
   if(type==='post')return shown(id)&&(posts[id][2]||authors[posts[id][0]])
   return entry.text
  }
  function keep(k,b){
   const d=data(),items=d.inspiration??=[]
   if(items.some(x=>x.key===k))return home()
   if(!title({key:k}))return feedback('Материал недоступен')
   items.unshift({key:k})
   if(!save(d))return feedback('Не удалось сохранить идею')
   if(b){b.innerHTML=icon('save-on')+'<span>В идеях</span>';b.setAttribute('aria-label','Открыть идеи')}
   feedback('Сохранено в «Идеи»')
  }
  function home(){
   const list=box().map(({key:k,...v})=>{
    const [type,n]=k.split(':'),i=+n,name=title({key:k,...v})
    const art=!name?icon('close'):type==='item'?pic(i):type==='post'?scene(i):type==='music'?cg('note'):type==='question'?icon('comment'):cg('drafts')
    const content='<span class="listArt">'+art+'</span><span><small>'+labels[type]+'</small><b>'+esc(name||'Материал недоступен')+'</b></span>'
    return button('info:'+k,content+icon('forward'),'listRow')
   }).join('')
   panel('Идеи','<div class="ideaPanel ideaHome"><p>Видно только вам</p>'+button('new',icon('plus')+'Добавить заметку','listNew')+
    (list||'<p>Сохраняйте форматы из меню публикации, треки со страницы музыки, товары и вопросы подписчиков.</p>')+'</div>')
  }
  function edit(k){
   const value=box().find(x=>x.key===k)?.text||''
   panel(k?'Изменить заметку':'Новая заметка','<form class="ideaPanel ideaForm"><label>Что хотите снять?<textarea maxlength="500" required rows="4" placeholder="Например, три образа с одной сумкой">'+esc(value)+'</textarea></label><small class="ideaStatus" role="status"></small><button class="cta">Сохранить</button></form>','idea:home')
   const form=dlg.querySelector('.ideaForm')
   form.querySelector('textarea').focus()
   form.onsubmit=e=>{
    e.preventDefault()
    const text=form.querySelector('textarea').value.trim()
    if(!text)return feedback('Напишите заметку')
    const d=data(),id=k||'note:'+crypto.randomUUID()
    d.inspiration=[{key:id,text},...(d.inspiration||[]).filter(x=>x.key!==id)]
    if(!save(d))return feedback('Не удалось сохранить заметку')
    home()
   }
  }
  function info(k,remove=false){
   const entry=box().find(x=>x.key===k)
   if(!entry)return home()
   const [type,n]=k.split(':'),id=+n,name=title(entry)
   const open={post:'Открыть публикацию',item:'Открыть товар',question:'К обсуждению'}
   const use=type==='question'?'Ответить видео':type==='music'?'Создать с музыкой':'Создать публикацию'
   panel(remove?'Удалить идею?':labels[type],'<div class="ideaPanel"><p class="ideaText">'+esc(name||'Материал недоступен')+'</p>'+
    (remove?button('erase:'+k,'Удалить','cta'):(name?
    (type==='post'&&plan(id)?button('plan:'+id,'Использовать шаблон','cta'):'')+
    button('use:'+k,use,type==='post'&&plan(id)?'soft':'cta')+
    (open[type]?button('open:'+k,open[type],'soft'):'')+(type==='note'?button('edit:'+k,'Изменить','soft'):''):'')+
    button('delete:'+k,'Удалить идею','ideaDelete'))+'<small class="ideaStatus" role="status"></small></div>',remove?'idea:info:'+k:'idea:home')
  }
  let prompt=null
  function enterEditor(mode,n=0,hint='',ready=false,item=null){
   const studio=route==='studio:author'
   if(!studio)borrowed={tab:tab==='create'?'home':tab,kind}
   dlg.close();main.inert=nav.inert=false
   if(ready){
    lastTab=tab;kind=mode;tab='create';stage='edit';intent=false;message='';prompt=null;quickStart=''
    if(!studio)return workspace.action('workOpen:author')
    return redraw(0,1)
   }
   beginQuick(mode,{n,hint,item})
  }
  function begin(opts){
   prompt=null
   if(!opts)return
   const {n,hint,item}=opts
   if(n){track=n;photoTune={track:n,start:0,level:.48};mic=false}
   prompt={text:hint,item,owner:shoppingKey}
  }
  function hint(){
   return prompt?.owner===shoppingKey&&prompt.text?'<details class="ideaHint"><summary>Идея для съёмки</summary><p>'+esc(prompt.text)+'</p></details>':''
  }
  function attach(t,d){
   const i=prompt?.owner===shoppingKey?prompt.item:null
   if(i!=null&&!t.offer&&eligibleItem(d,null,i)&&!t.items.includes(i))t.items.push(i)
   prompt=null
  }
  function use(k){
   const [type,n,r]=k.split(':'),i=+n,entry=box().find(x=>x.key===k),name=title(entry||{key:k})
   if(!name)return feedback('Материал недоступен')
   if(type==='question')return replyVideo({idea:true,id:i,i:+r,route,key:shoppingKey,desk:route==='studio:author',top:0,y:0})
   const canLink=type==='item'&&eligibleItem(data(),null,i)
   const hint=type==='item'&&!canLink?'Товар пока нельзя отметить. Идея для съёмки · '+name:name
   const info=type==='item'?(canLink?'Отметим товар, если он доступен для рекомендации.':'Товар пока нельзя отметить. Можно начать съёмку без привязки.'):''
   panel('Создать','<div class="ideaPanel"><p class="ideaText">'+esc(name)+'</p>'+(info?'<p>'+info+'</p>':'')+
     button('video:'+k,icon('content')+'Видео','sheetLink')+button('photo:'+k,cg('gallery')+'Фото','sheetLink')+'</div>',entry?'idea:info:'+k:'')
   const owner=shoppingKey
   for(const b of dlg.querySelectorAll('.ideaPanel .sheetLink'))b.onclick=e=>{
    e.stopPropagation()
    if(can()&&shoppingKey===owner)enterEditor(b.dataset.a.split(':')[1],type==='music'?i:0,type==='music'?'':hint,false,canLink?i:null)
   }
  }
  function handle(a,b){
   const [,op,...rest]=a.split(':'),k=rest.join(':'),[type,n,row]=rest,i=+n
   if(op==='tune')return tune(+type)
   if(op==='open'){
    if(type==='item'&&goods[i]&&!skus[i]?.removed)return act('item:'+i)
    if(type==='question')return dialogue.show(i,+row)
    const id=type==='post'?i:+type
    if(shown(id))go((isClip(id)?'video:':'post:')+id)
    return
   }
   if(!can())return
   if(op==='plan')return template(+type)
   if(op==='fav')return favourite(+type)
   if(op==='keep')return keep(k,b)
   if(op==='home')return home()
   if(op==='new'||op==='edit')return edit(k)
   if(op==='info'||op==='delete')return info(k,op==='delete')
   if(op==='use')return use(k)
   if(op==='erase'){
    const d=data()
    d.inspiration=(d.inspiration||[]).filter(x=>x.key!==k)
    if(!save(d))return feedback('Не удалось удалить идею')
    home()
   }
  }
  return {home,menu,mark,credit,song,handle,begin,hint,attach}
 })()
 function placementSummary(i){
  const d=data(),r=itemRow(d,i)
  return dual('glCard:'+i,pic(i)+'<span>'+esc(goods[i][1])+'<small>'+skuLabel(i)+' · '+publicationCount(r.uses.length)+(r.shown?' · На витрине':'')+'</small></span>'+icon('forward'),'exRow')
 }
 return {playTune,endTune,saleFree,debitLocal,revise:i=>mcDraft(data(),-1,null,i),launchEvent,placementSummary,shelves,editor,testCompose,inspiration,productTime,replyVideo,videoAnswers,menuQuick,quickAction,ownerActions,ownerAction,ownPost,cameraShortcut,shortcut,replyItems:id=>optionsFor(data(),id),identity,sorted,social,pinMark,shareCard,storefront,isAnalog,leaveCapture,postSound,taggedCaption,openTopic,photoDeck,postInk,tasksButton:()=>tasksButton(data(),'brand'),brandPage,brandNav,bindTrio,brandBack,state,restore,load,clear,ready:()=>pending,render,action,bind,brand,local:id=>id>=base,asset:id=>assetMap.get(id),visible,inFeed,list:(original,all=false)=>[...archived.filter(i=>all||inFeed(i)),...original.filter(i=>visible(i)&&!(applicant&&mine(i)))],back:()=>{if(closeView())return true;if(tab==='create')return false;change('create');return true}}
})()

// The followed accounts belong to one browser profile. A stale tab must not
// restore yesterday's list when saving an unrelated reaction.
function validFollows(list){
 return new Set((Array.isArray(list)?list:[]).filter(k=>{
  const parts=typeof k==='string'&&k.match(/^(author|brand):(0|[1-9]\d*)$/)
  return parts&&!!(parts[1]==='brand'?brands:authors)[parts[2]]
 }))
}
function currentFollows(){
 const raw=vault.local.getItem(shoppingKey+'.social')
 return raw?validFollows(JSON.parse(raw).following):new Set()
}
function changeFollow(key,on){
 if(!signedIn||!validFollows([key]).size||on&&blockedRoute(key))return false
 dev.querySelector('.followError')?.remove()
 dev.querySelector('.socialNotice')?.remove()
 try{
  const name=shoppingKey+'.social',raw=vault.local.getItem(name)
  const data=raw?JSON.parse(raw):null
  const next=data?validFollows(data.following):new Set(following)
  if(on)next.add(key);else next.delete(key)
  if(data){
   data.following=[...next]
   vault.local.setItem(name,JSON.stringify(data))
  }else if(!storeSocial(next))throw Error('storage')
  following=next
  followedProfile(key,on)
  return true
 }catch{
  const message='Не удалось сохранить подписки. Попробуйте ещё раз.'
  if(dlg.open){
   const warning=document.createElement('p')
   warning.className='followError';warning.setAttribute('role','alert')
   warning.textContent=message
   dlg.querySelector('[data-a="follow"]')?.before(warning)
   warning.scrollIntoView({block:'nearest'})
  }else socialNotice(message)
  return false
 }
}
function followButton(d){
 const on=following.has(d.key)
 return btn('follow',on?'Вы подписаны':'Подписаться',on?'cta subscribed':'cta',
  (on?'Отписаться от ':'Подписаться на ')+d.name).replace('<button','<button aria-pressed="'+on+'"')
}
function refreshFollows(){
 const name=route.split(':')[0]
 if(name==='video'){
  for(const b of main.querySelectorAll('.clipFollow')){
   const j=+b.closest('.slide').dataset.post
   const on=following.has('author:'+posts[j][0])
   if((b.getAttribute('aria-pressed')==='true')!==on)b.outerHTML=followClip(j)
  }
 }else if(['author','brand'].includes(name)){
  const d=profileData(profileKey())
  const button=main.querySelector('.profileButtons [data-a=follow]')
  const focused=button===document.activeElement
  if(button)button.outerHTML=followButton(d)
  const stat=main.querySelector('[data-a=followers]')
  if(stat){
   stat.querySelector('b').textContent=d.followers.toLocaleString('ru-RU')
   stat.querySelector('small').textContent=plural(d.followers,'подписчик','подписчика','подписчиков')
  }
  if(focused)main.querySelector('.profileButtons [data-a=follow]')?.focus({preventScroll:true})
  if(dlg.open&&dlg.querySelector('[data-a=follow]'))profileAction('followers')
 }else if(route==='account'||route==='account:following'||name==='subs'){
  if(dlg.open){dlg.addEventListener('close',()=>{if(!dlg.open&&mode==='app')refreshFollows()},{once:true});return}
  go(route,true,main.scrollTop,0)
 }
}
function syncFollowing(){
 if(!signedIn||mode!=='app')return
 try{
  const next=currentFollows()
  if(next.size===following.size&&[...next].every(k=>following.has(k)))return
  following=next
  refreshFollows()
 }catch{}
}
window.addEventListener('storage',e=>{if(e.key===shoppingKey+'.social')syncFollowing()})
window.addEventListener('pageshow',e=>{if(e.persisted)syncFollowing()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncFollowing()})

;
// В тематических группах храним идентификаторы товаров, а не индексы постов.
const categories=[
 ['clothes','Одежда',0,[0,2,4,5,6,7,8,9,13,14,17,20,21,23,24,27,29]],
 ['home','Для дома',26,[10,11,18,26]],
 ['beauty','Косметика и уход',19,[12,19,25]],
 ['bags','Сумки',1,[1,15,22]],
 ['jewelry','Украшения',28,[3,16,28]]
]
const tasteSteps=[
 ['Что вам интересно?','Выберите категории для рекомендаций. Покажем их первыми в ленте и каталоге.',categories.map(([id,title])=>[id,title])],
 ['Что хочется находить?','Будем чаще показывать вещи, макияж и интерьеры в выбранном стиле.',[
  ['minimal','Минимализм','Чистые линии, спокойные тона',['e7e5df','a7a39e','252527']],
  ['romance','Романтика','Пастель, цветы, мягкие формы',['f5dcd9','d8b6cc','be9cc0']],
  ['nature','Природный стиль','Лён, дерево, тёплые оттенки',['e8d8b9','b28d66','757c54']],
  ['bright','Яркие акценты','Контрасты, насыщенные цвета',['fa9d32','da3958','4657bd']]]],
 ['Что важно при выборе?','Так мы поймём, какие товары предлагать вам в первую очередь.',[
  ['price','Цена','Выгодные предложения','filter'],['reviews','Отзывы покупателей','Вещи с высокими оценками','star'],
  ['authors','Советы блогеров','Находки нескольких авторов','people'],['new','Новые поступления','Последние коллекции брендов','plus']]]
]
const preferencesKey='loreco.demo.interests.v2'
let preferences=null,tasteStep=0,showSurvey=new URLSearchParams(location.search).has('survey')
function validAnswers(value){
 return tasteSteps.map(([, ,options],i)=>options.map(([id])=>id).filter(id=>Array.isArray(value?.[i])&&value[i].includes(id)))
}
function setPreferences(value){
 preferences=Array.isArray(value)?validAnswers(value):null
 tasteDraft=validAnswers(preferences).map(a=>new Set(a))
}
function loadPreferences(){
 const key=shoppingKey+'.interests',legacy='loreco.demo.interests.v1'
 try{
  if(new URLSearchParams(location.search).has('reset')){
   for(const k of [legacy,preferencesKey,key])vault.local.removeItem(k)
   return setPreferences(null)
  }
  let value=JSON.parse(vault.local.getItem(key))
  // Настройки прежней версии принадлежат только первому активному профилю.
  if(value===null){
   value=JSON.parse(vault.local.getItem(preferencesKey))
   if(!Array.isArray(value)){
    const first=JSON.parse(vault.local.getItem(legacy))
    if(Array.isArray(first))value=[first]
   }
   if(Array.isArray(value))vault.local.setItem(key,JSON.stringify(validAnswers(value)))
  }
  setPreferences(value)
  if(Array.isArray(value)){
   vault.local.removeItem(preferencesKey)
   vault.local.removeItem(legacy)
  }
 }catch{setPreferences(null)}
}
let tasteDraft=validAnswers(preferences).map(a=>new Set(a))
function interestPage(){
 const [title,hint,options]=tasteSteps[tasteStep],chosen=tasteDraft[tasteStep]
 const visual={clothes:0,beauty:1,home:2,bags:3,jewelry:4,minimal:5,romance:6,nature:7,bright:8}
 const ordered=tasteStep?options:[0,2,1,3,4].map(i=>options[i])
 const rows=ordered.map(([id,label,desc,art])=>{
  const asset=visual[id]
  const image='<span class="art" aria-hidden="true" style="--x:'+(asset%3*50)+'%;--y:'+(Math.floor(asset/3)*50)+'%"></span>'
  return '<button data-a="topic:'+id+'" aria-pressed="'+chosen.has(id)+'" class="choice '+id+'">'+
   (tasteStep===2?icon(art):image)+
   '<span class="choiceLabel"><b>'+label+'</b>'+(desc?'<small>'+desc+'</small>':'')+'</span><span class="tick">'+icon('check')+'</span></button>'
 }).join('')
 return '<div class="welcome step'+tasteStep+'"><div class="welcomeHead">'+
  (tasteStep||stack.length?ico('back','back','Назад'):'')+'<span>'+(tasteStep+1)+' из 3</span>'+btn('skipInterests','Пропустить')+'</div>'+
  '<div class="tasteProgress" aria-hidden="true">'+tasteSteps.map((_,i)=>'<i class="'+(i<=tasteStep?'filled':'')+'"></i>').join('')+'</div>'+
  '<h1>'+title+'</h1><p>'+hint+'</p><small>Можно выбрать несколько вариантов</small>'+
  '<div class="tasteCards">'+rows+'</div><footer><button data-a="finishInterests" class="cta" '+(chosen.size?'':'disabled')+'>'+(tasteStep===2?'Показать мою ленту':'Далее')+'</button>'+
  (preferences?.some(step=>step.length)&&!tasteStep?btn('resetInterests','Сбросить интересы'):'')+'</footer></div>'
}
function moveTaste(delta){
 tasteStep+=delta
 go('interests',true,0,delta)
}
function preferenceAction(a,b){
 const [key,id]=a.split(':')
 if(key==='interests'){
  loadPreferences()
  tasteDraft=validAnswers(preferences).map(a=>new Set(a))
  tasteStep=0;go('interests');return true
 }
 if(route!=='interests')return false
 const chosen=tasteDraft[tasteStep]
 if(key==='topic'){
  if(chosen.has(id))chosen.delete(id);else chosen.add(id)
  b.setAttribute('aria-pressed',chosen.has(id))
  main.querySelector('.cta').disabled=!chosen.size
  return true
 }
 if(!['finishInterests','skipInterests','resetInterests'].includes(key))return false
 if(key==='finishInterests'){
  if(!chosen.size)return true
  if(tasteStep<tasteSteps.length-1){moveTaste(1);return true}
 }
 const next=key==='finishInterests'?validAnswers(tasteDraft.map(s=>[...s])):key==='resetInterests'||!preferences?validAnswers([]):preferences
 try{vault.local.setItem(shoppingKey+'.interests',JSON.stringify(next))}
 catch{
  if(key!=='skipInterests'){
   panel('Не удалось сохранить интересы','<p>Проверьте свободное место в браузере и попробуйте ещё раз.</p>'+btn('close','Вернуться','cta'))
   return true
  }
 }
 preferences=next
 recommendations.refresh(key==='finishInterests'?recommendations.rank(next):null)
 tasteStep=0;stack=[];go('feed',true)
 if(key==='finishInterests'){
  const message=document.createElement('div')
  message.className='tasteConfirmation'
  message.setAttribute('role','status')
  message.textContent='Лента настроена по вашим интересам'
  const photo=main.querySelector('.entry .mediaBox')
  if(photo){
   photo.append(message)
   setTimeout(()=>message.remove(),2600)
  }
 }
 return true
}

// Ручные метки публикаций, включая вторичные стили. Номера соответствуют posts в data.js.
const looks={
 minimal:[0,2,3,4,6,9,10,11,13,16,17,18,21,24,25],
 romance:[1,5,7,8,12,17,19,20,22],
 nature:[2,6,8,10,12,13,14,20,23,24,25],
 bright:[5,7,15,19,22]
}
// Новизна товара и время публикации — разные сигналы. У новых позиций демокаталога 14–29 нет даты.
const newDemoGoods=new Set(goods.map((_,i)=>i).filter(i=>i>=14))
function prioritize(list,goodsFor,answers=preferences){
 if(!answers?.some(a=>a.length))return list
 const [topics,styles,criteria]=answers
 const stream=list===feedOrder
 const represented=goods.map((_,i)=>posts.flatMap((p,j)=>p[3].includes(i)?[j]:[]))
 const categoryOf=goods.map((_,i)=>categories.find(c=>c[3].includes(i)))
 const scores=goods.map((item,i)=>{
  const similar=categoryOf[i][3].filter(n=>shortNames[n]===shortNames[i])
  const prices=(similar.length>1?similar:categoryOf[i][3]).map(n=>goods[n][2])
  const low=Math.min(...prices),high=Math.max(...prices)
  const signals={
   price:high===low?0:(high-item[2])/(high-low),
   reviews:i===0?4.5/5:0, // Единственная карточка с отзывами в текущей версии
   authors:Math.max(0,Math.min(1,(new Set(represented[i].map(j=>posts[j][0])).size-1)/2)),
   new:Number(newDemoGoods.has(i))
  }
  return criteria.reduce((sum,k)=>sum+signals[k],0)
 })
 function score(id,cat){
  const items=goodsFor(id).filter(i=>!cat||categoryOf[i]===cat)
  if(!items.length)return -1
  // Кофейный ролик с футболкой в кадре не должен открывать ленту одежды.
  const secondary=stream&&cat&&categoryOf[posts[id][3][0]]!==cat
  const match=styles.filter(k=>stream?looks[k].includes(id):items.some(i=>represented[i].some(j=>looks[k].includes(j)))).length
  return (match?4+match*.2:0)+Math.max(...items.map(i=>scores[i]))+ (secondary?0:1.2)
 }
 const result=[],remaining=new Set(list)
 const ranks=new Map()
 // Первый круг даёт каждой выбранной теме место даже при неравном числе публикаций.
 function take(cat){
  if(!ranks.has(cat))ranks.set(cat,new Map(list.map(n=>[n,score(n,cat)])))
  let best=-Infinity,pick
  for(const id of remaining){
   let value=ranks.get(cat).get(id)
   if(value<0)continue
   const last=result.at(-1)
   if(last!==undefined){
    if(stream&&posts[id][0]===posts[last][0])value-=.35
    if(goods[goodsFor(last)[0]][0]===goods[goodsFor(id)[0]][0])value-=.18
    if(stream&&posts[id][3].some(i=>posts[last][3].includes(i)))value-=.4
   }
   if(value>best){best=value;pick=id}
  }
  if(pick===undefined)return false
  remaining.delete(pick);result.push(pick);return true
 }
 const selected=categories.filter(c=>topics.includes(c[0]))
 while(remaining.size){
  let added=false
  for(const cat of selected)if(take(cat))added=true
  if(!added)break
 }
 while(remaining.size&&take(null)){}
 return result
}

// Локальный демопрофиль одной вкладки. Ввод паролей и сетевой вход отключены.
let signedIn=false,pending=null
const socialKey='loreco.social.tab.v1'
// Collections live in the same profile snapshot as the two bookmark sets.
const collectionsUX=(()=>{
 let rows=[],picker=null
 const defaults=()=>['Хочу купить','Образы на лето','Для дома','Идеи подарков'].map((name,i)=>({id:'base'+i,name,items:[]}))
 const code=(item,i)=>(item?'item:':isClip(i)?'video:':'post:')+i
 const decode=value=>{const [type,n]=value.split(':');return {item:type==='item',i:+n}}
 const marked=value=>{const {item,i}=decode(value);return (item?bookmarks:saved).has(i)}
 function visible(value){
  const {item,i}=decode(value)
  return marked(value)&&(item?goods[i]&&!skus[i]?.removed:posts[i]&&authorDesk.visible(i)&&!concealed.has(i)&&!isBlocked(posts[i][0]))
 }
 function clean(input){
  return (Array.isArray(input)?input:defaults()).filter(r=>r&&typeof r.name==='string'&&/^[a-z0-9-]+$/i.test(r.id)&&Array.isArray(r.items)).map(r=>({id:r.id,name:r.name.slice(0,48),items:[...new Set(r.items.filter(x=>typeof x==='string'&&/^(item|post|video):\d+$/.test(x)))]}))
 }
 function restore(value){rows=clean(value)}
 function snapshot(){return rows.map(r=>({...r,items:r.items.filter(marked)}))}
 function merge(base,local,remote){
  const old=clean(base),mine=clean(local),all=clean(remote)
  for(const r of mine){
   const prev=old.find(x=>x.id===r.id),fresh=all.find(x=>x.id===r.id)
   if(!fresh){if(!prev)all.push(r);continue}
   if(!prev)continue
   if(prev.name!==r.name)fresh.name=r.name
   const items=new Set(fresh.items)
   for(const v of prev.items)if(!r.items.includes(v))items.delete(v)
   for(const v of r.items)if(!prev.items.includes(v))items.add(v)
   fresh.items=[...items]
  }
  return all.filter(r=>!old.some(x=>x.id===r.id)||mine.some(x=>x.id===r.id))
 }
 function title(key){
  const {item,i}=decode(key)
  return item?goods[i][1]:(isClip(i)?'Ролик':'Публикация')+' · '+authors[posts[i][0]]
 }
 function art(value){
  if(!value)return '<span class="listArt">'+icon('save')+'</span>'
  const {item,i}=decode(value)
  return '<span class="listArt">'+(item?pic(i):scene(i))+'</span>'
 }
 const preview=r=>r.items.filter(visible).reverse()
 function menu(){
  const select=!!picker
  const body=rows.map(r=>{
   const list=preview(r),checked=select&&list.includes(picker.key)
   const label=select?'listPick:':'listView:'
   const html=art(list[0])+'<span><b>'+esc(r.name)+'</b><small>'+(list.length?'Сохранено · '+list.length:'Пока пусто')+'</small></span>'+(select?'<i>'+(checked?icon('check'):'')+'</i>':icon('forward'))
   const button=btn(label+r.id,html,'listRow')
   return select?button.replace('<button','<button aria-pressed="'+!!checked+'"'):button
  }).join('')
  panel(select?'В подборку':'Мои подборки','<div class="listsPanel">'+(select?'<p>'+esc(title(picker.key))+'</p>':'')+btn('listNew',icon('plus')+'Создать подборку','listNew')+body+'<small role="status"></small></div>',select?'listDone':'')
 }
 function fail(text){
  const box=dlg.querySelector('.listsPanel [role=status]')
  if(box)box.textContent=text
 }
 function commit(next){
  const old=rows
  rows=next
  if(storeSocial())return true
  rows=old;fail('Не удалось сохранить подборку. Повторите действие.');return false
 }
 function done(){
  const p=picker;picker=null
  if(p?.quick&&p.owner===shoppingKey&&p.route===route){
   responseOrigin=p.response
   return sheetProduct(decode(p.key).i)
  }
  if(p?.fromMenu)return adMenu(decode(p.key).i)
  slideOut()
 }
 function pick(id,created){
  if(picker?.owner!==shoppingKey||picker.route!==route)return
  const key=picker.key,{item,i}=decode(key)
  const target=created||rows.find(x=>x.id===id)
  if(!target)return menu()
  const on=!target.items.includes(key)||!marked(key)
  const next={...target,items:target.items.filter(x=>x!==key)}
  if(on)next.items.push(key)
  const set=item?bookmarks:saved,adding=on&&!set.has(i)
  if(adding)set.add(i)
  if(!commit(created?[...rows,next]:rows.map(r=>r.id===id?next:r))){
   if(adding)set.delete(i)
   return
  }
  if(item&&adding)markSavedSource(i)
  refreshSocialControls()
  menu()
  const status=dlg.querySelector('.listsPanel [role=status]')
  if(status)status.textContent=on?'Добавлено в «'+target.name+'»':'Убрано из подборки. В сохранённом осталось.'
  dlg.querySelector('[data-a="listPick:'+id+'"]')?.focus({preventScroll:true})
 }
 function edit(r){
  panel(r?'Название подборки':'Новая подборка','<form class="listsPanel listForm"><label>Название<input type="text" maxlength="48" required placeholder="Например, На выходные" value="'+esc(r?.name||'')+'"></label><small role="status"></small><button class="cta">'+(r?'Сохранить':picker?'Создать и добавить':'Создать')+'</button></form>',r?'listView:'+r.id:'listMenu')
  const form=dlg.querySelector('.listForm'),field=form.querySelector('input')
  field.focus({preventScroll:true})
  form.onsubmit=e=>{
   e.preventDefault()
   const name=field.value.trim().replace(/\s+/g,' ')
   if(!name)return fail('Введите название')
   if(rows.some(x=>x.id!==r?.id&&x.name.toLowerCase()===name.toLowerCase()))return fail('Такая подборка уже есть')
   const record=r?{...r,name}:{id:crypto.randomUUID(),name,items:[]}
   if(picker)return pick(record.id,record)
   if(commit(r?rows.map(x=>x.id===r.id?record:x):[...rows,record]))view(record.id)
  }
 }
 function view(id){
  const r=rows.find(x=>x.id===id)
  if(!r)return menu()
  const list=preview(r)
  const body=list.map(key=>{
   const {item,i}=decode(key)
   return '<div class="listEntry">'+btn('listOpen:'+id+':'+key,art(key)+'<span><b>'+esc(title(key))+'</b><small>'+esc(item?skuLabel(i):posts[i][2])+'</small></span>','listRow')+ico('listDrop:'+id+':'+key,'close','Убрать из подборки · '+title(key))+'</div>'
  }).join('')
  panel('Подборка','<div class="listsPanel"><h3>'+esc(r.name)+'</h3><div class="listTools">'+btn('listEdit:'+id,'Переименовать')+btn('listDelete:'+id,'Удалить')+'</div>'+(body||'<p>Удерживайте закладку на товаре или публикации, чтобы добавить их сюда.</p>')+'<small role="status"></small></div>','listMenu')
 }
 function handle(a){
  const [k,id,kind,n]=a.split(':')
  if(!signedIn&&k!=='listPickStart')return true
  if(k==='listPickStart'){
   const i=+kind,item=id==='item'
   if(item?!goods[i]:!posts[i])return true
   if(!signedIn){beginAccess(a);return true}
   const quick=item&&dlg.open&&!!dlg.querySelector('.quick')
   picker={key:code(item,i),route,owner:shoppingKey,quick,response:quick?responseOrigin:null,fromMenu:!item&&dlg.open&&!!dlg.querySelector('.actionMenu')}
   menu()
  }else if(k==='listHome'){picker=null;menu()}
  else if(k==='listMenu')menu()
  else if(k==='listDone')done()
  else if(k==='listNew')edit()
  else if(k==='listPick')pick(id)
  else{
   const r=rows.find(x=>x.id===id)
   if(!r)return true
   const key=kind+':'+n
   if(k==='listView')view(id)
   if(k==='listEdit')edit(r)
   if(k==='listDrop'&&commit(rows.map(x=>x===r?{...x,items:x.items.filter(v=>v!==key)}:x)))view(id)
   if(k==='listDelete')panel('Удалить подборку?','<div class="listsPanel"><p>«'+esc(r.name)+'» исчезнет. Товары и публикации останутся в сохранённом.</p>'+btn('listErase:'+id,'Удалить подборку','cta')+'<small role="status"></small></div>','listView:'+id)
   if(k==='listErase'&&commit(rows.filter(x=>x!==r)))menu()
   if(k==='listOpen'&&r.items.includes(key)&&visible(key)){
    const y=dlg.scrollTop
    act(key)
    if(stack.at(-1)?.[0]==='account:saved')stack.at(-1).collection={id,y,owner:shoppingKey}
   }
  }
  return true
 }
 function resume(frame){
  const f=frame.collection
  if(!f||f.owner!==shoppingKey||route!=='account:saved')return
  picker=null;view(f.id);dlg.scrollTop=f.y
 }
 function hold(){
  const trigger=e=>e.target.closest?.('button[data-a^="save:"],button[data-a^="favorite:"],button[data-a^="quickHeart:"]')
  let press,timer,suppress=false
  function stop(){clearTimeout(timer);press=null}
  function show(button){
   if(!button.isConnected)return
   const [k,i]=button.dataset.a.split(':')
   suppress=true
   if(!reduced.matches)try{navigator.vibrate?.(10)}catch{}
   act('listPickStart:'+(k==='save'?'post':'item')+':'+i)
  }
  window.addEventListener('pointerdown',e=>{
   stop();suppress=false
   const b=trigger(e)
   if(!b||e.button!==0||!e.isPrimary)return
   press={b,x:e.clientX,y:e.clientY,id:e.pointerId}
   timer=setTimeout(()=>{if(press)press.ready=true},460)
  },true)
  window.addEventListener('pointermove',e=>{
   if(press&&press.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10){stop();suppress=true}
  },true)
  window.addEventListener('pointerup',e=>{
   const p=press;stop()
   if(p?.ready&&p.id===e.pointerId)show(p.b)
  },true)
  window.addEventListener('blur',stop)
  window.addEventListener('pointercancel',stop,true)
  window.addEventListener('click',e=>{if(suppress&&e.isTrusted&&e.detail){suppress=false;e.preventDefault();e.stopImmediatePropagation()}},true)
  window.addEventListener('contextmenu',e=>{const b=trigger(e);if(b){e.preventDefault();if(press)press.ready=true;else if(!suppress)show(b)}})
  window.addEventListener('keydown',e=>{const b=trigger(e);if(b&&(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')){e.preventDefault();show(b)}})
 }
 return {snapshot,restore,merge,handle,resume,hold,done}
})()
const questionItems={},questionDraft=new Map()
const drafts=new Map()
const intent={listPickStart:'Личные подборки',quickHeart:'Сохранить товар',clipFollow:'Подписаться',workOpen:'Войти',workApply:'Подключить профиль',watch:'Уведомления о товаре',orders:'Мои заказы',noteLike:'Оценить комментарий',favorite:'Сохранить товар',like:'Поставить лайк',save:'Сохранить публикацию',follow:'Подписаться',checkout:'Оформить заказ',comment:'Добавить комментарий',accountLogin:'Войти в профиль'}
// Старые отметки сохраняются только для совместимости.
let previousReposts=[]
// Применяем только изменения текущей вкладки поверх последней записи профиля.
let socialBase=null,socialRaw=null
function socialSets(){return {likes,saved,bookmarks,commentLikes}}
function socialState(){
 return {libraryVersion:1,signedIn,following:[...following],myName,myPhoto,comments,replyTo,
  lists:collectionsUX.snapshot(),questionItems,questionDraft:[...questionDraft],
  replyTarget:[...replyTarget],drafts:[...drafts],reposts:previousReposts,
  ...Object.fromEntries(Object.entries(socialSets()).map(([k,set])=>[k,[...set]]))}
}
function mergeSocial(base,local,remote){
 if(!base||!remote)return local
 const merged={...remote,libraryVersion:1,signedIn}
 for(const k of ['myName','myPhoto'])if(local[k]!==base[k])merged[k]=local[k]
 for(const k of Object.keys(socialSets())){
  const old=new Set(base[k]),now=new Set(local[k]),all=new Set(remote[k])
  for(const id of old)if(!now.has(id))all.delete(id)
  for(const id of now)if(!old.has(id))all.add(id)
  merged[k]=[...all]
 }
 for(const k of ['drafts','replyTarget','questionDraft']){
  const old=new Map(base[k]),now=new Map(local[k]),all=new Map(remote[k])
  for(const id of old.keys()){
   if(now.has(id)||all.get(id)!==old.get(id))continue
   // При отправке не стираем более новый текст из другой вкладки.
   const sent=local.comments[id]||[]
   const remoteText=new Map(remote.drafts).get(id)
   if(sent.length>(base.comments?.[id]?.length||0)&&remoteText&&sent.at(-1)!==remoteText.trim())continue
   all.delete(id)
  }
  for(const [id,v] of now)if(v!==old.get(id))all.set(id,v)
  merged[k]=[...all]
 }
 merged.lists=collectionsUX.merge(base.lists,local.lists,remote.lists)
 merged.questionItems={...remote.questionItems}
 merged.comments={...remote.comments}
 merged.replyTo={...remote.replyTo}
 for(const [id,list] of Object.entries(local.comments)){
  const prior=base.comments?.[id]?.length||0
  if(list.length<=prior)continue
  const existing=remote.comments?.[id]||[],start=initialComments[id]?.length||0
  merged.comments[id]=existing.concat(list.slice(prior))
  for(let i=prior;i<list.length;i++){
   const item=local.questionItems?.[id+':'+(start+i)]
   if(Number.isInteger(item))merged.questionItems[id+':'+(start+existing.length+i-prior)]=item
   const parent=local.replyTo[id+':'+(start+i)]
   if(parent!==undefined)merged.replyTo[id+':'+(start+existing.length+i-prior)]=parent
  }
 }
 return merged
}
function applySocial(data){
 following=signedIn?validFollows(data.following):new Set()
 myPhoto=validPhoto(data.myPhoto)?data.myPhoto:''
 myName=data.myName||''
 previousReposts=Array.isArray(data.reposts)?data.reposts:[]
 comments=Object.fromEntries(Object.entries(data.comments||{}).map(([id,list])=>[id,list.slice()]))
 collectionsUX.restore(data.lists)
 const attached={...data.questionItems}
 for(const k of Object.keys(questionItems))delete questionItems[k]
 Object.assign(questionItems,attached)
 const parents={...data.replyTo}
 for(const k of Object.keys(replyTo))delete replyTo[k]
 Object.assign(replyTo,parents)
 for(const [k,set] of Object.entries(socialSets())){
  set.clear()
  for(const id of data[k]||[])set.add(id)
 }
 for(const [k,map] of Object.entries({drafts,replyTarget,questionDraft})){
  map.clear()
  for(const [id,v] of data[k]||[])map.set(id,v)
 }
}
function socialFailure(){
 dev.querySelector('.bookmarkFeedback')?.remove()
 dev.querySelector('.socialNotice')?.remove()
 if(dev.querySelector('.socialFailure'))return
 const box=document.createElement('div')
 const form=dlg.open&&dlg.querySelector('.discussion, .quick')
 box.className=form?'socialFailure':'storageWarning socialFailure'
 box.setAttribute('role','alert')
 box.textContent='Не удалось сохранить изменения. Они пока видны только в этой вкладке.'
 const retry=document.createElement('button')
 retry.type='button';retry.textContent='Повторить'
 retry.onclick=()=>{if(storeSocial())socialNotice('Изменения сохранены')}
 box.append(retry)
 if(form){
  retry.className='soft'
  if(form.matches('.discussion'))form.querySelector('.cta').before(box)
  else form.after(box)
  retry.scrollIntoView({block:'nearest'})
 }else dev.append(box)
}
function storeSocial(nextFollowing){
 try{
  const storage=signedIn?vault.local:vault.tab,key=signedIn?shoppingKey+'.social':socialKey
  if(signedIn&&accountKey(vault.local.getItem(sessionKey))!==shoppingKey)return false
  const current=storage.getItem(key)
  const posted=socialBase&&Object.keys(comments).some(id=>comments[id].length>(socialBase.comments?.[id]?.length||0))
  const concurrent=posted||current!==socialRaw
  const local=socialState()
  const next=concurrent?mergeSocial(socialBase,local,JSON.parse(current)):local
  next.following=[...(nextFollowing||(signedIn?currentFollows():following))]
  const raw=JSON.stringify(next)
  if(raw!==current)storage.setItem(key,raw)
  socialBase=JSON.parse(raw)
  socialRaw=raw
  if(concurrent)applySocial(next)
  else collectionsUX.restore(next.lists)
  if(signedIn)try{vault.tab.removeItem(socialKey)}catch{}
  dev.querySelector('.socialFailure')?.remove()
  return true
 }catch{
  if(!(dlg.open&&dlg.querySelector('.editMine')))socialFailure()
  return false
 }
}
function restoreSocial(){
 socialBase=null;socialRaw=null
 try{
  const url=new URL(location.href)
  if(url.searchParams.has('reset')){
   vault.tab.removeItem(socialKey)
   url.searchParams.delete('reset')
   history.replaceState(null,'',url)
   return
  }
  socialRaw=signedIn?vault.local.getItem(shoppingKey+'.social'):vault.tab.getItem(socialKey)
  const data=JSON.parse(socialRaw)
  if(!signedIn&&data?.signedIn)return
  applySocial(data||{})
  socialBase=JSON.parse(JSON.stringify(socialState()))
  if(signedIn&&!data?.libraryVersion){restoreFolders();storeSocial()}
 }catch{}
}
function refreshSocialControls(){
 if(!icons)return
 const focus=document.activeElement?.dataset?.a
 if(dlg.open){
  const mark=dlg.querySelector('.quickHeart')
  if(mark){
   const [,id,added]=mark.dataset.a.split(':')
   if(mark.getAttribute('aria-pressed')!==String(bookmarks.has(+id))){
    mark.outerHTML=quickHeart(+id,!!+added)
    if(focus===mark.dataset.a)dlg.querySelector('.quickHeart').focus({preventScroll:true})
   }
  }
  refreshOpenThread()
 }
 if(!dlg.open&&/^(account|author|brand)(:|$)/.test(route))go(route,true,main.scrollTop,0)
 else{
  for(const entry of main.querySelectorAll('.entry[data-post]')){
   const bar=entry.querySelector('.bar')
   if(bar)bar.innerHTML=actions(+entry.dataset.post)
  }
  if(route.startsWith('video:'))syncClips()
  if(route.startsWith('item:')){
   const id=+route.split(':')[1],btn=main.querySelector('[data-a="favorite:'+id+'"]')
   if(btn)btn.outerHTML=productMark(id)
  }
 }
 if(focus&&!dlg.open)main.querySelector('[data-a="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true})
}
addEventListener('storage',e=>{
 if(!signedIn||e.key!==shoppingKey+'.social'||!e.newValue||deskMode)return
 try{
  if(accountKey(vault.local.getItem(sessionKey))!==shoppingKey)return
  const raw=vault.local.getItem(e.key)
  if(raw===socialRaw)return
  const remote=JSON.parse(raw)
  if(!remote)return
  const local=socialState(),updated=mergeSocial(socialBase,local,remote)
  const redraw=['myName','myPhoto','comments','likes','saved','bookmarks','commentLikes','replyTo','lists','questionItems'].some(k=>JSON.stringify(local[k])!==JSON.stringify(updated[k]))
  applySocial(updated)
  socialBase=remote;socialRaw=raw
  if(redraw)refreshSocialControls()
 }catch{}
})
function beginAccess(action){
 if(window.lorecoOpenAccount?.())return
 pending={action,route,y:main.scrollTop}
 askLogin()
}
function askLogin(){
 const kind=pending.action.split(':')[0]
 const reason={listPickStart:'После входа выберите подборку.',quickHeart:'Товар появится в сохранённых.',clipFollow:'После входа автор появится в ваших подписках.',workOpen:'Выберите Яндекс ID для входа в кабинеты Анны и MUSE. Другие способы входа открывают обычный профиль.',workApply:'После входа продолжим подключение '+(pending.action.endsWith(':brand')?'бренда':'блогера')+'. Покупки останутся в вашем аккаунте.',watch:'Войдите, чтобы отслеживать цену и наличие товара.',orders:'Войдите, чтобы видеть покупки и возвраты своего профиля.',
  noteLike:'После входа вернём вас к комментарию и поставим лайк.',
  like:'После входа лайк появится здесь и в разделе «Нравится».',
  save:'После входа публикация появится в сохранённых.',
  favorite:'Товар появится в сохранённых.',
  follow:kind==='follow'?'После входа вы подпишетесь на '+profileData(profileKey()).name+'.':'',
  comment:'Черновик сохранён. После входа проверьте текст и подтвердите публикацию.',
  checkout:'Ваша корзина сохранится. После входа откроется оформление.',
  accountLogin:'Войдите, чтобы сохранять публикации и подписываться на авторов.'
 }
 panel(kind==='workApply'?(pending.action.endsWith(':brand')?'Подключить бренд':'Стать блогером'):intent[kind],'<div class="login">'+btn('vHome','Войти по ключу','soft')+'<p class="demoInfo">Быстрый вход действует в этом браузере.</p><p>'+esc(reason[kind])+'</p>'+btn('mail','Продолжить с почтой','cta')+'<div class="choiceDivider">или через</div><div class="providers">'+['Яндекс ID','Т‑ID','Сбер ID'].map((title,i)=>btn('provider:'+i,'<i aria-hidden="true">'+['Я','Т',icon('check')][i]+'</i>'+title)).join('')+'</div>'+btn('close',kind==='comment'?'Вернуться к черновику':kind==='favorite'?'Продолжить без сохранения':'Отмена')+'</div>')
}
function dismissPanel(){
 if(dlg.querySelector('.listsPanel'))return collectionsUX.done()
 if(dlg.querySelector('.noteMenu'))return dialogue.handle('noteReturn')
 if(closeResponse())return
 const task=pending
 pending=null
 if(task?.route===route&&task.action.startsWith('quickHeart:')){
   const [,id,added]=task.action.split(':')
   return sheetProduct(+id,!!+added)
  }
  if(task?.route===route&&/^(comment|noteLike):/.test(task.action)){
  thread(+task.action.split(':')[1],task.action.startsWith('comment:'))
  return
 }
 slideOut(()=>{if(task?.route===route)pending=task})
}
function accessAction(a){
 const [k,n]=a.split(':')
 if(k==='provider'||k==='loginBack'||k==='mail'||k==='existing'){
  if(signedIn||!pending||pending.route!==route||!dlg.open)return true
  if(k==='loginBack')askLogin()
  else if(k!=='provider')mailPage(k==='existing')
  else if(['0','1','2'].includes(n))completeLogin(n)
  return true
 }
 if(!signedIn&&Object.hasOwn(intent,k)){beginAccess(a);return true}
 return false
}

;
// Покупатель. Не меняем старый стенд v2 и не отправляем данные наружу.
const chosen=new Set(),bookmarks=new Set(),angles=new Map()
const points=['Москва, ул. Лесная, 7','Москва, ул. Лесная, 15','Москва, ул. Чаянова, 8']
let point=0,candidate=0,origin=null,source=null,customer='',phone='+7 ••• •••-00-00'
const lineSources=new Map()
const pair=(a,b,c='')=>'<div class="pair '+c+'"><span>'+a+'</span><span>'+b+'</span></div>'
const topBar=(title='',more='')=>'<header class="buyTop">'+ico('back','back','Назад')+'<b>'+title+'</b>'+more+'</header>'
const foot=body=>'<footer>'+body+'</footer>'
const color=i=>spec[i][0]
const variant=l=>[color(l.id),l.size,l.quantity+' шт.'].filter(Boolean).join(' · ')
const optionNow=i=>purchase.lines().find(l=>l.id===i&&l.size===purchase.sizeOf(i))
const ready=i=>!purchase.sizeOf(i)||chosen.has(i)
function dimensions(i,s){
 const j=purchase.sizes.indexOf(s)-2
 return [2,7,13,21,23,29].includes(i)?[['Талия',74+j*4],['Бёдра',98+j*4]]:[['По спинке',(i===0?74:68)+j*2],['Ширина',(i===0?56:52)+j*2]]
}
const measure=(i,s)=>edition[i]?esc(edition[i].options[s]?.fit||'Размер недоступен'):dimensions(i,s).map(([name,value])=>name+' '+value+' см').join(' · ')
function countBadge(count){
 return count?'<i class="countBadge" aria-hidden="true">'+(count>99?'99+':count)+'</i>':''
}
function syncCartBadge(){
 for(const button of dev.querySelectorAll('nav [data-a="cart"],.basketIcon')){
  button.dataset.total=String(purchase.count())
  button.querySelector('.countBadge')?.remove()
  if(button.classList.contains('basketIcon'))button.insertAdjacentHTML('beforeend',countBadge(purchase.count()))
  button.setAttribute('aria-label',copy.cart+', '+quantity(purchase.count()))
 }
}
function itemViews(i){
 if(edition[i])return edition[i].photos.map((m,n)=>[n?"Фото "+(n+1):"Товар",galleryPic(m)])
 const link=feedOrder.find(j=>!isBlocked(posts[j][0])&&!isClip(j)&&linked(j,i)&&posts[j][3].includes(i))
 const views=[['Товар',pic(i)]]
 if(i===0)views.push(['Воротник',img('folded.jpg')])
 if(i===1)views.push(['Внутри',img('inside.jpg')])
 if(link!==undefined)views.push([link===0&&(i===0||i===1)?'На человеке':'В посте',scene(link)])
 return views
}
function itemPhotos(i){
 if(edition[i])return edition[i].photos.map(galleryPic)
 return itemViews(i).map(v=>v[1])
}
function sizesFor(i,quick=false){
 if(!purchase.sizeOf(i))return ''
 return '<div class="choices">'+skuSizes(i).map(s=>{
 const active=chosen.has(i)&&purchase.sizeOf(i)===s
 return '<button class="'+(active?'sel':'')+'" aria-pressed="'+active+'" data-a="'+(quick?'pick:'+i+':':'size:')+s+'" '+(!stock(i,s)?'disabled aria-label="'+s+' нет в наличии"':'')+'>'+s+'</button>'
 }).join('')+'</div>'
}
let editingLine=null
function sizedLine(i){
 const rows=purchase.lines().filter(l=>l.id===i&&l.size)
 return rows.find(l=>l.key===editingLine)||(rows.length===1?rows[0]:null)
}
// Keep the current browsing context, including a question under a video.
function finishAdd(i,button){
 const start=button?.getBoundingClientRect()
 syncCartBadge()
 const destination=[...dev.querySelectorAll('.basketIcon,nav [data-a="cart"]')].find(el=>el.offsetWidth&&getComputedStyle(el).visibility!=='hidden')
 const end=destination?.getBoundingClientRect()
 if(dlg.open)dismissPanel()
 if(route==='item:'+i){
  const footer=main.querySelector('.productBody footer')
  if(footer)footer.innerHTML=addButton(i)
 }
 let live=dev.querySelector('.basketStatus')
 if(!live){
  live=document.createElement('div');live.className='basketStatus';live.setAttribute('role','status')
  dev.append(live)
 }
 live.textContent=goods[i][1]+' в корзине. '+quantity(purchase.count())
 if(!start?.width||!end?.width||reduced.matches)return
 const dot=document.createElement('div')
 dot.className='basketFly';dot.setAttribute('aria-hidden','true');dot.innerHTML=pic(i)
 document.body.append(dot)
 const x=start.left+start.width/2-25,y=start.top+start.height/2-25
 const u=end.left+end.width/2-25,v=end.top+end.height/2-25
 const point=(x,y,k)=>'translate3d('+x+'px,'+y+'px,0) scale('+k+')'
 const flight=dot.animate([{transform:point(x,y,.68),opacity:0},{transform:point(x+(u-x)*.2,y-52,1),opacity:1,offset:.25},{transform:point(u,v,.22),opacity:.85}],{duration:410,easing:'cubic-bezier(.29,.12,.28,1)'})
 flight.oncancel=()=>dot.remove()
 flight.onfinish=()=>{
  dot.remove()
  if(destination.isConnected)destination.querySelector('.countBadge')?.animate([{scale:1},{scale:1.32},{scale:1}],{duration:210,easing:'ease-out'})
 }
}
function addButton(i,quick=false){
 if(saleStatus(i))return '<button class="cta" disabled>'+saleStatus(i)+'</button>'
 if(!stock(i,purchase.sizeOf(i))&&(ready(i)||!purchase.sizes.some(s=>stock(i,s))))return '<button class="cta" disabled>Нет в наличии</button>'
 const present=ready(i)&&optionNow(i)
 const old=sizedLine(i),size=purchase.sizeOf(i)
 if(!present&&ready(i)&&old&&old.size!==size){
  const canMove=stock(i,size)>=old.quantity
  return '<div class="sizeDecision">'+(canMove?btn('moveSize:'+old.key+':'+size,'Заменить '+old.size+' на '+size+(old.quantity>1?' · '+old.quantity+' шт.':''),'cta'):'<p role="status">Недостаточно товара для замены всего количества</p>')+btn('add:'+i,'Добавить ещё · '+size+' · '+price(goods[i][2]),'soft')+'</div>'
 }
 if(present)return '<button type="button" disabled class="cta hasInCart">'+icon('check')+'В корзине · '+present.quantity+' шт.</button>'
 return '<button class="cta" data-a="add:'+i+'" '+(!ready(i)&&quick?'disabled':'')+'>'+(!ready(i)?(quick?'Выберите размер':'Выбрать размер'):copy.add+' · '+price(itemRate(i,purchase.sizeOf(i))))+'</button>'
}
const productTabs=new Map()
function productMark(i){
 const on=bookmarks.has(i)
 return ico('favorite:'+i,on?'save-on':'save',on?'Убрать товар из сохранённого':'Сохранить товар',on?'active':'').replace('<button','<button aria-pressed="'+on+'"')
}
// Persist references, never author names, captions or DOM objects.
let itemRef=null, pendingRef=null
function captureRef(id,i){
 const p=posts[id]
 if(!p?.uid||!linked(id,i)||!p[3].includes(i))return null
 return {v:1,postId:p.uid,productId:goods[i].uid,authorId:peopleInfo[p[0]][0],kind:isClip(id)?'video':'post'}
}
function resolveRef(ref,i){
 if(!ref||ref.v!==1||ref.productId!==goods[i]?.uid)return -1
 const j=posts.findIndex(p=>p?.uid===ref.postId)
 return j>=0&&authorDesk.visible(j)&&!concealed.has(j)&&captureRef(j,i)?.authorId===ref.authorId&&ref.kind===(isClip(j)?'video':'post')?j:-1
}
function originRow(i){
 if(!itemRef)return ''
 if(['shop','set'].includes(itemRef.kind)){
  const s=creditPath.restore(itemRef,i)
  if(!s)return '<p class="fromMissing">Рекомендация недоступна</p>'
  return btn(s.route,'<span><b>'+esc(authors[s.author])+'</b><span>'+esc(s.ref.title||'Витрина')+'</span></span>'+icon('forward'),'fromPost shelfOrigin')
 }
 const j=resolveRef(itemRef,i)
 if(j<0)return '<p class="fromMissing" role="status">Публикация больше недоступна</p>'
 const [, ,caption]=posts[j],name=authors[posts[j][0]]
 const type=isClip(j)?'Ролик':'Публикация'
 return btn('returnOrigin','<span class="fromPic" aria-hidden="true">'+scene(j)+'</span><span><b>'+type+' · '+esc(name)+'</b><span>'+esc(caption)+'</span></span>'+icon('forward'),'fromPost','Вернуться · '+type+' · '+name+' · '+caption)
}
function checkpoint(){
 const ref=route.startsWith('item:')?itemRef:null
 return keepPlace([route,main.scrollTop,main.querySelector('.strip')?.scrollLeft||0,0,filter,searchScope,ref])
}
function markOrigin(frame,ref,i){
 const j=resolveRef(ref,i)
 if(j<0)return
 const host=main.querySelector('[data-post="'+j+'"]')
 if(!host)return
 const v=host.querySelector('video')
 frame[7]={ref,offset:host.getBoundingClientRect().top-main.getBoundingClientRect().top,
  time:v?.currentTime??0,left:host.querySelector('.goodsRow')?.scrollLeft||0}
}
function resumeFrame(frame){
 preparePlace(frame)
 const ret=frame.recent08
 const [a,y,x,,f='',scope='auto',previous,entry]=frame
 filter=f;searchScope=scope
 let next=a,missing=false,j=-1
 if(entry){
  const {ref,time}=entry
  j=resolveRef(ref,goods.findIndex(g=>g.uid===ref.productId))
  if(j<0){missing=true;if(/^(video|post):/.test(a))next='feed'}
  else{
   next=a.replace(/^(video|post):\d+/,'$1:'+j)
   if(isClip(j))positions.set(j,time)
  }
 }
 go(next,true,missing?0:y,-1,previous)
 if(!missing)recoverPlace(frame)
 if($('.strip'))$('.strip').scrollLeft=x
 if(j>=0){
  let host=main.querySelector('[data-post="'+j+'"]')
  if(!host){go((isClip(j)?'video:':'post:')+j,true,0,0);host=main.querySelector('[data-post="'+j+'"]')}
  if(host&&!route.startsWith('video:')){
   main.scrollTop+=host.getBoundingClientRect().top-main.getBoundingClientRect().top-entry.offset
   const row=host.querySelector('.goodsRow')
   if(row)row.scrollLeft=entry.left
  }
  host?.querySelector('.reveal')?.focus({preventScroll:true})
 }
 if(ret){viewed.show('','vOpen:'+ret.n);dlg.scrollTop=ret.y;dlg.querySelector(':focus')?.scrollIntoView({block:'nearest'})}
 if(missing)socialNotice('Публикация больше недоступна')
 rememberShoppingPage()
}

function buyerOptions(i,c){
 const list=ids.filter(k=>edition[k]?.family===c.family&&(i===k||!saleStatus(k)))
 return list.length<2?'':'<div class="edTabs">'+list.map(k=>'<button data-a="item:'+k+'" aria-pressed="'+(i===k)+'">'+esc(color(k))+'</button>').join('')+'</div>'
}
function productPage(i){
 const [b,name,unit]=goods[i],index=angles.get(i)||0
 const review=bloggerReviews(i)[0],card=edition[i]
 const author=review?.author
 const views=itemViews(i)
 if(!views[index]){angles.delete(i);return productPage(i)}
 const quote='Взяла M, чтобы носить поверх майки.'
 const note=i===0&&author===0&&review.text.startsWith(quote)?'<p class="fitQuote"><b>Анна Миронова</b> «'+quote+'»</p>':''
 const label=btn('brand:'+b,brands[b]+icon('forward'),'maker')
 return topBar('О товаре',ico('shareItem:'+i,'share','Поделиться товаром')+productMark(i)+btn('cart',icon('cart')+countBadge(purchase.count()),'basketIcon','Корзина, '+quantity(purchase.count())))+
 '<div class="buyBody productBody"><div class="gallery">'+btn('large:'+i,views[index][1],'heroPic','Увеличить фото · '+views[index][0])+(index?ico('angle:-1','back','Предыдущее фото'):'')+(index<views.length-1?ico('angle:1','forward','Следующее фото'):'')+'</div>'+
 (views.length>1?'<div class="viewNames" role="group" aria-label="Фото товара">'+views.map(([label],n)=>'<button data-a="angle:'+(n-index)+'" aria-label="'+label+', фото '+(n+1)+' из '+views.length+'" aria-current="'+(n===index)+'">'+label+'</button>').join('')+'</div>':'')+
 pair(label,color(i),'brandLine')+'<h1>'+name+'</h1>'+pair('<b>'+price(ready(i)?itemRate(i,purchase.sizeOf(i)):unit)+'</b>',review?btn('bloggers:'+i,img(faces[author],'ava')+'Отзывы блогеров','creatorReviews'):'','unit')+
 (card?buyerOptions(i,card):'')+
 (purchase.sizeOf(i)?pair('<b>Размер</b>',btn('measures:'+i,'Размерная сетка'))+sizesFor(i)+'<small class="measure">'+(ready(i)?measure(i,purchase.sizeOf(i)):'Выберите размер, чтобы увидеть мерки')+'</small>'+note:'')+
 originRow(i)+authorDesk.inspiration.mark('item:'+i,'Сохранить в «Идеи»')+'<div class="itemSections">'+itemSections(i)+'</div>'+foot(addButton(i))+'</div>'
}
function similarGoods(i){
 const group=categories.find(c=>c[3].includes(i))[3].filter(j=>j!==i&&!saleStatus(j))
 const alike=group.filter(j=>shortNames[i]===shortNames[j])
 return grid(alike.length?alike:group)
}
function itemSections(i){
 const names=['Описание','Характеристики','Отзывы покупателей','Похожие товары','Размерная сетка','Доставка и возврат']
 const order=[1,0]
 if(reviewsFor(i).length>=buyerThreshold)order.push(2)
 const t=order.includes(productTabs.get(i))?productTabs.get(i):1
 productTabs.set(i,t)
 const links=feedOrder.filter(j=>posts[j][3].includes(i)&&linked(j,i)&&!isBlocked(posts[j][0])&&authorDesk.visible(j))
 const tabs=order.map(j=>'<button data-a="details:'+i+':'+j+'" aria-pressed="'+(t===j)+'" aria-controls="itemContent">'+(j===2?'Отзывы':names[j])+'</button>').join('')
 const sections=[
 ()=>(i!==0?'<p>'+spec[i][2]+'. '+spec[i][3]+'.</p>':'')+(i===0?'<h2>Как сидит</h2><p>Свободный крой и спущенное плечо. Спинка длиннее переда, а закруглённый низ удобно носить навыпуск.</p><div class="parts"><img src="a/folded.jpg" alt="Воротник рубашки"><div><b>Детали</b><p>Отложной воротник, нагрудный карман и манжеты на пуговицах.</p></div></div>':'')+(links.length?'<h2>У блогеров</h2>'+links.map(postLink).join(''):''),
 ()=>pair('Материал',spec[i][1])+pair([1,15,22].includes(i)?'Габариты сумки':'Особенности',spec[i][2])+(i===0?pair('Состав','100% хлопок')+pair('Крой','Свободный')+pair('Рукав','Длинный')+pair('Застёжка','Пуговицы'):''),
 ()=>productReviews(i),
 ()=>similarGoods(i),
 ()=>sizeChart(i),
 ()=>'<p>Доставка в пункт выдачи бесплатна. Дата и адрес появятся при оформлении.</p><p>После отметки о получении откройте «Мои заказы» и выберите «Оформить возврат» у нужной вещи.</p>'
 ]

 const card=edition[i]
 if(card){
  sections[0]=()=>'<p>'+esc(card.description)+'</p>'+(card.care?'<p>'+esc(card.care)+'</p>':'')
  sections[1]=()=>pair('Материал',esc(card.material))+pair('Цвет',esc(card.shade))+skuSizes(i).map(z=>pair(z||'Цена',price(itemRate(i,z)))).join('')
  sections[4]=()=>skuSizes(i).map(z=>pair(z,measure(i,z))).join('')
 }
 const body=sections[t]()
 const disclosure=(n,label,cls)=>'<details class="itemExtra '+cls+'"><summary>'+label+'</summary>'+sections[n]()+'</details>'
 const extras=(purchase.sizeOf(i)?disclosure(4,'Мерки изделия, см','itemMeasures'):'')+disclosure(5,names[5],'itemDelivery')
 const related=sections[3]()
 const similar=related.includes('<button')?'<section class="similarBlock" aria-label="'+names[3]+'"><h2>'+names[3]+'</h2>'+related+'</section>':''
 return '<div class="itemTabs" role="group" aria-label="О товаре">'+tabs+'</div><section class="specs" id="itemContent" aria-label="'+names[t]+'">'+body+'</section>'+extras+'<div class="itemTools">'+(reviewsFor(i).length&&reviewsFor(i).length<buyerThreshold?reviewsFor(i).map(r=>btn('readReview:'+r.order+':'+r.index,'Ваш отзыв · '+r.stars+' ★'+(r.reply?' · Ответ бренда':''))).join(''):'')+btn('questions:'+i+':'+t,feedback()['q:'+i]?'Мой вопрос · Черновик':'Вопросы о товаре')+btn('watch:'+i,'Уведомления о товаре')+'</div>'+similar
}
function positionTabs(tabs,smooth=false){
 const active=tabs.querySelector('[aria-pressed=true]')
 const edges=()=>{
  tabs.classList.toggle('moreLeft',tabs.scrollLeft>2)
  tabs.classList.toggle('moreRight',tabs.scrollLeft+tabs.clientWidth<tabs.scrollWidth-2)
 }
 tabs.onscroll=edges
 requestAnimationFrame(edges)
 tabs.scrollTo({left:active.offsetLeft-(tabs.clientWidth-active.offsetWidth)/2,behavior:smooth&&!reduced.matches?'smooth':'instant'})
}
function bindSections(i){
 const el=main.querySelector('.itemSections')
 positionTabs(el.querySelector('.itemTabs'))
 let drag,block=false
 el.onpointerdown=e=>{
  block=false
  if(!e.isPrimary||e.button!==0)return
  const tabs=e.target.closest('.itemTabs')
  if(tabs&&e.pointerType!=='mouse')return
  if(!tabs&&!e.target.closest('.specs'))return
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,tabs,left:tabs?.scrollLeft}
 }
 el.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return
  const x=e.clientX-drag.x,y=e.clientY-drag.y
  if(!block&&Math.abs(y)>8&&Math.abs(y)>Math.abs(x)){drag=null;return}
  if(!block&&Math.abs(x)>9&&Math.abs(x)>Math.abs(y)*1.4){
   block=true;el.setPointerCapture(e.pointerId)
  }
  if(block&&drag.tabs)drag.tabs.scrollLeft=drag.left-x
 }
 el.onpointercancel=()=>{drag=null;block=false}
 el.onpointerup=e=>{
  if(!drag||drag.id!==e.pointerId)return
  const {x,tabs}=drag;drag=null
  const dx=e.clientX-x
  if(!block||tabs||Math.abs(dx)<44)return
  const buttons=[...el.querySelectorAll('.itemTabs button')]
  const next=buttons[buttons.findIndex(b=>b.getAttribute('aria-pressed')==='true')-Math.sign(dx)]
  if(next)details(i,+next.dataset.a.split(':')[2])
 }
 el.addEventListener('click',e=>{if(block&&e.detail){block=false;e.preventDefault();e.stopPropagation()}},true)
 el.onkeydown=e=>{
  if(!e.target.closest('.itemTabs'))return
  const target=e.key==='ArrowRight'?e.target.nextElementSibling:e.key==='ArrowLeft'?e.target.previousElementSibling:null
  if(target){e.preventDefault();target.click()}
 }
}
function sizeChart(i){
 const labels=dimensions(i,'M').map(([name])=>'<th scope="col">'+name+'</th>').join('')
 const rows=purchase.sizes.map(s=>{
  const available=stock(i,s),selected=ready(i)&&purchase.sizeOf(i)===s
  return '<tr class="'+(selected?'picked':'')+'"><th scope="row">'+s+'</th>'+dimensions(i,s).map(([,value])=>'<td>'+value+'</td>').join('')+'<td><button data-a="size:'+s+'" aria-label="Размер '+s+(available?'':' нет в наличии')+'" aria-pressed="'+selected+'" '+(available?'':'disabled')+'>'+(available?selected?'Выбран':'Выбрать':'Нет в наличии')+'</button></td></tr>'
 }).join('')
 return '<table class="sizeChart"><caption>Мерки изделия, см</caption><thead><tr><th scope="col">Размер</th>'+labels+'<th scope="col">Выбор</th></tr></thead><tbody>'+rows+'</tbody></table><small>Сравните с похожей вещью, разложив её на ровной поверхности. Мерки примерные.</small>'
}
function details(i,t){
 if(dlg.open){go(route,true,main.scrollTop,0)}
 const el=main.querySelector('.itemSections')
 if(!el)return
 if([3,4,5].includes(t)){
  const block=el.querySelector(t===4?'.itemMeasures':t===5?'.itemDelivery':'.similarBlock')
  if(!block)return
  if(t!==3)block.open=true
  block.querySelector('summary,button')?.focus({preventScroll:true})
  block.scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'})
  return
 }
 productTabs.set(i,t)
 const left=el.querySelector('.itemTabs').scrollLeft
 const oldIndex=[...el.querySelectorAll('.itemTabs button')].findIndex(b=>b.getAttribute('aria-pressed')==='true')
 el.innerHTML=itemSections(i)
 const tabs=el.querySelector('.itemTabs')
 tabs.scrollLeft=left
 positionTabs(tabs,true)
 const direction=Math.sign([...tabs.children].indexOf(tabs.querySelector('[aria-pressed=true]'))-oldIndex)
 if(!reduced.matches&&direction)el.querySelector('.specs').animate([{opacity:.45,transform:'translateX('+direction*12+'px)'},{opacity:1,transform:'none'}],{duration:180,easing:'ease-out'})
 const active=el.querySelector('[aria-pressed=true]')
 active.focus({preventScroll:true})
 const space=main.querySelector('footer').getBoundingClientRect().top-el.querySelector('.specs').getBoundingClientRect().top
 if(space<Math.min(285,el.querySelector('.specs').offsetHeight))el.scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'})
 else if(active.getBoundingClientRect().top<main.querySelector('.buyTop').getBoundingClientRect().bottom)el.scrollIntoView({block:'start'})
}
function quickHeart(i,added){
  const on=bookmarks.has(i)
  return ico('quickHeart:'+i+':'+Number(added),on?'save-on':'save',on?'Убрать товар из сохранённого':'Сохранить товар','quickHeart'+(on?' active':'')).replace('<button','<button aria-pressed="'+on+'"')
 }
 function sheetProduct(i,added=false){
 const [b,name,unit]=goods[i]
 panel(shortNames[i]+((route.startsWith('video:')||sheetClip)?' из ролика':''),'<div class="quick">'+btn('item:'+i,pic(i),'sample','О товаре')+'<div><div class="quickBrand">'+brand(b)+quickHeart(i,added)+'</div><b>'+name+'</b><h2>'+price(ready(i)?itemRate(i,purchase.sizeOf(i)):unit)+'</h2></div></div>'+pair(authorDesk.inspiration.mark('item:'+i)+'<b>'+(purchase.sizeOf(i)?i?'Размер':'Размер рубашки':'')+'</b>',btn('item:'+i,'О товаре'+icon('forward'),'quickAbout'))+sizesFor(i,true)+shopPath.quick(i)+addButton(i,true))
}
let removedLine=null
function cartRows(lines){
 const rows=lines.map(l=>lineItem(l,true))
 if(removedLine){
  const {line,index}=removedLine
  rows.splice(index,0,'<div class="cartUndo"><span role="status">Удалено из корзины<br><b>'+esc(goods[line.id][1])+'</b><br>'+esc(variant(line))+'</span>'+btn('undoLine','Вернуть')+'</div>')
 }
 return rows.join('')
}
function lineItem(l,edit=false){
 const {id,key,quantity:q,unit,size}=l,[b,name]=goods[id],label=name+' · '+variant(l)
 return '<section class="purchaseRow '+(edit?'editing':'')+'">'+btn('viewLine:'+key,pic(id),'thumb',name)+'<div><small>'+brands[b]+'</small>'+btn('viewLine:'+key,name,'lineName')+'<small>'+(edit?[color(id),size,!stock(id,size)?'Нет в наличии':''].filter(Boolean).join(' · '):variant(l))+'</small><b>'+price(unit*q)+'</b>'+orderByline(l)+(l.status?'':lineUpdate(l))+
 (edit?'<div class="stepper">'+ico('minus:'+key,'minus','Убавить · '+label)+q+ico('plus:'+key,'plus','Прибавить · '+label)+'</div>':'')+'</div>'+(edit?ico('remove:'+key,'close','Удалить '+label):'')+'</section>'
}
function address(a,dates=deliveryDates(purchase.lines())){return '<b>Пункт выдачи Ozon</b><span>'+a+'</span><small>'+dates+' · Бесплатно</small>'}
function returnText(s){return s?.ref?.kind==='shop'?'Вернуться на витрину':s?.ref?.kind==='set'?'Вернуться к подборке':s?.id!=null?isClip(s.id)?'Вернуться к ролику':'Вернуться к посту':'Вернуться в ленту'}
function checkoutPage(k,i){
 const order=k==='success'?purchase.find(i):null,lines=order?.items||purchase.lines(),total=purchase.total(lines),sum=price(total)
 const body=lines.map(l=>lineItem(l)).join('')
 if(order)return '<div class="buyBody done"><div class="seal">'+icon('check')+'</div><h1>Заказ сохранён</h1><p>Без списания денег и отправки товаров.</p><small>'+orderName(order)+'</small><div class="delivery"><h2>Доставка '+deliveryDates(order.items,order.created,order.split)+'</h2><b>Пункт выдачи Ozon</b><p>'+order.address+'</p><small>Ежедневно с 9:00 до 21:00</small></div>'+btn('receipt:'+i,'Открыть заказ в профиле '+icon('forward'),'receiptLink')+body+pair('СБП · Без списания','<b>'+sum+'</b>')+foot(btn('resume',returnText(order.source),'cta'))+'</div>'
 if(k==='cart'||!lines.length)return '<div class="buyBody cartBody">'+pair('<h1>Корзина</h1>',quantity(purchase.count()),'cartTitle')+cartRows(lines)+(lines.length&&betaPath.enabled()?btn('pathWhy','Что мешает оформить заказ?','pathWhy'):'')+(lines.length?(origin?btn('resume',img(faces[origin.author??posts[origin.id][0]],'ava')+'<span><b>'+authors[origin.author??posts[origin.id][0]]+'</b><small>'+returnText(origin)+'</small></span>'+icon('forward'),'row origin'):'')+'<div class="cartSummary">'+pair('Итого',sum,'due')+'<small>Доставка и пункт выдачи — при оформлении</small></div>'+foot(btn('checkout','Перейти к оформлению','cta')):'<h2>'+copy.empty+'</h2>'+btn('catalog','В каталог','cta'))+'</div>'
 return topBar('Оформление заказа')+'<div class="buyBody">'+body+'<h2>Доставка</h2>'+(new Set(lines.map(l=>goods[l.id][0])).size>1?'<p>Товары разных брендов придут отдельными посылками в один пункт выдачи.</p>':'')+btn('pickup',icon('pin')+'<div>'+address(points[point])+'</div>'+icon('forward'),'delivery')+'<h2>Получатель</h2>'+btn('recipient',(esc(customer)||'Укажите имя')+'<small>'+esc(phone)+'</small>','contact')+'<h2>Оплата</h2><button class="payment" data-a="paymentOptions">СБП <small>'+(simulate==='reject'?'Отказ банка':simulate==='sold'?'Нет в наличии':'Без списания денег')+'</small>'+icon('forward')+'</button>'+btn('vCheckout','Без оплаты и отправки · условия','vLink')+foot(pair('Доставка','Бесплатно')+pair('Итого',sum,'due')+btn('order',!recipientData(customer,phone).errors.length?'Оформить · '+sum+'':'Указать получателя','cta'))+'</div>'
}
function pickupPage(){
 return topBar('Пункт выдачи')+'<div class="demoPoint">Доступность пунктов не проверяется.</div>'+'<div class="map"><span>Лесная ул.</span><span>ул. Чаянова</span><span>Белорусская</span><small>Схема</small><i class="here"></i>'+points.map((a,j)=>btn('point:'+j,icon('parcel'),candidate===j?'pin selected':'pin',a)).join('')+'<label class="streetSearch">'+icon('search')+'<input id="street"  type="search" placeholder="Поиск по улице или дому" aria-label="Найти пункт" value="'+points[candidate]+'"></label><div id="matches"></div></div><div class="pickBody">'+address(points[candidate])+'<small class="hours">'+icon('clock')+'Ежедневно с 9:00 до 21:00</small>'+btn('confirmPoint','Выбрать этот пункт','cta')+'</div>'
}
function bindBuy(k,i){
 if(k==='pickup'){
 const input=$('#street')
 const results=$('#matches'),confirm=main.querySelector('[data-a="confirmPoint"]')
 const normalize=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^а-я0-9a-z]+/g,' ').trim()
 input.onfocus=()=>input.select()
 input.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click()}
 input.oninput=()=>{
  const words=normalize(input.value).split(' ')
  confirm.disabled=true
  results.innerHTML=points.map((a,j)=>words.every(w=>normalize(a).includes(w))?btn('point:'+j,a):'').join('')||'<p role="status">Пункт не найден</p>'+btn('allPoints','Показать все пункты')
 }
 }
 if(k==='item'){
 enablePhotos(main.querySelector('.itemSections'))
 bindSections(i)
 const hero=$('.gallery .heroPic'),last=itemPhotos(i).length-1,index=angles.get(i)||0
 const photo=hero.querySelector('img')
 if(photo){
  const failed=()=>{
   if(!photo.isConnected)return
   hero.textContent='Фото не загрузилось. Повторить'
   hero.setAttribute('aria-label',hero.textContent)
   hero.dataset.a='retryPhoto'
  }
  photo.onerror=failed
  if(photo.complete&&!photo.naturalWidth)failed()
 }
 let drag=null,skipClick=false
 hero.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  skipClick=false
  drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,dx:0}
  hero.setPointerCapture(e.pointerId)
 }
 hero.ondragstart=e=>e.preventDefault()
 hero.onpointermove=e=>{
  if(e.pointerId!==drag?.pointer)return
  const dx=e.clientX-drag.x
  if(!drag.dx&&(Math.abs(dx)<6||Math.abs(dx)<Math.abs(e.clientY-drag.y)))return
  const edge=dx>0?index===0:index===last
  drag.dx=dx
  if(!reduced.matches)hero.style.transform='translateX('+Math.tanh(dx/160)*(edge?16:76)+'px)'
 }
 hero.onpointerup=hero.onpointercancel=e=>{
  if(e.pointerId!==drag?.pointer)return
  const {dx}=drag;drag=null
  if(!dx)return
  skipClick=true
  const dir=-Math.sign(dx)
  if(e.type==='pointerup'&&Math.abs(dx)>35&&index+dir>=0&&index+dir<=last){
   buyAction('angle:'+dir)
   return
  }
  const from=hero.style.transform
  hero.style.transform=''
  if(from&&!reduced.matches)hero.animate([{transform:from},{transform:'none'}],{duration:165,easing:'ease-out'})
 }
 // Only consume the compatibility click generated by this drag.
 hero.onclick=e=>{if(skipClick&&e.detail){skipClick=false;e.stopPropagation()}}
 }
}
function buyAction(a,b){
 const [k,v,z]=a.split(':'),i=+v,id=+route.split(':')[1]
 const repaint=()=>{
 const focused=main.contains(document.activeElement)?document.activeElement.dataset.a:null
 go(route,true,main.scrollTop,0)
 if(focused)main.querySelector('[data-a="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true})
 }
 const select=(n,s)=>{if(!stock(n,s))return;purchase.select(n,s);chosen.add(n)}
 switch(k){
 case 'quickHeart':{
   if(bookmarks.has(i))bookmarks.delete(i);else bookmarks.add(i)
   markSavedSource(i)
   const heart=dlg.querySelector('.quickHeart')
   if(heart){
    const focused=heart===document.activeElement
    heart.outerHTML=quickHeart(i,!!+z)
    if(focused)dlg.querySelector('.quickHeart').focus({preventScroll:true})
   }
   const full=main.querySelector('[data-a="favorite:'+i+'"]')
   if(full)full.outerHTML=productMark(i)
   break
  }
  case 'favorite': if(bookmarks.has(i))bookmarks.delete(i);else bookmarks.add(i);markSavedSource(i);repaint();socialNotice(bookmarks.has(i)?'Товар сохранён':'Товар убран из сохранённого',bookmarks.has(i)?'library:0':'','Открыть');break
 case 'retryPhoto':repaint();main.querySelector('.heroPic')?.focus({preventScroll:true});break
 case 'angle':{const j=(angles.get(id)||0)+i;if(j>=0&&j<itemPhotos(id).length){const focused=main.contains(document.activeElement)&&document.activeElement.closest('.viewNames,.gallery')
 angles.set(id,j);repaint()
 if(focused&&(focused.classList.contains('viewNames')||!main.querySelector('.gallery [data-a="angle:'+i+'"]'))){
  main.querySelector('.viewNames [aria-current="true"]')?.focus({preventScroll:true})
 }
 animate($('.gallery .heroPic'),i)}break}
 case 'large':panel(goods[i][1],'<div class="magnify">'+btn('enlarge',itemPhotos(i)[angles.get(i)||0],'','Изменить масштаб')+'</div>');break
 case 'enlarge':{const box=b.parentNode;box.classList.toggle('enlarged');box.scrollLeft=(box.scrollWidth-box.clientWidth)/2;box.scrollTop=(box.scrollHeight-box.clientHeight)/2;break}
 case 'bloggers':showBloggers(i);break
 case 'details':details(i,+z);break
 case 'measures':if(purchase.sizeOf(i))details(i,4);break
 case 'size':{
 const inChart=b?.closest?.('.sizeChart')
 const y=main.scrollTop
 const opened=[...main.querySelectorAll('.itemExtra')].map(el=>el.open)
 select(id,v);repaint()
 main.querySelectorAll('.itemExtra').forEach((el,n)=>{el.open=!!opened[n]})
 main.scrollTop=y
 if(inChart)main.querySelector('.sizeChart [aria-pressed=true]')?.focus({preventScroll:true})
 }
 if(!reduced.matches)main.querySelector('.measure').animate([{opacity:.3},{opacity:1}],{duration:160})
 break
 case 'quick':editingLine=null;betaPath.event('card',i);sheetProduct(i);break
 case 'pick':select(i,z);if(route.startsWith('item:')){
 const box=main.querySelector('.choices')
 box.outerHTML=sizesFor(i)
 main.querySelector('.measure').textContent=measure(i,z)
 if(edition[i])main.querySelector('.unit b').textContent=price(itemRate(i,z))
 main.querySelector('footer').innerHTML=addButton(i)
 }
 sheetProduct(i,!!optionNow(i));dlg.querySelector('.sel')?.focus({preventScroll:true});break
 case 'add':
 if(!ready(i)){main.querySelector('.choices button:enabled')?.focus();main.querySelector('.choices').scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'});break}
 if(!stock(i,purchase.sizeOf(i)))break
 if(!optionNow(i)){purchase.add(i);authorDesk.launchEvent('adds',i);betaPath.event('added');optionNow(i).quoted=itemRate(i,purchase.sizeOf(i));editingLine=optionNow(i).key;origin=creditPath.current(i);lineSources.set(optionNow(i).key,origin)}
 finishAdd(i,b)
 break
 case 'cart':{
 const last=stack.map(s=>s[0]).lastIndexOf('cart')
 if(last>=0&&['checkout','item'].includes(route.split(':')[0])&&stack.slice(last+1).every(s=>/^(checkout|item:)/.test(s[0]))){const pos=stack[last][1];stack.length=last;go('cart',true,pos,-1)}
 else go('cart')
 break}
 case 'viewLine':{editingLine=v;const [n,s]=v.split('-');if(s)select(+n,s);source=creditPath.active(lineSources.get(v),+n);pendingRef=source?.ref||null;go('item:'+n);break}
 case 'minus':case 'plus':case 'remove':{
 const line=purchase.lines().find(l=>l.key===v)
 if(!line)break
 if(k==='remove'||k==='minus'&&line.quantity===1)panel('Убрать товар из корзины?','<p><b>'+esc(goods[line.id][1])+'</b><br>'+esc(variant(line))+' · '+price(line.unit*line.quantity)+'</p>'+btn('deleteLine:'+v,'Убрать','cta')+btn('close','Оставить','soft'))
 else if(k==='plus'&&line.quantity>=stock(line.id,line.size)){
 if(checkStock())panel('Лимит для этого товара','<p>Доступно '+stock(line.id,line.size)+' шт. этого варианта. Вы уже добавили их в корзину.</p>'+btn('close','Понятно','cta'))
 }else{purchase.change(v,k==='plus'?1:-1);repaint()}break}
 case 'deleteLine':{
 const lines=purchase.lines(),index=lines.findIndex(l=>l.key===v)
 if(index<0||!dlg.open||!dlg.contains(b))break
 const line={...lines[index]}
 removedLine={line,index,source:lineSources.get(v),origin}
 for(let j=0;j<line.quantity;j++)purchase.change(v,-1)
 lineSources.delete(v);origin=[...lineSources.values()].reverse().find(Boolean)||null
 repaint()
 main.querySelector('[data-a=undoLine]')?.focus()
 break}
 case 'undoLine':{
 if(!removedLine||route!=='cart')break
 const {line,source:ref,origin:previous}=removedLine
 removedLine=null
 if(purchase.lines().some(l=>l.key===line.key))break
 if(line.size){purchase.select(line.id,line.size);chosen.add(line.id)}
 for(let j=0;j<line.quantity;j++)purchase.add(line.id)
 purchase.lines().find(r=>r.key===line.key).quoted=line.quoted??line.unit;lineSources.set(line.key,ref);origin=previous
 writeShopping();repaint()
 main.querySelector('[data-a="viewLine:'+line.key+'"]')?.focus()
 break}
 case 'pickup':candidate=point;go('pickup');break
 case 'point':candidate=i;repaint();if(!reduced.matches)main.querySelector('.pickBody').animate([{transform:'translateY(10px)',opacity:.5},{transform:'none',opacity:1}],{duration:200});break
 case 'allPoints':$('#street').value='';$('#street').oninput();break
 case 'confirmPoint':if(!points[candidate]||main.querySelector('[data-a="confirmPoint"]').disabled)break;point=candidate;back();break
 case 'recipient':recipientPanel();break
 case 'receipt':if(!route.startsWith('success:'))return false;go(a,true);break
 case 'paymentOptions':paymentOptions();break
 case 'scenario':simulate=v==='ok'?'':v;repaint();break
 case 'checkout':if(!purchase.count()||!checkStock()||!confirmPrices())break;return false
 case 'moveSize':{
 const line=purchase.lines().find(l=>l.key===v)
 if(!line||purchase.sizeOf(line.id)!==z||stock(line.id,z)<line.quantity||optionNow(line.id))break
 const prev=shoppingSnapshot
 const key=line.id+'-'+z,qty=line.quantity,ref=lineSources.get(v)
 for(let j=0;j<qty;j++)purchase.change(v,-1)
 for(let j=0;j<qty;j++)purchase.add(line.id)
 purchase.lines().find(r=>r.key===key).quoted=line.quoted??line.unit;lineSources.delete(v);lineSources.set(key,ref)
 if(!writeShopping()){
  readShopping(prev);if(dlg.open)dismissPanel();repaint();warnStorage();break
 }
 editingLine=key
 if(route.startsWith('item:')&&!dlg.open){repaint();socialNotice('Размер изменён на '+z)}
 else {if(route.startsWith('item:'))main.querySelector('footer').innerHTML=addButton(line.id);sheetProduct(line.id,true);syncCartBadge()}
 break}
 case 'replaceSize':case 'reduceQty':{
 const line=purchase.lines().find(l=>l.key===v)
 if(!line)break
 const n=line.id,size=k==='replaceSize'?z:line.size,qty=Math.min(line.quantity,stock(n,size))
 if(!qty||size&&!purchase.sizes.includes(size)||size!==line.size&&purchase.lines().some(l=>l.id===n&&l.size===size))break
 const ref=lineSources.get(v)
 for(let j=line.quantity;j>0;j--)purchase.change(v,-1)
 lineSources.delete(v);if(size)select(n,size)
 for(let j=0;j<qty;j++)purchase.add(n)
 purchase.lines().find(r=>r.key===n+'-'+size).quoted=line.quoted??line.unit;lineSources.set(n+'-'+size,ref);writeShopping();repaint();break}
 case 'order':placeOrder();break
 case 'resume':{const s=route.startsWith('success:')?purchase.find(id).source:origin;stack=s?.stack.slice()||[];go(s?.route||'feed',true,s?.y||0,-1);break}
 default:return false
 }
 return true
}

// В демо остатки и отказ банка моделируются только в текущей вкладке.
let unavailable=new Set(),simulate='',paying=false
try{unavailable=new Set(JSON.parse(vault.tab.getItem('demo.unavailable')||'[]'))}catch{}
function stock(id,size,forTest=false){
 if(!forTest)return skus[id]?.hidden?0:authorDesk.saleFree(id,size,stock(id,size,true))
 if(!forTest&&skus[id]?.hidden||edition[id]&&!edition[id].options[size]?.on)return 0
 if(skus[id])return skus[id].removed||unavailable.has(id+'-'+size)?0:skus[id].stock[size]??0
 return id===0&&size==='XL'&&!watchData.stock.includes('0-XL')||unavailable.has(id+'-'+size)?0:5
}
function checkStock(){
 const line=purchase.lines().find(l=>l.quantity>stock(l.id,l.size))
 if(!line)return true
 betaPath.event('sold')
 const {id,key,size}=line,limit=stock(id,size)
 const alternatives=size&&!limit?purchase.sizes.filter(s=>stock(id,s)&&!purchase.lines().some(l=>l.key===id+'-'+s)):[]
 panel(limit?'Осталось '+limit+' шт.':size?'Размер '+size+' закончился':'Товар закончился',
 '<p>'+esc(goods[id][1])+(size?' · '+size:'')+'</p>'+
 (limit?btn('reduceQty:'+key,'Оставить '+limit+' шт.','cta'):
 (alternatives.length?'<p>Заменить размер в корзине</p><div class="choices">'+alternatives.map(s=>btn('replaceSize:'+key+':'+s,s)).join('')+'</div>':'')+
 btn('remove:'+key,'Убрать из корзины','soft'))+btn('cart','К корзине','soft'))
 return false
}
function recipientData(name,tel){
 const customer=name.trim().replace(/\s+/g,' ')
 const number=tel.trim().replace(/[ ()-]/g,'').replace(/^(\+7|7|8)(?=\d{10}$)/,'')
 const errors=[]
 if(!/^[\p{L}]+(?:[- ’'][\p{L}]+)*$/u.test(customer)||customer.replace(/[- ’']/g,'').length<2||customer.length>32)errors[0]='Введите имя буквами, например Анна-Мария'
 if(!/^\+?[0-9 ()-]+$/.test(tel.trim())||!/^\d{10}$/.test(number)||/^(\d)\1+$/.test(number))errors[1]='Введите 10 цифр номера после +7'
 return {customer,phone:number.replace(/^(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 $1 $2-$3-$4'),errors}
}
function recipientPanel(){
 panel('Получатель','<form novalidate autocomplete="off"><small>Только вымышленные данные. '+(vault.active?'Они сохранятся в закрытом профиле.':'Они останутся в этом браузере.')+'</small><label>Имя получателя<input required maxlength="32" aria-describedby="nameError" placeholder="Например, Саша" value="'+esc(customer)+'"></label><small class="problem" id="nameError" role="alert"></small><label>Телефон<input type="tel" required maxlength="24" aria-describedby="telError" placeholder="+7 900 000-00-01" value="'+esc(phone.includes('•')?'':phone)+'"></label><small class="problem" id="telError" role="alert"></small><button class="cta">Сохранить</button></form>')
 const form=dlg.querySelector('form'),inputs=[...form.querySelectorAll('input')]
 function message(el,error){
  el.setAttribute('aria-invalid',String(!!error))
  document.getElementById(el.getAttribute('aria-describedby')).textContent=error||''
 }
 form.oninput=e=>message(e.target,'')
 form.onsubmit=e=>{
  e.preventDefault()
  const data=recipientData(...inputs.map(el=>el.value))
  inputs.forEach((el,i)=>message(el,data.errors[i]))
  if(data.errors.length)return inputs.find((el,i)=>data.errors[i]).focus()
  customer=data.customer;phone=data.phone;writeShopping()
  go(route,true,main.scrollTop,0)
  main.querySelector('[data-a="recipient"]').focus({preventScroll:true})
 }
 inputs[0].focus()
}
function paymentOptions(){
 panel('Оплата по СБП','<p>Без списания денег. Выберите, что произойдёт при следующей попытке оплаты.</p>'+
 btn('scenario:ok','Успешная оплата','soft')+btn('scenario:reject','Банк отклонит оплату','soft')+
 btn('scenario:sold','Первый товар закончится','soft'))
}
function placeOrder(){
 if(paying||route!=='checkout'||!signedIn||!purchase.count())return
 if(!checkStock())return
 if(recipientData(customer,phone).errors.length)return recipientPanel()
 if(!points[point])return buyAction('pickup')
 if(dlg.open)go('checkout',true,main.scrollTop,0)
 const button=main.querySelector('[data-a="order"]'),expected=shoppingSnapshot
 paying=true;button.disabled=true;button.textContent='Проверяем заказ…'
 async function commit(){
  if(route!=='checkout'||!button.isConnected||dlg.open)return
  const raw=vault.local.getItem(shoppingKey)
  if(raw!==expected||shoppingSnapshot!==expected){
   betaPath.event('changed')
   readShopping(raw);returnToReview('cart')
   return panel('Данные изменились','<p>Проверьте корзину и данные доставки перед оплатой.</p>'+btn('close','Понятно','cta'))
  }
  const mode=simulate;simulate=''
  if(mode==='sold'){
   unavailable.add(purchase.lines()[0].key)
   try{vault.tab.setItem('demo.unavailable',JSON.stringify([...unavailable]))}catch{}
   buyAction('cart');checkStock();return
  }
  if(mode==='reject'){
   betaPath.event('reject')
   go(route,true,main.scrollTop,0)
   return panel('Оплата не прошла','<p>Банк отклонил платёж. Деньги не списаны. Товары и данные доставки сохранены.</p>'+btn('order','Повторить · '+price(purchase.total(purchase.lines())),'cta')+btn('close','Вернуться к оформлению','soft'))
  }
  if(!recheckCatalog())return returnToReview('cart')
  if(!checkStock()||!confirmPrices())return
  const orderLines=purchase.lines()
  if(!await exchange.reserveCart(orderLines)){
   returnToReview('cart')
   return panel('Проверьте наличие','<p>Не удалось подтвердить остаток. Обновите корзину и повторите попытку.</p>'+btn('cart','К корзине','cta'))
  }
  const rollback=authorDesk.debitLocal(orderLines)
  const o=purchase.submit()
  if(!o){rollback();return}
  for(const l of o.items)l.credit=makeCredit(l)
  Object.assign(o,{created:Date.now(),split:true,address:points[point],customer,phone,source:origin})
  origin=null;lineSources.clear()
  if(!writeShopping()){
   rollback();readShopping(raw)
   throw Error('storage')
  }
  restoreWatch();stack=[['feed',0],['account',0],['orders',0]]
  betaPath.event('paid')
  go('success:'+o.id,true)
 }
 const task=navigator.locks?navigator.locks.request('loreco.sku.write',()=>navigator.locks.request(shoppingKey,commit)):Promise.resolve().then(commit)
 task.catch(()=>{
  if(route!=='checkout')return
  go(route,true,main.scrollTop,0)
  betaPath.event('write')
  panel('Не удалось сохранить заказ','<p>Проверьте доступ к хранилищу браузера. Деньги не списаны.</p>'+btn('close','К оформлению','cta'))
 }).finally(()=>{
  paying=false
  if(button.isConnected){button.disabled=false;button.textContent='Оформить · '+price(purchase.total(purchase.lines()))+''}
 })
}

;
// Локальные панели поверх приложения. Панель не меняет историю основных экранов.
let returnFocus=null,dragSheet=null
let sheetExit=null
// Measure only when the drag starts. A transform keeps the same video and timeline.
let movingClip=null
function catchClip(base){
 if(!dev.classList.contains('reelSheet')&&!sheetExit)return
 const v=sheetClip||main.querySelector('.slide.watching video')
 if(!v)return
 const r=v.getBoundingClientRect(),style=getComputedStyle(v)
 const top=style.top
 if(!r.height)return
 movingClip={v,height:r.height,base}
 Object.assign(v.style,{transition:'none',width:r.width+'px',height:r.height+'px',top,transformOrigin:'50% 0'})
}
function followPanel(offset){
 if(!movingClip)return
 const {v,height,base}=movingClip
 const scale=Math.max(1,height+offset-base)/height
 v.style.transform='translateX(-50%) scale('+scale+')'
}
function releaseClip(timing=''){
 if(!movingClip)return
 const {v}=movingClip
 const align=movingClip.align
 movingClip=null
 if(align){
  const r=v.getBoundingClientRect(),top=getComputedStyle(v).top
  align.cancel()
  Object.assign(v.style,{top,height:r.height+'px',width:r.width+'px',transform:'translateX(-50%)'})
 }
 if(timing&&v.isConnected&&!reduced.matches){
  const r=v.getBoundingClientRect()
  v.style.height=r.height+'px'
  v.style.width=r.width+'px'
  v.style.transform=''
  void v.offsetHeight
  v.style.transition=['width','height','top'].map(k=>k+' '+timing).join(',')
  const custom=v.style.transition
  setTimeout(()=>{if(v.style.transition===custom)v.style.transition=''},300)
 }else v.style.transition=''
 for(const prop of ['width','height','top','transform','transform-origin'])v.style.removeProperty(prop)
}
function alignInlineClip(base){
 if(!sheetClip||!movingClip||reduced.matches)return
 const {v}=movingClip
 const mini=k=>parseFloat(v.style.getPropertyValue(k))
 const height=mini('--miniHeight')+base
 if(!height)return
 const start={height:v.style.height,width:v.style.width,top:v.style.top}
 const end={height:height+'px',width:height*mini('--miniWidth')/mini('--miniHeight')+'px',top:v.style.getPropertyValue('--miniY')}
 Object.assign(v.style,end)
 movingClip.height=height
 movingClip.align=v.animate([start,end],{duration:100,easing:'ease-out'})
}
function stopSheetExit(){
 if(!sheetExit)return
 sheetExit.cancel()
 sheetExit=null
 dlg.classList.remove('leaving')
}
function slideOut(resume){
 if(!dlg.open||sheetExit)return
 if(reduced.matches){releaseClip();dlg.close();return}
 const remaining=dev.getBoundingClientRect().bottom-dlg.getBoundingClientRect().top
 dragSheet=null
 for(const animation of dlg.getAnimations())animation.cancel()
 const height=dlg.offsetHeight
 dlg.style.translate=''
 const start=Math.max(0,height-remaining)
 const duration=Math.max(80,175*(1-start/height))
 const easing='cubic-bezier(.36,0,.78,.45)'
 // Give both a tap on Close and a drag the same exit timing.
 if(!movingClip)catchClip(start)
 releaseClip(duration+'ms '+easing)
 dlg.classList.add('leaving');fitReelVideo()
 const motion=dlg.animate([{transform:'translateY('+start+'px)'},{transform:'translateY(100%)'}],
  {duration,easing,fill:'forwards'})
 motion.resumePanel=resume
 sheetExit=motion
 motion.onfinish=()=>{
  if(sheetExit!==motion)return
  dlg.close()
  stopSheetExit()
 }
}
function panel(title,body,parent=''){
 if(responseOrigin&&!body.includes('class="quick"')&&!body.includes('class="feedback itemAnswer"'))responseOrigin=null
 releaseClip()
 dev.querySelector('.socialNotice')?.remove()
 stopSheetExit()
 const wasOpen=dlg.open
 const previous=wasOpen?dev.getBoundingClientRect().bottom-dlg.getBoundingClientRect().top:0
 dragSheet=null;dlg.style.translate=''
 for(const a of dlg.getAnimations())a.cancel()
 if(!wasOpen){
  returnFocus=document.activeElement
  main.inert=nav.inert=true
 }
 dlg.dataset.parent=parent
 dlg.setAttribute('aria-labelledby','sheetTitle')
 dlg.setAttribute('aria-modal','true')
 dlg.innerHTML='<div class="sheetHead '+(parent?'nested':'')+'"><div class="grip"></div>'+
 (parent?ico(parent,'back','Назад'):'')+'<h2 id="sheetTitle" tabindex="-1">'+title+'</h2>'+ico('close','close','Закрыть')+'</div><div class="sheetContent">'+body+'</div>'
 if(!wasOpen){
  // Сначала браузер устанавливает фокус, затем запускаем движение панели.
  dlg.show();rememberShoppingPage()
  if(!reduced.matches)dlg.animate([{transform:'translate3d(0,100%,0)'},{transform:'translate3d(0,0,0)'}],{duration:238,easing:'cubic-bezier(.22,.72,.25,1)'})
 }
 fitReelVideo();dlg.scrollTop=0
 dlg.querySelector('h2').focus({preventScroll:true})
 if(wasOpen&&!reduced.matches){
  const height=dlg.offsetHeight
  if(previous>0&&Math.abs(height-previous)>2){
   dlg.animate([{height:previous+'px'},{height:height+'px'}],{id:'sheet-height',duration:185,easing:'cubic-bezier(.22,.72,.25,1)'})
  }
  dlg.querySelector('.sheetContent').animate([{opacity:.78},{opacity:1}],{duration:125,easing:'ease-out'})
 }
}
function initSheets(){
 dlg.onclose=()=>{
  if(dlg.open)return
  responseOrigin=null
  releaseClip()
  dragSheet=null;dlg.style.translate=''
  stopSheetExit()
  main.inert=nav.inert=false
  if(returnFocus?.isConnected&&returnFocus!==document.body)returnFocus.focus({preventScroll:true})
  returnFocus=null
 }
 dlg.onkeydown=e=>{
  if(e.key!=='Tab')return
  const nodes=[...dlg.querySelectorAll('button:enabled,input,select,textarea,a[href]')].filter(n=>n.getClientRects().length)
  if(!nodes.length)return
  const i=nodes.indexOf(document.activeElement)
  if(i<0||(!i&&e.shiftKey)||(!e.shiftKey&&i===nodes.length-1)){
   e.preventDefault();nodes[e.shiftKey?nodes.length-1:0].focus()
  }
 }
 dlg.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||!e.target.closest('.sheetHead')||e.target.closest('button'))return
  if(sheetExit&&!sheetExit.resumePanel)return
  dragSheet={pointer:e.pointerId,y:e.clientY,dy:0,time:e.timeStamp,speed:0,base:null}
  if(sheetExit){
   // Read the current frame before cancelling. Never rebuild the selected variant.
   const base=Math.max(0,dlg.offsetHeight+dlg.getBoundingClientRect().top-dev.getBoundingClientRect().bottom)
   catchClip(base)
   sheetExit.resumePanel()
   stopSheetExit()
   dlg.style.translate='0 '+base+'px'
   dragSheet.base=base
   fitReelVideo()
   alignInlineClip(base)
  }
  dlg.setPointerCapture(e.pointerId)
 }
 dlg.onpointermove=e=>{
  if(e.pointerId!==dragSheet?.pointer)return
  const d=dragSheet,dy=e.clientY-d.y
  if(d.base===null){
   if(Math.abs(dy)<4)return
   const visible=dev.getBoundingClientRect().bottom-dlg.getBoundingClientRect().top
   for(const a of dlg.getAnimations())a.cancel()
   d.base=dlg.offsetHeight-visible
   catchClip(d.base)
  }
  const dt=e.timeStamp-d.time
  if(dt>0)d.speed=(dy-d.dy)/dt
  d.dy=dy;d.time=e.timeStamp
  const offset=Math.max(0,d.base+dy)
  dlg.style.translate='0 '+offset+'px'
  followPanel(offset)
 }
 dlg.onpointerup=dlg.onpointercancel=e=>{
  if(e.pointerId!==dragSheet?.pointer)return
  const {dy,base,time,speed}=dragSheet;dragSheet=null
  if(base===null)return
  const offset=Math.max(0,base+dy)
  const flick=dy>28&&speed>.6&&e.timeStamp-time<90
  if(e.type==='pointerup'&&(flick||dy>Math.min(90,dlg.offsetHeight*.24))){
   dismissPanel()
   dlg.style.translate=''
   return
  }
  dlg.style.translate=''
  releaseClip('165ms cubic-bezier(.2,.75,.3,1)')
  if(!reduced.matches&&offset)dlg.animate([{translate:'0 '+offset+'px'},{translate:'0 0'}],{duration:165,easing:'cubic-bezier(.2,.75,.3,1)'})
 }
}
const concealed=new Set()
function copyMenuLink(id,button){
 const value=location.origin+location.pathname+'#'+(isClip(id)?'video:':'post:')+id
 if(!navigator.clipboard)return shareLink(value.split('#')[1],'more:'+id)
 navigator.clipboard.writeText(value).then(()=>{
  if(button.isConnected)button.innerHTML=icon('check')+'Ссылка скопирована'
 },()=>{if(button.isConnected&&dlg.open)shareLink(value.split('#')[1],'more:'+id)})
}
function hiddenNotice(id,reel=false){
 return '<div class="hiddenNotice">'+(reel?ico('back','back','Назад'):'')+'<b>'+(isClip(id)?'Ролик скрыт':'Публикация скрыта')+'</b>'+btn('undoHide:'+id,'Отменить','soft')+'</div>'
}
function writeComplaints(rows){
 try{vault.local.setItem(shoppingKey+'.reports2',JSON.stringify(rows));return true}catch{return false}
}
function complaintRows(){
 const rows=personalRead('reports2',[])
 return Array.isArray(rows)?rows.filter(r=>Number.isInteger(r?.id)&&posts[r.id]&&Number.isInteger(r.reason)&&reasons[r.reason]):[]
}
function fileComplaint(id,reason){
 if(!posts[id]||!reasons[reason])return
 const rows=complaintRows()
 if(!rows.some(r=>r.id===id)){
  rows.unshift({id,reason})
  if(!writeComplaints(rows))return panel('Не удалось сохранить','<p>Проверьте свободное место. Жалоба не создана.</p>'+btn('fileComplaint:'+id+':'+reason,'Повторить','cta'))
 }
 showComplaints(id)
}
function answerComplaint(id){
 const rows=complaintRows(),row=rows.find(r=>r.id===id)
 if(!row)return showComplaints()
 if(row.answered)return showComplaints(id)
 row.answered=true
 if(!writeComplaints(rows))return panel('Ответ не сохранён',btn('demoAnswer:'+id,'Повторить','cta'))
 signalEvent('case',id,'Жалобы','Статус жалобы обновлён')
 showComplaints(id)
}
function showComplaints(focus){
 const rows=complaintRows().sort((a,b)=>Number(b.id===focus)-Number(a.id===focus))
 panel('Мои жалобы','<section class="sheetText"><p>Без отправки модератору.</p>'+
 reportedComments()+(rows.map(({id,reason,answered})=>'<h3>'+authors[posts[id][0]]+' · №'+(id+1)+'</h3><p>'+reasons[reason]+'</p>'+
 (answered?'<p>Публикация остаётся в ленте. Вы можете скрыть её для себя.</p>':'<p>Ожидает проверки</p>'+btn('demoAnswer:'+id,'Показать статус','soft'))+
 (concealed.has(id)?'<p>Публикация скрыта</p>':btn('hidePost:'+id,'Скрыть публикацию','soft'))).join('')||(reportedComments()?'':'<p>Жалоб пока нет.</p>'))+'</section>'+btn('close','Готово','cta'))
}
const reasons=['Вводит в заблуждение','Спам','Неуместный контент','Другая причина']
function adMenu(id){
 const jump=(key,text)=>btn(key+':'+id,text+icon('forward'),key==='whyAd'?'sheetJump highlighted':'sheetJump')
 const line=(key,text,symbol,style='')=>btn(key+':'+id,icon(symbol)+text,'sheetLink '+style)
 const commerce=posts[id][3].length>0
 panel(commerce?'Реклама от блогера.<br>Рекомендация':isClip(id)?'О ролике':'О публикации','<div class="actionMenu">'+authorDesk.ownerActions(id)+authorDesk.inspiration.menu(id)+(commerce?jump('advertiser','Сведения о рекламодателе')+jump('whyAd','Почему здесь пометка «Реклама»?'):'')+
 btn('author:'+posts[id][0],icon('user')+authors[posts[id][0]],'sheetLink')+line('save',saved.has(id)?'Убрать из сохранённых':'Сохранить',saved.has(id)?'save-on':'save')+
 btn('listPickStart:post:'+id,icon('save')+'В подборку','sheetLink')+(commerce?line('allSku','Все товары из публикации','bag'):'')+
 (isClip(id)&&!authorDesk.local(id)?jump('videoQuality','Качество видео'):'')+
 (authorDesk.local(id)?'<small>Публикация видна только вам.</small>':line('share','Поделиться','share')+line('copyPost','Скопировать ссылку','share'))+line('hidePost','Не интересно','minus')+line('muteAuthor','Скрыть автора из ленты','user')+line('report','Пожаловаться','flag','warn')+btn('blockPrompt:'+posts[id][0],icon('user')+'Заблокировать автора','sheetLink warn')+'</div>')
}
function shareLink(key,parent='',ref=null){
 const [kind,num]=key.split(':'),i=+num
 const publication=kind==='post'||kind==='video'
 if(publication&&authorDesk.local(i))return panel('Закрытая публикация','<p>Материал доступен только в вашем профиле.</p>'+btn('close','Закрыть','cta'))
 const title=kind==='item'?goods[i][1]:kind==='author'?authors[i]:kind==='brand'?brands[i]:authors[posts[i][0]]+(kind==='video'?' · Ролик':' · Пост')
 const url=location.origin+location.pathname+'#'+key+(kind==='item'?creditPath.suffix(i,ref):'')
 return showProfileLink(title,url,'Ссылка открывает LORECO. Ваши изменения не передаются по ссылке.',parent)
}
function showProfileLink(title,url,hint,parent=''){
 const native=typeof navigator.share==='function'
 panel('Поделиться','<div class="copyBox"><b>'+esc(title)+'</b><small>'+esc(hint)+'</small><input readonly aria-label="Ссылка для отправки" value="'+esc(url)+'">'+(native?'<button class="cta sendLink" type="button">Поделиться…</button>':'')+btn('copy','Скопировать ссылку',native?'soft':'cta')+'<small role="status"></small></div>',parent)
 const send=dlg.querySelector('.sendLink')
 if(send)send.onclick=async()=>{
  const status=dlg.querySelector('.copyBox [role=status]')
  try{await navigator.share({title:'LORECO · '+title,url})}
  catch(e){if(e.name!=='AbortError')status.textContent='Не удалось открыть меню. Скопируйте ссылку ниже.'}
 }
}
async function copyValue(button){
 const box=button.closest('.copyBox'),field=box.querySelector('input'),status=box.querySelector('[role=status]')
 try{await navigator.clipboard.writeText(field.value);button.textContent='Скопировано';status.textContent='Готово'}
 catch{field.focus();field.select();status.textContent='Текст выделен. Скопируйте его вручную.'}
}
function sheetAction(action,b){
 const [key,num,j]=action.split(':'),id=+num,menu='more:'+id
 switch(key){
 case 'more':adMenu(id);break
 case 'videoQuality':{
  const rows=Object.entries(movies.options).map(([value,title])=>{
   const selected=movies.mode===value
   return btn('setVideoQuality:'+id+':'+value,title+(selected?icon('check'):''),'sheetJump'+(selected?' highlighted':'')).replace('<button','<button aria-pressed="'+selected+'"')
  })
  panel('Качество видео','<div class="actionMenu">'+rows.join('')+'<small>Для всех роликов на этом устройстве. В автоматическом режиме качество зависит от скорости соединения.</small></div>',menu)
  break}
 case 'setVideoQuality':movies.select(j);dismissPanel();break
 case 'advertiser':{
  const code='DEMO7x4K2nP'+(id?'-'+id:'')
  panel('Сведения о рекламодателе','<div class="copyBox"><small>Реклама от блогера</small><h3>Пример рекламодателя</h3><p>ИНН 0000000000</p><label>Идентификатор рекламы<input readonly value="'+code+'"></label>'+btn('copy','Скопировать erid','cta')+'<small role="status">Реквизиты и erid вымышлены</small></div>',menu)
  break}
 case 'whyAd':
  panel('О рекомендации','<section class="sheetText"><h3>Почему здесь пометка «Реклама»?</h3><p>Автор показывает товар в рамках рекламной рекомендации.</p><h3>Кто выбирает товар?</h3><p>Автор сам выбирает вещи и может отказаться от публикации.</p><h3>Что получает автор?</h3><p>При покупке по рекомендации автор может получить часть комиссии LORECO за подтверждённую покупку.</p>'+btn('offer:'+id,'Оферта для блогеров · проект'+icon('forward'),key==='whyAd'?'sheetJump highlighted':'sheetJump')+'</section>',menu);break
 case 'offer':
  panel('Оферта для блогеров','<section class="sheetText"><h3>Проект условий</h3><p>Условия ещё не вступили в силу.</p><h3>1. Выбор товара</h3><p>Автор решает, о каких товарах рассказать. Бренд и LORECO не могут требовать положительную оценку.</p><h3>2. Личное мнение</h3><p>Автор делится своим опытом и сообщает о подарках, оплате и других условиях сотрудничества.</p><h3>3. Вознаграждение</h3><p>Порядок расчёта, статус покупки и основания для отмены указываются в условиях договора с автором.</p></section>','whyAd:'+id);break
 case 'report':
  panel('Пожаловаться','<p>Что случилось?</p>'+reasons.map((r,n)=>btn('reason:'+id+':'+n,r,'soft')).join(''),menu);break
 case 'complaints':showComplaints();break
 case 'fileComplaint':fileComplaint(id,+j);break
 case 'demoAnswer':answerComplaint(id);break
 case 'reason':
  panel('Жалоба','<section class="sheetText"><h3>'+reasons[j]+'</h3><p>Жалоба сохранится в профиле без отправки модератору.</p>'+btn('fileComplaint:'+id+':'+j,'Сохранить жалобу','cta')+btn('report:'+id,'Изменить причину','soft')+'</section>','report:'+id);break
 case 'hidePost':case 'undoHide':{
  const hidden=key==='hidePost'
  if(!recommendations.hide(id,false,hidden))break
  recommendations.refresh()
  const entry=main.querySelector('[data-post="'+id+'"]')
  const offset=entry?entry.getBoundingClientRect().top-main.getBoundingClientRect().top:0
  go(route,true,main.scrollTop,0)
  if(!route.startsWith('video:')){
   const el=main.querySelector('[data-post="'+id+'"]')
   if(el)main.scrollTop+=el.getBoundingClientRect().top-main.getBoundingClientRect().top-Math.max(52,offset)
  }
  break}
 case 'copyPost':copyMenuLink(id,b);break
 case 'share':shopPath.share(id,dlg.querySelector('.actionMenu')&&dlg.open?menu:'');break
 case 'shareItem':shareLink('item:'+id,'',creditPath.current(id)?.ref);break
 case 'shareProfile':if(profileKey()==='author:0'&&workspace.allowed('author'))authorDesk.shareCard();else shareLink(profileKey());break
 case 'copy':copyValue(b);break
 default:return false
 }
 return true
}

;
// Данные демомагазина привязаны к текущему браузеру на локальном стенде.
let shoppingKey='loreco.demo.shopping.v1.guest'
let shoppingSnapshot=null,storageWarning=false
function warnStorage(){
 if(storageWarning)return
 storageWarning=true
 const msg=document.createElement('div')
 msg.className='storageWarning';msg.setAttribute('role','alert')
 msg.textContent='Не удалось сохранить покупки. Данные могут пропасть после закрытия вкладки.'
 msg.appendChild(Object.assign(document.createElement('button'),{textContent:'Понятно',onclick:()=>msg.remove()}))
 dev.append(msg)
}
// После нового запуска используем ссылку на конкретную публикацию без прежнего стека экранов.
function restoredSource(id){
 if(!Number.isInteger(id)||!posts[id])return null
 return {id,route:(isClip(id)?'video:':'post:')+id,y:0,stack:[['feed',0]]}
}
function readShopping(raw){
 const data=raw===null?{}:JSON.parse(raw)
 if(!data||typeof data!=='object')throw Error('Invalid demo state')
 const text=(value,length)=>typeof value==='string'?value.slice(0,length):''
 const orders=(Array.isArray(data.orders)?data.orders:[]).filter(Boolean).map(o=>({
  id:o.id,items:o.items,address:points.includes(o.address)?o.address:undefined,
  customer:text(o.customer,32),phone:text(o.phone,18)
 }))
 purchase.restore({orders,cart:data.cart})
 for(const o of purchase.orders){
  const savedOriginRef=data.orderRefs?.[o.id]
  o.source=savedOriginRef?creditPath.restore(savedOriginRef,o.items.find(l=>goods[l.id].uid===savedOriginRef.productId)?.id):restoredSource(data.origins?.[o.id])
  const saved=data.orders.find(row=>row?.id===o.id)
  if(saved.split===true)o.split=true
  if(Number.isSafeInteger(saved.created))o.created=saved.created
  if(Array.isArray(saved.activity))o.activity=saved.activity
  for(const l of o.items){
   const c=saved.items.find(row=>row.id===l.id&&row.size===l.size)?.credit
   if(validCredit(c,l))l.credit=c
  }
 }
 chosen.clear();lineSources.clear();origin=null
 for(const line of purchase.lines()){
  if(line.size)chosen.add(line.id)
  const ref=data.lineRefs?.[line.key]?creditPath.restore(data.lineRefs[line.key],line.id):restoredSource(data.sources?.[line.key])
  const prior=data.cart.find(r=>r?.id===line.id&&r.size===line.size)
  const q=prior?.quoted??prior?.unit
  line.quoted=Number.isSafeInteger(q)&&q>0?q:line.unit
  lineSources.set(line.key,ref)
  if(ref)origin=ref
 }
 if(Array.isArray(data.selected))for(const pair of data.selected){
  if(!Array.isArray(pair))continue
  const [id,size]=pair
  if(!Number.isInteger(id)||!goods[id]||!purchase.sizeOf(id)||!purchase.sizes.includes(size)||!stock(id,size))continue
  chosen.add(id);purchase.select(id,size)
 }
 point=Number.isInteger(data.point)&&points[data.point]?data.point:0
 candidate=point
 customer=text(data.customer,32);phone=text(data.phone,18)||'+7 ••• •••-00-00'
 shoppingSnapshot=raw
}
function shoppingData(){
 return JSON.stringify({
  cart:purchase.lines().map(l=>({...l,quoted:l.quoted??l.unit})),orders:purchase.orders.map(({id,items,address,customer,phone,created,split,activity})=>({id,items,address,customer,phone,created,split,activity})),
  selected:[...chosen].map(id=>[id,purchase.sizeOf(id)]),point,customer,phone,
  lineRefs:Object.fromEntries([...lineSources].map(([key,s])=>[key,s?.ref])),
  sources:Object.fromEntries([...lineSources].map(([key,s])=>[key,s?.id])),
  orderRefs:Object.fromEntries(purchase.orders.map(o=>[o.id,o.source?.ref])),
  origins:Object.fromEntries(purchase.orders.map(o=>[o.id,o.source?.id]))
 })
}
function writeShopping(){
 const snapshot=shoppingData()
 if(snapshot===shoppingSnapshot)return true
 try{vault.local.setItem(shoppingKey,snapshot);shoppingSnapshot=snapshot;return true}
 catch{warnStorage()}
}
function initShopping(){
 try{readShopping(vault.local.getItem(shoppingKey))}catch{warnStorage()}
 window.addEventListener('storage',e=>{
  if(e.key!==shoppingKey&&e.key!==null)return
  try{
   const raw=vault.local.getItem(shoppingKey)
   if(raw===shoppingSnapshot)return
   const oldOrder=route.startsWith('receipt:')?JSON.stringify(purchase.find(+route.split(':')[1])?.activity):null
   const before=[customer,phone,point].join();const cartBefore=JSON.stringify(purchase.lines())
   const sizesInTab=[...chosen].map(id=>[id,purchase.sizeOf(id)])
   readShopping(raw)
   if(raw)for(const [id,size] of sizesInTab){purchase.select(id,size);chosen.add(id)}
   if(!icons)return
   const [k,n]=route.split(':')
   if(notices.visible()){notices.refresh();return}
   if(k==='cart'&&cartBefore!==JSON.stringify(purchase.lines())){
    removedLine=null
    const interrupted=dlg.open
    go('cart',true,main.scrollTop,0)
    if(interrupted)panel('Корзина изменилась','<p>В другой вкладке изменили товары или количество. Проверьте корзину перед продолжением.</p>'+btn('close','К корзине','cta'))
    return
   }
   if(k==='receipt'&&dlg.open&&purchase.find(+n)){
    if(oldOrder===JSON.stringify(purchase.find(+n)?.activity))return
    go(route,true,main.scrollTop,0)
    panel('Данные обновились','<p>Проверьте статус заказа перед продолжением.</p>'+btn('close','К заказу','cta'))
    return
   }
   if((k==='success'||k==='receipt')&&!purchase.find(+n))return go('orders',true)
   if((k==='checkout'||k==='pickup')&&cartBefore!==JSON.stringify(purchase.lines())){
    returnToReview('cart')
    panel('Корзина изменилась','<p>В другой вкладке изменили состав корзины. Проверьте товары и сумму перед оформлением.</p>'+btn('close','К корзине','cta'))
    return
   }
   if((k==='checkout'||k==='pickup')&&before!==[customer,phone,point].join()){
    returnToReview('checkout')
    panel('Доставка изменилась','<p>В другой вкладке изменили данные доставки. Проверьте адрес и получателя.</p>'+btn('close','Понятно','cta'))
    return
   }
   if((k==='checkout'||k==='pickup')&&!dlg.open)return go(route,true,main.scrollTop,0)
   if(['cart','account','orders','receipt','item','desk'].includes(k)&&!dlg.open)go(route,true,main.scrollTop,0)
   else syncCartBadge()
  }catch{warnStorage()}
 })
}
// Исключаем повторное открытие устаревшего оформления по кнопке «Назад».
function returnToReview(target){
 const previous=stack.map(entry=>entry[0]).lastIndexOf(target)
 if(previous>=0)stack.length=previous
 go(target,true)
}

;
// Состав разделов задаёт общий справочник categories из опроса.
const categoryAliases={
 clothes:['одежда','одежды','одежду','гардероб','вещи','вещь'],
 home:['дом','дома','для дома','товары для дома','интерьер','кухня','для кухни','посуда','посуды'],
 beauty:['косметика','косметики','косметику','косметика и уход','уход','уходовая косметика','уход за руками','для рук','красота','гигиена','для ванной'],
 bags:['сумки','сумка','сумку','сумок'],
 jewelry:['украшения','украшение','украшений','бижутерия','браслеты','браслет']
}
const wordVariants={
 рубашки:'рубашка',рубашку:'рубашка',рубашек:'рубашка',футболки:'футболка',куртки:'куртка',
 юбки:'юбка',юбку:'юбка',джинсов:'джинсы',чашки:'чашка',кружки:'кружка',мыла:'мыло',
 футболку:'футболка',футболок:'футболка',куртку:'куртка',курток:'куртка',сумки:'сумка',сумку:'сумка',сумок:'сумка',
 юбок:'юбка',браслеты:'браслет',браслетов:'браслет',чашку:'чашка',кружку:'кружка',кофейники:'кофейник',
 хлопка:'хлопок',хлопковая:'хлопок',хлопковую:'хлопок',хлопковые:'хлопок',льна:'лен',льняная:'лен',льняные:'лен',льняную:'лен',
 кожаная:'кожа',кожаную:'кожа',кожаные:'кожа',кожи:'кожа',замши:'замша',вискозы:'вискоза',керамики:'керамика',
 кофеварка:'кофейник',черная:'черн',черный:'черн',голубая:'голуб',голубой:'голуб'
}
function searchText(value){
 return value.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9]+/g,' ').trim()
}
function sectionMatch(q){
 if(!q)return []
 if(q==='кофейная посуда')return ['home']
 if(q==='аксессуары'||q==='аксессуар')return ['bags','jewelry']
 return categories.filter(([key,name])=>[name.toLowerCase(),...categoryAliases[key]].some(t=>t===q||q.length>=3&&t.startsWith(q))).map(c=>c[0])
}
function sizeToken(t){
 return ({'м':'M','хс':'XS','хs':'XS','xс':'XS','хl':'XL','хл':'XL','л':'L'})[t]||t.toUpperCase()
}
function querySizes(q){
 const words=q.split(' ').map(sizeToken)
 return purchase.sizes.filter(size=>words.includes(size))
}
function searchMatches(i,q,keys){
 if(!q&&filter.trim())return false
 const sizes=querySizes(q)
 if(sizes.length&&(!purchase.sizeOf(i)||!sizes.some(s=>stock(i,s))))return false
 const [b,name]=goods[i]
 const group=categories.find(c=>c[3].includes(i))
 if(keys.length)return keys.includes(group?.[0])
 const attributes=searchText([name,brands[b],brandInfo[b][0],color(i),spec[i][1],shortNames[i],group?.[1],...(categoryAliases[group?.[0]]||[])].join(' '))
 const words=q.split(' ').filter(t=>!(q.includes(' ')&&t==='из')&&!sizes.includes(sizeToken(t))&&!(sizes.length&&t==='размер'))
 return words.every(t=>{
  if(Object.hasOwn(wordVariants,t))return attributes.includes(wordVariants[t])
  const stem=t.replace(/^(бел|черн|голуб|молочн|син|сер|бежев|коричнев|оливков|лимонн|лавандов|розов|золотист|серебрист|сиренев|янтарн|прозрачн|натуральн|графитов)(ая|яя|ую|юю|ые|ие|ое|ее|ый|ий|ой)$/, '$1')
  if(stem!==t)return searchText(color(i)).replace(/(ый|ий|ой)$/,'')===stem||(stem==='графитов'&&color(i)==='Графит')||searchText(name).split(' ').includes(t)
  return attributes.includes(stem)
 })
}
// Resolve complete names or handles first. Never join attributes across products.
function nameForms(t){
 const endings=t.endsWith('ия')?['ии','ию','ией']:
  t.endsWith('а')?[/[гкхжчшщ]а$/.test(t)?'и':'ы','е','у','ой','ою']:
  t.endsWith('я')?['и','е','ю','ей']:[]
 return [t,...endings.map(e=>t.slice(0,-1)+e)]
}
function relation(raw){
 const tokens=raw.toLowerCase().replaceAll('ё','е').match(/@?[а-яa-z0-9]+(?:[._][а-яa-z0-9]+)*/g)||[]
 const candidates=[]
 authors.forEach((name,u)=>{
  if(isBlocked(u))return
  const forms=searchText(name).split(' ').flatMap(nameForms)
  const nick=peopleInfo[u][0].toLowerCase()
  let score=0
  const rest=tokens.filter(t=>{
   if(t===nick||t==='@'+nick){score+=100;return false}
   if(forms.includes(t)){score++;return false}
   return !['у','от','из','для','в','с','на','по','к','и'].includes(t)
  })
  if(score)candidates.push({u,score,rest})
 })
 if(!candidates.length)return null
 const best=Math.max(...candidates.map(c=>c.score))
 const options=candidates.filter(c=>c.score===best)
 const {u,rest}=options[0], q=searchText(rest.join(' '))
 const profile=profileData('author:'+u)
 const links=new Map()
 for(const j of profile.publications){
  if(isBlocked(posts[j][0])||concealed.has(j)||!authorDesk.visible(j))continue
  for(const i of posts[j][3]){
   if(!links.has(i))links.set(i,[])
   links.get(i).push(j)
  }
 }
 // Respect independently curated shelves when present.
 for(const i of profile.items)if(!links.has(i)&&!profile.publications.some(j=>posts[j][3].includes(i)))links.set(i,[])
 const keys=sectionMatch(q)
 const accepts=i=>options.length===1&&links.has(i)&&!rest.some(t=>t.startsWith('@'))&&
  (!q||q.split(' ').every(t=>t.length>1||querySizes(t).length)&&searchMatches(i,q,keys))
 return {u,options,links,q,accepts}
}
function relationGrid(list,r){
 return grid(list,true,(i,card)=>{
  const j=r.links.get(i)[0]
  const [action,label]=j==null?['author:'+r.u+':shop','Витрина']:isClip(j)?['video:'+j,'Ролик']:['post:'+j,'Пост']
  return '<div style="min-width:0">'+card+btn(action,esc(label+' · @'+peopleInfo[r.u][0]),'originLink',esc(label+' · '+authors[r.u]+' · '+goods[i][1]))+'</div>'
 })
}

let searchScope='auto'
const searchKinds={all:'Все',clips:'Ролики',authors:'Блогеры',products:'Товары',brands:'Бренды'}
function activeKind(){
 if(searchScope==='category')return 'products'
 return searchScope==='auto'?(filter.trim()?'all':'products'):searchScope
}
// Only offer product types present in the same catalogue as the search results.
const directoryTitles={'Рубашка':'Рубашки','Футболка':'Футболки','Юбка':'Юбки','Куртка':'Куртки','Джинсы':'Джинсы','Чашка':'Чашки','Кружка':'Кружки','Кофейник':'Кофейники','Мыло':'Мыло','Сумка':'Сумки','Браслет':'Браслеты'}
function openDirectory(){
 const current=searchText(filter)
 const option=(id,label)=>btn('directoryPick:'+id,esc(label)+(searchText(label)===current?icon('check'):''),'dirChoice')
 const groups=categories.map(([key,name,,list])=>{
  const example=new Map()
  for(const i of list)if(goods[i]&&!skus[i]?.removed&&!example.has(shortNames[i]))example.set(shortNames[i],i)
  const types=Array.from(example,([t,i])=>[i,directoryTitles[t]||t]).sort((a,b)=>a[1].localeCompare(b[1],'ru'))
  if(!types.length)return ''
  return '<section class="dirGroup"><h3>'+esc(name)+'</h3><div>'+types.map(([i,t])=>option(i,t)).join('')+'</div></section>'
 }).join('')
 panel('Все категории','<div class="dirList">'+option('all','Все товары')+groups+'</div>')
}
function chooseType(id){
 if(id!=='all'&&!goods[id])return
 const type=shortNames[id]
 searchScope=id==='all'?'auto':'category'
 filter=id==='all'?'':directoryTitles[type]||type
 $('#q').value=filter
 updateSearch()
 main.scrollTop=0
 dismissPanel()
}
function searchPage(){
 const tabs=Object.entries(searchKinds).map(([key,label])=>btn('scope:'+key,label)).join('')
 return '<header>'+ico('back','back','Назад')+'<b class="searchTitle">Поиск</b>'+ico('refine','filter','Фильтры товаров')+ico('directory','more','Все категории')+'</header><div class="pad catalogSearch"><input id="q" type="search" maxlength="100" enterkeyhint="search" autocomplete="off" aria-label="Поиск" value="'+esc(filter)+'"><div class="searchKinds" role="group" aria-label="Искать среди">'+tabs+'</div>'+categoryStrip()+'</div><div id="results" aria-live="polite">'+results()+'</div>'
}
function results(){
 const kind=activeKind(),all=kind==='all',q=searchText(filter)
 const words=s=>searchText(s).split(' ').map(t=>wordVariants[t]||t)
 const terms=words(q),rel=relation(filter)
 if(rel?.options.length>1){
  return '<section class="foundGroup"><div class="foundHead"><h2>Кого вы ищете?</h2></div>'+rel.options.map(({u})=>btn('chooseAuthor:'+u,img(faces[u],'ava')+'<span><b>'+esc(authors[u])+'</b><small>@'+esc(peopleInfo[u][0])+'</small></span>'+icon('forward'),'foundRow')).join('')+'</section>'
 }
 function matches(text){
  if(!q)return !filter.trim()
  const tokens=words(text)
  return terms.every(t=>tokens.some(w=>w.startsWith(t)))
 }
 const identity=i=>authors[i]+' '+peopleInfo[i][0]
 const bloggers=(all||kind==='authors')?authors.flatMap((name,i)=>isBlocked(i)?[]:(rel?i===rel.u&&(!rel.q||!all):matches(identity(i)+' '+peopleInfo[i][2]))?[i]:[]):[]
 const videos=(all||kind==='clips')?clips.filter(j=>{
  if(isBlocked(posts[j][0])||!authorDesk.visible(j)||concealed.has(j))return false
  const [u,,caption,items]=posts[j]
  if(rel)return u===rel.u&&(!rel.q||items.some(rel.accepts))
  return matches([identity(u),caption,...items.map(i=>goods[i][1]+' '+brands[goods[i][0]])].join(' '))
 }):[]
 const labels=(!rel&&(all||kind==='brands'))?brands.flatMap((name,i)=>matches(name+' '+brandInfo[i][0])?[i]:[]):[]
 const arr=(all||kind==='products')?matching(refinement):[]
 function group(key,list,row){
  if(!list.length)return ''
  const more=all&&list.length>3
  const heading=all?'<div class="foundHead"><h2>'+searchKinds[key]+'</h2>'+(more?btn('scope:'+key,'Все '+list.length+icon('forward')):'')+'</div>':''
  return '<section class="foundGroup">'+heading+(more?list.slice(0,3):list).map(row).join('')+'</section>'
 }
 const people=group('authors',bloggers,i=>btn('author:'+i,img(faces[i],'ava')+'<span><b>'+esc(authors[i])+'</b><small>@'+esc(peopleInfo[i][0])+'</small></span>'+icon('forward'),'foundRow'))
 const films=group('clips',videos,j=>btn('video:'+j,'<span class="foundCover">'+scene(j)+icon('play')+'</span><span><b>'+esc(posts[j][2])+'</b><small>'+esc(authors[posts[j][0]])+'</small></span>'+icon('forward'),'foundRow'))
 const shops=group('brands',labels,i=>btn('brand:'+i,'<b>'+esc(brands[i])+'</b>'+icon('forward'),'foundRow brandHit'))
 const first=all&&q&&bloggers.some(i=>matches(identity(i)))?people+films:films+people
 let content=rel&&rel.q?'':first+shops,filteredOut=false
 if(all||kind==='products'){
  const filters=refineBar()
  const title=all&&(arr.length||filters)?'<div class="foundHead"><h2>Товары</h2></div>':''
  const count=arr.length&&(q||filters)?'<small class="matchCount">'+quantity(arr.length)+'</small>':''
  const heading=title&&count?'<div class="productHeading">'+title+count+'</div>':title+count
  if(arr.length)content+=heading+filters+(rel?relationGrid(arr,rel):grid(arr,true))
  else if(filters&&matching({}).length){filteredOut=true;content+=title+filters+noFilterMatches()}
  else if(filters)content+=title+filters
 }
 if(rel&&rel.q){
  content+=first+shops
  if(!arr.length&&!filteredOut&&!videos.length&&!bloggers.length){
   return content+'<div class="emptyCatalog"><h2>'+(all||kind==='products'?'Такой вещи у автора не нашли':'В этом разделе ничего нет')+'</h2>'+btn('author:'+rel.u+':shop','Витрина @'+esc(peopleInfo[rel.u][0]),'soft')+(all?'':btn('scope:all','Искать везде','soft'))+btn('clearSearch','Очистить поиск','soft')+'</div>'
  }
 }
 if(videos.length||bloggers.length||labels.length||arr.length||filteredOut)return content
 const choices=kind==='products'?'':'<div class="emptyChoices" role="group" aria-label="Категории">'+categories.map(([key,label])=>btn('category:'+key,esc(label))).join('')+'</div>'
 return content+'<div class="emptyCatalog"><h2>Ничего не найдено</h2><p>Измените запрос или выберите категорию.</p>'+choices+(all?'':btn('scope:all','Искать везде','soft'))+btn('clearSearch','Очистить поиск','soft')+'</div>'
}
function syncSearch(){
 const kind=activeKind()
 const catalog=kind==='products'&&(searchScope==='auto'||searchScope==='category')
 const title=$('.searchTitle')
 title.textContent=catalog?'Каталог LORECO':'Поиск'
 title.parentElement.classList.toggle('catalogHeader',catalog)
 title.parentElement.querySelector('[data-a="directory"]').hidden=!catalog
 $('#q').placeholder=({all:'Ролики, блогеры, товары и бренды',clips:'Тема ролика или автор',authors:'Имя или @ник',brands:'Название бренда',products:searchScope==='auto'?'Товары, ролики и блогеры':'Название, бренд или размер'})[kind]
 const tools=kind==='all'||kind==='products'
 main.querySelector('[data-a="refine"]').hidden=!tools
 $('.categories').hidden=kind!=='products'
 const bar=$('.searchKinds')
 bar.hidden=catalog
 for(const b of bar.children){
  const on=b.dataset.a==='scope:'+kind
  b.setAttribute('aria-pressed',String(on))
  if(on){
   const x=b.offsetLeft
   if(x<bar.scrollLeft||x+b.offsetWidth>bar.scrollLeft+bar.clientWidth)bar.scrollLeft=x-(bar.clientWidth-b.offsetWidth)/2
  }
 }
}
function categoryStrip(){
 return '<div class="strip categories" aria-label="Категории">'+categories.map(([key,name])=>btn('category:'+key,name)).join('')+'</div>'
}
function updateSearch(render=true){
 syncSearch()
 const keys=sectionMatch(searchText(filter))
 for(const button of main.querySelectorAll('.categories button')){
  const on=keys.includes(button.dataset.a.split(':')[1])
  button.setAttribute('aria-pressed',on);button.classList.toggle('sel',on)
 }
 if(render){
  $('#results').innerHTML=results()
  main.scrollTop=0
 }
 rememberShoppingPage()
}
function catalogAction(k,key,b){
 if(route==='catalog'&&k==='directory'){openDirectory();return true}
 if(route==='catalog'&&k==='directoryPick'){chooseType(key);return true}
 if(k==='chooseAuthor'){
  filter=[relation(filter).q,'@'+peopleInfo[+key][0]].filter(Boolean).join(' ')
  $('#q').value=filter
  updateSearch()
  $('#q').focus()
  return true
 }
 if(k==='scope'&&Object.hasOwn(searchKinds,key)){
  searchScope=key
  updateSearch()
  main.querySelector('.searchKinds [aria-pressed=true]').focus({preventScroll:true})
  return true
 }
 if(k==='category'&&b?.closest('.emptyChoices'))searchScope='products'
 if(k==='category'&&searchScope!=='products')searchScope=b.getAttribute('aria-pressed')==='true'?'auto':'category'
 if(k!=='category'&&k!=='clearSearch')return false
 if(k==='clearSearch'&&activeKind()==='products')refinement={}
 filter=k==='category'&&b.getAttribute('aria-pressed')!=='true'?categories.find(c=>c[0]===key)[1]:''
 $('#q').value=filter
 updateSearch()
 if(k==='clearSearch')$('#q').focus()
 return true
}

function selectCatalogSize(i){
 if(!purchase.sizeOf(i))return
 const sizes=querySizes(searchText(filter))
 const size=refinement.size||(sizes.length===1?sizes[0]:'')
 if(!size||!stock(i,size))return
 purchase.select(i,size)
 chosen.add(i)
 writeShopping()
}

;
// Локальная модель одной вкладки. Храним только краткую сводку по публикации.
const recommendations=(()=>{
 const muted=new Set()
 const seen=new Map()
 const traits=posts.map(([author,,,products],id)=>({
  author,products,brands:[...new Set(products.map(i=>goods[i][0]))],
  topics:categories.filter(c=>(storyTopics[id]||products).some(n=>c[3].includes(n))).map(c=>c[0]),
  styles:Object.keys(looks).filter(k=>looks[k].includes(id)),video:isClip(id)
 }))
 // One compact record per post, scoped to the active demo profile.
 const key=()=>shoppingKey+'.taste2'
 const allowed=id=>!!posts[id]&&!isBlocked(posts[id][0])&&!concealed.has(id)&&!muted.has(posts[id][0])
 function persist(){
  return personalWrite('taste2',{views:[...seen].slice(-180),hidden:[...concealed],muted:[...muted]})
 }
 function restore(){
  const d=personalRead('taste2',{})||{}
  seen.clear();muted.clear();concealed.clear();active=null;snapshot=null
  if(Array.isArray(d.hidden))for(const i of d.hidden)if(Number.isInteger(i)&&posts[i])concealed.add(i)
  if(Array.isArray(d.muted))for(const i of d.muted)if(Number.isInteger(i)&&authors[i])muted.add(i)
  if(Array.isArray(d.views))for(const row of d.views.slice(-180)){
   if(!Array.isArray(row))continue
   const [i,v]=row
   if(Number.isInteger(i)&&posts[i]&&[-1,1,2,3].includes(v?.level)&&Number.isFinite(v.time)&&Date.now()-v.time<90*86400000)seen.set(i,v)
  }
 }
 function mergeGuest(save,guest){
  const before=JSON.parse(vault.local.getItem(guest+'.taste2')||'{}')||{}
  if(!before.views&&!before.hidden&&!before.muted)return
  const next=personalRead('taste2',{})||{}
  const views=new Map(next.views||[])
  for(const [i,v] of before.views||[])if(!views.has(i)||views.get(i).time<v.time)views.set(i,v)
  const union=k=>[...new Set([...(next[k]||[]),...(before[k]||[])])]
  save(key(),JSON.stringify({views:[...views].slice(-180),hidden:union('hidden'),muted:union('muted')}))
  save(guest+'.taste2',null)
 }
 function hide(id,author,on){
  const set=author?muted:concealed
  if(on)set.add(id);else set.delete(id)
  if(!persist()){restore();return false}
  return true
 }
 function hiddenList(){
  const one=(j,a)=>btn((a?'unmute:':'unhide:')+j,'<span>'+esc(a?authors[j]:posts[j][2])+'</span><b>Вернуть</b>','tasteUndo')
  const rows=[...muted].map(j=>one(j,true)).join('')+[...concealed].filter(j=>posts[j]).map(j=>one(j,false)).join('')
  panel('Скрыто из ленты',rows||'<p>Нет скрытых авторов и публикаций.</p>','insights')
 }
 function control(k,id){
  if(k==='hiddenList'){hiddenList();return true}
  if(k==='unmute'||k==='unhide'){
   hide(id,k==='unmute',false);snapshot=null;if(['feed','subs'].includes(route))go(route,true,main.scrollTop,0);hiddenList();return true
  }
  if(k!=='muteAuthor'||!posts[id])return false
  const a=posts[id][0]
  if(hide(a,true,true)){
   snapshot=null
   go(route==='subs'?'subs':'feed',true,Math.max(0,main.scrollTop-60))
   panel('Автор скрыт','<p>'+esc(authors[a])+' больше не появится в ленте и роликах. Вернуть автора можно в «Как меняется лента».</p>'+btn('undoMute:'+a,'Отменить','soft')+btn('close','Готово','cta'))
  }
  return true
 }
 addEventListener('storage',e=>{if(e.key===key())restore()})
 function skip(){
  if(!active||active.level||active.seconds<.18||active.seconds>1.4)return
  const id=active.id
  if(seen.has(id))return
  seen.set(id,{time:Date.now(),level:-1});persist()
 }
 let snapshot=null,active=null
 function observe(){
  if(route==='feed'||document.hidden||main.hidden||main.inert||dlg.open||mode!=='app'||!dev.classList.contains('mediaPage')){
   active=null;return
  }
  const bounds=main.getBoundingClientRect(),reel=route.startsWith('video:')
  let focus=null,fraction=.59
  for(const el of main.querySelectorAll(reel?'.slide[aria-hidden="false"] video':'.entry .mediaBox')){
   const rect=el.getBoundingClientRect()
   const height=Math.min(rect.bottom,bounds.bottom-(reel?0:60))-Math.max(rect.top,bounds.top+(reel?0:48))
   const part=height/Math.max(1,Math.min(rect.height,bounds.height-(reel?0:108)))
   if(part>fraction){fraction=part;focus=el}
  }
  if(!focus){skip();active=null;return}
  const id=+focus.closest('[data-post]').dataset.post
  if(active&&active.el!==focus){skip();active=null}
  const video=reel?focus:focus.querySelector('video'),photo=focus.querySelector('img.photo')
  if(video?(video.paused||video.seeking||video.readyState<2):!photo?.naturalWidth){active=null;return}
  const now=performance.now()
  if(active?.el!==focus||now-active.at>750){
   active={id,el:focus,at:now,position:video?.currentTime,seconds:0,level:0};return
  }
  const dt=(now-active.at)/1000
  active.at=now
  if(video){
   let diff=video.currentTime-active.position
   if(diff<0&&video.loop)diff+=video.duration
   active.position=video.currentTime
   if(!(diff>0&&diff<dt*1.8+.15))return
   active.seconds+=Math.min(dt,diff)
  }else active.seconds+=dt
  const long=video?Math.max(3,Math.min(12,video.duration*.7)):8
  const level=video&&active.seconds>=video.duration*.9?3:active.seconds>=long?2:active.seconds>=(video?2:3)?1:0
  if(level<=active.level)return
  if(!active.level)betaPath.event('media',id)
  active.level=level
  
  const prior=seen.get(id)
  seen.delete(id);seen.set(id,{level:Math.max(level,prior?.level||0),time:Date.now()})
  persist()
 }
 document.addEventListener('visibilitychange',()=>{active=null})
 window.addEventListener('pagehide',()=>{active=null})

 const overlap=(a,b)=>a.some(x=>b.includes(x))
 function affinity(a,b){
  return (a.author===b.author?1.5:0)+(overlap(a.products,b.products)?1.6:0)+
   (overlap(a.brands,b.brands)?1:0)+(overlap(a.topics,b.topics)?1.4:0)+
   (overlap(a.styles,b.styles)?.65:0)+(a.video===b.video?.35:0)
 }
 function rank(answers=preferences){
  const base=prioritize(feedOrder,j=>storyTopics[j],answers).filter(allowed)
  if(!(seen.size||likes.size||saved.size||bookmarks.size||following.size||concealed.size))return base
  const now=Date.now()
  const signals=traits.map((_,i)=>{
   if(concealed.has(i))return -1
   const view=seen.get(i)
   const weight=view?view.level*.48*Math.pow(.5,Math.max(0,now-view.time)/604800000):0
   return weight+Number(traits[i].products.some(n=>bookmarks.has(n)))*1.35+Number(likes.has(i))*1.4+Number(saved.has(i))*2.1
  })
  const scores=traits.map((t,id)=>{
   if(concealed.has(id))return -100
   const pos=base.indexOf(id)
   const prior=4/(1+pos/6)+(answers?.[0].some(k=>t.topics.includes(k))?1.6:0)
   const author=following.has('author:'+t.author),brand=t.brands.some(b=>following.has('brand:'+b))
   let related=0
   signals.forEach((weight,j)=>{if(j!==id&&weight)related+=weight*affinity(t,traits[j])})
   const recent=seen.get(id)
   const repeat=recent?(now-recent.time<1800000?7:now-recent.time<86400000?3:0):0
   return prior+Number(author)*6+Number(brand)*5+8*Math.tanh(related/9)-repeat-(likes.has(id)||saved.has(id)?2:0)
  })
  const order=[],pool=new Set(base)
  while(pool.size){
   let pick,best=-Infinity
   for(const id of pool){
    const last=traits[order.at(-1)],t=traits[id]
    let score=scores[id]
    if(last){
     if(t.author===last.author)score-=3
     if(t.products.length&&last.products.length)score-=2.5
     if(overlap(t.products,last.products))score-=3
     if(overlap(t.brands,last.brands))score-=1
    }
    if(score>best){best=score;pick=id}
   }
   order.push(pick);pool.delete(pick)
  }
  return order
 }
 function explain(){
  const viewed=[...seen.keys()].filter(k=>seen.get(k).level>0),movies=viewed.filter(isClip).length
  const next=rank().find(id=>!concealed.has(id))
  const names=[...following].map(code=>profileData(code).name).map(esc)
  panel('Как меняется лента','<section class="sheetText"><h3>На этом устройстве</h3><p>Просмотрено постов — '+(viewed.length-movies)+' · Роликов — '+movies+'<br>Лайков — '+likes.size+' · Сохранений — '+saved.size+'</p>'+
   (names.length?'<p>Подписки · '+names.join(', ')+'</p>':'')+
   '<p>Учитываем досмотры, быстрые пролистывания, лайки, сохранённые вещи и подписки. Просмотры влияют на ленту до 90 дней.</p>'+
   (next===undefined?'':'<h3>После обновления первой будет публикация</h3><p>'+esc(authors[posts[next][0]])+' · '+esc(posts[next][2])+'</p>')+
   '</section>'+btn('feed','Обновить ленту','cta')+btn('hiddenList','Скрыто из ленты · '+(muted.size+concealed.size),'soft')+btn('complaints','Мои жалобы','soft')+btn('blocked','Заблокированные','soft')+(seen.size?btn('forgetViews','Очистить историю просмотров','soft'):''))
 }
 return {
  rank,explain,allowed,restore,control,hide,mergeGuest,skip,start:()=>setInterval(observe,200),
  list:()=>snapshot??(snapshot=rank()),
  refresh:(order=null)=>{snapshot=order;active=null},
  forget:(silent=false)=>{personalWrite('recent',[]);seen.clear();persist();active=null;snapshot=null;if(!silent)explain()}
 }
})()

;
function arrival(time,index=0){
 const date=new Date(time||Date.now())
 date.setDate(date.getDate()+2+index)
 return date.toLocaleDateString('ru-RU',{day:'numeric',month:'long'})
}
function deliveryDates(items,time,split=true){
 const count=split?new Set(items.map(l=>goods[l.id][0])).size:1
 return count<=1?arrival(time):arrival(time)+' — '+arrival(time,count-1)
}
// Одна строка принадлежит одной посылке. Полученные и отменённые единицы не пересекаются.
function deliveryBook(o){
 const packs=[],lines=o.items.map((l,i)=>{
  const brand=o.split?goods[l.id][0]:-1
  let p=packs.find(x=>x.brand===brand)
  if(!p){p={brand,index:packs.length,rows:[],ready:false};packs.push(p)}
  const r={i,l,p,taken:l.status==='transit'?0:l.quantity,voided:0,paid:0,
   get left(){return l.quantity-this.taken-this.voided}}
  p.rows.push(r);return r
 })
 const due=()=>lines.reduce((n,r)=>n+(r.voided-r.paid)*r.l.unit,0)
 const paid=()=>lines.reduce((n,r)=>n+r.paid*r.l.unit,0)
 const title=p=>packs.length>1?'Посылка '+(p.index+1)+' · '+brands[p.brand]:'Заказ'
 const status=rows=>{
  if(rows.some(r=>r.left))return rows.some(r=>r.left&&r.p.ready)?'ready':'transit'
  if(rows.some(r=>r.taken))return 'received'
  return rows.some(r=>r.voided>r.paid)?'cancel':'paid'
 }
 function apply({type,index:i,qty}){
  const p=packs[i],r=lines[i]
  switch(type){
   case 'delay':
    if(!p||p.ready||p.delayed||!p.rows.some(r=>r.left))return
    p.delayed=true;return title(p)+' · Новый срок '+arrival(o.created,i+1)
   case 'ready':
    if(!p||p.ready||!p.rows.some(r=>r.left))return
    p.ready=true;return title(p)+' · Можно забирать'
   case 'received':
    if(!p?.ready||!p.rows.some(r=>r.left))return
    for(const row of p.rows)row.taken+=row.left
    return title(p)+' · Получено'
   case 'take':case 'void':
    if(!r||!Number.isInteger(qty)||qty<1||qty>r.left||type==='take'&&!r.p.ready)return
    if(type==='take')r.taken+=qty
    else r.voided+=qty
    return (type==='take'?'Получено':'Отменено')+' · '+goods[r.l.id][1]+' · '+variant({...r.l,quantity:qty})+' · '+price(qty*r.l.unit)
   case 'voidPack':{
    if(!p||!p.rows.some(r=>r.left))return
    const amount=p.rows.reduce((sum,r)=>sum+r.left*r.l.unit,0)
    for(const row of p.rows)row.voided+=row.left
    return title(p)+' · Отменён остаток · '+price(amount)}
   case 'cancel':
    if(lines.some(r=>r.taken)||!lines.some(r=>r.left))return
    for(const row of lines)row.voided+=row.left
    return 'Заказ отменён'
   case 'paid':{
    const sum=due()
    if(!sum)return
    for(const row of lines)row.paid=row.voided
    return 'Возврат за отмену · '+price(sum)}
  }
 }
 return {packs,lines,due,paid,status,title,apply}
}

;
const deskMode=false
const notices=(()=>{
 const key=()=>shoppingKey===baseKey?'loreco.demo.read.v1':shoppingKey+'.read'
 function read(){
  try{const rows=JSON.parse(vault.local.getItem(key()));return Array.isArray(rows)?new Set(rows):new Set()}catch{return new Set()}
 }
 function rows(){
  const seen=read()
  return purchase.orders.flatMap(o=>afterSales.journal(o).events.map((e,n)=>{
   const token=[o.id,o.created||0,n,e.time||0].join('-')
   return {...e,token,id:o.id,unread:!e.outgoing&&!seen.has(token)}
  }).reverse()).concat([...watchData.events,...socialEvents()].map(e=>({...e,unread:!seen.has(e.token)}))).sort((a,b)=>(b.time||0)-(a.time||0))
 }
 function button(){
  const n=rows().filter(e=>e.unread).length
  return btn('notices','<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7ZM10 20q2 2 4 0"/></svg><span>Уведомления</span>'+(n?'<b>'+n+'</b>':icon('forward')),'notify','Уведомления'+(n?', непрочитанных — '+n:''))
 }
 function visible(){return dlg.open&&!!dlg.querySelector('.notificationList')}
 function refresh(){
  const button=main.querySelector('.notify')
  if(button)button.outerHTML=notices.button()
  if(visible())show()
 }
 function show(){
  const list=rows()
  panel('Уведомления','<div class="notificationList">'+(list.some(e=>e.unread)?btn('notices:all','Прочитать все','soft'):'')+
   (list.map(e=>btn('notices:'+e.id+':'+e.token,'<small>'+(e.label?esc(e.label):typeof e.id==='string'?'Товар':'Заказ № '+e.id)+(e.time?' · '+new Date(e.time).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'')+'</small>'+esc(e.text),'notice'+(e.unread?' fresh':''))).join('')||'<p>Здесь появятся ответы, новости подписок, изменения цен, размеров и статуса доставки.</p>')+'</div>')
 }
 function handle(a){
  const [,id,token]=a.split(':')
  if(!id)return show()
  const list=rows()
  if(token&&!list.some(e=>e.token===token&&String(e.id)===id))return show()
  try{vault.local.setItem(key(),JSON.stringify(list.filter(e=>!e.unread||id==='all'||e.token===token).map(e=>e.token)))}catch{warnStorage()}
  if(id==='all'){go(route,true,main.scrollTop,0);show()}
  else if(id==='social')openEvent(list.find(e=>e.token===token))
  else if(id.startsWith('item')){
   const row=list.find(e=>e.token===token),i=Number(id.slice(4))
   if(row?.size&&stock(i,row.size)){purchase.select(i,row.size);chosen.add(i);writeShopping()}
   source=null;go('item:'+i)
  }
  else if(purchase.find(+id)){
   const target=list.find(e=>e.token===token)?.target
   go('receipt:'+id)
   if(target)afterSales.handle('after:'+target)
  }
  else go('orders',true)
 }
 window.addEventListener('storage',e=>{
  if((e.key===key()||e.key===shoppingKey+'.updates3')&&icons){
   if(visible())refresh()
   else if(!dlg.open&&['orders','account'].includes(route))go(route,true,main.scrollTop,0)
  }
 })
 return {button,handle,show,visible,refresh,unread:()=>rows().some(e=>e.unread),get key(){return key()}}
})()
function deskList(){
 const tickets=purchase.orders.flatMap(o=>afterSales.journal(o).tickets.map((t,i)=>({o,t,i}))).sort((a,b)=>Number(b.t.open)-Number(a.t.open))
 return topBar('Поддержка')+'<div class="buyBody parcels"><small>Обращения без отправки</small>'+
 (tickets.map(({o,t,i})=>btn('operator:'+o.id+':'+i,'<small>Заказ № '+o.id+' · Обращение № '+(i+1)+'</small>'+esc(t.subject)+'<small>'+(t.open?'Нужен ответ':'Есть ответ')+'</small>','notice'+(t.open?' fresh':''))).join('')||'<p>Пока нет обращений</p>')+'</div>'
}
const validPhoto=s=>typeof s==='string'&&s.length<=170000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(s)
function photoStrip(images){
 return '<div class="evidence">'+images.filter(validPhoto).map((src,i)=>'<button type="button" class="enlargePhoto" aria-label="Открыть фото '+(i+1)+'"><img src="'+src+'" alt="Прикреплённое фото"></button>').join('')+'</div>'
}
function enablePhotos(root){
 root.addEventListener('click',e=>{
  const button=e.target.closest('.enlargePhoto')
  if(!button)return
  const open=button.classList.toggle('expandedPhoto')
  button.setAttribute('aria-label',open?'Свернуть фото':'Открыть фото')
 })
}
function attachPhotos(root,images,save){
 const area=root.querySelector('.attach')
 if(!area)return
 const input=area.querySelector('input'),output=area.querySelector('section'),status=area.querySelector('small'),send=root.querySelector('.cta')
 let processing=false
 function paint(){
  output.innerHTML=photoStrip(images)
  output.querySelectorAll('.enlargePhoto').forEach((b,i)=>{
   const wrap=document.createElement('div')
   b.replaceWith(wrap);wrap.append(b)
   const remove=document.createElement('button')
   remove.type='button';remove.textContent='Убрать';remove.setAttribute('aria-label','Убрать фото '+(i+1))
   remove.onclick=()=>{if(processing)return;images.splice(i,1);paint();save()}
   wrap.append(remove)
  })
  input.disabled=images.length>=3
  area.querySelector('label').hidden=input.disabled
  status.textContent=images.length?'Прикреплено '+images.length+' из 3':'До 3 фото · JPEG, PNG или WebP · до 8 МБ каждое'
 }
 paint()
 input.onchange=async()=>{
  if(processing)return
  const files=[...input.files];input.value=''
  if(!files.length)return
  if(files.length+images.length>3){status.textContent='Можно прикрепить не больше трёх фото';return}
  for(const b of output.querySelectorAll('button:not(.enlargePhoto)'))b.disabled=true
  processing=true;root.dataset.busy='true';send.disabled=true;input.disabled=true;status.textContent='Подготовка фото…'
  const batch=[]
  try{
   for(const f of files){
    try{
    if(!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>8*1024*1024)throw Error()
    const bitmap=await createImageBitmap(f)
    try{
     const ratio=Math.min(1,800/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas')
     canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
     const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
     let data
     for(const q of [.78,.55,.35,.2]){data=canvas.toDataURL('image/jpeg',q);if(validPhoto(data))break}
     if(!validPhoto(data))throw Error()
     batch.push(data)
    }finally{bitmap.close()}
    }catch{continue}
   }
   if(!batch.length)throw Error()
   if(root.isConnected){
    images.push(...batch);paint();save()
    if(batch.length<files.length)status.textContent+=' · Не удалось добавить '+(files.length-batch.length)+' фото'
   }
  }catch{status.textContent='Фото не добавлены. Выберите JPEG, PNG или WebP до 8 МБ.'}
  finally{for(const b of output.querySelectorAll('button:not(.enlargePhoto)'))b.disabled=false;processing=false;root.dataset.busy='false';input.disabled=images.length>=3;send.disabled=!!root.querySelector('.rating:not(:has(.marked))')}
 }
}

;
// Журнал хранится внутри заказа. Суммы и доступное количество вычисляются из его исходных строк.
const afterSales=(()=>{
 const reasons=['Не подошёл размер','Не подошёл товар','Есть повреждение','Пришёл другой товар']
 const topics=['Где посылка?','Проблема при получении','Не пришли деньги','Другой вопрос']
 const labels={transit:'В пути',ready:'Можно забирать',received:'Получено',cancel:'Заказ отменён',paid:'Деньги возвращены',request:'Заявка на проверке',approved:'Возврат одобрен',sent:'Товар на проверке',rejected:'В возврате отказано',pending:'Деньги в пути',dispute:'Решение оспорено'}
 const date=t=>new Date(t).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
 const validText=(s,min=1)=>typeof s==='string'&&s.trim().length>=min&&s.length<=500
 const ref=(o,i)=>'LR '+o.id+'–'+(i+1)
 function journal(o){
  const book=deliveryBook(o)
  const claims=[],tickets=[],events=[{text:'Заказ оформлен · '+price(o.total),time:o.created}]
  const delivered=l=>book.lines[o.items.indexOf(l)].taken>0
  const remaining=i=>book.lines[i].taken-claims.filter(c=>c.line===i).reduce((n,c)=>n+c.qty,0)
  o.items.forEach((l,line)=>{
   if(['requested','refunded'].includes(l.status))claims.push({steps:[[l.status==='refunded'?'credit':'request',null]],line,qty:l.quantity,stage:l.status==='refunded'?'paid':'request',reason:'Заявка из предыдущей версии'})
  })
  function apply(e){
   if(!e||!Number.isSafeInteger(e.time)||e.time<0||e.time>8640000000000000)return false
   const {type,index:i,qty,value,note}=e
   if(!Number.isSafeInteger(i)||i<0)return false
   const c=claims[i],l=o.items[i],t=tickets[i]
   let text=''
   switch(type){
    case 'delay':case 'ready':case 'received':case 'cancel':case 'paid':case 'take':case 'void':case 'voidPack':
     text=book.apply(e);if(!text)return false;break
    case 'request':
     if(!l||!delivered(l)||!Number.isInteger(qty)||qty<1||qty>remaining(i)||!reasons.includes(value))return false
     claims.push({steps:[[type,e.time]],line:i,qty,stage:type,reason:value})
     text=ref(o,claims.length-1)+' · '+goods[l.id][1]+' · '+variant({...l,quantity:qty})+' · '+value;break
    case 'approved':case 'sent':case 'rejected':case 'pending':case 'credit':{
     const from={approved:['request'],sent:['approved'],rejected:['request','sent'],pending:['sent'],credit:['pending']}
     if(!c||!from[type].includes(c.stage))return false
     if(type==='sent')c.handed=true
     c.steps.push([type,e.time])
     c.stage=type==='credit'?'paid':type
     text=ref(o,i)+' · '+labels[c.stage]+' · '+price(o.items[c.line].unit*c.qty);break}
    case 'ask':case 'dispute':
     if(!validText(note,3)||type==='ask'&&!topics.includes(value)||type==='dispute'&&c?.stage!=='rejected')return false
     if(type==='dispute'){c.steps.push([type,e.time]);c.stage=type}
     tickets.push({subject:type==='ask'?value:'Спор по '+ref(o,i),claim:type==='dispute'?i:null,messages:[note],photos:[e.photos],open:true})
     text='Обращение №'+tickets.length+' · '+tickets.at(-1).subject;break
    case 'follow':
     if(!t||!validText(note,3))return false
     t.photos[t.messages.length]=e.photos;t.messages.push(note);t.open=true;text='Дополнение к обращению №'+(i+1);break
    case 'reply':
     if(!t?.open)return false
     t.open=false
     if(t.claim!==null&&claims[t.claim].stage==='dispute'&&e.decision!=='message'){
      claims[t.claim].steps.push(['reply',e.time])
      claims[t.claim].stage=claims[t.claim].handed?'pending':'approved'
      t.messages.push(claims[t.claim].handed?'После повторной проверки деньги направлены в банк. Проверьте зачисление в заявке.':'Повторная проверка завершена. Возврат одобрен. Откройте заявку в заказе, чтобы узнать, как передать товар.')
     }else t.messages.push(['Проверьте последний статус и адрес в разделе «Отследить заказ». Если посылки нет в пункте, дополните обращение.','Попросите сотрудника сверить состав заказа и укажите в ответе, какой товар отсутствует или повреждён.','Проверьте сумму и статус по каждой заявке в заказе. Если статус «Деньги возвращены», а зачисления нет, дополните обращение.','Уточните, с каким товаром возникла проблема и что произошло. Не указывайте платёжные данные.'][topics.indexOf(t.subject)]||'Решение по спору доступно в заказе.')
     const answer=t.messages.pop();t.messages.push({answer:validText(note,3)?note:answer});text='Ответ поддержки · №'+(i+1);break
    default:return false
   }
   const pack=['delay','ready','received','voidPack'].includes(type)?i:['take','void','request'].includes(type)?book.lines[i].p.index:
    ['approved','sent','pending','rejected','credit','dispute'].includes(type)&&c?book.lines[c.line].p.index:null
   let target
   if(type==='ask'||type==='dispute')target='ticket:'+(tickets.length-1)
   if(type==='follow'||type==='reply')target='ticket:'+i
   if(type==='request')target='claim:'+(claims.length-1)
   if(['approved','sent','pending','rejected','credit'].includes(type))target='claim:'+i
   events.push({text,time:e.time,pack,target,outgoing:['ask','follow','dispute'].includes(type)});return true
  }
  for(const event of o.activity||[])apply(event)
  const shipping=book.status(book.lines)
  const refund=()=>book.paid()+claims.reduce((sum,c)=>sum+(c.stage==='paid'?o.items[c.line].unit*c.qty:0),0)
  function totals(rows=book.lines){
   const result={gross:0,review:0,bank:0,paid:0,active:0}
   for(const r of rows){
    const unit=r.l.unit
    result.gross+=unit*r.l.quantity
    result.bank+=unit*(r.voided-r.paid)
    result.paid+=unit*r.paid
    for(const c of claims){
     if(c.line!==r.i||c.stage==='rejected')continue
     const field=c.stage==='paid'?'paid':c.stage==='pending'?'bank':'review'
     result[field]+=unit*c.qty
    }
   }
   result.active=result.gross-result.review-result.bank-result.paid
   return result
  }
  function title(){
   if(shipping==='cancel')return 'Заказ отменён'
   if(refund()===o.total)return 'Деньги возвращены'
   if(shipping!=='received'){
    if(book.lines.some(r=>r.taken))return 'Частично получен'
    if(book.lines.some(r=>r.voided))return 'Частично отменён'
    return labels[shipping]
   }
   if(claims.some(c=>!['paid','rejected'].includes(c.stage)))return 'Идёт возврат'
   if(book.lines.some(r=>r.voided))return 'Частично получен'
   if(claims.some(c=>c.stage==='rejected'))return claims.length===1?'В возврате отказано':'Есть отказ по заявке'
   return refund()?'Частичный возврат':'Заказ получен'
  }
  return {shipping,book,claims,tickets,events,remaining,delivered,apply,refund,title,totals}
 }
 const action=(key,title,cls='soft')=>btn('after:'+key,title,cls)
 function list(){
  return topBar('Мои заказы')+'<div class="buyBody parcels">'+notices.button()+(purchase.orders.map(o=>{
   const j=journal(o)
   return btn('receipt:'+o.id,'<small>'+orderName(o)+(o.created?' · '+date(o.created):'')+'</small><strong>'+j.title()+icon('forward')+'</strong>'+listDates(o,j)+'<span class="products">'+o.items.slice(0,4).map(l=>pic(l.id)).join('')+'</span>'+pair(quantity(o.items.reduce((n,l)=>n+l.quantity,0)),'<b>'+price(o.total)+'</b>')+(j.totals().review?'<small>Возврат на рассмотрении · '+price(j.totals().review)+'</small>':'')+(j.totals().bank?'<small>Ожидает зачисления '+price(j.totals().bank)+'</small>':'')+(j.refund()?'<small>Возвращено '+price(j.refund())+'</small>':''),'parcel')
  }).join('')||'<h2>Пока нет заказов</h2><p>Вход через '+currentProfile()+'. Если вы уже покупали здесь, выберите тот же способ входа, что и при оформлении.</p>'+btn('catalog','В каталог','cta')+btn('switchProfile','Войти в другой аккаунт','soft'))+'</div>'
 }
 function breakdown(j,rows){
  const t=j.totals(rows)
  if(!t.review&&!t.paid&&!t.bank)return ''
  const row=(title,value)=>'<div><span>'+title+'</span><b>'+price(value)+'</b></div>'
  return '<section class="settlement" aria-label="Расчёт суммы">'+row('Оплачено',t.gross)+
   (t.review?row('Возврат на рассмотрении',t.review):'')+(t.bank?row('Ожидает зачисления',t.bank):'')+
   (t.paid?row('Уже возвращено',t.paid):'')+row(t.review?'Если возврат одобрят':'После возвратов',t.active)+'</section>'
 }
 function detail(o){
  if(!o)return list()
  const j=journal(o),state=j.shipping,refund=j.refund(),cancelled=['cancel','paid'].includes(state)
  const open=['transit','ready'].includes(state)
  const banner=(note,value)=>'<div class="amount"><small>'+note+'</small><strong>'+value+'</strong></div>'
  const book=j.book
  const eta=p=>arrival(o.created,p.index+(p.delayed?1:0))
  const shipping=open?'<div class="delivery">'+icon('pin')+'<div>'+address(esc(o.address||points[0]),book.packs.length>1?'Сроки по посылкам ниже':state==='ready'?'Готово к выдаче':eta(book.packs[0]))+'<small>Ежедневно с 9:00 до 21:00</small></div></div>':''
  const lines=book.packs.map(p=>{
   const status=book.status(p.rows),suffix=p.index?':'+p.index:''
   const returned=p.rows.every(r=>!r.left&&r.voided===r.paid&&j.claims.filter(c=>c.line===r.i&&c.stage==='paid').reduce((n,c)=>n+c.qty,0)===r.taken)
   const subtitle=returned?'Деньги возвращены':status==='cancel'?'Посылка отменена':status==='received'&&p.rows.some(r=>r.voided)?'Получено частично':labels[status]
   const title=book.packs.length>1?'<h2>'+book.title(p)+'</h2><small>'+subtitle+(status==='transit'?' · '+eta(p):'')+'</small>':''
   const controls=['transit','ready'].includes(status)?action('track'+suffix,book.packs.length>1?'Отследить посылку':'Отследить заказ','cta')+(status==='ready'?action('pickup'+suffix,'Как получить'):''):''
   const sums=j.totals(p.rows)
   const partial=book.packs.length>1&&p.rows.some(r=>r.left)
   const packInfo=book.packs.length>1?'<div class="packAmount"><span>'+quantity(p.rows.reduce((n,r)=>n+r.l.quantity,0))+'</span><b>'+price(sums.gross)+'</b></div>'+
    (sums.review||sums.bank||sums.paid?'<details class="packMath"><summary>Расчёт по посылке</summary>'+breakdown(j,p.rows)+'</details>':''):''
   return title+packInfo+controls+p.rows.map(({l,i,taken,voided,left})=>'<section class="parcelLine">'+btn('after:product:'+i,pic(l.id)+'<span>'+esc(goods[l.id][1])+'<small>'+variant(l)+'</small></span><b>'+price(l.quantity*l.unit)+'</b>','ordered')+
    orderByline(l)+(voided||taken&&left?'<small>'+[taken?'Получено '+taken:'',voided?'Отменено '+voided:'',left?'Осталось '+left:''].filter(Boolean).join(' · ')+'</small>':'')+
    (left&&(book.lines.length>1||l.quantity>1)?(p.ready?action('take:'+i,'Получить отдельно'):'')+action('void:'+i,'Отменить позицию','quiet'):'')+
    j.claims.map((c,n)=>c.line===i?action('claim:'+n,'<span>'+ref(o,n)+' · '+c.qty+' шт.<small>'+price(c.qty*l.unit)+'</small></span><b>'+labels[c.stage]+'</b>'+icon('forward'),'claimRow'):'').join('')+
    (taken?reviewLink(o,i):'')+
    (j.remaining(i)?action('return:'+i,'Вернуть товар'+(j.remaining(i)<l.quantity?' · доступно '+j.remaining(i)+' шт.':'')):'')+'</section>').join('')+(partial?action('voidPack:'+p.index,p.rows.some(r=>r.taken||r.voided)?'Отменить остаток · '+brands[p.brand]:'Отменить посылку · '+brands[p.brand],'quiet'):'')
  }).join('')
  return topBar(orderName(o))+'<div class="buyBody parcels"><h1>'+j.title()+'</h1><small>Без оплаты и отправки</small>'+
   breakdown(j)+
   shipping+(book.due()?action('bank','Проверить зачисление · '+price(book.due()),'cta'):'')+
   lines+(refund||book.due()||j.totals().review||j.totals().bank?'':pair('Оплачено по СБП','<b>'+price(o.total)+'</b>'))+
   (!open&&o.address?'<small>'+esc(o.address)+'</small>':'')+
   (!cancelled&&(o.customer||o.phone)?'<small>'+esc([o.customer,o.phone].filter(Boolean).join(' · '))+'</small>':'')+
   action('history','История заказа')+j.tickets.map((t,n)=>action('ticket:'+n,'<span>Обращение №'+(n+1)+'</span><b>'+(t.open?'На рассмотрении':'Есть ответ')+'</b>'+icon('forward'),'claimRow')).join('')+
   action('help','Связаться с поддержкой')+(open&&!o.items.some(j.delivered)?action('cancel','Отменить заказ','quiet'):'')+'</div>'
 }
 const drafts=new Map()
 function clearDrafts(){
  drafts.clear()
  try{
   for(const key of Object.keys(vault.tab))if(key.startsWith('loreco.support.'))vault.tab.removeItem(key)
  }catch{}
 }
 function loadDraft(key){
  if(drafts.has(key))return drafts.get(key)
  try{
   const d=JSON.parse(vault.tab.getItem(key))
   if(typeof d?.text==='string'&&Array.isArray(d.photos))return {...d,photos:d.photos.filter(validPhoto).slice(0,3)}
  }catch{}
 }
 function saveDraft(key,d){
  if(d)drafts.set(key,d);else drafts.delete(key)
  try{
   if(d)vault.tab.setItem(key,JSON.stringify(d))
   else vault.tab.removeItem(key)
  }catch{
   try{vault.tab.removeItem(key)}catch{}
   const warning=dlg.querySelector('.draftWarning')
   if(warning)warning.textContent='Черновик доступен до перезагрузки страницы.'
  }
 }
 let busy=false
 function handle(a,b){
  const [,k,num='0',type]=a.split(':'),i=Number(num),id=Number(route.split(':')[1]),o=purchase.find(id)
  if(busy||!o||!route.startsWith('receipt:'))return
  const j=journal(o),l=o.items[i],c=j.claims[i],t=j.tickets[i]
  const command=(event,title,cls='cta')=>action('do:'+i+':'+event,title,cls)
  const demo='<small>Без списания и зачисления денег</small>'
  const draftKey=event=>['loreco.support.'+shoppingKey,o.id,o.created,event,i].join(':')
  function show(title,body){
   panel(title,'<div class="parcelSheet">'+body+'</div>')
   const root=dlg.querySelector('.parcelSheet')
   enablePhotos(root)
   const input=dlg.querySelector('textarea')
   if(!input)return
   const key=draftKey(dlg.querySelector('.cta').dataset.a.split(':').pop())
   const select=dlg.querySelector('select')
   const draft=loadDraft(key)
   if(draft){input.value=draft.text;if(select?.name==='reason'&&draft.topic)select.value=draft.topic}
   root.photos=draft?.photos?.slice()||[]
   input.insertAdjacentHTML('afterend','<small class="draftWarning" role="status"></small>')
   input.oninput=()=>{
    const error=root.querySelector('[role=alert]')
    if(error)error.textContent=''
    saveDraft(key,{text:input.value,topic:select?.value,photos:root.photos})
   }
   attachPhotos(root,root.photos,input.oninput)
   if(select)select.onchange=input.oninput
  }
  if(k==='do'){
   const form=dlg.querySelector('.parcelSheet')
   if(!b||!form?.contains(b))return
   const note=form.querySelector('textarea')?.value.trim()
   if(note!==undefined&&!validText(note,3)){
    form.querySelector('[role=alert]').textContent='Опишите ситуацию хотя бы в трёх символах'
    form.querySelector('textarea').focus();return
   }
   const e={type,index:i,time:Date.now(),decision:form.querySelector('[name=decision]')?.value,qty:Number(form.querySelector('[name=qty]')?.value||1),value:form.querySelector('[name=reason]')?.value,note,photos:form.photos?.slice()}
   if(['void','take','request'].includes(type)){
    const input=form.querySelector('[name=qty]')
    if(input&&(!input.value||!input.checkValidity()))return
   }
   const expected=shoppingSnapshot
   function refresh(){go('receipt:'+id,true,main.scrollTop,0)}
   function commit(){
    if(!b.isConnected||!dlg.open||purchase.find(id)!==o||route!=='receipt:'+id)return
    const raw=vault.local.getItem(shoppingKey)
    if(raw!==expected){
     readShopping(raw);refresh();show('Статус изменился','<p>Проверьте актуальные данные перед повтором.</p>'+action('done','Понятно'));return
    }
    if(!j.apply(e)){refresh();show('Статус изменился','<p>Повторное действие не требуется.</p>'+action('done','К заказу'));return}
    o.activity=[...(o.activity||[]),e]
    if(!writeShopping()){o.activity.pop();throw Error('storage')}
    saveDraft(draftKey(type),null)
    refresh();busy=false
    if(['request','approved','sent','pending','rejected','credit'].includes(type))handle('after:claim:'+(type==='request'?j.claims.length-1:i))
    else if(['ask','follow','dispute','reply'].includes(type))handle('after:ticket:'+(['ask','dispute'].includes(type)?j.tickets.length-1:i))
    else main.scrollTop=0
   }
   busy=true;b.disabled=true
   const task=navigator.locks?navigator.locks.request(shoppingKey,commit):Promise.resolve().then(commit)
   task.catch(()=>{
    if(b.isConnected){form.querySelector('[role=alert]')?.remove();const msg=document.createElement('p');msg.setAttribute('role','alert');msg.textContent='Изменение не сохранено. Проверьте хранилище браузера и повторите.';b.before(msg)}
   }).finally(()=>{busy=false;b.disabled=false})
   return
  }
  const options=values=>'<label>Причина<select name="reason">'+values.map(v=>'<option>'+v+'</option>').join('')+'</select></label>'
  const message='<label>Сообщение<textarea maxlength="500" placeholder="Что произошло?"></textarea></label><small>Без личных и платёжных данных.</small><div class="attach"><section></section><label>Прикрепить фото<input type="file" multiple accept="image/jpeg,image/png,image/webp"></label><small role="status"></small></div><small role="alert"></small>'
  const history=only=>'<ol>'+j.events.filter((e,n)=>only===undefined||!n||e.pack===only).reverse().map(e=>'<li>'+esc(e.text)+(e.time?'<small>'+date(e.time)+'</small>':'')+'</li>').join('')+'</ol>'
  const pack=j.book.packs[i]
  switch(k){
   case 'product':
    if(!l)return
    if(l.size){purchase.select(l.id,l.size);chosen.add(l.id)}
    source=null;go('item:'+l.id);break
   case 'done':dismissPanel();break
   case 'history':show('История заказа',history()+action('done','К заказу'));break
   case 'track':show(j.book.title(pack)+' · '+labels[j.book.status(pack.rows)],'<p>'+esc(o.address||points[0])+(pack.ready?'':' · '+arrival(o.created,i+(pack.delayed?1:0)))+'</p>'+history(i)+(!pack.ready?demo+command('ready','Проверить статус')+(pack.delayed||j.book.packs.length===1?'':command('delay','Задержка на день','soft')):action('pickup:'+i,'Как получить','cta')));break
   case 'pickup':show('Получение заказа','<p>Сообщите сотруднику номер заказа '+id+' в пункте по адресу '+esc(o.address||points[0])+'. Проверьте товары и размеры.</p>'+pack.rows.filter(r=>r.left).map(r=>pair(esc(goods[r.l.id][1])+' '+r.l.size,r.left+' шт.')).join('')+(pack.rows.some(r=>r.left&&(j.book.lines.length>1||r.l.quantity>1))?'<p>Если забрали часть, выберите «Получить отдельно» у нужного товара в заказе.</p>':'')+command('received','Получить всё из посылки')+action('help','Проблема с выдачей'));break
   case 'voidPack':{
    if(!pack||j.book.packs.length<2)return
    const rows=pack.rows.filter(r=>r.left)
    if(!rows.length)return
    const amount=rows.reduce((n,r)=>n+r.left*r.l.unit,0)
    show('Отменить товары '+esc(brands[pack.brand])+'?',rows.map(r=>'<p>'+esc(goods[r.l.id][1])+' · '+variant({...r.l,quantity:r.left})+'</p>').join('')+
     pair('К возврату',price(amount))+'<small>Уже полученные товары и другие посылки останутся без изменений. Отмену нельзя отозвать.</small>'+demo+command('voidPack','Подтвердить отмену')+action('done','Оставить товары'))
    break}
   case 'cancel':{
    const left=j.book.lines.filter(r=>r.left)
    const amount=left.reduce((sum,r)=>sum+r.left*r.l.unit,0)
    show('Отменить заказ?',left.map(r=>'<p>'+esc(goods[r.l.id][1])+' · '+variant({...r.l,quantity:r.left})+'</p>').join('')+
     pair('За оставшиеся товары',price(amount))+(j.book.due()?pair('За прошлую отмену',price(j.book.due())):'')+
     '<p>Всего к возврату по СБП '+price(amount+j.book.due())+'. Отмену нельзя будет отозвать.</p>'+command('cancel','Да, отменить заказ')+action('done','Оставить заказ'));break}
   case 'bank':show('Деньги в пути','<p>Возврат по СБП · '+price(j.book.due())+'</p>'+demo+command('paid','Проверить зачисление')+action('help','Деньги не пришли'));break
   case 'void':case 'take':{
    const max=j.book.lines[i].left
    if(!max)return
    const cancel=k==='void'
    show(cancel?'Отменить позицию?':'Получить отдельно', '<p>'+esc(goods[l.id][1])+' '+l.size+'</p>'+
     (max>1?'<label>Количество<input name="qty" type="number" min="1" max="'+max+'" value="1" inputmode="numeric"></label>':'')+
     '<p role="status"></p><small>'+(cancel?'После подтверждения отмену нельзя отозвать.':'Подтвердите только те товары, которые забрали.')+'</small>'+command(k,cancel?'Подтвердить отмену':'Подтвердить получение')+action('done','Назад'))
    const input=dlg.querySelector('[name=qty]')
    function update(){
     const n=input?Number(input.value):1,ok=Number.isInteger(n)&&n>=1&&n<=max
     dlg.querySelector('[role=status]').textContent=ok?(cancel?'К возврату · ':'Сумма · ')+price(l.unit*n):'Укажите от 1 до '+max+' шт.'
     dlg.querySelector('.cta').disabled=!ok
    }
    if(input)input.oninput=update
    update();break}
   case 'return':{
    if(!l||!j.remaining(i))return
    const max=j.remaining(i)
    show('Вернуть товар','<small>'+esc(brands[goods[l.id][0]])+'</small><p>'+esc(goods[l.id][1])+' · '+[color(l.id),l.size].filter(Boolean).join(' · ')+'</p><small>Доступно для возврата · '+max+' шт.</small>'+options(l.size?reasons:reasons.slice(1))+
    (max>1?'<label>Количество<input type="number" name="qty" min="1" max="'+max+'" value="1" inputmode="numeric"></label>':'')+
    '<p role="status">К возврату · '+price(l.unit)+'</p>'+command('request','Отправить заявку')+action('done','Назад'))
    const input=dlg.querySelector('[name=qty]')
    if(input)input.oninput=()=>{
     const n=Number(input.value),ok=Number.isInteger(n)&&n>0&&n<=max
     dlg.querySelector('[role=status]').textContent=ok?'К возврату · '+price(n*l.unit):'Укажите от 1 до '+max+' шт.'
     dlg.querySelector('.cta').disabled=!ok
    };break}
   case 'claim':{
    if(!c)return
    const line=o.items[c.line]
    const last=c.steps.at(-1)[1],days={request:2,approved:7,sent:3,pending:5,dispute:3}[c.stage]
    const due=last+days*86400000
    const progress='<ol class="claimSteps">'+c.steps.map(([stage,time])=>'<li>'+({credit:'Деньги возвращены',reply:'Поддержка ответила'}[stage]||labels[stage])+(time?'<small>'+date(time)+'</small>':'')+'</li>').join('')+'</ol>'+
     (days&&last?'<p>'+(Date.now()>due?'Срок прошёл':c.stage==='approved'?'Передайте товар до':'Следующее обновление до')+' '+date(due)+'</p>':'')

    const body={
     request:demo+command('approved','Проверить решение')+command('rejected','Получить отказ','soft'),
     approved:'<p>Упакуйте товар и передайте в пункт выдачи по адресу '+esc(o.address||points[0])+'. Назовите номер заявки и сохраните квитанцию.</p>'+command('sent','Я передал товар'),
     sent:demo+command('pending','Проверить решение')+command('rejected','Получить отказ','soft'),
     pending:demo+command('credit','Проверить зачисление'),
     paid:'<p>Возврат по СБП завершён.</p>',
     rejected:'<p>Не удалось сверить артикул с заказом. Если вы не согласны, опишите ситуацию поддержке.</p>'+action('appeal:'+i,'Оспорить решение','cta'),
     dispute:action('ticket:'+j.tickets.findIndex(x=>x.claim===i),'Открыть спор','cta')
    }
    show(labels[c.stage],'<small>'+ref(o,i)+'</small><p>'+esc(goods[line.id][1])+' · '+variant({...line,quantity:c.qty})+' · '+price(c.qty*line.unit)+'</p><p>'+esc(c.reason)+'</p>'+progress+body[c.stage]+(days?action('help','Помощь с возвратом'):'')+action('done','К заказу'));break}
   case 'help':show('Помощь с заказом',options(topics)+message+command('ask','Создать обращение'));break
   case 'appeal':show('Оспорить решение','<p>'+ref(o,i)+' · '+esc(goods[o.items[c.line].id][1])+' · '+variant({...o.items[c.line],quantity:c.qty})+'</p>'+message+command('dispute','Отправить на пересмотр'));break
   case 'ticket':
    if(!t)return
    show('Обращение №'+(i+1),'<b>'+esc(t.subject)+'</b>'+(t.claim!==null?'<small>'+labels[j.claims[t.claim].stage]+'</small>':'')+t.messages.map((m,n)=>'<p class="ticketMessage" style="white-space:pre-wrap"><small>'+(typeof m==='string'?'Вы':'Поддержка')+'</small>'+esc(typeof m==='string'?m:m.answer)+'</p>'+(Array.isArray(t.photos[n])?photoStrip(t.photos[n]):'')).join('')+
    (deskMode?(t.open?'<label>Ответ поддержки<textarea maxlength="500"></textarea></label><small role="alert"></small>'+(t.claim!==null&&j.claims[t.claim].stage==='dispute'?'<label>Решение по спору<select name="decision"><option value="message">Только ответить</option><option value="approve">Одобрить возврат</option></select></label>':'')+command('reply','Ответить локально'):''):((t.open?'<small>Ответ формируется в этом браузере.</small>'+command('reply','Проверить ответ'):'')+action('follow:'+i,'Дополнить обращение')))+
    (t.claim!==null?action('claim:'+t.claim,'К заявке'):'')+action('done','К заказу'))
    if(t.messages.length>1){
     const last=dlg.querySelector('.ticketMessage:last-of-type')
     const reveal=()=>{if(last?.isConnected)dlg.scrollTop=Math.max(0,last.getBoundingClientRect().top-dlg.querySelector('.sheetHead').getBoundingClientRect().bottom+dlg.scrollTop-12)}
     reveal()
     for(const image of dlg.querySelectorAll('.evidence img'))if(!image.complete)image.addEventListener('load',reveal,{once:true})
    }
    break
   case 'follow':show('Дополнить обращение',message+command('follow','Отправить'));break
  }
 }
 return {journal,list,detail,handle,clearDrafts}
})()

;
const baseKey='loreco.demo.shopping.v1',sessionKey='loreco.profile.v2'
function accountKey(id){return id==='0'?baseKey:baseKey+'.'+(id||'guest')}
function initMember(){
 try{
  if(!vault.active&&new URLSearchParams(location.search).has('reset'))vault.local.removeItem(sessionKey)
  const id=deskMode?'0':vault.local.getItem(sessionKey)
  signedIn=!!id
  shoppingKey=accountKey(id)
  if(!deskMode)addEventListener('storage',e=>{
   if(e.key===sessionKey||e.key===null)checkMember()
  })
 }catch{warnStorage()}
 loadPreferences()
}
function memberError(message){
 let alert=dlg.querySelector('[role=alert]')
 if(!alert){
  alert=document.createElement('p');alert.setAttribute('role','alert')
  ;(dlg.querySelector('.login,.mineMenu')||dlg.querySelector('.sheetContent')).prepend(alert)
 }
 alert.textContent=message
 alert.scrollIntoView({block:'nearest'})
}
function clearTabData(){
 try{afterSales.clearDrafts()}catch{}
 for(const k of [socialKey,'loreco.feed.attention.v1'])try{vault.tab.removeItem(k)}catch{}
}
function lockMemberView(){
 pending=null
 stopMedia()
 dlg.close()
 dev.inert=true
 nav.hidden=true
 main.innerHTML='<p class="pad" role="status">Обновляем профиль…</p>'
}
function checkMember(){
 if(deskMode)return
 try{
  if(shoppingKey===accountKey(vault.local.getItem(sessionKey)))return
 }catch{return}
 // Пока браузер загружает другой профиль, не оставляем старую форму доступной.
 if(signedIn)clearTabData()
 lockMemberView()
 location.reload()
}
function leaveMember(change){
 try{
  if(shoppingKey!==accountKey(vault.local.getItem(sessionKey)))return checkMember()
  vault.local.removeItem(sessionKey)
 }catch{return memberError('Не удалось выйти. Проверьте доступ к данным браузера и повторите попытку.')}
 clearTabData()
 const next=change?(route==='orders'?'#switch':'#switch-account'):'#feed'
 lockMemberView()
 location.replace(location.pathname+'?guest='+Date.now()+next)
}
// Сначала переносим данные гостя, только затем сообщаем другим вкладкам о входе.
function signIn(id,registration){
 const guest=shoppingKey,previous=shoppingSnapshot,lines=purchase.lines(),sources=new Map(lineSources),startOrigin=origin
 const sizes=[...chosen].map(i=>[i,purchase.sizeOf(i)])
 const before=socialState(),oldBase=socialBase,oldRaw=socialRaw,undo=[]
 function save(key,value){
  const old=vault.local.getItem(key)
  if(value===old)return
  if(value===null)vault.local.removeItem(key)
  else vault.local.setItem(key,value)
  undo.push([key,old,value])
 }
 try{
  if(signedIn||vault.local.getItem(sessionKey)!==null){checkMember();return false}
  const key=accountKey(id),raw=vault.local.getItem(key)
  if(vault.local.getItem(guest)!==previous)throw Error()
  
  shoppingKey=key
  restoreWatch()
  readShopping(raw)
  for(const l of lines){
   purchase.select(l.id,l.size)
   for(let j=0;j<l.quantity;j++)purchase.add(l.id)
   if(!lineSources.has(l.key)){
    lineSources.set(l.key,sources.get(l.key)||null)
    purchase.lines().find(row=>row.key===l.key).quoted=l.quoted??l.unit
   }
  }
  for(const [i,s] of sizes){chosen.add(i);purchase.select(i,s)}
  if(startOrigin)origin=startOrigin
  const snapshot=shoppingData()
  const data=JSON.parse(vault.local.getItem(key+'.social'))
  signedIn=true
  applySocial(data||{})
  if(!data?.libraryVersion)restoreFolders()
  const targets=new Map(before.replyTarget),attached=new Map(before.questionDraft)
  for(const [k,v] of before.drafts){
   drafts.set(k,v)
   if(attached.has(k))questionDraft.set(k,attached.get(k))
   else questionDraft.delete(k)
   if(targets.has(k))replyTarget.set(k,targets.get(k))
   else replyTarget.delete(k)
  }
  const blocked=new Set([...blockedIds(),...JSON.parse(vault.local.getItem(guest+'.blocks3')||'[]')])
  for(const id of blocked)following.delete('author:'+id)
  const social=JSON.stringify(socialState())
  const savedPreferences=vault.local.getItem(key+'.interests')
  const answers=validAnswers(savedPreferences===null?preferences:JSON.parse(savedPreferences))
  if(registration){
   const mailKey='loreco.mail.'+id
   if(vault.local.getItem(mailKey)!==null)throw Error()
   save(mailKey,registration)
  }
  save(key,snapshot)
  save(key+'.social',social)
  save(key+'.interests',JSON.stringify(answers))

  recommendations.mergeGuest(save,guest)
  for(const suffix of ['blocks3','commentFlags3']){
   const guestRows=JSON.parse(vault.local.getItem(guest+'.'+suffix)||'[]')
   if(!Array.isArray(guestRows)||!guestRows.length)continue
   const merged=readList(suffix).concat(guestRows)
   save(key+'.'+suffix,JSON.stringify(suffix==='blocks3'?[...new Set(merged)]:[...new Map(merged.map(r=>[r.id+'-'+r.index,r])).values()]))
   save(guest+'.'+suffix,null)
  }
  const reports=JSON.parse(vault.local.getItem(guest+'.reports2')||'[]')
  if(Array.isArray(reports)&&reports.length){
   const rows=complaintRows()
   save(key+'.reports2',JSON.stringify(rows.concat(reports.filter(r=>r&&!rows.some(x=>x.id===r.id)))))
   save(guest+'.reports2',null)
  }
  save(guest+'.recent',null)
  save(guest+'.interests',JSON.stringify(validAnswers([])))
  save(guest,null)
  save(sessionKey,id)
  shoppingSnapshot=snapshot
  socialBase=JSON.parse(social);socialRaw=social
  setPreferences(answers)
 }catch{
  for(const [key,old,value] of undo.reverse()){
   try{
    if(vault.local.getItem(key)!==value)continue
    if(old===null)vault.local.removeItem(key)
    else vault.local.setItem(key,old)
   }catch{}
  }
  signedIn=false;shoppingKey=guest
  restoreWatch();readShopping(previous);origin=startOrigin
  for(const [k,v] of sources)lineSources.set(k,v)
  applySocial(before);socialBase=oldBase;socialRaw=oldRaw
  memberError((registration?'Не удалось создать аккаунт.':'Не удалось войти.')+' Проверьте доступ к хранилищу браузера и повторите попытку.')
  return false
 }
 try{vault.tab.removeItem(socialKey)}catch{}
 authorDesk.load()
 checkWatches()
 recommendations.restore()
 return true
}
function mailPage(existing){
 panel(existing?'Войти':'Создать аккаунт','<form class="login" autocomplete="off"><p>Не используйте настоящую почту или пароль от других сервисов.</p><label>Электронная почта<input type="email" required maxlength="90" placeholder="name@example.com"></label><label>Пароль<input type="password" required minlength="8" maxlength="80" autocomplete="new-password" placeholder="От 8 символов"></label><small role="alert"></small><button class="cta" data-a="provider:mail" type="submit">'+(existing?'Войти и продолжить':'Создать аккаунт и продолжить')+'</button></form>'+btn(existing?'mail':'existing',existing?'Создать аккаунт':'Уже есть аккаунт? Войти')+btn('demoTerms:'+Number(existing),'Как хранятся данные','soft'),'loginBack')
 const form=dlg.querySelector('form')
 const address=form.querySelector('[type=email]')
 address.value=pending?.email||''
 address.oninput=()=>{if(pending)pending.email=address.value}
 form.oninput=()=>{form.querySelector('[role=alert]').textContent=''}
 form.onsubmit=async e=>{
  e.preventDefault()
  const [email,password]=form.querySelectorAll('input'),err=form.querySelector('small'),submit=form.querySelector('button')
  if(submit.disabled)return
  const request=pending
  if(!request||!form.isConnected)return
  if(!password.value.trim()){err.textContent='Пароль не может состоять только из пробелов.';password.focus();return}
  err.textContent=''
  submit.disabled=email.readOnly=password.readOnly=true
  try{
   const bytes=s=>new TextEncoder().encode(s),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
   const id=hex(await crypto.subtle.digest('SHA-256',bytes(email.value.trim().toLowerCase())))
   const key='loreco.mail.'+id,record=JSON.parse(vault.local.getItem(key))
   const salt=record?.salt||crypto.randomUUID()
   const material=await crypto.subtle.importKey('raw',bytes(password.value),'PBKDF2',false,['deriveBits'])
   const hash=hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:bytes(salt),iterations:210000,hash:'SHA-256'},material,256))
   if(!form.isConnected||!dlg.open||pending!==request)return
   if(existing&&record?.hash!==hash)err.textContent='Проверьте почту и пароль.'
   else if(!existing&&vault.local.getItem(key))err.textContent='Профиль уже создан. Выберите вход.'
   else{
    completeLogin(id,existing?null:JSON.stringify({salt,hash}))
   }
  }catch{err.textContent='Не удалось открыть профиль. Проверьте доступ к хранилищу браузера.'}
  finally{submit.disabled=email.readOnly=password.readOnly=false}
 }
}
function completeLogin(id,registration){
 const {action,y}=pending
 const guestCount=purchase.count()
 if(!signIn(id,registration))return
 pending=null
 syncCartBadge()
 syncClips()
 if(action==='checkout'&&purchase.count()!==guestCount){
  removedLine=null
  go('cart',true,y,0)
  if(checkStock())panel('Корзины объединены','<p>Добавили товары из вашего профиля. Проверьте количество и итоговую сумму перед оформлением.</p>'+btn('close','Проверить корзину','cta'))
  return
 }
 // A guest asks to add a reaction. Do not undo it if the account already has it.
 const [kind,value,added]=action.split(':')
  if(kind==='quickHeart'){
   if(!bookmarks.has(+value)){bookmarks.add(+value);markSavedSource(+value)}
   storeSocial()
   return sheetProduct(+value,!!+added)
  }
 if(kind==='noteLike'&&commentLikes.has(value+':'+added)){thread(+value);return}
 if(kind==="favorite" &&bookmarks.has(+value)){go(route,true,y,0);return}
 if(kind==='follow'&&following.has(profileKey())){
  dlg.close()
  refreshFollows()
  main.querySelector('.profileButtons [data-a=follow]')?.focus({preventScroll:true})
  return
 }
 const existing={like:likes,save:saved,clipFollow:following}[kind]
 if(existing?.has(kind==='clipFollow'?'author:'+value:+value)){
  dlg.close()
  const bar=main.querySelector('[data-post="'+value+'"] .bar')
  if(bar)bar.innerHTML=actions(+value)
  return
 }
 if(/^work(Open|Apply):/.test(action)){
  go('account',true,y,0)
  return workspace.action(action)
 }
 if(action.startsWith('comment:'))thread(+action.split(':')[1],true)
 else{
  dlg.close()
  if(action==='accountLogin')go(route,true,y,0)
  else act(action)
  if(action!=='checkout'&&action!=='orders')main.scrollTop=y
 }
}

;
// Только локальный стенд. Условный пост повторяет набор вещей публикации 0.
const qaDemo=(()=>{
 const scenario=new URLSearchParams(location.search).get('qa')||'author'
 const post={id:'demo-post',author:'ida',items:posts[0][3],visible:true}
 const question={id:'q1',post:post.id,item:0,name:'Мира',text:'Рукава после стирки не стали короче?',visible:true,consent:true}
 const reply={id:'r1',parent:'q1',post:post.id,item:0,user:'ida',name:'Ида',text:'Стирала дважды при 30 °C. На мне манжеты остались у запястья. Длину не измеряла.',visible:true,consent:true}
 if(scenario==='other')Object.assign(reply,{user:'yan',name:'Ян'})
 if(scenario==='buyer')Object.assign(reply,{user:'yan',name:'Ян',purchaseItem:0,text:'После первой стирки длина рукава у меня не изменилась.'})
 if(scenario==='none')reply.id=null
 if(scenario==='wrong')reply.item=1
 function allowed(item){
  return post.visible&&post.items.includes(item)&&question.item===item&&question.post===post.id&&question.visible&&question.consent&&reply.id==='r1'&&reply.parent===question.id&&reply.post===post.id&&reply.item===item&&reply.visible&&reply.consent
 }
 function change(state){
  if(state==='revoke')reply.consent=false
  if(state==='private')question.consent=false
  if(state==='hidden')post.visible=false
  if(state==='deleted')reply.id=null
  if(state==='removed')question.visible=false
  document.querySelectorAll('[data-qa]').forEach(el=>render(el,+el.dataset.qa))
 }
 function render(el,item,full=false){
  const focused=el.contains(document.activeElement)
  if(!allowed(item)){
   el.innerHTML='<small role="status">Пока нет ответов для этой вещи.</small>'
   if(focused)el.closest('form').querySelector('textarea').focus()
   return
  }
  const role=reply.user===post.author?'Автор публикации':reply.purchaseItem===item?'Покупатель':'Участник обсуждения'
  const q=esc(question.text),a=esc(reply.text)
  el.innerHTML=''+
   (full?'<h3>Обсуждение публикации</h3><small>Ида · Рубашка и сумка</small><p>Ношу рубашку навыпуск, сумку через плечо.</p><b>'+esc(question.name)+' · О рубашке</b><p>'+q+'</p>':'<h3>'+q+'</h3>')+
   '<div class="qaReply"><b>'+esc(reply.name)+' · '+role+'</b>'+(full?'<small>В ответ Мире</small>':'')+'<p>'+a+'</p></div>'+
   (!full?'<small>По данным бренда · '+esc(spec[item][3])+'</small>':'')+
   '<button type="button" class="soft" aria-expanded="'+full+'">'+(full?'К краткому ответу':'Открыть ветку')+'</button>'
  const toggle=el.querySelector('button')
  toggle.onclick=()=>render(el,item,!full)
  if(focused||full||arguments.length>2){toggle.focus({preventScroll:true});dlg.scrollTop=0}
 }
 change(scenario)
 return {render,change}
})()

// Демонстрационные характеристики, индекс совпадает с goods.
const spec=[
 ['Голубой','Хлопок','Свободная посадка','Машинная стирка при 30 °C'],
 ['Коричневый','Кожа','26 × 16 × 8 см','Регулируемый ремень, внутренний карман на молнии'],
 ['Молочный','Вискоза','Длина 82 см','Расклешённый силуэт, потайная молния сбоку'],
 ['Серебристый','Сталь','Ширина 35 мм','Разомкнутая форма для запястья 16–18 см'],
 ['Лимонный','Хлопок','Прямой крой','Тонкая ткань и мягкий воротник для тёплой погоды'],
 ['Натуральный','Лён','Удлинённая спинка','Лёгкая фактурная ткань, стирка при 30 °C'],
 ['Коричневый','Замша','Длина 68 см','Подкладка из вискозы, сухая чистка'],
 ['Синий','Деним','Шаговый шов 79 см','Средняя посадка, прямые штанины без растяжения'],
 ['Белый','Хлопок','Плотность 180 г/м²','Круглая горловина с эластичной отделкой'],
 ['Графит','Хлопок','Воротник на стойке','Плотное плетение, можно носить вторым слоем'],
 ['Молочный','Керамика','250 мл','Матовая глазурь, можно мыть в посудомоечной машине'],
 ['Прозрачный','Стекло','600 мл','Объём на 3 чашки. Не ставьте колбу на открытый огонь'],
 ['Янтарный','Глицериновая основа','300 мл','Цитрусовый аромат бергамота, флакон с дозатором'],
 ['Какао','Вискоза','Длина 78 см','Высокая посадка, разрез сзади для свободного шага'],
 ['Молочный','Хлопок','Трикотаж 160 г/м²','Полуприлегающий силуэт и неглубокий V-образный вырез'],
 ['Чёрный','Кожа','18 × 12 × 6 см','Компактная модель для телефона и ключей, съёмный ремень'],
 ['Серебристый','Сталь','Длина 17 + 3 см','Плоское плетение, застёжка-карабин'],
 ['Шалфей','Лён','Свободный крой','Объёмные рукава, регулируемые манжеты'],
 ['Графит','Керамика','420 мл','Широкая ручка и толстые стенки. Можно мыть в машине'],
 ['Сиреневый','Глицериновая основа','250 мл','Травяной аромат лаванды, сменный дозатор'],
 ['Графит','Полиэстер','Длина 65 см','Лёгкая подкладка, трикотажные манжеты и два кармана'],
 ['Серый','Деним','Шаговый шов 77 см','Высокая посадка, слегка зауженный низ'],
 ['Бордо','Кожа','28 × 20 × 9 см','Два отделения и магнитная застёжка'],
 ['Бежевый','Полиэстер','Длина 80 см','Эластичный пояс. Сушите вертикально, сохраняя складки'],
 ['Лавандовый','Хлопок','Классическая посадка','Длинные рукава, отложной воротник и округлый низ'],
 ['Розовый','Глицериновая основа','250 мл','Мягкий цветочный аромат розы, флакон с помпой'],
 ['Оливковый','Керамика','220 мл','Глянцевая глазурь внутри, ручная мойка'],
 ['Оливковый','Хлопок','Длина 70 см','Прочная саржа, накладные карманы, утяжка по низу'],
 ['Золотистый','Сталь','Длина 16 + 4 см','Съёмная подвеска, регулируемая цепочка'],
 ['Индиго','Деним','Шаговый шов 82 см','Свободные от бедра. Стирайте вывернув наизнанку']
]
function feedback(){
 try{return JSON.parse(vault.local.getItem(shoppingKey+'.feedback'))||{}}catch{return {}}
}
function reviewKey(o,i){return [o.id,o.created||0,o.items[i].key].join(':')}
function reviewLink(o,i){
 const r=feedback()[reviewKey(o,i)]
 return btn((r?'readReview:':'review:')+o.id+':'+i,r?'Ваш отзыв · '+r.stars+' ★'+(r.reply?' · Ответ бренда':''):'Оставить отзыв','soft')
}
function reviewsFor(i){return verifiedReviews(i)}
// Демоотзывы относятся к конкретным товарам в авторских публикациях.
const impressions=[
 'Взяла M, чтобы носить поверх майки. Рукава легко закатываются, а спинка закрывает бёдра.',
 'Носила поверх пальто. Ремень не сползает с плеча, ключи держу в кармане на молнии.',
 'Нравится, как юбка двигается при ходьбе. Ношу с рубашкой, завязанной на талии.',
 'Ношу без других украшений. Лучше всего видно, если немного подвернуть рукав.',
 'Хлопок тонкий, в жару удобно. На солнце оттенок особенно яркий.',
 'Лён заметно мнётся. Обычно завязываю рубашку на талии, так мне больше нравится.',
 'Короткая куртка не мешает крутить педали. Для дождя выбрала бы другую.',
 'Деним почти не тянется. Советую сверить мерки по бёдрам перед заказом.',
 'Ношу заправленной. Ворот держит форму, под жакетом не собирается складками.',
 'Рубашка плотная, в прохладной библиотеке ношу её вместо кардигана.',
 'Кофе долго остаётся горячим. Чашку удобно держать двумя руками.',
 'Через стекло видно, сколько кофе осталось. Наливаю медленно, чтобы не пролить.',
 'Поставила у кухонной мойки. После мытья рук запах бергамота быстро уходит.',
 'У окна цвет шоколадный, а в тени почти чёрный. Разрез не мешает широкому шагу.',
 'Вырез неглубокий. Под молочной тканью светлое бельё почти незаметно.',
 'Телефон, ключи и наушники как раз помещаются. Для кошелька места уже мало.',
 'Звенья хорошо видны из-под рукава. Застёгиваю на второе деление.',
 'Подвернула манжеты, чтобы добавить объёма. Шалфейный хорошо смотрится с серыми джинсами.',
 'Вмещает большую порцию кофе с молоком. За широкую ручку удобно браться.',
 'После мытья рук лаванда едва чувствуется. Дозатором удобно пользоваться одной рукой.',
 'Мягкая подкладка, рукава не цепляются за свитер. Резинка сидит на талии.',
 'Высокая посадка, к низу джинсы чуть уже. С кедами ношу без подворотов.',
 'Удобно разложить вещи по двум отделениям. Бордовый цвет особенно нравится с тёмной юбкой.',
 'При ходьбе складки красиво раскрываются. Сушу на вешалке, чтобы сохранить форму.',
 'Оттенок мягкий, хорошо сочетается с серебром. Манжеты ношу подвёрнутыми.',
 'Аромат розы заметный, но на руках держится недолго. Мне хватает одного нажатия.',
 'Моя любимая чашка для маленькой порции кофе. Изнутри легко отмывается.',
 'В большие карманы убрала телефон и ключи. На прогулку вышла без сумки.',
 'Подвеска маленькая, за манжету у меня не цепляется. Ношу с закатанными рукавами.',
 'Нравится глубокий синий цвет. Сочетаю с оливковой курткой и светлыми кедами.'
]
function bloggerReviews(i){
 const j=[9,4,12,3,15,12,18,18,2,16,24,25,13,1,20,11,21,23,10,8,11,23,22,22,19,17,10,14,19,14][i]
 const text=impressions[i]
 if(isBlocked(posts[j]?.[0])||!storyTopics[j]?.includes(i)||!linked(j,i)||!text?.trim())return []
 return [{author:posts[j][0],j,text}]
}
function showBloggers(i){
 panel('Отзывы блогеров',bloggerReviews(i).map(({author,j,text})=>
  '<article class="bloggerNote">'+person(author)+'<p>'+esc(text)+'</p>'+
  (posts[j][3].includes(i)&&authorDesk.visible(j)?btn((isClip(j)?'video:':'post:')+j,isClip(j)?'Смотреть ролик':'Открыть публикацию','noteLink'):'')+'</article>').join('')+'')
}
const buyerThreshold=5
function rating(i){
 const rows=reviewsFor(i),n=rows.length
 return n?(rows.reduce((s,r)=>s+r.stars,0)/n).toLocaleString('ru',{maximumFractionDigits:1})+' · '+n+' '+plural(n,'отзыв','отзыва','отзывов'):''
}
function productReviews(i){
 if(reviewsFor(i).length<buyerThreshold)return ''
 return '<h2>★ '+rating(i)+'</h2>'+reviewsFor(i).map(r=>reviewContent(r)).join('')+
 (purchase.sizeOf(i)?btn('compare:'+i,'Сравнить мерки','soft'):'')
}
function productAction(a){
 const [k,x,y]=a.split(':'),id=+x,i=+y
 if(k==='compare'){
  panel('Сравнить мерки','<p>Измерьте похожую вещь на ровной поверхности и сравните с таблицей.</p>'+purchase.sizes.map(s=>pair(s,measure(id,s)+(stock(id,s)?'':' · нет в наличии'))).join(''),'details:'+id+':2')
  return true
 }
 if(k!=='review'&&k!=='questions')return false
 const review=k==='review',o=review&&purchase.find(id)
 if(review&&(!signedIn||!o||!afterSales.journal(o).book.lines[i]?.taken))return true
 const product=review?o.items[i].id:id,key=review?reviewKey(o,i):'q:'+id,old=feedback()[key]
 const photos=Array.isArray(old?.photos)?old.photos.filter(validPhoto).slice(0,3):[]
 let stars=old?.stars||0
 panel(review?'Ваш отзыв':'Вопросы о товаре','<form class="feedback"><b>'+esc(goods[product][1])+'</b>'+
 (review?'<div class="rating">'+[1,2,3,4,5].map(n=>'<button type="button" aria-label="Оценка '+n+' из 5">★</button>').join('')+'</div>':'<section data-qa="'+id+'" aria-label="Ответ из обсуждения"></section>')+
 '<label>'+(review?'Впечатления':'Мой вопрос')+'<textarea maxlength="500" '+(review?'':'required')+'>'+esc(old?.text||'')+'</textarea></label>'+(review?'<div class="attach"><section></section><label>Прикрепить фото<input type="file" multiple accept="image/jpeg,image/png,image/webp"></label><small role="status"></small></div>':'')+'<small>'+(review?'Отзыв сохранён в заказе. Фото видны только вам.':'Вопрос сохраняется как черновик без отправки бренду.')+'</small><button class="cta">'+(review?'Сохранить отзыв':'Сохранить черновик')+'</button>'+(old?'<button type="button" class="soft erase">Удалить '+(review?'отзыв':'черновик')+'</button>':'')+'</form>',review?'':'details:'+id+':'+i)
 const form=dlg.querySelector('form'),buttons=[...form.querySelectorAll('.rating button')]
 if(!review)qaDemo.render(form.querySelector("[data-qa]"),product)
 if(review){enablePhotos(form);attachPhotos(form,photos,()=>{})}
 function paint(){
  buttons.forEach((b,n)=>{b.classList.toggle('marked',n<stars);b.setAttribute('aria-pressed',n+1===stars)})
  form.querySelector('.cta').disabled=review&&(!stars||form.dataset.busy==='true')
 }
 buttons.forEach((b,n)=>b.onclick=()=>{stars=n+1;paint()});paint()
 function save(remove){
  const data=feedback(),text=form.querySelector('textarea').value.trim()
  if(review&&(!remove&&!stars||form.dataset.busy==='true'))return
  if(JSON.stringify(data[key])!==JSON.stringify(old))return panel('Отзыв изменился',btn('review:'+id+':'+i,'Открыть заново','cta'))
  if(remove)delete data[key]
  else if(review||text)data[key]={product,stars,text,order:id,index:i,...(review?{photos,reply:old?.reply||''}:{})}
  else return form.querySelector('textarea').focus()
  try{vault.local.setItem(shoppingKey+'.feedback',JSON.stringify(data))}catch{
   if(review)return warnStorage()
   let error=form.querySelector('[role=alert]')
   if(!error){error=document.createElement('small');error.setAttribute('role','alert');form.querySelector('.cta').before(error)}
   error.textContent=remove?'Не удалось удалить черновик. Попробуйте ещё раз.':'Не удалось сохранить черновик. Текст остался в поле.'
   return form.querySelector('textarea').focus()
  }
  if(!review)return details(id,i)
  go(route,true,main.scrollTop,0)
  if(remove)personalWrite('updates3',socialEvents().filter(e=>e.kind!=='review'||e.n!==id||e.index!==i))
  if(route.startsWith('item:')&&reviewsFor(product).length>=buyerThreshold)details(product,2)
 }
 form.onsubmit=e=>{e.preventDefault();save(false)}
 if(old)form.querySelector('.erase').onclick=()=>save(true)
 return true
}

;
let refinement={}
function matching(r){
 const rel=relation(filter),q=rel?.q??searchText(filter),keys=sectionMatch(q)
 const sizes=querySizes(q)
 if(r.size&&sizes.length&&!sizes.includes(r.size))return []
 const list=prioritize(ids,i=>[i]).filter(i=>{
  if(saleStatus(i))return false
  const [b]=goods[i],price=r.size?itemRate(i,r.size):goods[i][2]
  return (rel?rel.accepts(i):!filter.trim()||searchMatches(i,q,keys))&&(!r.min||price>=+r.min)&&(!r.max||price<=+r.max)&&
   (!r.brand||brands[b]===r.brand)&&(!r.color||color(i)===r.color)&&(!r.material||spec[i][1]===r.material)&&
   (!r.size||purchase.sizeOf(i)&&stock(i,r.size))&&(!r.available||(purchase.sizeOf(i)?purchase.sizes:['']).some(s=>stock(i,s)))
 })
 return r.sort?list.sort((a,b)=>(goods[a][2]-goods[b][2])*(r.sort==='Сначала дешевле'?1:-1)):list
}
// Prefer a single change which actually brings back products for the current query.
function filterRemedy(values){
 const labels={min:'цену от',max:'цену до',brand:'бренд',size:'размер',color:'цвет',material:'материал',available:'условие «В наличии»'}
 for(const key of Object.keys(labels)){
  if(!values[key])continue
  const count=matching({...values,[key]:''}).length
  if(!count)continue
  const amount=key==='min'||key==='max'?' '+price(Number(values[key])):''
  return {key,count,title:'Убрать '+labels[key]+amount}
 }
 return null
}
function noFilterMatches(){
 const hint=filterRemedy(refinement)
 const action=hint?btn('unfilter:'+hint.key,esc(hint.title),'soft'):btn('refine','Изменить фильтры','soft')
 return '<div class="emptyCatalog"><h2>Нет подходящих товаров</h2>'+(hint?'<p>Без этого условия найдётся '+quantity(hint.count)+'.</p>':'<p>Попробуйте изменить несколько условий.</p>')+action+'</div>'
}
function refineBar(){
 if(!Object.keys(refinement).length)return ''
 return '<div class="strip refine">'+Object.entries(refinement).map(([k,v])=>btn('unfilter:'+k,esc(({min:'От '+v+' ₽',max:'До '+v+' ₽',available:'В наличии'})[k]||v)+' ×')).join('')+(Object.keys(refinement).length?btn('unfilter','Сбросить всё'):'')+'</div>'
}
function refineAction(a){
 const [k,key]=a.split(':')
 if(k==='unfilter'){
  if(key)delete refinement[key];else refinement={}
  slideOut();updateSearch();return true
 }
 if(k!=='refine')return false
 const options=(name,title,arr)=>'<label>'+title+'<select name="'+name+'"><option value="">Любой вариант</option>'+[...new Set([...arr,refinement[name]])].filter(Boolean).map(x=>'<option '+(x===refinement[name]?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>'
 const range=(k,t)=>'<label>'+t+'<input type="number" inputmode="numeric" name="'+k+'" min="0" max="9999999" value="'+esc(refinement[k]||'')+'"></label>'
 const list=matching({})
 panel('Фильтры и сортировка','<form class="filters">'+options('sort','Порядок',['Сначала дешевле','Сначала дороже'])+'<div>'+range('min','От, ₽')+range('max','До, ₽')+'</div>'+options('brand','Бренд',list.map(i=>brands[goods[i][0]]))+(list.some(i=>purchase.sizeOf(i))||refinement.size?options('size','Размер в наличии',purchase.sizes):'')+options('color','Цвет',list.map(color))+options('material','Материал или основа',list.map(i=>spec[i][1]))+'<label><input type="checkbox" name="available" '+(refinement.available?'checked':'')+'> Только в наличии</label><button class="cta"></button></form>'+btn('unfilter','Сбросить всё','soft'))
 const form=dlg.querySelector('form'),apply=form.querySelector('.cta')
 const note=document.createElement('p')
 note.className='filterNote'
 note.setAttribute('role','status')
 apply.before(note)
 const values=()=>Object.fromEntries([...new FormData(form)].filter(([,v])=>v))
 function refresh(){
  const r=values(),invalid=!form.checkValidity()||r.max&&+r.min>+r.max
  const sizeSelect=form.elements.namedItem('size')
  if(sizeSelect){
   const candidates=matching({...r,size:''})
   const requested=querySizes(searchText(filter))
   for(const option of sizeSelect.options){
    const s=option.value
    if(!s)continue
    option.disabled=!option.selected&&((requested.length>0&&!requested.includes(s))||!candidates.some(i=>purchase.sizeOf(i)&&stock(i,s)))
   }
  }
  const count=invalid?0:matching(r).length
  const hint=!invalid&&!count&&list.length?filterRemedy(r):null
  const edit=!invalid&&!list.length
  apply.type=hint||edit?'button':'submit'
  apply.disabled=!!invalid||(!count&&!hint&&!edit)
  apply.textContent=invalid?'Проверьте диапазон цен':count?'Показать · '+quantity(count):hint?hint.title:edit?'Изменить запрос':'Измените условия'
  note.textContent=invalid||count?'':hint?'Нет совпадений. Без этого условия — '+quantity(hint.count)+'.':edit?'По этому запросу нет товаров.':'Нет совпадений. Измените несколько условий.'
  apply.onclick=hint?event=>{
   event.preventDefault()
   const field=form.elements.namedItem(hint.key)
   if(field.type==='checkbox')field.checked=false
   else field.value=''
   refresh()
   apply.focus({preventScroll:true})
  }:edit?()=>{dlg.addEventListener('close',()=>{main.scrollTop=0;$('#q').focus({preventScroll:true})},{once:true});slideOut()}:null
 }
 form.oninput=refresh
 refresh()
 form.onsubmit=e=>{
  e.preventDefault()
  if(apply.disabled||apply.type!=='submit')return
  refinement=values();slideOut();updateSearch();main.scrollTop=0
 }
 return true
}

;
// Один шаг браузера соответствует одному возврату во внутреннем стеке.
let tracking=false
function rememberShoppingPage(){
 if(!tracking||mode!=='app'||deskMode)return
 const snap={page:route,work:workspace.snapshot(),itemTabs:[...productTabs],stack,y:main.scrollTop,x:main.querySelector('.strip')?.scrollLeft||0,query:filter,searchScope,refinement,
  tasteStep,tasteDraft,angles,positions,paused,expandedPosts,saveView:{owner:savedView.owner,tabs:savedView.tabs},libraryTab,itemRef,source,owner:shoppingKey,candidate}
 const armed=!!(route.startsWith("studio:")||dlg.open||stack.length||tasteStep||route.startsWith('success:'))
 try{
  if(armed&&!history.state?.armed){
   history.replaceState({base:true},'')
   history.pushState({...snap,armed},'')
  }else history.replaceState({...snap,armed:history.state?.armed||false},'')
 }catch{}
}
function startJourney(saved){
 const reload=performance.getEntriesByType('navigation')[0]?.type==='reload'
 if(deskMode)go('desk',true)
 else if(reload&&saved?.page&&saved.owner===shoppingKey){
  let page=saved.page
  workspace.restore(saved.work)
  for(const [id,t] of saved.itemTabs||[])productTabs.set(id,t)
  stack=saved.stack;filter=saved.query;searchScope=saved.searchScope||"auto";refinement=saved.refinement
  source=saved.source;candidate=saved.candidate
  tasteStep=saved.tasteStep;tasteDraft=saved.tasteDraft
  for(const [k,v] of saved.angles)angles.set(k,v)
  libraryTab=saved.libraryTab===1?1:0;restoreLibrary(saved.saveView)
  for(const id of saved.expandedPosts||[])if(posts[id])expandedPosts.add(id)
  for(const id of saved.paused||[])paused.add(id)
  for(const [k,v] of saved.positions)positions.set(k,v)
  if(/^(receipt|success):/.test(page)&&!purchase.find(+page.split(':')[1]))page='orders'
  if(['checkout','pickup'].includes(page)&&(!signedIn||!purchase.count()))page='cart'
  go(page,true,saved.y,0,saved.itemRef)
  workspace.resume(saved.work)
  const strip=main.querySelector('.strip')
  if(strip)strip.scrollLeft=saved.x
 }else{
  hash()
  if(mode==='app'&&!main.childElementCount)go('feed',true)
 }
 tracking=true
 rememberShoppingPage()
 window.onpopstate=e=>{
  if(!e.state?.base)return
  if(dlg.open&&dlg.dataset.parent)act(dlg.dataset.parent)
  else if(route.startsWith("studio:")||dlg.open||stack.length||tasteStep||route.startsWith('success:'))back()
  else if(route!=='feed'&&route!=='interests')go('feed',true)
  else {if(history.length>2)history.back();return}
  rememberShoppingPage()
 }
 window.onhashchange=()=>{if(!history.state)hash()}
 addEventListener('pagehide',rememberShoppingPage)
 addEventListener('pageshow',e=>{if(e.persisted)checkMember()})
 let t
 main.addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(rememberShoppingPage,140)})
}

;
// Состояние покупателя в локальной демоверсии.
const initialPrices=goods.map(g=>g[2])
function personalRead(name,fallback){
 try{return JSON.parse(vault.local.getItem(shoppingKey+'.'+name))??fallback}catch{return fallback}
}
function personalWrite(name,value){
 try{vault.local.setItem(shoppingKey+'.'+name,JSON.stringify(value));return true}catch{warnStorage();return false}
}
function currentProfile(){
 if(vault.active)return 'Ключ беты'
 return ({'0':'Яндекс ID','1':'Т-ID','2':'Сбер ID'})[vault.local.getItem(sessionKey)]||'Почта'
}
function nextDelivery(o,j){
 const waiting=j.book.packs.filter(p=>p.rows.some(r=>r.left))
 return waiting.sort((a,b)=>Number(b.ready)-Number(a.ready)||(a.index+Number(!!a.delayed))-(b.index+Number(!!b.delayed)))
}
function deliveryHint(o,p){
 return p.ready?'Можно забирать':o.created?'Доставка '+arrival(o.created,p.index+(p.delayed?1:0)):'В пути'
}
function orderSummary(){

 if(!signedIn||!purchase.orders.length)return ''
 const all=purchase.orders.map(o=>{
  const j=afterSales.journal(o),pack=nextDelivery(o,j)[0],claim=j.claims.find(c=>!['paid','rejected'].includes(c.stage))
  const rank=pack?.ready?0:claim||j.book.due()?1:pack?2:3
  return {o,j,pack,claim,rank,eta:(o.created||0)+((pack?.index||0)+(pack?.delayed?1:0))*86400000}
 }).sort((a,b)=>a.rank-b.rank||(a.rank===2?a.eta-b.eta:0))
 const {o,j,pack,claim}=all[0]
 const review=j.book.lines.find(r=>r.taken&&!feedback()[reviewKey(o,r.i)]&&j.remaining(r.i))
 const row=(pack?.ready&&pack.rows.find(r=>r.left))||j.book.lines[claim?.line]||j.book.lines.find(r=>r.voided>r.paid)||pack?.rows.find(r=>r.left)||review||j.book.lines[0]
 const status=pack?.ready?deliveryHint(o,pack):claim?({request:'Заявка на проверке',approved:'Передайте товар в пункт',sent:'Товар на проверке',pending:'Деньги в пути',dispute:'Спор на рассмотрении'})[claim.stage]:j.book.due()?'К возврату за отмену · '+price(j.book.due()):pack?deliveryHint(o,pack):j.title()
 const info=pack?.ready?o.address||points[0]:claim||j.book.due()?orderName(o):pack?orderName(o)+' · '+(j.book.packs.length>1?j.book.title(pack):'В пути'):review?'Оставить отзыв':orderName(o)
 return '<div class="ordersWidget">'+btn('receipt:'+o.id,pic(row.l.id)+'<span><b>'+esc(status)+'</b><small>'+esc(info)+'</small></span>'+icon('forward'),'quickOrder')+'</div>'
}
function listDates(o,j){
 return nextDelivery(o,j).map(p=>'<small class="eta">'+(j.book.packs.length>1?esc(j.book.title(p))+' · ':'')+(p.ready&&j.book.packs.length===1&&j.title()==='Можно забирать'?esc(o.address||points[0]):esc(deliveryHint(o,p))+(p.ready?' · '+esc(o.address||points[0]):''))+'</small>').join('')
}
// History is scoped to a signed-in browser profile. No attribution or shopping data.
const viewed = (() => {
 const suffix='.views08.v1', ttl=7*86400000
 const available=id=>Number.isInteger(id)&&goods[id]&&!goods[id].hidden&&bloggerReviews(id).length
 function key(){
  const id=vault.local.getItem(sessionKey)
  return signedIn&&id&&!deskMode&&accountKey(id)===shoppingKey?shoppingKey+suffix:null
 }
 function read(k){
  const raw=JSON.parse(vault.local.getItem(k)||'[]')
  if(raw===false)return false
  const now=Date.now(), ids=new Set()
  return raw.filter(([id,t])=>available(id)&&Number.isSafeInteger(t)&&t<=now&&now-t<ttl&&!ids.has(id)&&ids.add(id)).slice(0,12)
 }
 const open=()=>dlg.open&&dlg.querySelector('.views08')
 function change(fn,refresh=false){
  let k
  try{k=key()}catch{}
  if(!k)return
  const fail=()=>{
   if(k!==shoppingKey+suffix)return
   if(open())show('Не удалось сохранить изменения. Повторите действие.')
   else socialNotice('Не удалось обновить историю вещей')
  }
  if(!navigator.locks)return fail()
  return navigator.locks.request(k,()=>{
   if(key()!==k)return
   const rows=fn(read(k))
   const value=JSON.stringify(rows)
   if(vault.local.getItem(k)!==value)vault.local.setItem(k,value)
   refreshPreview()
   if(refresh&&open())show()
  }).catch(fail)
 }
 function show(error='',focus=''){
  let rows=[],k
  try{k=key();if(k)rows=read(k)}catch{error='История недоступна в этом браузере.';k=null}
  const list=rows&&rows.length?rows.map(([i])=>{
   const [b,name,p]=goods[i]
   return '<div class="vLine">'+btn('vOpen:'+i,pic(i)+'<span>'+esc(name)+'<small>'+esc(brands[b])+' · '+price(p)+'</small></span>','row recentRow')+
    btn('vDrop:'+i,icon('close'),'vDrop','Убрать из истории · '+esc(name))+'</div>'
  }).join(''):''
  panel('История вещей','<div class="views08">'+(error?'<p role="alert">'+error+'</p>':'')+
   (!k?(error?'':'<p>У гостей история отключена. После входа здесь появятся вещи, которые вы откроете.</p>'):
   rows===false?'<p>История отключена. Новые просмотры не сохраняются.</p>'+btn('vOn','Включить историю','soft'):
   '<p>До 12 последних вещей за 7 дней. Только в вашем профиле.</p>'+
    (list||'<p>Откройте карточку вещи, чтобы вернуться к ней здесь.</p>')+
    '<div class="vActions">'+(list?btn('vClear','Очистить'):'')+btn('vStop','Отключить')+'</div>')+'</div>','profileMenu')
  if(focus)dlg.querySelector('[data-a="'+focus+'"]')?.focus()
 }
 function action(k,n){
  if(k==='recent'){show();return true}
  if(!['vDrop','vOpen','vClear','vStop','vClearHistory','vOff','vOn'].includes(k))return false
  if(k==='vClear'||k==='vStop'){
   const off=k==='vStop'
   panel(off?'Отключить историю?':'Очистить историю?','<div class="views08"><p>Все записи о вещах в этом профиле будут удалены. '+(off?'Новые просмотры не сохранятся.':'Новые просмотры появятся здесь.')+'</p>'+btn(off?'vOff':'vClearHistory',off?'Удалить и отключить':'Удалить все','cta')+btn('recent','Отмена','soft')+'</div>','recent')
  }else if(k==='vOpen'){
   try{
    if(!key()||!read(key())?.some?.(([id])=>id===+n))return show('Вещь больше недоступна.'),true
   }catch{show('Не удалось открыть историю.');return true}
   source=null
   const y=dlg.scrollTop
   go('item:'+n)
   stack.at(-1).recent08={y,n}
  }else change(rows=>k==='vOff'?false:k==='vOn'?rows||[]:rows&&(k==='vDrop'?rows.filter(([id])=>id!==+n):[]),true)
  return true
 }
 function refreshPreview(){
  const rail=main.querySelector('.hubHistory')
  if(rail)rail.innerHTML=buyerRecent()
 }
 function sync(e){
  if(e.key===shoppingKey+suffix||e.key===sessionKey||e.key===null)refreshPreview()
  if(!open())return
  if(e.key===sessionKey||e.key===null){dlg.close();dlg.replaceChildren();return}
  if(e.key===shoppingKey+suffix)show('',document.activeElement?.dataset.a)
 }
 addEventListener('storage',sync)
 addEventListener('pageshow',()=>{refreshPreview();if(open())show()})
 return {preview:()=>{try{const k=key();return k?(read(k)||[]).map(([i])=>'item:'+i):[]}catch{return []}},action,show,prune:()=>change(rows=>rows),record:id=>available(id)&&change(rows=>rows&&[[id,Date.now()],...rows.filter(([i])=>i!==id)].slice(0,12))}
})()
function personalAction(a){
 const [k,n]=a.split(':')
 if(libraryAction(a))return true
 if(a==='account:saved'){
  libraryTab=personalRead('savedTab',0)===1?1:0
  // При открытии профиля предпочтём непустую вкладку. Явный выбор вкладки не переопределяем.
  const hasPosts=visibleSaves().length>0
  if(!bookmarks.size&&hasPosts)libraryTab=1
  else if(!hasPosts&&bookmarks.size)libraryTab=0
  return false
 }
 if(k==='library'){
  if(route==='account:saved')shelfContext().y=main.scrollTop
  libraryTab=+n;personalWrite('savedTab',libraryTab)
  if(route!=='account:saved')go('account:saved')
  else{go(route,true,shelfContext().y||0,0);main.querySelector('[data-a="'+a+'"]')?.focus({preventScroll:true})}
 }
 else if(viewed.action(k,n))return true
 else if(k==='switchProfile')panel('Войти в другой аккаунт?','<p>Сейчас вы вошли через '+currentProfile()+'. Корзина и заказы останутся в этом профиле.</p>'+btn('changeLogin','Выйти и выбрать аккаунт','cta')+btn('close','Отмена','soft'))
 else return watchAction(a)
 return true
}
function folders(){return personalRead('folders',[])}
function socialNotice(text,action='',label=''){
 const box=document.createElement('div')
 box.className='socialNotice'
 box.setAttribute('role','status')
 box.innerHTML='<span>'+esc(text)+'</span>'+(action?btn(action,label):'')
 const parent=dev
 dev.querySelector('.socialNotice')?.remove()
 parent.append(box)
 setTimeout(()=>box.remove(),action?3800:1900)
}
function saveCode(key){
 const [kind,n]=key.split(':'),id=+n
 if(kind==='item'&&goods[id])bookmarks.add(id)
 else if(['post','video'].includes(kind)&&posts[id])saved.add(id)
}
function restoreFolders(){
 if(!signedIn)return
 for(const f of folders())for(const entry of f.items)saveCode(entry)
}
function savedPage(){return libraryPage()}
let libraryTab=0
// Изменения цены и остатков доступны только для симуляции в выбранном профиле.
let watchData
function restoreWatch(){
 watchData=personalRead('watch',{enabled:[],discount:[],stock:[],events:[]})
 goods.forEach((g,i)=>g[2]=watchData.discount.includes(i)?Math.round(initialPrices[i]*.9):initialPrices[i])
 applyCatalog();checkWatches()
 for(const line of purchase.lines()){line.quoted??=line.unit;line.unit=itemRate(line.id,line.size)}
}
function showWatch(id,focus=''){

 const controls=(key,label,demo)=>{
  const on=watchData.enabled.includes(key)
  return '<button data-a="toggleWatch:'+key+'" aria-pressed="'+on+'" class="watchSwitch'+(on?' enabled':'')+'">'+icon(on?'check':'plus')+esc(label)+'</button>'+
   (on&&!skus[id]?btn('tryWatch:'+key,''+demo,'soft'):'')
 }
 const sizes=(purchase.sizeOf(id)?purchase.sizes:['']).filter(s=>!stock(id,s))
 panel('Уведомления о товаре','<p data-watch-item="'+id+'">'+esc(goods[id][1])+' · '+price(goods[id][2])+'</p>'+
  (!skus[id]&&watchData.discount.includes(id)?'<p>Цена уже снижена на 10%.</p>':controls(id+'-price','Сообщить о снижении цены','Снизить цену на 10%'))+
  sizes.map(s=>controls(id+'-'+s,s?'Сообщить о размере '+s:'Сообщить о поступлении','Вернуть в наличие'+(s?' '+s:''))).join('')+
  '<small>В этом профиле. Цена меняется и в корзине. Стоимость оформленных заказов сохранится.</small>'+btn('notices','Открыть уведомления','soft'))
 if(focus)dlg.querySelector('[data-a="'+CSS.escape(focus)+'"]')?.focus()
}
function saveWatch(next,action){
 try{
  vault.local.setItem(shoppingKey+'.watch',JSON.stringify(next))
  watchData=next
  return true
 }catch{
  dlg.querySelector('.watchError')?.remove()
  const error=document.createElement('p')
  error.className='watchError'
  error.setAttribute('role','alert')
  error.textContent='Не удалось сохранить изменения. Повторите попытку.'
  const control=dlg.querySelector('[data-a="'+CSS.escape(action)+'"]')
  control?.after(error)
  error.scrollIntoView({block:'nearest'})
  return false
 }
}
function watchAction(a){
 const [kind,key]=a.split(':')
 if(!['watch','toggleWatch','tryWatch'].includes(kind))return false
 if(!signedIn){beginAccess(a);return true}
 const [num,size]=key.split('-'),id=+num
 if(kind==='watch'){showWatch(id);return true}
 const on=watchData.enabled.includes(key)
 if(kind==='toggleWatch'){
  const enabled=on?watchData.enabled.filter(v=>v!==key):watchData.enabled.concat(key)
  if(saveWatch({...watchData,enabled,baseline:{...watchData.baseline,[key]:goods[id][2]}},a))showWatch(id,a)
  return true
 }
 if(!on||skus[id])return true
 const previous=goods[id][2],isPrice=size==='price'
 if(isPrice&&watchData.discount.includes(id))return true
 const next={...watchData,enabled:watchData.enabled.filter(v=>v!==key)}
 if(isPrice)next.discount=watchData.discount.concat(id)
 else if(!watchData.stock.includes(key))next.stock=watchData.stock.concat(key)
 const text=goods[id][1]+(isPrice?' · Цена снизилась с '+price(previous)+' до '+price(Math.round(previous*.9)):size?' · Размер '+size+' снова в наличии':' · Снова в наличии')
 const time=Date.now()
 next.events=[{token:'goods-'+key+'-'+time,time,id:'item'+id,size:isPrice?'':size,text},...watchData.events].slice(0,60)
 if(!saveWatch(next,a))return true
 if(!isPrice){
  unavailable.delete(key)
  try{vault.tab.setItem('demo.unavailable',JSON.stringify([...unavailable]))}catch{}
 }
 restoreWatch()
 writeShopping()
 go(route,true,main.scrollTop,0)
 notices.show()
 return true
}
addEventListener('storage',e=>{
 if(e.key===shoppingKey+'.watch'){
  restoreWatch()
  if(icons&&dlg.open&&route.startsWith('item:')){
   // Обновить карточку под панелью, сохранив саму панель, прокрутку и точку возврата.
   const id=Number(route.split(':')[1])
   const choices=main.querySelector('.productBody .choices')
   if(choices)choices.outerHTML=sizesFor(id)
   const unit=main.querySelector('.productBody .unit b')
   if(unit)unit.textContent=price(goods[id][2])
   const footer=main.querySelector('.productBody footer')
   if(footer)footer.innerHTML=addButton(id)
  }
  const item=dlg.open&&dlg.querySelector('[data-watch-item]')
  if(icons&&item&&!sheetExit)showWatch(+item.dataset.watchItem,document.activeElement?.dataset.a)
  else if(icons&&notices.visible())notices.refresh()
  else if(icons&&!dlg.open)go(route,true,main.scrollTop,0)
 }
})

;
let timerId=null
const $=s=>document.querySelector(s),main=$('main'),nav=$('nav'),dev=$('#device'),dlg=$('dialog'),menu=$('#menu'),mirror=$('#mirror')
let icons,stack=[],route='feed',mode='',likes=new Set,saved=new Set,following=new Set,comments={},filter='',tips=false
const icon=k=>icons[k]||'',img=(s,c='')=>'<img class="'+c+'" src="a/'+s+'" alt="">',esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),btn=(a,t,c='',l='')=>'<button data-a="'+a+'" class="'+c+'" '+(l?'aria-label="'+esc(l)+'"':'')+'>'+t+'</button>',ico=(a,k,l,c)=>btn(a,icon(k),c,l),price=n=>n.toLocaleString('ru')+' ₽',ids=goods.map((_,i)=>i)
function animate(el,dir=1){if(!reduced.matches)el.animate([{transform:el===dlg?'translateY(35%)':'translateX('+dir*15+'px)',opacity:.72},{transform:'none',opacity:1}],{duration:195,easing:'cubic-bezier(.2,.8,.2,1)'})}
// Keep image recovery local to the failed media, without rebuilding the feed or results.
function catalogTile(catalog,card){
 return catalog?'<div class="catalogTile">'+card+'</div>':card
}
function recoverablePhoto(im){
 return im.closest('.mediaBox:not(.inlineClip),.catalogTile')
}
function retryPictures(box){
 const stamp=Date.now()
 // A fresh URL makes WebKit retry even after successive errors for the same file.
 const source=value=>{
  const url=new URL(value,document.baseURI)
  if(url.origin===location.origin&&/^https?:$/.test(url.protocol))url.searchParams.set('retryPhoto',stamp)
  return url.href
 }
 const scope=box.closest('#results')||box.closest('.entry')||box
 for(const im of scope.querySelectorAll('img.imageMissing')){
  im.classList.replace('imageMissing','imagePending')
  const host=recoverablePhoto(im)
  const action=host?.querySelector('.retryPhotos')
  if(action){
   action.setAttribute('aria-busy','true')
   action.textContent='Загружаем…'
  }
  im.loading='eager'
  im.src=source(im.src)
 }
 for(const avatar of dev.querySelectorAll('[data-avatar-src]')){
  const retry=new Image()
  retry.className='ava'
  retry.alt=''
  retry.onload=()=>{if(avatar.isConnected)avatar.replaceWith(retry)}
  retry.src=source(avatar.dataset.avatarSrc)
 }
}
dev.addEventListener('error',e=>{
 const im=e.target
 if(!(im instanceof HTMLImageElement))return
 if(im.matches('img.ava')){
  const person=im.closest('[data-a^="author:"]')
  const name=person?.querySelector('b')?.textContent||authors[Number(person?.dataset.a.split(':')[1])]||im.alt
  const avatar=document.createElement('span')
  avatar.className=im.className+' initials imageInitials'
  avatar.dataset.avatarSrc=im.src
  avatar.setAttribute('aria-hidden','true')
  avatar.textContent=name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase()||'•'
  im.replaceWith(avatar)
  return
 }
 if(!im.matches('img.photo,.pic img'))return
 im.classList.remove('imagePending')
 im.classList.add('imageMissing')
 const box=recoverablePhoto(im)
 if(!box||!im.matches('img.photo,.catalogTile .pic img'))return
 const catalog=box.classList.contains('catalogTile')
 let retry=box.querySelector('.retryPhotos')
 if(!retry){
  retry=document.createElement('button')
  retry.type='button'
  retry.className='retryPhotos'
  retry.addEventListener('click',()=>{if(!retry.hasAttribute('aria-busy'))retryPictures(box)})
  if(catalog)box.append(retry)
  else box.insertBefore(retry,box.querySelector('.goodsLayer'))
 }
 retry.removeAttribute('aria-busy')
 retry.textContent=catalog?'Повторить':'Загрузить снова'
 retry.setAttribute('aria-label',catalog?'Повторить загрузку фото товаров':'Загрузить фото публикации снова')
},true)
dev.addEventListener('load',e=>{
 const im=e.target
 if(!im.matches?.('img.imagePending,img.imageMissing'))return
 im.classList.remove('imagePending','imageMissing')
 const box=recoverablePhoto(im)
 if(!box||!im.matches('img.photo,.catalogTile .pic img'))return
 const action=box.querySelector('.retryPhotos')
 if(action&&document.activeElement===action)box.querySelector('.card,.reveal')?.focus({preventScroll:true})
 action?.remove()
},true)

function pic(i){if(localLooks&&goods[i])return '<span class="pic"><img alt="" src="/loreco-beta/app/previous/a/'+esc(goods[i][3])+'"></span>';if(edition[i])return galleryPic(edition[i].photos[0]);if(skus[i]?.photo)return '<span class="pic"><img alt="" src="'+skus[i].photo+'"></span>';return seedPic(i)}
function seedPic(i){if(i>=14){const cell=i===14?15:i-15;return '<span class="pic"><span class="pack17"><img alt="" src="a/products17.png" style="left:'+(-100*(cell%4))+'%;top:'+(-100*Math.floor(cell/4))+'%"></span></span>'}let [,,,f,n,style]=goods[i],x=n?((n-1)%2)*-100:0,y=n>4?-100:0;return '<span class="pic"><img alt="" class="'+(n>2?'crop':n?'duo':'')+'" style="left:'+x+'%;top:'+y+'%;filter:'+(style||'none')+'" src="a/'+f+'"></span>'}
const person=i=>btn('author:'+i,img(faces[i],'ava')+'<b>'+authors[i]+'</b>','row'),brand=b=>btn('brand:'+b,brands[b]+icon('forward')),grid=(arr,catalog=false,wrap=(i,c)=>c)=>'<div class="grid">'+arr.map(i=>wrap(i,catalogTile(catalog,btn('item:'+i,pic(i)+(catalog?'<small data-mark="'+esc(brands[goods[i][0]])+'">':'<small>')+esc(brands[goods[i][0]])+'</small>'+goods[i][1]+'<b>'+skuLabel(i)+'</b>','card')))).join('')+'</div>',head=t=>'<header>'+ico('back','back','Назад')+'<b>'+t+'</b>'+ico('cart','cart',copy.cart)+'</header>',postLink=i=>btn(isClip(i)?'video:'+i:'post:'+i,(!isClip(i)?'<span class="ava">'+scene(i)+'</span>':icon('play'))+posts[i][2],'row')
function tools(m){pending=null;stopMedia();stopMedia=()=>{};main.inert=nav.inert=false;mode=m;mirror.hidden=m!=='fig';main.hidden=nav.hidden=$('.status').hidden=!mirror.hidden;document.querySelectorAll('.tools button').forEach((b,i)=>b.classList.toggle('on',i===+(m==='fig')));dlg.close();main.querySelector('video')?.pause()}
const twins={'feed':'13:289','item:0':'13:384','item:1':'45:5426','brand:0':'23:3649','author:0':'56:13725','account':'56:15261','catalog':'23:3609','video:5':'45:5424'}
for(const [tab,node] of Object.entries({posts:'56:13725',shop:'56:13798',sets:'56:13871'}))twins['author:0:'+tab]=node
function start(deferFeed=false){let target=mode==='fig'?Object.keys(twins).find(key=>twins[key]===selected)||route:'feed';tools('app');clearInterval(timerId);menu.innerHTML=[['feed','house','Лента'],['interests','filter','Мои интересы'],['insights','info','Как меняется лента'],['video:5','content','Ролики'],['catalog','bag','Каталог'],['people','people','Авторы и бренды'],['account','user','Профиль'],['reset','return','Сбросить данные']].map(([a,k,t])=>btn(a,icon(k)+t,a==='people'?'mobile':'')).join('');if(target==='feed')stack=[];if(!location.hash&&target==='feed'&&(preferences===null||showSurvey)){
   tasteStep=0;tasteDraft=validAnswers(preferences).map(a=>new Set(a))
   target='interests';showSurvey=false
   history.replaceState(null,'',location.origin+location.pathname)
  }
  if(!deferFeed||target!=='feed')go(target,true)}
// Размер панели зависит от прокрутки. При навигации меняется только точка отсчёта.
let navScrollY=0
function scrollPosition(){
 return Math.max(0,Math.min(main.scrollTop,main.scrollHeight-main.clientHeight))
}
main.addEventListener('scroll',()=>{
 if(!dev.classList.contains('mediaPage')||dev.classList.contains('dark')||dlg.open||main.hidden)return
 const y=scrollPosition(),delta=y-navScrollY
 // После смены вкладки браузер присылает scroll и для программного сброса в начало.
 if(!delta||(y>0&&Math.abs(delta)<(delta<0?16:10)))return
 navScrollY=y
 if(delta<0)nav.classList.remove('compact')
 else if(y>70)nav.classList.add('compact')
},{passive:true})
function updateNavigation(k){
 nav.classList.remove('compact')
 navScrollY=scrollPosition()
 if(k==='studio')return workspace.nav()
 if(nav.dataset.studio){nav.replaceChildren();delete nav.dataset.studio}
 if(!nav.childElementCount){
  nav.setAttribute('aria-label','Основная навигация')
  const tabs=[['feed','house','Главная'],['video:5','content','Ролики'],['catalog','','Каталог'],['cart','cart','Корзина'],['account','user','Профиль']]
  nav.innerHTML=tabs.map(([route,symbol,label])=>btn(route,symbol?icon(symbol):'<img width="25" height="28" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAATAAAAFaCAYAAACZlAHPAAAdjElEQVR4nO2d33ETyxLGB8rvLBGwjsAiAsQrLzavvFiOADsCyxHYRICIABOBRQSIBGAdAXsj4FZzek7NEStp/8zsdvd8vyqVZK6vz2p35pvunp7uJz/evXEAbFE450p+0ecX/N70clufd1Hza/tzFfz8yD8Tm+B3AGjkqPmfQQaQOM34/UXwcxsx6kPfv+uFbMMCR+8QN/AHCFgekDjNnXMnLFJeqDRA1+r4+kO8qNHrK1tu9BlkxBO4kOYoeNK/4kmvSayG4kVtzaJG78AwsMBsMA8Ea9tSyYmi4R6QiEHQjAIB0ztRz1i0zjKysPoQClrFIvaF3xFHUw5cSD2QSC2cc6eZW1kxuWcxo3eImUIgYDosrXOIVnJWzrlPcDN18XTqCwCNkFjdOud+Ouc+QrxGgazbh+Ce084tEA4ETJa1dcmT6IE/I7Y1PiWLGQnZZywesoGAyZgw1zxhyOrChJHDWWCVkagBYUDApmMeTI4lrC3xiwy5lRAyYUDAphMuesHa0gWETBgQsPGAcNkBQiYECNg4g52CwRAue0DIJgYClo6Cg/PfOBgM7AsZLVRIvxgRCFgaKAUCwfn8OOPnTgsXGAEIWFxKdhUpHQLClS9LFjKEDBIDAYuHz+XCoAUEFrMRgIANZ8ZxLlp1AWgKJ3wLCjOCiKCczvDBSSusRWouP+Nr1ldc0tkFdev9+/bnJsqGz772/rOtGvz+3QplsMjdTH0xlkA1imG7ThbcRV8jywvUJhAtKY1FfClsX7dfM3R/37YQfNACCFh3Trn0SqFYrL4HojW1UPXBl8oOa/xromIRQw3/gUDAunHLbqMWtuvDaxSrNnjLzBd71JKLBZdyIIiBtaNQUlqlDkom51Rl1Mfq6DuHXZikF4L0eYJXU1+IVmCBtd8Ol7qq1zxxqZoo+iX+jQYxW7NLiWfXEaRR7GfOu0el0EH/2jl37Jy7MO4iDqHimGV4r6QF0CWPM9FAwA6XGJYUrK85ZvKcJyREq5+YkZC95M9SkG7piwQCtjs2QWkS0qyt53xtEK3hbNgaO+YYlASrDCLWEQjY3ywFHcb1ro+3tkB8SLjuBLmXELEOQMBkitdqK7YFxr/vUwoZRKwlEDBZ4iVlAuXOSoBrCRFrAQRMhnj5GBeESxZ3/FymCvZDxA4AAZtWvPyREsS45FIFwf5qwpLkknbDxZC7gE0pXne8le+zx4FsKhaxKY7+zAxXPRlEzgJ2OpF4bdjiovgK0iF0LnpTWGMLATFaceQqYOVEcQ1vdcFd1M1U1hiJJ7ofZS5gPjBajDzgvdUF7LDk5zqmNUauJIL6GQvY2K2vyNqC1WUXv4M8Vm2vQuARt8nITcBuRy5+51doxLpsU/EiRSGCMaAF+Hak/5ZochKwyxGLEdacHoFidXlxNeIzXzjn3rvMyUXAyhF3cPxqjPSIPFmOGOtc5h4Py0XAxooZ+GA9sunz5o6TX1NTCKuaMjo5CNhYq9SGLS+IFwgridQjFEN87zLFuoCN5Tr65FQE68H2DuXFiLX1s+NpBq5jaiBeYB/3I4hYkasraVnAxnAdIV6grTuZOrB/JrhpSTKsCtgYrqMP2EO8QNvAfuoUi2uXGVYFLLU5DfECfb2ClGdw57mdlbQoYKn7/yFVAgwhdZXX25wC+k+NrnIpQdVUMIQ6sfVecKmoLHhq0PoqE4sjDmWDoVSJ42FnLhMsCViZ2Pqi2AXONoKYQf1U8bCZywRLArZIaH2lXjFBnqSKh5UuE6wIWMnuYyqosgTiXiA29UiZ+maxImCnCVed5YjF6kB+rBNULtm4TLAiYKnqfMF1BGMQu8FL5TLBgoCl3Hkk1xGA1JDgfIj49764TLAgYKl2Hlc5meJAxK5kHUkMVy4TtAvYPJH1BdcRaA3o37iM0C5gqXYeP+QURwBiuB/YGOQuJ+tLu4CViQ6uViN2lwGgKaDfZ/zd5dh3VLOAvUr0d7MywYFIrjqcua15syk78SKe/Hj3xinlW4IjE75lPABSWAR5jrNgnG54t/E+57JOR04n4cOMCawvII1VbnGtHFzIFKfts9p+BsACWgUsxe4jGtECoAyNApbKfYyZCQ0AGAGNAvYqkfWFvC8AlKFRwFLEvz4l+JsAgMRoFLDYR4fI8kL8CwCFaBSw2PEv1LgHQCkaBSw2cB8BUIpGAYsZbKcMZlhgAChFo4DFrNEF8QJAMRoFLGbAPZvKlQBYRKOAkeigciUAQKWAoXIlAECtgMWoXEl19GF9AaAcrQLmuIBbHyuKhA/WFwAG0Cxg3pJC5UoAMkW7gDl2BY9ZyO630iz8MaEL/h0cGQLAEForsjaBypUAZIYFCwwAkCmWLDAAQD+KrdeuGHIlrYEIBAwAW5TBuxekFw3/Fv5eV6qgM9Ijv09yLA8CBoBcmgTnxZa1VLawnlJcF73mW/++5tfXsQQNAgZAenYJzrMdFlPsop1jMQ9ErWIRu0lZrl1zY1sArLpo1lhz3b3oWQIQMJAzUl00q1RskUUTMggYsEAuLpolIXsdw7VEDAxIAy6afUrn3E8+CjjoXDIEDKQkFBu4aGAbErDFEGsMAgZiUPDuE4nRCXeO8sIEwD5onHwLzjJ3AgIG+jLnLulnCVrdgbwonHOf+7iUEDDQdaCRyX8O0QIJIAFzXUQMAgbacs7FIOEWAjEihmoU4BAkWB85dwfiBcYSsfdtfhEWGNgHCdYD3EUwAWTtfz90phIWGNjHNcQLTMjnQ3l+EDCwCxo4l1NfBMiagsMXO4GAgX3WFwAS0nXea4uB+VpDBSdGhpnc5Z7iat5nTla+IyPgOgJJQf0vTfNaymHuOU+YU34futu1Sl2HKAN+T30BAATcc1tEES6kP3pC/u0v3um6DayuoSz4eAK9AwDSUPNu4VtuW/iEXy/532LW/zprqAA7ugU254TIsxFziuhGoh9kdx6aBgwAjO+3eqjJR8nx1BjGxJoPfo9qgRX8BbyltRg5IZKsPCRgdmdQmRNgmis2DNp0KKpY6G4ihppGEbCS3UJf92cqESnY6gPdV7tjdgMQSwSeJbuNff5/JHxDOU/tQsY0GWPxl+kJei0EM369CDZbsFuZDyu2poYmp1IIqS81L6x1bAHzrqLE5MeKvzRIw2yrFpj/GdjiOII1XrBXNsQjW3CTkCgCVnCi2aXwWBPtjoBpLLZXLGiw1vK2vjy3Aw2dfz2qoQLmUyE0rLYQMBlsV26NkfcHdO3mnw78W/+6kUcG3cUm2uyWgHFoqi7gXU6y1CBqMtlE/Ft0YiaGdb/uI2CzNqfEDd98kOb5bLZWZT9IQ1HTNOasUQn7W6d9BOyS/VdtIA1AHzVba6HFVm6JGhJt8+XPs28rYAULl6TUiC58nfoCQBT8wf37hOdoQTNlREMgxmbOn65XRy1/8bPyHaS9VR2BaryVdtcgaLDQ4jGLKGC+UfEQ/vQUfdpCvLSXFParNsgDL2a0zf48OFSMMTAMcttjMSSRNeTkaQvx0h44hfWVdxzNHzo+5ioJdJwFY6I7sc4wlxFDUTstMCvi5XzGLgC80+mts2MWNohZpPLOE1T6bRSwwpB4+Z0sALap2LWEmHVz/Vq1O9tzoHuRWsC0ZNa3AQMS9BEzVPPdzV1PK+oyQZ+FvwRsGTHAJgGqow1AFyqeB8csaDGrilph2cHQKTiLIUn+aHgWsuRT4pagXSgcIwKxmsxcG/JOYrFiQ2ETWK1hwnHKAqZ1KGBD6/SoaAIAQKSy6FqTuk3hXUhfp94ScB9BqriqT8uAeylEwCyuJgjgg5T4Wu8I+k8sYN6/twSa24Ipgv4kaBh3IwuYNdeRQBs1MAXkUkLIRhYwOvRqDVSfABKEDK7lCAKm+aB2EzRgUMAQSIBcS+SSJRYwa/WTELwHUoP9ELLIjNGZe2zgPgLJQka5iXArIwqYtUx1WGBA+gaTj4+BgVgTMBQvBFrwqRdYcAcKmKWAt6XvAuxTcZAfaRcDBMzSjcNqBjTiS/lg/GZugQ1tmAnA1NYYYmMdBczSrp0lMQZ5x8YseUbJXcjaiHhZ+B4AVNyAxLeKAwfywCycHYR4AUvU3EGJXuCAgFkIHsJ9BBYhKwwu5Q6ODBX/wwMeB18umI6gnfgOyfzuj6WVB55R+E6v/wUhACxEuwP8nw2eXY4iYL79mOa6YI9TX4BBZjwmTvizF6q+eGE7VFd+w6/v/G7BQ4gVF7vlDj8gEDBvhWkWMMTAhjNnoToNrKwpmG1ZGt4y+8JilrOVdsUW6/XUFyKBsKkHDdZfTi8vMx/YfSgCwUrZPSaFNbJmQbOwAdU33eLaZU4oYI47cmu1whDobM9coWjtomYR+5Shq7ng/ozZsl1OR3O9IojXfgpesX/xQnVpQLwcf4cFf6ef/DmX3o0rPkeZLdsCRiY5Ykn2rK2PPLmXRkRrF2XwXdt2jrYiYrXLkG0Bwza2LeF64JcFV7ErCxYyzWGRLiJ25TKkqSKrZjcS/Fe4rE/crvfDskW2ytGdbBIwuJE6ockJ4drNPAPXcpWbiDUJGNxIncF5mpwQrvau5bVRt3qVU0meXU094EbqgFIhvnFwHnRjyfeOBM3id7txGQsY3EjZFHwu7t6wOzTmrqVFt3KZQ5LvLgGDGynb6iIX6GzqCzGEzyOzZo1dWM+P3NcX0kKFCmtW1y2vqhZjN1KssVtD97fmKhZ1jgJm3vxUNrkoXoMqBOm55HttxaWsuJludgKGHosyWBibUJoWDCsu5dpqUH+fgBGwwqYPxH405NJoouB7f21oLK1dZgKGQP40WJs8FhYRC1xYi4cdEjBLLdc0iZfFHTHNWHHjK2uZ+ocEDHGwaWIvqHsuj5mR85T3lkJDhwSMgBs57llG7RPEMlae0YUVV7KNgMGNTI+ViZEDFp5VbcWVbCNglPUN0mFhQuSGhWd2b2FXso2AUWsrkAYLEyH3Z6c5xeVCuyvZRsAq7V9SMHQgG+KlF+0iVjnnPjjjAkZgJzI+dOYOu436mfGz1MqdZgOlrYBhJzJ+ciTONdrKE9OadFxrrqffVsDUKrRAzhUPdrB/UdKafLzSaqS0FbDHxNeRU8yETHZgk1vFMc0rZ1jAqBkqiHNESGvAF9h+xmuNaRWwwMbjWvHqDNpTKg4R3DhlYBdyvLgXgvb5cKm05PdamxXWVsDAsBUZXYPyQ2sdt09OERCw9MB1zLumm8YdydopAS5ketdR69Y6GM6ZUlfyg1PCkx/v3rT93d9ONk+cvBXYQhG8fdQcM6n4zGxYP65quB9l8P6CO4nPlLpabaH78FKTVeP+eR4/NTyXo6kvwHggtzQqWF+5mkEXy7yp16jf9SpZzE75XfzE6QB9t/fKdvhqfs7irUdYYOkGraUyRGt2K9YjWRILFjPxE6gDx8pCMXPOaRMNgvhp0JoHFFKz1fCcm6Pej+gGrbiX4TF/1jTxd6EtoL/W4PZCwNJYXwsDwnXM6R+1gCYUr5W5YLssGnpp4oMTDgQsPtpW2pAVB5ynFq4mIVsGFplWtFnmKyccCFhcNK6yXiBes7Uj2V3zFtlb4ddpZXxU0jPzIWB5r7COq2O8lD5Qt7jnaxZvIRgYI1+cYCBg8fCpANoK2V0Jcxe7dtbRVgZGmxV27wQDActzZfUuo4XaZN6CrJSd0NBCJbnYIQQsDpp2Hr14iR2UPdjwd9IiYmfKknW/OKFAwOLwyukSLy0T3ep3Kzg7XwtrJxQIWBw0lMvRNMFz+I6a6sOtpcZJIWDDmSs486hpYufyXQtlwfy1EwgELI+ArNa8qb5U/J1FWg0BdN5TC1+dQCBgw5F+4PjKWMC+LRsFx48WioL5aycQCNjwFVTyAFwZSZXoy53w718o6s6+kWjRQsDsWl+VwiTPFNwId581uZEbJwwI2DAkB2G1ZtinytiXipb8QQICZoiZ4N3HlfQjIBPEb6Sem9S0G7l2woCA9UfyoJMevJ7qnki1SE+cDr47YUDA7MUulsJjPlNRCS7QJzmWun0PRS0CELD+zIQOMFWNSUfmTtoEFDyWVMTBIGD9kNo5x7c4A83UQq0wbekUYoCA9UPqYEPs6zBS88K0FAR4dIKAgNkJunbt05grvuehNKQuituIahcIAbMz2MTWbBKIRDdS4pgSvxMJAbMx2GrBeU4SkVgeRmpO4TairHwImH7xckJdIslIdCMpkA8R6wgErDsSdx/hPtooDyNxcWxCjPUKAbMxyKRZExqQeNTqmdPBxgkBAqZ/kNWSTHpFiMsqF7o4NiHmvkHAuiMtTiFmNVSINMtVYniiCQiYYqQJmLRJqAlplqu0sSX+vkHA9CNmMClEmvWqxQITAwRM/yop6miHMqTdOy0C9uiEAAHTj5h4hEJgvSofcxAw/RYYJqEdpI2tXUDAgL3BpBCIv3IgYAAAtUDAAABqLVcIGABALRAw/WgJ/EpES9oC2AEETLH5DMyJP8ZWRyBg+pE2CTUBC0w5EDD9aQsvpr4AxUi7d7DAOgIB0y9gWkqwSATWq3IgYPpXSUzCYf09JSFtbIkHAqbfApM2CTUhzXrVImCFEwIEzEYJFlhh3SklTUShi+MuxNw3CJiNQXY69QUoRGInbFE9FzUAAbMxyOBGdufMyUPi4tiEGIsfAmajGcRcklmvBImiLy08IR4ImI1gayF0QkrlXKDgaxKvZ04IEDA7g+391BegCInuo8QxtQsx4g8BsxUHEzOwhMdvIGDDQAxMOVJbmcEKO8y1k4nERXEXYhZKCFj/1VJaIJ+4lDS4hFoOEmOFteBFsQkxYwwCZsvkp4EFK2w3C0nuj/CxtA8x9xAC1p8vTiaXkgaYIErB7uO900XhhAABs7dqFoIn6pRIvidfnS5mTggQsP6shcbBvKskMdYzFWd8T6TmFEpdDEVbXwQEbBgrJ5eP0gbbRNA9uHVy0RS8F2V9ERAwm3Ew6TGfMbkVHhOUPIZEZ+ETEDCb6RRhQD/nXclLwa6j47GjLYA/c4KAgA0fgJLdSGIpbdCNxEy46+gUipeTNpYgYPZdAIoBfRbuRsWm5O8snU9OH6UTBATM9m5kOOgepA2+zL9rpTCAT8ACM8gHJx8tEzuX73jj9DF3woCAxeFOgRWmbYJb/26wviIAActvN8lPdHGDcQAzZeK1ElgUsw0nThgQsDwDsjTRvxlJsbhUJl5a3UcncdGDgMV1CdYKXV+tGfs+w/5W2fWvlVpfBQTMPhpX1gVbYxKrlO4LJn9j60sbGseIkyheBAQsLhqtsDBv6qNwV6zka9TmMmofH2J7j0LA4qN1hfXW2E8+Q1kKLBH0TfjRoENcOL3MnEAgYPHRvMqGx48eBFhkXrh+8jVpinVZ2XkU3bYPApYGzSutpwwsss8jWj4Fx+NIQH8ZEC4LlvkrJxQIWBoq5QN2mzO2xn4FYhbTMis5IP85EEyRK35PloqtLyd5g+fJj3dv2v7ubyebJ04WBcdsJMWSUiTwbthlfuRJWgfvIWXwXnJSpO8SZMHC2gXdi5dKTmrs4qfUcXw09QUYhgbslZKqCENjI5aspdjcKBevmVTxIuBCpuVe0REjkCZwL71e3CHOnWAgYOME9DWvwCDvOOiZEwwELD21kV1J0I0b5YF78e4jAQEbh3s+dwjy4M6A6+g0HPaHgI2HhRUZ5OM6Og2bMxCwcV3J14iHmcbSM55Ldx8JCNj4qzOlVgCbXBmyss+dAiBg47My5GKA/2bbW4h7hcfIxAMBmwZLgx3YW5ROnRIgYNO6G3QMB+hmYzBN5tIpAQI2fcDXSswkR+jZvXW2ONcQvPdAwKYFIqaXyuizWzpFQMCmx+pEsIzVZ3auyfoiIGAysDohLGL5WS2dMiBgcrA8Maxg+Rmda7O+CAiYzAmC3Ul5bLgwoUXxUml9ERAwuRU8kScmh5WhI0JmrC8CAiaXC2PJkZotE+s13ZZOKRAw2eQweaTXcbvJYIyVTimWBKww7L5Yjr1IJBc3vtRQ82sfEDBdEwpFEdNzl9GCca193kDA9HU5ushkck1xf9/yPc7BZT/XUnEiFwFT68f33BGz7t6MXfL7OKMOUoXmwL1VAXvh8qFiSwzWWJzD2G8zsbpC19HEgm9JwKiDSm74AL/1nbIU3PC9y8XqCmt9qSmXk5OAiW9AkIia3QFygeBWHmbN92qZmdXl2OoytRH01NjDsR7Ib+NWHvMkBf9lzbFDq2cZ23BrxXW0KGBqGhGMdJ6SXhCy/wpXzvdjKb3Ldh+sCZi5BxRh4uboWtbBbm3uwuXDKxS4N8dTgw8q11hYG9fS+q5lzcF5/11zFy7HLuNHZxRrAuasrjQRqNgqOQ7yyCwEsWsOTNN3ep5pcH4XFBN+sBb3Cnny492btr/72+nhbYbb40Pc7lMtnZi3XMQvXKcLgtXMZ+thFasCVmd0ni12Lt2cBW0maFe3ZqHyggXXsN2O46UzjlUBCw9AY3Xuz5yF7ITfx0gWrvnZkVB9Z7FChdpuLHMJpRw5u5A79C3zvJ+hrBusHW+Z0fszvs/e9dx+36YKRMoLVc1C5a0sPKthLHMRL+sC5ifSA8fEsIrHwd9HuHHyWOYkXlZ3IXdZYuaykAHIWbxyETDPJVtjZk7iA5CzeOUmYI6Fix72T07uQ9Ir0M5truKVo4CFLNgi82JGP8MyA1ooeNyaT5XINY2iLxUHqL/yO3bFgDRKTlKducyBgB0GggYkMWPxKqe+EG0uZK4Tt2T38iO7m3A5wVRc8o46xt0/VNbzwFIK2mLLQvvC78j8ByniXbcWughNaYFhYu4XNDLrf/E7BhqIxZytLoypv6ngQsbnLHA36R3mPujLrfVyOEOBgKW3zCBkoK/VlXWKRGwL7LHD74LmnDO4AaBNrIvGSvYpErEFjCwJMLy070dBdbaArIY0sLoSChiVPAHDISsMW+EgdBcfuMIsxkQ3HrvGwLATGbfMDyyxfPFjgF44k9uPTdezkKgBFQ/T3WLAwedOIRkIV3/+GFRdBYyO04C4KRemmy6Af5kHwoXNnEiFNbsKGKqaxod2nYD9GBd2oePyxxvs40IiDhbfpYArYYuCa3SRtYUYVxq+9q0Hllub+jGgNmZAP3M+SvaTC2diVzENvmtVLwGjQ8sgLlihdT+7Wz4H+8AxTewup+XfzcSjAa22MOnigZVaF775L8W0IFbj88l/OBrwByBg8cAk0BGnfAULa3J8+apBArZisxkPElgWrBMWLFjIcvgQ/jCkoOEVEjGjgZ3d6ShYrEq2sOgzFma53McSsBUfQIUrORzk143DjF8ngZUFsdLDarus19CS0jcQsChAwNJZVSeBcAHdkN64mAJGwbQ7lAAZDFJT+gOrKg+WTUVVu7RV2weyjftDD+V46otQAKyqfKl2zZFYXYkuULs7nlkM/rMLCKsKXOz6H44iKuRriFiv+4ajWf9YUj7PCmIFtl3HnWW8YvaFhIj1u185UnB+FRJDwaGUib0eSuzGthCx9nlfbzPs9DTn1BuIFjhEtc919DxN9B9+ybuTYLfIbzKuiQXxAm3mSD2FgDn+D1+xguZmZexjnZl4oe476MqG50gr3UglYJ4VX0zugWov6K0fjKHuSxAu0CXm1WmOpBaw0Jc9zlDIKg5CHmfmUlOpGfS/BF13G992PRccK5G1q1txHSQlWhSte86uz7GLk3cbLT5bkM7A6TVXYu9Cdt1d8LtSGsWs5teGv9N3fgi5uIi7uFb4LMH41Fwa525INZYpBKypuqsLjoac8gQY+5hIFbyHn/8XiJVv7utf4G9wvAckF64pXciuk6Hk1wt+93GVNqv8tuDQ63GHUIE4/J76AoB94ZJigR1ik1HKAQAWWXMJ+vsUXot0AQP6QMOXvKl5DHzlrIOkoRYIGIgNGr7k2WTjO3tLo+68Q8BAbFBq3BZ1sIHlX4/B7vukm1kQMJCCt5zISoe2gSzqhl11tbvtEDCQstoGHSdCXlha6gbRCQVp+99NAQEDqd3JFQsZ3Mo4+YhI/wmAgIExhczXtX8VJC4XmQkS8hEjAgEDY1JzPlDYnLQIhGw7Ydn/WyE4fhQKUtP/BhICAQNS8oYOEQpa+LP//GzANTxuXU+9ZRFBjJxM/g99OrSpPqI0owAAAABJRU5ErkJggg==" alt="">','',label)).join('')
 }
 const current=({subs:'feed',post:'feed',video:'video:5',people:'catalog'})[k]||k
 for(const button of nav.children){
  const active=button.dataset.a===current
  button.classList.toggle('sel',active)
  if(active){markTab(Array.from(nav.children).indexOf(button),button);button.setAttribute('aria-current','page')}
  else button.removeAttribute('aria-current')
 }
 const cart=nav.querySelector('[data-a="cart"]')
 if(cart.dataset.total!==String(purchase.count()))syncCartBadge()
}
function go(a,replace=false,y=0,dir=1,restored=null){if(a==='account:reposts')a='account';dev.querySelector('.socialNotice')?.remove();pending=null;main.inert=nav.inert=false;
 if(/^(video|post):/.test(a)&&!authorDesk.visible(+a.split(':')[1]))a=a==='video:5'&&clips.some(authorDesk.visible)?'video:'+clips.find(authorDesk.visible):'feed'
 if(blockedRoute(a)){
  if(!main.childElementCount||blockedRoute(route))go('feed',true)
  return panel('Профиль заблокирован','<p>Чтобы увидеть публикации, снимите блокировку в меню профиля.</p>'+btn('blocked','Заблокированные','soft')+btn('close','Закрыть','cta'))
 }
 if(a.startsWith('studio:')&&!workspace.allowed(a.split(':')[1]))a='account'
 if(a!=='cart')removedLine=null;if(a===route)replace=true; const incoming=a.startsWith('item:')?(restored||pendingRef):null
 if(!replace){
  const frame=checkpoint()
  if(incoming)markOrigin(frame,incoming,+a.split(':')[1])
  stack.push(frame)
 }
 if(a!==route||restored)itemRef=incoming
 pendingRef=null
 authorDesk.leaveCapture();stopMedia();stopMedia=()=>{};stopSheetExit();dlg.close()
 for(const anim of main.getAnimations())anim.cancel()
 if(a!==route&&/^item:[0-9]+$/.test(a))authorDesk.launchEvent('views',+a.slice(5))
 betaPath.screen(a,route)
 route=a;let [k,n]=a.split(':'),i=+n,b=k==='video'
 dev.classList.toggle('buyPage',['interests','item','checkout','success','pickup','orders','receipt','desk'].includes(k));const profile=['author','brand','account'].includes(k);dev.classList.toggle('profilePage',profile);dev.classList.toggle('dark',b);dev.classList.toggle('timeline',k==='feed'||k==='subs');dev.classList.toggle('mediaPage',!dev.classList.contains('buyPage'));main.innerHTML=render(k,i);main.scrollTop=y
 // A delayed embedded feed must not take focus from an active editor.
 const host=window.frameElement
 if(!host || (host.getAttribute('aria-hidden')!=='true' && !host.ownerDocument.activeElement?.matches('input,textarea,[contenteditable=true]')))main.focus({preventScroll:true})
 if(!b&&dir)animate(main,dir)
 cancelMediaTap();setTopColor(b);updateNavigation(k)
 if(k==='item'&&dir>0&&!replace)viewed.record(i)
 bindBuy(k,i)
 if(route==='account:saved')bindLibrary()
 if(k==='catalog'){
  updateSearch(false)
  $('#q').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur()};$('#q').oninput=e=>{if(searchScope==='category')searchScope='auto';filter=e.target.value;updateSearch()}
 }else rememberShoppingPage()
 if(b)mountReel(i);else if(['feed','subs','post'].includes(k))mountFeed()
}
function back(){if(!dlg.open&&route==='studio:brand'&&authorDesk.brandBack())return;if(!dlg.open&&route==="studio:author"&&authorDesk.back())return;if(!dlg.open&&route.startsWith("studio:"))return workspace.personal();if(!dlg.open&&route==='interests'&&tasteStep)return moveTaste(-1);if(route==='interests'&&!stack.length)return preferences===null?preferenceAction('skipInterests'):go('feed',true);if(!dlg.open&&route.startsWith('success:'))return buyAction('resume');if(dlg.open)return dismissPanel();return resumeFrame(stack.pop()||['feed',0,0])}
function render(k,i){
 let html='',list=[]
 if(k==='studio')return workspace.home()
 if(k==='feed'||k==='subs')return timeline(k==='subs')
 if(k==='post')return head('Публикация')+post(i)
 if(k==='video')return '<div class="track"></div>'
 if(k==='catalog')return searchPage()
 if(k==='people')return head('Авторы и бренды')+authors.map((_,j)=>isBlocked(j)?'':person(j)).join('')+'<div class="pad"><h2>Бренды</h2>'+brands.map((_,j)=>brand(j)).join('')+'</div>'
 if(k==='brand'||k==='author')return profileView(profileData(k+':'+i),route.split(':')[2])
 if(k==='set'){const [,role,index,j]=route.split(':'),d=profileData(role+':'+index),[title,list]=d.sets[+j]||['Подборка недоступна',[]];return head(esc(title))+shelf(list)}
 if(k==='desk')return deskList()
 if(k==='orders')return afterSales.list()
 if(k==='interests')return interestPage()
 if(k==='item')return productPage(i)
 if(k==='pickup')return pickupPage()
 if(['cart','checkout','success'].includes(k))return checkoutPage(k,i)
 if(k==='receipt')return afterSales.detail(purchase.find(i))
 return myProfile(route.split(':')[1])
}
function act(a,b,keyboard=false){
 if(window.lorecoReelAction?.(a==='shareProfile'?a+':'+profileKey():a))return;
 dispatch(a,b,keyboard)
 rememberShoppingPage()
 if(['size','pick','add','plus','minus','deleteLine','confirmPoint'].includes(a.split(':')[0]))writeShopping()
 if(['quickHeart','favorite','like','save'].includes(a.split(':')[0]))storeSocial()
}
function dispatch(a,b,keyboard){
 if(a.startsWith('admit:'))return workspace.action(a)
 if(a.startsWith('screen:'))return screening.action(a)
 if(a.startsWith('pair:'))return exchange.handle(a)
 if(a.startsWith('display:')){sharedShelf=null;return authorDesk.editor(...a.split(':').slice(1))}
 if(a==='workspace'||a==='workBuy')sharedShelf=null
 let [k,n]=a.split(':'),i=+n
 if(k.startsWith('list')&&collectionsUX.handle(a))return
 if(shopPath.handle(a))return
 if(k==='idea')return authorDesk.inspiration.handle(a,b)
 if(k==='shortcut')return authorDesk.cameraShortcut(n)
 if(k==='fast')return authorDesk.quickAction(n,a.split(':')[2])
 if(k==='owner')return authorDesk.ownerAction(n,+a.split(':')[2])
 if(k.startsWith('note')&&dialogue.handle(a))return
 if(k==='returnDiscussion')return resumeResponse()
 if(k==='replyItem')return openResponseItem(i,+a.split(':')[2])
 if(k==='ccTopic')return authorDesk.openTopic(n)
 if(k==='ccAudio'&&currentPlayer)return currentPlayer.toggleSound()
 if(k==='ccAudio')return authorDesk.postSound(i)
 if(vault.handle(k,b))return
 if(betaPath.handle(k,i))return
 if(k==='fileFlag')return fileFlag(i,+a.split(':')[2],+a.split(':')[3])
 if(handleSafety(k,i,+a.split(':')[2]))return
 if(k==='undoMute'){recommendations.hide(i,true,false);recommendations.refresh();return go('feed',true)}
 if(recommendations.control(k,i))return
 if(a==='video:5'&&b?.closest('nav,aside')){
  const first=clips.find(j=>authorDesk.inFeed(j)&&authorDesk.visible(j)&&recommendations.allowed(j))
  if(first===undefined)return recommendations.control('hiddenList')
  return go('video:'+first)
 }
 if(k==='skuEdit'){recheckCatalog();return editSku(i)}
 if(k==='acceptPrices')return acceptPrices()
 if(workspace.action(a))return
 if(k==='logout'||k==='changeLogin')return leaveMember(k==='changeLogin')
 if(k==='demoTerms')return panel('Хранение данных','<p>Профиль действует только в этом браузере. Заказы, отзывы и сообщения хранятся на устройстве. Другие пользователи устройства могут получить к ним доступ. Используйте только вымышленные данные. Оплаты, отправки и доставки нет.</p>',+n?'existing':'mail')
 if(!signedIn&&['settings','notices'].includes(k))return beginAccess('accountLogin')
 if(personalAction(a)||productAction(a)||refineAction(a))return
 if(k==='readReview')return readMyReview(i,+a.split(':')[2])
 if(k==='brandReviews')return brandReviewList(i)
 if(k==='brandAnswer')return answerReview(i,+a.split(':')[2])
 if(k==='commentDesk')return commentDesk()
 if(k==='authorAnswer')return answerReader(i,+a.split(':')[2])
 if(k==='notices')return notices.handle(a)
 if(k==='operator'&&deskMode){
  if(!purchase.find(i))return go('desk',true)
  go('receipt:'+i);return afterSales.handle('after:ticket:'+a.split(':')[2])
 }
 if(k==='after')return afterSales.handle(a,b)
 if(k==='advance')return
 if(k==='close')return dismissPanel()
 if(k==='insights')return recommendations.explain()
 if(k==='forgetViews')return recommendations.forget()
 if(k==='feed'&&route.startsWith('video:')&&['feed','subs'].includes(stack.at(-1)?.[0]))return back()
 if(k==='feed')recommendations.refresh()
 if(k==='returnOrigin'){
  const i=+route.split(':')[1]
  if(resolveRef(itemRef,i)<0){go(route,true,main.scrollTop,0,itemRef);return socialNotice('Публикация больше недоступна')}
  if(stack.at(-1)?.[0]==='account:saved')return go(restoredSource(resolveRef(itemRef,i)).route)
  return back()
 }
 if(k==='back')return back()
 if(k==='reset')return panel('Очистить данные?','<p>В этом браузере удалятся покупки, интересы, сохранённое, реакции, комментарии и публикации текущего профиля. Вы выйдете из него. Данные для входа по почте останутся.</p>'+btn('clear','Сбросить данные','cta')+btn('close','Отмена','soft'))
 if(k==='clear'){betaPath.clear();try{for(const key of ['saveDetails','savedTab','updates3','blocks3','authorNotes3','commentFlags3','dialogue5'])vault.local.removeItem(shoppingKey+'.'+key);vault.local.removeItem(shoppingKey+'.taste2');vault.local.removeItem(shoppingKey+'.reports2');vault.local.removeItem(shoppingKey+'.bookSources');if(shoppingKey===baseKey)vault.local.removeItem(skuKey)}catch{}afterSales.clearDrafts();authorDesk.clear()
  try{vault.local.removeItem(shoppingKey);vault.local.removeItem(notices.key);vault.local.removeItem(shoppingKey+'.social');vault.local.removeItem(shoppingKey+'.feedback');for(const name of ['interests','views08.v1','recent','folders','watch','roles.author','roles.brand','apply.author','apply.brand','author.v1'])vault.local.removeItem(shoppingKey+'.'+name);vault.tab.removeItem('demo.unavailable')}catch{warnStorage()}
  return location.replace(location.origin+location.pathname+'?reset='+Date.now())
 }
 if(catalogAction(k,n,b))return
 if(['quick','item'].includes(k)){
 if(k==='item'&&route==='catalog')selectCatalogSize(i);const post=b?.closest('[data-post]')
 if(k==='item')pendingRef=post?captureRef(+post.dataset.post,i):(dlg.open&&b?.closest('.quickAbout,.sample')&&source?.route===route&&resolveRef(source.ref,i)>=0?source.ref:null)
 if(post)source={ref:captureRef(+post.dataset.post,i),id:+post.dataset.post,route,y:main.scrollTop,stack:stack.slice()}
 else if(k==='item'&&route==='account:saved'){
  const size=savedMeta(i).size
  if(size&&stock(i,size)){purchase.select(i,size);chosen.add(i)}
  source=savedOrigin(i);pendingRef=source?.ref||null
 }else if(b?.closest('.profileGrid')){
  source=creditPath.fromGrid(i);pendingRef=source?.ref||null
 }else if(!dlg.open||!b?.closest('.quickAbout,.sample'))source=null
 }
 if(accessAction(a)||preferenceAction(a,b))return
 if(sheetAction(a,b)||buyAction(a,b))return
 if(profileAction(a))return
 if(commentAction(a,b)||mediaAction(a,b,keyboard))return
 if(k==='zoom')return panel(goods[i][1],pic(i))
 if(k==='send')return
 if(purchaseAction(a))return
 if(k==='search'){searchScope='all';filter='';go('catalog');return $('#q').focus()}
 if(k==='catalog'){filter='';searchScope='auto'}
 go(a)
}
document.addEventListener('click',e=>{if(mediaTap(e))return;let b=e.target.closest('[data-a]');if(b)act(b.dataset.a,b,e.detail===0)})
dev.addEventListener('click',e=>{if(dlg.open&&!dlg.contains(e.target)&&!e.target.closest('[data-a]'))dismissPanel()},true)

;
// Условия примера фиксируются при оформлении отдельно от последующего состояния каталога.
const creditPath=(()=>{
 // Public navigation resolves against this catalogue. Never accept a rate or account from a link.
 function shelfRef(i,a,index=null){
  if(!Number.isInteger(a)||!authors[a]||!goods[i]||isBlocked(a)||skus[i]?.removed||a===0&&skus[i]?.ended)return null
  const d=profileData('author:'+a),set=index!==null
  if(set&&(!Number.isInteger(index)||!d.sets[index]?.[1].includes(i))||!set&&!d.items.includes(i))return null
  return {v:1,kind:set?'set':'shop',authorId:peopleInfo[a][0],productId:goods[i].uid,index,title:set?d.sets[index][0]:''}
 }
 function fromGrid(i){
  const m=/^author:(\d+)(?::shop)?$/.exec(route),n=/^set:author:(\d+):(\d+)$/.exec(route)
  return restore(m?shelfRef(i,+m[1]):n?shelfRef(i,+n[1],+n[2]):null,i)
 }
 function restore(ref,i){
  if(!ref||ref.v!==1||!goods[i]||ref.productId!==goods[i].uid)return null
  const author=peopleInfo.findIndex(p=>p[0]===ref.authorId)
  if(author<0||isBlocked(author))return null
  const flags={shared:ref.shared===true,saved:ref.saved===true}
  if(ref.kind==='set'||ref.kind==='shop'){
   const found=ref.kind==='set'?profileData('author:'+author).sets.findIndex(([name,l])=>name===ref.title&&l.includes(i)):null
   const base=shelfRef(i,author,found)
   if(!base||base.kind!==ref.kind||base.title!==ref.title)return null
   return {author,ref:{...base,...flags},route:ref.kind==='shop'?'author:'+author+':shop':'set:author:'+author+':'+found,y:0,stack:[['feed',0]]}
  }
  const id=resolveRef(ref,i)
  if(id<0||flags.shared&&authorDesk.local(id))return null
  return {...restoredSource(id),author,ref:{...captureRef(id,i),...flags}}
 }
 function current(i){
  const full=route==='item:'+i
  if(!full&&source?.route!==route)return null
  const valid=restore(full?itemRef:source.ref||captureRef(source.id,i),i)
  if(valid?.id!=null&&source?.id===valid.id&&source?.route&&Array.isArray(source.stack))
   return {...valid,route:source.route,y:source.y,stack:source.stack}
  return valid
 }
 function active(s,i){
  return s&&restore(s.ref||captureRef(s.id,i),i)
 }
 function suffix(i,ref){
  const s=restore(ref,i)
  if(!s||s.id!=null&&authorDesk.local(s.id))return ''
  const token=s.ref.postId||('shop-'+s.author+(s.ref.kind==='set'?'-'+s.ref.index:''))
  return '?from='+encodeURIComponent(token)
 }
 function readLink(){
  const m=/^#item:(0|[1-9]\d*)\?from=(.*)$/.exec(location.hash)
  if(!m||!goods[+m[1]])return false
  const i=+m[1],a=/^shop-(\d+)(?:-(\d+))?$/.exec(m[2])
  const ref=a?shelfRef(i,+a[1],a[2]==null?null:+a[2]):captureRef(posts.findIndex(p=>p?.uid===m[2]),i)
  source=restore({...ref,shared:true},i)
  pendingRef=source?.ref||null
  go('item:'+i,true,0,0,pendingRef)
  return true
 }
 return {restore,fromGrid,current,active,suffix,incoming:readLink}
})()
function makeCredit(l){
 const s=creditPath.active(lineSources.get(l.key),l.id),r=s?.ref
 return {v:2,terms:'pilot-1',brand:goods[l.id][0],sku:goods[l.id].uid,color:color(l.id),
   author:s?.author??null,post:s?.id??null,uid:r?.postId||null,video:r?.kind==='video',
   kind:r?.kind||'direct',title:r?.title||'',shared:!!r?.shared,saved:!!r?.saved,fee:35,share:s?70:0}
}
function validCredit(c,l){
 if(!c||c.brand!==goods[l.id][0]||c.fee!==35)return false
 if(c.v!==1&&(c.v!==2||c.terms!=='pilot-1'||c.sku!==goods[l.id].uid))return false
 if(c.author===null)return c.post===null&&c.share===0&&(c.v===1||c.kind==='direct')
 if(!Number.isInteger(c.author)||!authors[c.author]||c.share!==70)return false
 if(c.v===2&&['shop','set'].includes(c.kind))return c.post===null&&typeof c.title==='string'
 return Number.isInteger(c.post)&&c.post>=0&&(c.v===1||['video','post'].includes(c.kind))
}
function byName(c){
 if(c.author===null)return 'Без рекомендации'
 const where=c.kind==='shop'?'витрина':c.kind==='set'?'подборка «'+c.title+'»':(c.video?'ролик':'пост')+' №'+(c.post+1)
 return esc(authors[c.author]+' · '+where+(c.shared?' · по ссылке':'')+(c.saved?' · из сохранённого':''))
}
function orderByline(l){
 const c=l.credit||(!l.status&&lineSources.get(l.key)?makeCredit(l):null)
 return c&&(l.credit||c.author!==null)?'<small class="byName">'+byName(c)+'</small>':''
}
 // Round each unit to kopecks. A returned unit reverses exactly its original amounts.
 function saleSplit(unit,count,fee,share){
  const amount=Math.round(unit*100),commission=Math.round(amount*fee/100)
  const reward=Math.round(commission*share/100)
  return {turnover:amount*count/100,commission:commission*count/100,reward:reward*count/100,brandNet:(amount-commission)*count/100}
 }
function demoEntries(brand,owner){
 const rows=[]
 for(const o of purchase.orders){
  const j=afterSales.journal(o)
  o.items.forEach((l,i)=>{
   const c=l.credit
   if(!c||(brand?c.brand:c.author)!==owner)return
   const {voided,taken}=j.book.lines[i]
   let held=0,back=0,disputed=0
   for(const claim of j.claims)if(claim.line===i&&claim.stage!=='rejected'){
    if(claim.stage==='paid')back+=claim.qty
    else {held+=claim.qty;if(claim.stage==='dispute')disputed+=claim.qty}
   }
   const count=l.quantity-voided-held-back
   const stage=[voided?'Отменено × '+voided:'',back?'Возвращено × '+back:'',disputed?'Спор × '+disputed:'',held>disputed?'На возврате × '+(held-disputed):'',count?(taken>held+back?'Получено × '+(taken-held-back):''):'',l.quantity-voided-taken?'В пути × '+(l.quantity-voided-taken):''].filter(Boolean).join(' · ')
   const received=Math.max(0,Math.min(count,taken-held-back))
   rows.push({c,stage,item:l.id,line:exchange.lineId(o,l),order:o.id,created:o.created,received,held,back,voided,disputed,name:goods[l.id][1],size:l.size,unit:l.unit,qty:l.quantity,...saleSplit(l.unit,received,c.fee,c.share)})
  })
 }
 return rows
}
function demoSales(brand){
 const rows=demoEntries(brand,0)
 if(!rows.length)return ''
 const sum=k=>rows.reduce((s,r)=>s+Math.round(r[k]*100),0)/100
 return '<details class="demoSales"><summary>Оборот по полученным товарам · '+price(sum('turnover'))+'</summary><p>За всё время. Расчёт для полученных товаров, если покупки подтвердятся. Отмены, возвраты и товары в пути исключены.</p>'+
 rows.map(({name,c,size,unit,qty,stage,reward,turnover,commission,brandNet})=>'<div><b>'+esc(name)+' · '+esc(brands[c.brand])+'</b><small>'+byName(c)+'</small><small>'+[size,price(unit)+' × '+qty,stage].filter(Boolean).join(' · ')+'</small><small>Получено на '+price(turnover)+' · Комиссия '+c.fee+'% · '+price(commission)+'</small><strong>'+(brand?'До расходов бренда · '+price(brandNet):'Ваша доля '+c.share+'% · '+price(reward))+'</strong></div>').join('')+'</details>'
}
function markSavedSource(i){
 rememberFavorite(i)
 const refs=personalRead('bookSources',{})||{}
 const ref=creditPath.current(i)?.ref
 if(bookmarks.has(i)&&ref)refs[i]=ref
 else delete refs[i]
 personalWrite('bookSources',refs)
}
function savedOrigin(i){
 const ref=personalRead('bookSources',{})?.[i]
 return creditPath.restore({...ref,saved:true},i)
}


;
const resultStock=new URLSearchParams(location.search).get('example')==='results'
const sampleStock=resultStock||new URLSearchParams(location.search).get('example')==='insights'
const skuKey=new URLSearchParams(location.search).get('example')==='launch'?'loreco.first.sku.v1':resultStock?'loreco.demo.results.muse.v1':sampleStock?'loreco.demo.insights.muse.v1':'loreco.demo.muse.v1',originalDetail=spec.map(s=>s[2])
let skus={},skuRaw=null
function linked(j,i){return !skus[i]?.removed&&!(skus[i]?.ended&&posts[j]?.[0]===0)}
function skuLabel(i){
 if(saleStatus(i))return saleStatus(i)
 if(skus[i]&&!skuSizes(i).some(s=>stock(i,s)))return 'Нет в наличии'
 return price(goods[i][2])
}
// One permanent product id per colour. Retired sizes remain addressable by orders.
let edition={}
const baseCount=goods.length
const itemRate=(i,z)=>edition[i]?.options[z]?.rate??goods[i][2]
const itemSizes=i=>edition[i]?Object.keys(edition[i].options).filter(z=>edition[i].options[z].on):purchase.sizeOf(i)?purchase.sizes:['']
const saleStatus=i=>skus[i]?.removed?'Снят с продажи':skus[i]?.hidden?'Продажи приостановлены':''
const galleryPic=m=>typeof m==='number'?seedPic(m):'<span class="pic"><img alt="" src="'+esc(m)+'"></span>'
function loadEditions(data){
 edition={}
 for(const [key,row] of Object.entries(data||{})){
  const i=+key,c=row?.sheet
  if(!c||!Number.isInteger(i)||i<0||i>goods.length||!categories.some(a=>a[0]===c.category)||
    ![c.name,c.shade,c.material,c.description].every(v=>typeof v==='string'&&!/[<>&"]/.test(v))||
    !c.photos?.length||!c.photos.every(m=>Number.isInteger(m)?m>=0&&m<baseCount:/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(m))||
    !Object.entries(c.options||{}).some(([z,x])=>x.on&&Number.isInteger(x.rate)&&x.rate>0&&(c.category==='clothes'?purchase.sizes.includes(z):z==='')))continue
  if(i===goods.length){
   goods.push([0,c.name,row.price]);goods[i].uid=c.uid
   ids.push(i);initialPrices[i]=row.price;originalDetail[i]=c.description
   categories.find(a=>a[0]===c.category)[3].push(i)
  }
  edition[i]=c
  goods[i][1]=shortNames[i]=c.name
  spec[i]=[c.shade,c.material,c.description,c.care||'']
  if(angles.get(i)>=c.photos.length)angles.delete(i)
 }
}
function skuSizes(i){return itemSizes(i)}
function applyCatalog(){
 if(localLooks){skus={};return}
 try{
  skuRaw=vault.local.getItem(skuKey)
  const data=JSON.parse(skuRaw||'{}')
  if(sampleStock&&data&&!data[0])data[0]={price:4990,stock:Object.fromEntries(skuSizes(0).map(k=>[k,0]))}
  skus={}
  loadEditions(data)
  for(const i of ids){
   spec[i][2]=originalDetail[i]
   const s=data?.[i]
   if(!s||goods[i][0]!==0||!Number.isInteger(s.price)||s.price<1||s.price>999999||
    !skuSizes(i).every(k=>Number.isInteger(s.stock?.[k])&&s.stock[k]>=0&&s.stock[k]<=99))continue
   if(!/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(s.photo))s.photo=''
   skus[i]=s;goods[i][2]=s.price
   if(skuKey==='loreco.first.sku.v1'&&typeof s.title==='string'&&s.title)goods[i][1]=s.title.slice(0,64)
   if(typeof s.detail==='string'&&s.detail)spec[i][2]=esc(s.detail.slice(0,96))
  }
  for(const [key,x] of Object.entries(exchange.state()?.items||{})){
   skus[key]=x;goods[key][2]=x.price
  }
 }catch{warnStorage()}
}
function recheckCatalog(){
 if(vault.local.getItem(skuKey)===skuRaw)return true
 restoreWatch()
 return false
}
function changedPrice(l){return l.quoted!=null&&l.unit!==l.quoted}
function lineUpdate(l){
 const ref=lineSources.get(l.key)
 return (changedPrice(l)?'<small class="changed">Было '+price(l.quoted)+' за штуку · теперь '+price(l.unit)+'</small>':'')+
 (ref&&!creditPath.active(ref,l.id)?'<small class="changed">Рекомендация больше не действует</small>':'')
}
function confirmPrices(){
 const updated=purchase.lines().filter(changedPrice)
 if(!updated.length)return true
 betaPath.event('price')
 panel('Цена изменилась',updated.map(l=>'<p>'+esc(goods[l.id][1])+' '+l.size+'<br>'+price(l.quoted)+' → '+price(l.unit)+' за штуку</p>').join('')+'<p>Новый итог <b>'+price(purchase.total(purchase.lines()))+'</b></p>'+btn('acceptPrices','Подтвердить цены','cta')+btn('cart','К корзине','soft'))
 return false
}
function acceptPrices(){
 if(!recheckCatalog())return go('cart',true)
 for(const l of purchase.lines())l.quoted=l.unit
 writeShopping();go(route,true,main.scrollTop,0)
}
addEventListener('storage',e=>{
 if(e.key!==skuKey||recheckCatalog())return
 if(route==='checkout')return returnToReview('cart')
 if(!dlg.open&&!route.startsWith('studio:'))go(route,true,main.scrollTop,0)
})
function editSku(i){
 if(edition[i])return authorDesk.revise(i)
 if(exchange.matches(i)&&route==='studio:brand')return exchange.handle('pair:card:'+i)
 if(!workspace.allowed('brand')||route!=='studio:brand'||goods[i]?.[0]!==0)return
 const s=skus[i]||{},sizes=skuSizes(i),version=skuRaw
 panel('Изменить товар','<form class="skuForm"><b>'+esc(goods[i][1])+'</b><label>Цена, ₽<input name="amount" type="number" inputmode="numeric" required min="1" max="999999" value="'+goods[i][2]+'"></label><label>Особенности<input name="detail" required maxlength="96" value="'+esc(s.detail||originalDetail[i])+'"></label><label>Новое фото<input type="file" name="picture" accept="image/*"></label><b>Остаток, шт.</b><div>'+sizes.map((z,n)=>'<label>'+(z||'Всего')+'<input name="cnt'+n+'" type="number" inputmode="numeric" min="0" max="99" required value="'+(s.stock?.[z]??stock(i,z))+'"></label>').join('')+'</div><label><input name="removed" type="checkbox" '+(s.removed?'checked':'')+'>Снять с продажи</label><label><input name="ended" type="checkbox" '+(s.ended?'checked':'')+'>Завершить сотрудничество с Анной по товару</label><small>Цена в оформленных заказах сохранится.</small><small role="alert"></small><button class="cta">Сохранить</button><button class="soft" type="button">Вернуть исходную карточку</button></form>')
 const f=dlg.querySelector('.skuForm'),v=f.elements,err=f.querySelector('[role=alert]')
 async function save(reset){
  const next={...skus}
  f.querySelectorAll('button').forEach(b=>b.disabled=true)
  try{
   if(reset)delete next[i]
   else{
    let photo=s.photo||''
    const file=v.picture.files[0]
    if(file){
     const bitmap=await createImageBitmap(file)
     const canvas=document.createElement('canvas'),ratio=Math.min(1,640/Math.max(bitmap.width,bitmap.height))
     canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
     canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close()
     photo=canvas.toDataURL('image/jpeg',.8)
    }
    next[i]={title:s.title,photo,price:+v.amount.value,detail:v.detail.value.trim(),removed:v.removed.checked,ended:v.ended.checked,stock:Object.fromEntries(sizes.map((z,n)=>[z,+v['cnt'+n].value]))}
   }
   if(!f.isConnected||!dlg.open||!workspace.allowed('brand'))return
   if(version!==vault.local.getItem(skuKey))return panel('Карточка изменилась','<p>Проверьте новые данные товара.</p>'+btn('skuEdit:'+i,'Открыть заново','cta'))
   vault.local.setItem(skuKey,JSON.stringify(next))
   restoreWatch();go(route,true,main.scrollTop,0)
  }catch{err.textContent='Не удалось сохранить. Проверьте фото и свободное место.'}
  finally{f.querySelectorAll('button').forEach(b=>b.disabled=false)}
 }
 f.onsubmit=e=>{e.preventDefault();save(false)}
 f.querySelector('.soft').onclick=()=>save(true)
}


;
// Локальный журнал не содержит телефона, имени получателя или адреса.
function readList(key){
 const a=personalRead(key,[])
 return Array.isArray(a)?a:[]
}
function socialEvents(){
 return readList('updates3').filter(e=>e&&typeof e.text==='string'&&typeof e.label==='string'&&/^evt-\d+-\d+$/.test(e.token)&&Number.isInteger(e.n)&&['follow','publish','response','review','case','appreciate','videoReply'].includes(e.kind)&&(!Number.isInteger(e.author)||!isBlocked(e.author)))
}
function signalEvent(kind,n,label,text,extra={}){
 if(!signedIn)return
 const time=Date.now(),list=socialEvents()
 const event={...extra,kind,n,label,text,time,id:'social',token:'evt-'+time+'-'+Math.floor(Math.random()*1e8)}
 const keep=e=>!(kind==='follow'&&kind===e.kind&&e.n===n&&e.brand===extra.brand)
 personalWrite('updates3',[event,...list.filter(keep)].slice(0,100))
}
function followedProfile(key,on){
 const [role,idx]=key.split(':'),brand=role==='brand',n=+idx
 if(on)signalEvent('follow',n,'Подписки',(brand?brands:authors)[n]+' · Вы подписались',brand?{brand}:{brand,author:n})
 else personalWrite('updates3',socialEvents().filter(e=>!(e.kind==='follow'&&e.n===n&&e.brand===brand)))
}
function informReaders(j){
 const post=posts[j],a=post?.[0]
 if(!post||isBlocked(a)||!recommendations.allowed(j))return
 if(following.has('author:'+a)||post[3].some(i=>following.has('brand:'+goods[i][0])))
  signalEvent('publish',j,isClip(j)?'Новый ролик':'Новая публикация',authors[a]+' · '+post[2].slice(0,110),{author:a})
}
function openEvent(e){
 if(!e)return notices.show()
 if(e.kind==='case')return showComplaints(e.n)
 if(e.kind==='review')return readMyReview(e.n,e.index)
 if(e.kind==='follow')return go((e.brand?'brand:':'author:')+e.n)
 if(!posts[e.n]||!authorDesk.visible(e.n)||!recommendations.allowed(e.n))return panel('Публикация недоступна',btn('notices','К уведомлениям','soft'))
 go((isClip(e.n)?'video:':'post:')+e.n)
 if(['appreciate','response','videoReply'].includes(e.kind))dialogue.show(e.n,e.row??dialogue.absolute(e.n,e.index))
}
function authorNotes(){
 return readList('authorNotes3').filter(r=>r&&Number.isInteger(r.post)&&Number.isInteger(r.index)&&typeof r.text==='string'&&posts[r.post]?.[0]===0)
}
// A row has the same index before and after sorting. Signed answer indices use the existing authorNotes3 convention.
const dialogue=(()=>{
 const early=id=>initialComments[id]?.length||0
 const signed=(id,i)=>i<early(id)?-i-1:i-early(id)
 const absolute=(id,i)=>i<0?-i-1:early(id)+i
 const valid=(id,i)=>Number.isInteger(i)&&i>=0&&!!posts[id]&&authorDesk.visible(id)&&!isBlocked(posts[id][0])&&!excludedComment(id,i)&&!!(initialComments[id]?.[i]||comments[id]?.[i-early(id)])
 const source=q=>q&&valid(q.post,q.row)?(initialComments[q.post]?.[q.row]||[displayName(),comments[q.post][q.row-early(q.post)]]):null
 const key='dialogue5'
 const read=()=>({pins:{},hearts:{},seen:{},...personalRead(key,{})})
 const labels=['Все','Без ответа','Вопросы о товарах','Новые ответы','Популярные','С упоминанием блогера']
 let filter=0,limit=30,owner='',menu=null
 function handles(){
  const h=peopleInfo.map(x=>x[0].toLowerCase())
  h[0]=authorDesk.identity().handle?.toLowerCase()||h[0]
  return h
 }
 const mention=/(^|[^\p{L}\p{N}_.@])@([\p{L}\p{N}_]+(?:\.[\p{L}\p{N}_]+)*)/gu
 function format(s,h=handles()){
  let html='',start=0
  for(const m of s.matchAll(mention)){
   const id=h.indexOf(m[2].toLowerCase())
   if(id<0||isBlocked(id))continue
   html+=esc(s.slice(start,m.index+m[1].length))+btn('author:'+id,'@'+esc(m[2]),'atLink','Профиль @'+m[2])
   start=m.index+m[0].length
  }
  return html+esc(s.slice(start))
 }
 function state(){
  const creator=authorDesk.identity()
  return {...read(),h:handles(),notes:new Map(authorNotes().map(n=>[n.post+':'+absolute(n.post,n.index),n])),videos:authorDesk.videoAnswers(),avatar:creator.avatar?'<img alt="" src="'+esc(creator.avatar)+'">':img(faces[0],'ava')}
 }
 function badge(s,id,i){
  return (s.pins[id]?.includes(i)?'<small class="pinnedNote">'+authorDesk.pinMark+'Закреплено</small>':'')+(s.hearts[id+':'+i]?'<small class="lovedNote">'+s.avatar+'Понравилось автору</small>':'')
 }
 function sort(s,id,list){
  const pins=s.pins[id]||[]
  const order=pins.filter(i=>list[i]&&!excludedComment(id,i))
  return order.map(i=>list[i]).concat(list.filter((_,i)=>!order.includes(i))).join('')
 }
 function jump(id,i,focus=true){
  const r=dlg.querySelector('[data-note="'+id+':'+i+'"]')
  if(!r||r.hidden)return false
  const scroll=()=>{
   if(!r.isConnected)return
   r.scrollIntoView({block:'center',behavior:'instant'})
   if(focus)r.focus({preventScroll:true})
  }
  scroll();requestAnimationFrame(scroll)
  if(!reduced.matches)r.animate([{background:'#ffe5df'},{background:'#ffe5df',offset:.45},{background:'transparent'}],{duration:1750})
  else{r.classList.add('flashNote');setTimeout(()=>r.classList.remove('flashNote'),1900)}
  return true
 }
 function show(id,i){
  if(!valid(id,i))return panel('Комментарий недоступен','<p>Он скрыт или публикация больше недоступна.</p>')
  thread(id);jump(id,i)
 }
 function remember(id,i){
  return {id,i,route,key:shoppingKey,theme:dlg.querySelector('.topics')?.dataset.topic,desk:!!dlg.querySelector('.noteDesk'),top:dlg.scrollTop,y:dlg.querySelector('.messages')?.scrollTop||0}
 }
 function restore(r,highlight=false){
  menu=null
  if(!r||r.key!==shoppingKey||route!==r.route||!authorDesk.visible(r.id))return
  if(r.theme!=null)topics(r.theme);else if(r.desk)desk(true)
  else thread(r.id)
  const list=dlg.querySelector('.messages')
  if(list)list.scrollTop=r.y
  dlg.scrollTop=r.top
  if(highlight)jump(r.id,r.i)
  else dlg.querySelector('[data-note="'+r.id+':'+r.i+'"]')?.focus({preventScroll:true})
 }
 function actions(id,i,deskMode=false){
  const code=id+':'+i,s=state(),own=authorDesk.ownPost(id),n=signed(id,i)
  const r=source({post:id,row:i})
  if(!r)return
  menu=remember(id,i)
  const option=(action,label)=>btn(action,label,'sheetLink')
  let html=''
  if(!deskMode)html+=option('noteReply:'+code,'Ответить')+option('noteToggle:'+code,commentLikes.has(code)?'Убрать лайк':'Нравится')
  if(own){
   html+=option('notePin:'+code,s.pins[id]?.includes(i)?'Открепить':'Закрепить')
   if(questionAt(id,n)){
    html+=option('noteLove:'+code,s.hearts[code]?'Убрать отметку автора':'Нравится автору')
    if(!s.notes.has(code))html+=option('noteAuthor:'+code,'Ответить как автор')
    if(!s.videos.has(code))html+=option('noteFilm:'+code,'Ответить видео')
   }
  }
  if(own&&questionAt(id,n))html+=authorDesk.inspiration.mark('question:'+code,'Сохранить в «Идеи»','sheetLink')
  if(!deskMode&&i<early(id))html+=option('flagComment:'+code,'Пожаловаться или заблокировать')
  panel('Комментарий','<div class="noteMenu"><p><b>'+esc(r[0])+'</b> '+esc(r[1])+'</p>'+html+'<small role="status"></small></div>','noteReturn')
 }
 function moderate(k,id,i){
  if(!authorDesk.ownPost(id)||!valid(id,i))return
  const code=id+':'+i,s=read(),pins=s.pins[id]||[]
  let send=false
  const status=dlg.querySelector('.noteMenu [role=status]')
  if(!status)return
  if(k==='notePin'){
   const kept=pins.filter(n=>valid(id,n)&&n!==i)
   if(!pins.includes(i)&&kept.length>=3){status.textContent='Можно закрепить три комментария. Сначала открепите один.';return}
   s.pins[id]=pins.includes(i)?kept:[i,...kept]
  }else{
   if(!questionAt(id,signed(id,i)))return
   if(s.hearts[code])delete s.hearts[code]
   else{s.hearts[code]=true;send=i>=early(id)}
  }
  if(!personalWrite(key,s)){status.textContent='Не удалось сохранить. Повторите действие.';return}
  if(send&&!socialEvents().some(e=>e.kind==='appreciate'&&e.n===id&&e.row===i)){
   signalEvent('appreciate',id,'Понравилось автору',authorDesk.identity().name+' · '+source({post:id,row:i})[1].slice(0,100),{author:0,row:i})
  }
  restore(menu,true)
 }
 function isProduct(t,id){
  const q=t.toLowerCase().replaceAll('ё','е')
  return /размер|артикул|стоит|купить|ссылк|посмотрет|заказ|достав|цен[аеуы]|наличи|сидит|посадк|материал|ткан|состав|стирк|рост|цвет|бренд|длин[ануы]|качеств|товар|объем|ширин|модел|примерк|сумк|рубашк|джинс|плать|футболк/.test(q)||posts[id][3].some(j=>shortNames[j]&&q.includes(shortNames[j].toLowerCase().slice(0,-1)))
 }
 // Use the same visible comment rows, identities and answer anchors as the inbox.
 const themes=[
  ['Размер и посадка',/размер|маломер|большемер|оверсайз|посадк|как сидит|какой на вас/],
  ['Состав и ткань',/ткан|состав|материал|хлоп|шерст|лен( |$)|льн|вискоз|просвеч/],
  ['Рост и длина',/рост|длин|\d+\s*см|коротк/],
  ['Цвета и оттенки',/цвет|оттен|расцвет|палитр/],
  ['Стоимость',/цена|цену|сколько стоит|стоимость|по чем|почем/],
  ['Где найти товар',/где|артикул|ссылк|купить|заказать|найти/],
  ['С чем носить',/с чем|сочет|носить|носишь/],
  ['Уход за вещью',/стир|усадк|садится|гладить|ухажив/]
 ]
 function groups(){
  const map=new Map()
  for(const r of rows(state(),0)){
   if(concealed.has(r.id)||!valid(r.id,r.i))continue
   const text=r.t.toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9]+/g,' ').trim()
   if(!text||!(/\?/.test(r.t)||/^(как|како|каки|кака|сколько|где|подскаж|подойдет|можно|есть ли|а (что|где|како|на|с чем)|что за|из чего|не подскаж)/.test(text)||Number.isInteger(questionItems[r.code])))continue
   const theme=themes.findIndex(([,test])=>test.test(text))
   const slug=theme<0?'raw'+text:'t'+theme
   if(!map.has(slug))map.set(slug,{slug,title:theme<0?r.t:themes[theme][0],rows:[]})
   map.get(slug).rows.push(r)
  }
  return [...map.values()].sort((a,b)=>b.rows.length-a.rows.length)
 }
 const openQuestion=r=>!r.note&&!r.baseReply&&r.video==null
 function themeActions(r){
  return '<div class="noteOps">'+(!r.note&&!r.baseReply?btn('authorAnswer:'+r.id+':'+r.n,'Ответить'):'')+filmAction(r.id,r.i,r.video)+btn('noteOpen:'+r.code,'К обсуждению')+'</div>'
 }
 function topics(which='',take=20){
  if(route!=='studio:author'||!workspace.allowed('author'))return
  const all=groups(),group=all.find(g=>g.slug===which)
  const list=group?group.rows:all
  let body='<p>'+(group?esc(group.title):'Похожие вопросы из ваших публикаций. Ответ появится под выбранным комментарием.')+'</p>'
  body+=list.slice(0,take).map(g=>{
   const r=group?g:g.rows.find(openQuestion)||g.rows[0]
   const count=group?'':btn('noteGroup:'+r.code,'<span>'+esc(g.title)+'</span><b>'+g.rows.length+'</b>'+icon('forward'),'themeName')
   return '<article class="feedbackRow" data-note="'+r.code+'" tabindex="-1">'+count+'<small>'+esc(r.name)+' · '+esc(posts[r.id][2].slice(0,54))+'</small><p>'+esc(r.t)+'</p>'+shopPath.comment(r.id,r.i)+
    (r.note||r.baseReply?'<small>Вы ответили</small>':'')+themeActions(r)+(group?authorDesk.inspiration.mark('question:'+r.code):'')+'</article>'
  }).join('')||'<p>Пока нет вопросов</p>'
  if(take<list.length)body+=btn('noteExpand:'+take,'Показать ещё','soft')
  panel(group?'Вопросы по теме':'Частые вопросы','<div class="noteDesk topics">'+body+'</div>',group?'noteTopics':'noteDeskBack')
  dlg.querySelector('.topics').dataset.topic=group?.slug||''
 }
 function rows(s,mode=filter){
  const a=[]
  for(const id of new Set([...Object.keys(comments),...Object.keys(initialComments)].map(Number))){
   if(!posts[id]||posts[id][0]!==0||!authorDesk.visible(id)||isBlocked(0))continue
   const items=threadMessages(id),count=new Map()
   const parent=i=>replyTo[id+':'+i]??(i===1&&early(id)>1?0:undefined)
   items.forEach((_,i)=>{const n=parent(i);if(n!=null&&!excludedComment(id,i))count.set(n,(count.get(n)||0)+1)})
   items.forEach(([name,t],i)=>{
    const code=id+':'+i,n=signed(id,i)
    if(n<0&&!questionAt(id,n))return
    const note=s.notes.get(code),video=s.videos.get(code),baseReply=i===0&&early(id)>1&&!excludedComment(id,1)
    const answered=!!note||video!=null||baseReply
    const fresh=n>=0&&parent(i)!=null&&!s.seen[code]&&!answered
    const score=(count.get(i)||0)+Number(commentLikes.has(code))+Number(!!s.hearts[code])+Number(!!note)+Number(video!=null)
    if(mode===1&&answered||mode===2&&!Number.isInteger(questionItems[code])&&!isProduct(t,id)||mode===3&&!fresh||mode===4&&!score||mode===5&&![...t.matchAll(mention)].some(m=>m[2].toLowerCase()===s.h[0]))return
    a.push({name,t,code,id,i,n,note,video,score,fresh,baseReply})
   })
  }
  return a.reverse().sort((a,b)=>mode===4?b.score-a.score:Number(b.fresh)-Number(a.fresh))
 }
 function desk(keep=false){
  if(route!=='studio:author'||!workspace.allowed('author'))return
  if(!keep||owner!==shoppingKey){filter=0;limit=30;owner=shoppingKey}
  const s=state(),all=rows(s)
  const tabs=labels.map((t,i)=>'<button data-a="noteFilter:'+i+'" aria-pressed="'+(i===filter)+'">'+t+'</button>').join('')
  const html=all.slice(0,limit).map(({name,t,code,id,i,n,note,video,score,fresh,baseReply})=>{
   const tag=fresh?'Новый ответ':filter===4?'Реакции и ответы · '+score:''
   return '<article class="feedbackRow" tabindex="-1" data-note="'+code+'"><div class="noteBy"><b>'+esc(name)+'</b>'+ico('noteMenu:'+code,'more','Действия с комментарием')+'</div>'+badge(s,id,i)+
    '<small>'+esc(posts[id][2].slice(0,64))+'</small><p>'+format(t,s.h)+'</p>'+(tag?'<small class="noteTag">'+tag+'</small>':'')+
    shopPath.comment(id,i)+(note?'<div class="creatorAnswer"><b>Ваш ответ</b><p>'+format(note.text,s.h)+'</p>'+responseItem(note)+'</div>':baseReply?'<div class="creatorAnswer"><b>Ваш ответ</b><p>'+esc(initialComments[id][1][1])+'</p></div>':'')+
    '<div class="noteOps">'+(!note&&!baseReply?btn('authorAnswer:'+id+':'+n,'Ответить'):'')+filmAction(id,i,video)+btn('noteOpen:'+code,'К обсуждению')+'</div></article>'
  }).join('')
  panel('Комментарии','<div class="noteDesk">'+btn('noteTopics','Частые вопросы'+icon('forward'),'ideaEntry')+'<div class="noteFilters">'+tabs+'</div>'+(html||'<p class="noteEmpty">Здесь пока нет комментариев</p>')+(limit<all.length?btn('noteMore','Показать ещё','soft'):'')+'</div>')
  const rail=dlg.querySelector('.noteFilters'),tab=rail.children[filter]
  rail.scrollLeft=tab.offsetLeft-rail.offsetLeft-(rail.clientWidth-tab.offsetWidth)/2
 }
 function filmAction(id,i,video){
  return video!=null?btn('notePlay:'+id+':'+i,icon('play')+'Видеоответ','filmLink'):btn('noteFilm:'+id+':'+i,'Ответить видео','replyButton filmReply')
 }
 function navigate(to,id,i){
  const r=remember(id,i)
  go(to)
  if(stack.length&&route!==r.route)stack.at(-1).noteReturn=r
 }
 function handle(a){
  const [k,p,n]=a.split(':'),id=+p,i=+n
  if(k==='noteTopics'){topics();return true}
  if(k==='noteGroup'){topics(groups().find(g=>g.rows.some(r=>r.code===p+':'+n))?.slug);return true}
  if(k==='noteDeskBack'){desk(true);return true}
  if(k==='noteExpand'){topics(dlg.querySelector('.topics')?.dataset.topic,id+20);return true}
  if(k==='noteReturn'){restore(menu);return true}
  if(k==='noteFilter'||k==='noteMore'){
   if(!dlg.querySelector('.noteDesk'))return true
   const y=dlg.scrollTop
   if(k==='noteMore')limit+=30
   else{if(!labels[id])return true;filter=id;limit=30}
   desk(true)
   if(k==='noteMore')dlg.scrollTop=y
   else dlg.querySelectorAll('.noteFilters button')[filter]?.focus({preventScroll:true})
   return true
  }
  if(!['noteMenu','noteReply','noteToggle','notePin','noteLove','noteAuthor','noteFilm','notePlay','noteOpen','noteSource'].includes(k))return false
  if(!valid(id,i))return true
  if(k==='noteMenu')actions(id,i,!!dlg.querySelector('.noteDesk'))
  else if(k==='notePin'||k==='noteLove')moderate(k,id,i)
  else if(k==='noteSource'){go((isClip(id)?'video:':'post:')+id);show(id,i)}
  else{
   if(dlg.querySelector('.noteMenu'))restore(menu)
   if(k==='noteReply')commentAction('reply:'+id+':'+i)
   if(k==='noteToggle')commentAction('noteLike:'+id+':'+i,dlg.querySelector('[data-a="noteLike:'+id+':'+i+'"]'))
   if(k==='noteAuthor')answerReader(id,signed(id,i))
   if(k==='noteFilm'&&authorDesk.ownPost(id)&&questionAt(id,signed(id,i)))authorDesk.replyVideo(remember(id,i))
   if(k==='notePlay'){
    const video=authorDesk.videoAnswers().get(id+':'+i)
    if(video!=null)navigate('video:'+video,id,i)
   }
   if(k==='noteOpen'){
    const s=read();s.seen[id+':'+i]=true;personalWrite(key,s)
    navigate((isClip(id)?'video:':'post:')+id,id,i);show(id,i)
   }
  }
  return true
 }
 return {topics,state,signed,absolute,format,badge,sort,show,restore,handle,desk,source,filmAction}
})()

function commentDesk(){dialogue.desk()}
function replyForm(title,question,save,parent){
 panel(title,'<form class="feedback"><p>'+esc(question)+'</p><label>Ответ<textarea required maxlength="500" placeholder="Напишите ответ"></textarea></label><small>Ответ будет виден в этом профиле.</small><button class="cta" disabled>Ответить</button></form>',parent)
 const f=dlg.querySelector('form'),field=f.querySelector('textarea'),button=f.querySelector('button')
 field.oninput=()=>button.disabled=!field.value.trim()
 f.onsubmit=e=>{e.preventDefault();if(field.value.trim())save(field.value.trim())}
}
// Nonnegative indices are buyer comments. Negative indices address the seeded questions.
let responseOrigin=null
function questionAt(post,index){
 if(index>=0)return comments[post]?.[index]
 const seed=-index-1
 if(excludedComment(post,seed))return
 const msg=initialComments[post]?.[seed]
 return msg&&authorForName(msg[0])!==posts[post]?.[0]?msg[1]:null
}
function rememberResponse(post,index){
 responseOrigin={post,index,route,theme:dlg.querySelector('.topics')?.dataset.topic,owner:shoppingKey,y:dlg.querySelector('.messages')?.scrollTop||0,top:dlg.scrollTop,desk:route==='studio:author'}
}
function resumeResponse(){
 const r=responseOrigin
 responseOrigin=null
 if(!r||r.owner!==shoppingKey||r.route!==route||!authorDesk.visible(r.post))return false
 if(r.theme!=null)dialogue.topics(r.theme);else if(r.desk)dialogue.desk(true)
 else thread(r.post)
 const list=dlg.querySelector('.messages')
 if(list)list.scrollTop=r.y
 dlg.scrollTop=r.top
 const target=dlg.querySelector('[data-response="'+r.index+'"]')
 if(target&&list){
  const box=target.getBoundingClientRect(),bounds=list.getBoundingClientRect()
  if(box.bottom>bounds.bottom||box.top<bounds.top)target.scrollIntoView({block:'nearest'})
  target.querySelector('button')?.focus({preventScroll:true})
 }
 return true
}
function closeResponse(){
 if(!responseOrigin||!dlg.open||!dlg.querySelector('.quick,.itemAnswer'))return false
 return resumeResponse()
}
function answerReader(post,index){
 const question=questionAt(post,index)
 if(!question||!authorDesk.ownPost(post)||(!dlg.querySelector('.discussion')&&route!=='studio:author'))return
 rememberResponse(post,index)
 const preferred=questionItems[post+':'+dialogue.absolute(post,index)]
 const items=authorDesk.replyItems(post).sort((a,b)=>Number(b===preferred)-Number(a===preferred))
 const choices=items.map(i=>'<label class="fastSku">'+pic(i)+'<span>'+esc(goods[i][1])+'<small>'+price(goods[i][2])+'</small></span><input type="radio" name="sku" value="'+i+'"></label>').join('')
 const attach=items.length?'<details><summary>'+icon('bag')+'<span>Прикрепить товар</span>'+icon('down')+'</summary>'+choices+'<label class="noItem"><input type="radio" name="sku" value="" checked>Без товара</label></details>':''
 panel('Ответ от автора','<form class="feedback itemAnswer"><p>'+esc(question)+'</p>'+(shopPath.available(post,preferred)?'<b class="askedTitle">'+esc(goods[preferred][1])+'</b>':'')+'<label>Ответ<textarea required maxlength="500" placeholder="Напишите ответ"></textarea></label>'+attach+'<small role="status">Ответ виден только в этом профиле.</small><button class="cta" disabled>Ответить</button></form>','returnDiscussion')
 const f=dlg.querySelector('form'),field=f.querySelector('textarea'),button=f.querySelector('.cta')
 const choice=()=>f.querySelector('[name=sku]:checked')?.value
 field.oninput=()=>button.disabled=!field.value.trim()
 f.onchange=e=>{if(e.target.name!=='sku')return
  const details=f.querySelector('details')
  if(!details)return
  details.open=false
  f.querySelector('summary span').textContent=choice()?goods[+choice()][1]:'Прикрепить товар'
  f.querySelector('summary').focus({preventScroll:true})
 }
 f.onsubmit=e=>{
  e.preventDefault()
  const text=field.value.trim(),list=authorNotes(),item=choice()?Number(choice()):null
  if(!text||!f.isConnected||!authorDesk.ownPost(post)||questionAt(post,index)!==question)return
  if(list.some(r=>r.post===post&&r.index===index))return resumeResponse()
  const status=f.querySelector('[role=status]')
  if(item!==null&&(!recheckCatalog()||!authorDesk.replyItems(post).includes(item))){status.textContent='Товар недоступен. Выберите другой или отправьте ответ без товара.';return}
  if(!personalWrite('authorNotes3',[...list,{post,index,text,item}])){status.textContent='Не удалось сохранить ответ';return}
  if(index>=0)signalEvent('response',post,'Ответ на комментарий',authorDesk.identity().name+' · '+text.slice(0,110),{author:0,index})
  resumeResponse()
  syncClips()
  const bar=main.querySelector('[data-post="'+post+'"] .bar')
  if(bar)bar.innerHTML=actions(post)
 }
}
function responseItem(note){
 const i=note.item
 if(!Number.isInteger(i)||!goods[i])return ''
 if(!linked(note.post,i))return '<small>Товар недоступен</small>'
 return btn('replyItem:'+note.post+':'+note.index,pic(i)+'<span>'+esc(goods[i][1])+'<strong>'+price(goods[i][2])+'</strong></span>'+icon('forward'),'replySku')
}
function openResponseItem(post,index){
 const note=authorNotes().find(n=>n.post===post&&n.index===index)
 if(!note||!Number.isInteger(note.item)||!goods[note.item]||!linked(post,note.item)||!authorDesk.visible(post)||!questionAt(post,index))return
 rememberResponse(post,index)
 source={id:post,ref:captureRef(post,note.item),route,y:main.scrollTop,stack:stack.slice()}
 betaPath.event('card',note.item);sheetProduct(note.item)
}
function belowComment(id,index,state){
 if(posts[id][0]!==0||isBlocked(0))return ''
 const i=dialogue.absolute(id,index),code=id+':'+i,r=state.notes.get(code),video=state.videos.get(code)
 const answer=r?'<div class="creatorAnswer" data-response="'+index+'"><b>'+esc(authorDesk.identity().name||authors[0])+' · Автор</b><p>'+dialogue.format(r.text,state.h)+'</p>'+responseItem(r)+'</div>':''
 const can=state.owner&&!!questionAt(id,index)
 const film=can||video!=null?dialogue.filmAction(id,i,video):''
 return answer+((can&&!r)||film?'<div class="answerTools">'+(can&&!r?btn('authorAnswer:'+id+':'+index,'Ответить как автор','replyButton asAuthor'):'')+film+'</div>':'')
}
function checkWatches(){
 if(!signedIn||!watchData.enabled?.length)return
 const baseline=watchData.baseline||{},events=[]
 for(const key of watchData.enabled){
  const [num,size]=key.split('-'),id=+num
  if(!goods[id]||skus[id]?.removed)continue
  const unit=goods[id][2],priceAlert=size==='price'
  if(priceAlert?unit>=(baseline[key]??initialPrices[id]):!stock(id,size))continue
  const text=goods[id][1]+(priceAlert?' · Цена снизилась с '+price(baseline[key]??initialPrices[id])+' до '+price(unit):size?' · Размер '+size+' снова в наличии':' · Снова в наличии')
  const time=Date.now()
  events.push({token:'goods-'+key+'-'+time,time,id:'item'+id,size:priceAlert?'':size,text,key})
 }
 if(events.length){
  const next={...watchData,enabled:watchData.enabled.filter(k=>!events.some(e=>e.key===k)),events:events.concat(watchData.events).slice(0,60)}
  if(personalWrite('watch',next))watchData=next
 }
}


;
function eligibleReview(r,key){
 if(!signedIn||!r||!Number.isInteger(r.index)||!Number.isInteger(r.stars)||r.stars<1||r.stars>5||typeof r.text!=='string')return false
 const o=purchase.find(r.order)
 return !!o&&o.items[r.index]?.id===r.product&&key===reviewKey(o,r.index)&&afterSales.journal(o).book.lines[r.index].taken>0
}
function verifiedReviews(i){
 return Object.entries(feedback()).filter(([k,r])=>r?.product===i&&eligibleReview(r,k)).map(([,r])=>r)
}
function reviewContent(r,brand=false){
 const suffix=r.order+':'+r.index
 const reply=typeof r.reply==='string'?r.reply:''
 const photos=Array.isArray(r.photos)?r.photos.filter(validPhoto).slice(0,3):[]
 return '<article class="feedbackRow"><b>★ '+r.stars+' · '+esc(goods[r.product][1])+'</b><p>'+esc(r.text)+'</p>'+
  (photos.length?photoStrip(photos):'')+
  (reply?'<div class="creatorAnswer"><b>'+brands[goods[r.product][0]]+' · Ответ бренда</b><p>'+esc(reply)+'</p></div>':'')+
  (brand?(reply?'':btn('brandAnswer:'+suffix,'Ответить','soft')):btn('review:'+suffix,'Изменить отзыв','soft'))+'</article>'
}
function readMyReview(order,index){
 const o=purchase.find(order)
 const key=o?.items[index]&&reviewKey(o,index),r=feedback()[key]
 if(!eligibleReview(r,key))return panel('Отзыв удалён',btn('close','Закрыть','soft'))
 panel('Ваш отзыв',reviewContent(r))
 enablePhotos(dlg.querySelector('.sheetContent'))
}
function brandReviewList(i){
 if(!workspace.allowed('brand')||route!=='studio:brand'||goods[i]?.[0]!==0)return
 const rows=verifiedReviews(i)
 panel('Отзывы покупателей',rows.map(r=>reviewContent(r,true)).join('')||'<p>У этого товара ещё нет отзывов.</p>')
 enablePhotos(dlg.querySelector('.sheetContent'))
}
function answerReview(order,index){
 if(!workspace.allowed('brand')||route!=='studio:brand')return
 const o=purchase.find(order),key=o?.items[index]&&reviewKey(o,index),r=feedback()[key]
 if(!eligibleReview(r,key)||goods[r.product][0]!==0||r.reply)return
 replyForm('Ответ MUSE',r.text||'Оценка · '+r.stars+' из 5',text=>{
  const data=feedback()
  if(JSON.stringify(r)!==JSON.stringify(data[key]))return brandReviewList(r.product)
  data[key].reply=text
  if(!personalWrite('feedback',data))return
  signalEvent('review',order,'Ответ на отзыв','MUSE · '+text.slice(0,100),{index})
  brandReviewList(r.product)
 },'brandReviews:'+r.product)
}


;
function blockedIds(){return readList('blocks3').filter(i=>Number.isInteger(i)&&authors[i])}
function isBlocked(i){return blockedIds().includes(i)}
function authorForName(name){return authors.findIndex(a=>a.startsWith(name+' '))}
function excludedComment(id,index){
 const msg=initialComments[id]?.[index]
 if(!msg)return false
 return isBlocked(authorForName(msg[0]))||readList('commentFlags3').some(r=>r?.id===id&&r.index===index)
}
function blockOptions(i){
 if(!authors[i])return
 panel('Действия с профилем','<h3>'+authors[i]+'</h3>'+btn('blockPrompt:'+i,'Заблокировать','soft')+btn('close','Отмена','soft'))
}
function changeBlock(i,on){
 if(!authors[i])return
 const list=new Set(blockedIds())
 if(on&&following.has('author:'+i)&&!changeFollow('author:'+i,false))return
 if(on)list.add(i);else list.delete(i)
 if(!personalWrite('blocks3',[...list]))return
 recommendations.refresh()
 if(on){
  for(const [id,index] of replyTarget)if(excludedComment(id,index))replyTarget.delete(id)
  go('feed',true)
  panel('Профиль заблокирован','<p>'+authors[i]+' больше не появится в ленте, поиске и комментариях. Управлять блокировками можно в меню профиля.</p>'+btn('unblock:'+i,'Отменить блокировку','soft')+btn('close','Готово','cta'))
 }else{
  go(route,true,main.scrollTop,0)
  blockedList()
 }
}
function blockedList(){
 const rows=blockedIds().map(i=>btn('unblock:'+i,'<span>'+authors[i]+'</span><b>Разблокировать</b>','tasteUndo'))
 panel('Заблокированные',rows.join('')||'<p>Нет заблокированных профилей.</p>'+btn('close','Готово','soft'))
}
function handleSafety(k,i,j){
 if(k==='profileSafety')blockOptions(i)
 else if(k==='blocked')blockedList()
 else if(k==='blockPrompt'&&authors[i])panel('Заблокировать профиль?','<p>'+authors[i]+' исчезнет из ленты, поиска и комментариев. Подписка отменится. Блокировка действует в вашем профиле.</p>'+btn('confirmBlock:'+i,'Заблокировать','cta')+btn('close','Отмена','soft'))
 else if(k==='confirmBlock'||k==='unblock')changeBlock(i,k==='confirmBlock')
 else if(k==='flagComment'&&initialComments[i]?.[j]){
  const [name,text]=initialComments[i][j],author=authorForName(name)
  panel('Комментарий','<p>'+esc(name)+' · '+esc(text)+'</p>'+btn('flagReason:'+i+':'+j,'Пожаловаться и скрыть','soft')+(author>=0?btn('blockPrompt:'+author,'Заблокировать автора','soft'):'')+btn('talk:'+i,'К обсуждению','soft'))
 }else if(k==='flagReason'){
  panel('Причина жалобы','<p>Комментарий будет скрыт в этом профиле. Обращение не отправляется модератору.</p>'+reasons.map((s,n)=>btn('fileFlag:'+i+':'+j+':'+n,s,'soft')).join(''),'flagComment:'+i+':'+j)
 }else if(k==='restoreFlag'){
  if(personalWrite('commentFlags3',readList('commentFlags3').filter(r=>r.id!==i||r.index!==j)))showComplaints()
 }else return false
 return true
}
function fileFlag(id,index,reason){
 if(!initialComments[id]?.[index]||!reasons[reason])return
 const rows=readList('commentFlags3')
 if(!rows.some(r=>r.id===id&&r.index===index)){
  if(!personalWrite('commentFlags3',[...rows,{id,index,reason}]))return
  if(replyTarget.get(id)===index)replyTarget.delete(id)
 }
 thread(id)
}
function reportedComments(){
 return readList('commentFlags3').filter(r=>initialComments[r?.id]?.[r.index]&&reasons[r.reason]).map(r=>'<h3>Скрытый комментарий</h3><p>'+esc(initialComments[r.id][r.index][0])+' · '+esc(reasons[r.reason])+'</p>'+btn('restoreFlag:'+r.id+':'+r.index,'Вернуть и убрать жалобу','soft')).join('')
}
function blockedRoute(a){
 const [kind,n]=a.split(':')
 return kind==='author'?isBlocked(+n):['video','post'].includes(kind)&&isBlocked(posts[+n]?.[0])
}
addEventListener('storage',e=>{
 if(e.key!==shoppingKey+'.blocks3')return
 recommendations.refresh()
 if(blockedRoute(route))go('feed',true)
 else if(!dlg.open&&['feed','subs','people'].includes(route))go(route,true,main.scrollTop,0)
 else if(dlg.querySelector('.discussion'))refreshOpenThread()
})
function discussionCount(id){
 const base=(initialComments[id]||[]).filter((_,n)=>!excludedComment(id,n)).length
 const mine=comments[id]?.length||0
 const answers=isBlocked(0)?0:authorNotes().filter(r=>r.post===id&&(r.index<0?!!questionAt(id,r.index):r.index<mine)).length
 const videos=posts[id]?.[0]===0?[...authorDesk.videoAnswers().keys()].filter(k=>k.startsWith(id+':')).length:0
 return base+mine+answers+videos
}


;
const savedView={owner:'',tabs:[],undo:null}
function shelfContext(){
 if(savedView.owner!==shoppingKey){
  savedView.owner=shoppingKey;savedView.undo=null
  savedView.tabs=[0,1].map(()=>({q:'',filter:'all',y:0}))
 }
 return savedView.tabs[libraryTab]
}
function visibleSaves(){return [...saved].reverse().filter(j=>posts[j]&&authorDesk.visible(j)&&!isBlocked(posts[j][0]))}
function savedMeta(i){
 const row=personalRead('saveDetails',{})?.[i]
 return {size:purchase.sizes.includes(row?.size)?row.size:'',unit:Number.isSafeInteger(row?.unit)?row.unit:0}
}
function rememberFavorite(i){
 const data=personalRead('saveDetails',{})||{}
 if(bookmarks.has(i))data[i]={size:chosen.has(i)?purchase.sizeOf(i):'',unit:goods[i][2]}
 else delete data[i]
 personalWrite('saveDetails',data)
}
function libraryItems(){
 const {q,filter}=shelfContext(),postsTab=libraryTab===1
 const match=s=>q.toLowerCase().trim().split(/\s+/).every(t=>s.toLowerCase().includes(t))
 const ids=postsTab?visibleSaves():[...bookmarks].reverse().filter(i=>goods[i])
 const rows=ids.map(i=>{
  if(postsTab){
   const [author,,text,items]=posts[i],clip=isClip(i)
   if(filter==='clips'&&!clip||filter==='photos'&&clip||!match([text,authors[author],...items.map(j=>goods[j][1]+' '+brands[goods[j][0]])].join(' ')))return ''
   return '<div class="savedTile">'+btn((clip?'video:':'post:')+i,scene(i)+(clip?icon('content'):''),'tile',authors[author]+' · '+text)+ico('dropSave:1:'+i,'save-on','Убрать публикацию из сохранённого','dropSave')+'</div>'
  }
  const [brand,name,unit]=goods[i],{size,unit:was}=savedMeta(i)
  const ref=savedOrigin(i),by=ref?authors[ref.author]:''
  const ok=size?!!stock(i,size):skuSizes(i).some(z=>stock(i,z)),sale=was&&was>unit
  if(filter==='stock'&&!ok||filter==='drop'&&!sale||!match([name,brands[brand],size,by].join(' ')))return ''
  const note=[size&&!ok?size+' нет в наличии':size,by].filter(Boolean).join(' · ')
  return '<div class="savedTile">'+btn('item:'+i,pic(i)+'<span>'+esc(name)+'</span><b>'+skuLabel(i)+(sale&&ok?' <del>'+price(was)+'</del>':'')+'</b>'+(note?'<small>'+esc(note)+'</small>':''),'productTile')+ico('dropSave:0:'+i,'save-on','Убрать из сохранённого · '+name,'dropSave')+'</div>'
 }).join('')
 if(!ids.length)return postsTab?profileBlank('save','Здесь будут публикации','Нажмите на закладку под постом или в ролике.','feed','Перейти в ленту'):profileBlank('save','Здесь будут товары','Нажмите на закладку рядом с товаром.','catalog','Открыть каталог')
 if(!rows)return '<div class="pad"><p>По этим условиям ничего нет</p>'+btn('savedReset','Сбросить поиск и фильтры','soft')+'</div>'
 return '<div class="'+(postsTab?'postGrid':'profileGrid')+'">'+rows+'</div>'
}
function libraryPage(){
 const ctx=shelfContext(),postsTab=libraryTab===1
 const tabs=['Товары '+bookmarks.size,'Публикации '+visibleSaves().length].map((t,n)=>'<button data-a="library:'+n+'" aria-pressed="'+(libraryTab===n)+'">'+t+'</button>').join('')
 const filters=[['all','Все'],...(postsTab?[['clips','Ролики'],['photos','Посты']]:[['stock','В наличии'],['drop','Подешевели']])]
 const options=filters.map(([key,t])=>'<button data-a="sFilter:'+key+'" aria-pressed="'+(ctx.filter===key)+'">'+t+'</button>').join('')
 const undo=savedView.undo?.tab===libraryTab?'<div class="saveUndo" role="status">Убрано из сохранённого'+btn('undoSave','Вернуть')+'</div>':''
 return '<div class="mineTop">'+ico('back','back','Назад')+'<h1>Сохранённое</h1>'+ico('workspace','user','Сменить профиль')+'</div><div class="libraryTabs">'+tabs+btn('listHome','Подборки')+'</div>'+
 '<div class="saveSearch">'+icon('search')+'<input id="savedQuery" type="search" autocomplete="off" maxlength="70" value="'+esc(ctx.q)+'" aria-label="Искать в сохранённом" placeholder="'+(postsTab?'Автор, текст или товар':'Товар, бренд или автор')+'"></div><div class="saveOptions">'+options+'</div>'+undo+'<div id="savedResults">'+libraryItems()+'</div>'
}
function libraryAction(a){
 const [k,n,j]=a.split(':')
 if(k==='account'&&route==='account:saved')return false
 if(!['sFilter','savedReset','dropSave','undoSave'].includes(k)||route!=='account:saved')return false
 const ctx=shelfContext(),set=libraryTab?saved:bookmarks
 let y=0
 if(k==='dropSave'||k==='undoSave'){
  const row=k==='dropSave'?{tab:+n,id:+j,index:[...set].indexOf(+j)}:savedView.undo
  if(!row||row.tab!==libraryTab||row.index<0)return true
  const before=[...set]
  if(k==='dropSave')set.delete(row.id)
  else if(!set.has(row.id)){
   const ids=before.slice();ids.splice(row.index,0,row.id);set.clear();for(const id of ids)set.add(id)
  }
  if(!storeSocial()){set.clear();for(const id of before)set.add(id);return true}
  savedView.undo=k==='dropSave'?row:null
  y=main.scrollTop
 }else if(k==='savedReset'){ctx.q='';ctx.filter='all'}
 else ctx.filter=n
 go(route,true,y,0)
 if(k==='dropSave')main.querySelector('[data-a=undoSave]')?.scrollIntoView({block:'nearest'})
 if(k==='sFilter')main.querySelector('[data-a="'+a+'"]')?.focus({preventScroll:true})
 return true
}
function bindLibrary(){
 const field=main.querySelector('#savedQuery')
 if(!field)return
 const ctx=shelfContext()
 field.oninput=()=>{ctx.q=field.value;main.querySelector('#savedResults').innerHTML=libraryItems();rememberShoppingPage()}
 field.onkeydown=e=>{if(e.key==='Enter')field.blur()}
}
function restoreLibrary(data){
 if(!data||data.owner!==shoppingKey||!Array.isArray(data.tabs)||data.tabs.length!==2)return
 savedView.owner=shoppingKey;savedView.tabs=data.tabs
}


;
function keepPlace(frame){
 const active=main.querySelector('.watching video')||[...main.querySelectorAll('video')].find(v=>!v.paused)
 const reel=active&&active.readyState>0?{id:+active.dataset.id,time:active.currentTime}:null
 const first=['feed','subs'].includes(route)?[...main.querySelectorAll('.entry')].find(el=>el.getBoundingClientRect().bottom>main.getBoundingClientRect().top+80):null
 const id=+route.split(':')[1]
 frame.place={reel,anchor:first?{id:+first.dataset.post,top:first.getBoundingClientRect().top-main.getBoundingClientRect().top}:null,
  saved:route==='account:saved'?libraryTab:null,tab:route.startsWith('item:')?productTabs.get(id):null,
  open:[...main.querySelectorAll('details')].map((el,n)=>el.open?n:-1).filter(n=>n>=0),
  angle:route.startsWith('item:')?angles.get(id):null,refinement:route==='catalog'?structuredClone(refinement):null,
  strip:main.querySelector('.itemTabs')?.scrollLeft||0,compact:nav.classList.contains('compact'),
  bag:[...expandedPosts].filter(n=>main.querySelector('[data-post="'+n+'"] .goodsLayer.open')),
  focus:main.contains(document.activeElement)?document.activeElement.dataset.a:null}
 return frame
}
function preparePlace(frame){
 const p=frame.place
 if(!p)return
 if(p.reel&&posts[p.reel.id])positions.set(p.reel.id,p.reel.time)
 const id=+frame[0].split(':')[1]
 if(p.tab!=null)productTabs.set(id,p.tab)
 if(p.angle!=null)angles.set(id,p.angle)
 if(p.saved!=null)libraryTab=p.saved
 if(p.refinement)refinement=p.refinement
 if(frame[0].startsWith('item:')){
  source=creditPath.restore(frame[6],id)
 }
 for(const i of p.bag||[])if(posts[i])expandedPosts.add(i)
}
function recoverPlace(frame){
 if(frame.collection)requestAnimationFrame(()=>collectionsUX.resume(frame))
 if(frame.noteReturn)requestAnimationFrame(()=>dialogue.restore(frame.noteReturn))
 const p=frame.place
 if(!p||route!==frame[0])return
 for(const i of p.bag||[])if(!expandedPosts.has(i)&&main.querySelector('.goodsLayer[data-list="'+i+'"]'))toggleThings(i)
 if(p.open.length){
  const list=main.querySelectorAll('details')
  for(const n of p.open)if(list[n])list[n].open=true
  main.scrollTop=frame[1]
 }
 const tabs=main.querySelector('.itemTabs')
 if(tabs)tabs.scrollLeft=p.strip
 if(p.anchor){
  const el=main.querySelector('[data-post="'+p.anchor.id+'"]')
  if(el)main.scrollTop+=el.getBoundingClientRect().top-main.getBoundingClientRect().top-p.anchor.top
 }
 nav.classList.remove('compact');navScrollY=scrollPosition()
 if(p.focus)main.querySelector('[data-a="'+CSS.escape(p.focus)+'"]')?.focus({preventScroll:true})
}
function bindCreateShortcut(){
 let pending=null,timeout,ignore=0
 const trigger=e=>e.target.closest?.('nav [data-a="make:create"]')
 window.addEventListener('pointerdown',()=>{ignore=0},true)
 function cancel(){clearTimeout(timeout);pending=null}
 function show(){
  cancel()
  if(dlg.open||route!=='studio:author'||!workspace.allowed('author'))return
  ignore=performance.now()+850
  authorDesk.menuQuick()
 }
 nav.addEventListener('pointerdown',e=>{
  cancel()
  if(!trigger(e)||!e.isPrimary||e.button!==0)return
  pending={id:e.pointerId,x:e.clientX,y:e.clientY}
  timeout=setTimeout(()=>{
   if(!pending)return
   pending.ready=true
   if(!reduced.matches)try{navigator.vibrate?.(12)}catch{}
  },465)
 })
 window.addEventListener('pointermove',e=>{
  if(pending&&pending.id===e.pointerId&&Math.hypot(e.clientX-pending.x,e.clientY-pending.y)>10){cancel();ignore=performance.now()+800}
 },{passive:true})
 window.addEventListener('blur',cancel)
 window.addEventListener('pointercancel',cancel,true)
 window.addEventListener('pointerup',e=>{
  if(pending?.ready&&pending.id===e.pointerId)show()
  else cancel()
 },true)
 nav.addEventListener('contextmenu',e=>{if(trigger(e)){e.preventDefault();if(pending)pending.ready=true;else if(!dlg.open)show()}})
 nav.addEventListener('keydown',e=>{if(trigger(e)&&(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')){e.preventDefault();show()}})
 window.addEventListener('click',e=>{
  if(performance.now()<ignore&&(trigger(e)||dlg.open&&!dlg.contains(e.target))){e.preventDefault();e.stopImmediatePropagation()}
 },true)
}
function bindRoleShortcut(){
 let press,timer,ignore=0
 function stop(){clearTimeout(timer);press=null}
 function choose(){
  stop()
  if(!workspace.allowed('author')||dlg.open||nav.querySelector('[data-a="make:create"][aria-current="page"]'))return
  ignore=performance.now()+800
  act('workspace')
 }
 const tab=e=>e.target.closest('nav [data-a="account"],nav [data-a="make:mine"]')
 nav.addEventListener('pointerdown',e=>{
  stop()
  if(!tab(e)||e.button!==0||!e.isPrimary||!workspace.allowed('author'))return
  press={x:e.clientX,y:e.clientY,id:e.pointerId}
  timer=setTimeout(()=>{if(press)press.ready=true},480)
 })
 window.addEventListener('pointermove',e=>{
  if(press&&press.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)stop()
 },{passive:true})
 window.addEventListener('pointerup',e=>{
  if(press?.ready&&e.pointerId===press.id)choose()
  else stop()
 },true)
 for(const event of ['pointercancel','blur'])window.addEventListener(event,stop)
 nav.addEventListener('contextmenu',e=>{if(tab(e)&&workspace.allowed('author')){e.preventDefault();if(press)press.ready=true;else choose()}})
 nav.addEventListener('keydown',e=>{if(tab(e)&&e.shiftKey&&e.key==='F10'){e.preventDefault();if(press)press.ready=true;else choose()}})
 window.addEventListener('click',e=>{if(performance.now()<ignore&&(tab(e)||!dlg.contains(e.target)&&dlg.open)){e.preventDefault();e.stopImmediatePropagation()}},true)
}


;
// Добровольный отчёт живёт только во вкладке. Сохраняем счётчики без содержимого форм.
const betaPath=(()=>{
 const names={feed:'Лента',subs:'Подписки',post:'Публикация',video:'Ролик',catalog:'Каталог',item:'Карточка товара',cart:'Корзина',checkout:'Оформление',success:'Заказ оформлен',saved:'Сохранённое'}
 const steps={media:'Посмотрели публикацию',bag:'Открыли товары в кадре',card:'Открыли товар',added:'Добавили в корзину',checkout:'Начали оформление',paid:'Оформили заказ'}
 const issues={sold:'Не хватило товара',price:'Цена изменилась',reject:'Платёж отклонён',changed:'Корзина изменилась',write:'Не удалось сохранить заказ'}
 const reasons=['Сравниваю варианты','Не подошла цена','Не уверен в размере','Не подходит доставка','Не получилось оплатить','Вернусь позже','Другая причина']
 const key=()=>shoppingKey+'.path12'
 let owner='',data=null,last=performance.now(),idle=last,view=''
 function fresh(){return {counts:{},seconds:{},friction:{},reasons:{},content:{},last:'',exit:'',purchases:0}}
 function sync(){
  if(owner===key())return
  owner=key();data=null;view='';last=performance.now()
  try{const d=JSON.parse(vault.tab.getItem(owner))
   if(d?.counts&&d.seconds&&d.reasons&&d.friction&&d.content)data=d
  }catch{}
 }
 function flush(){
  if(!data||owner!==key())return
  try{vault.tab.setItem(owner,JSON.stringify(data))}catch{}
 }
 const inc=(obj,k,n=1)=>obj[k]=(obj[k]||0)+n
 function tick(){
  sync()
  const now=performance.now(),gap=now-last;last=now
  if(!data||!view||document.hidden||dlg.open||gap<0||gap>3000||now-idle>60000)return
  inc(data.seconds,view,Math.round(gap))
 }
 function event(type,id){
  sync()
  if(!data)return
  if(steps[type]){
   inc(data.counts,type)
   if(type==='paid'){data.exit='';data.purchases++}
   if(Number.isInteger(id)&&(type==='media'||type==='card')){
    const code=(type==='media'?'p':'i')+id
    inc(data.content,code)
   }
  }else if(issues[type])inc(data.friction,type)
  flush()
 }
 function screen(a,old){
  tick()
  const k=a==='account:saved'?'saved':a.split(':')[0]
  view=names[k]?k:''
  if(!data||a===old)return
  if(old==='checkout'&&!a.startsWith('success:')&&a!=='pickup')data.exit='checkout'
  if(old==='cart'&&a!=='checkout'&&purchase.count())data.exit='cart'
  if(view)data.last=view
  if(k==='item')event('card',+a.split(':')[1])
  if(k==='checkout'&&old!=='pickup')event('checkout')
  flush()
 }
 function show(){
  tick();flush()
  const note='<p>Только в этой вкладке и текущем профиле. Считаем действия, время на экранах и ошибки. Тексты, контакты и платёжные данные не записываем. На сервер ничего не отправляем.</p>'
  if(!data)return panel('Путь к покупке','<div class="pathStats">'+note+btn('pathStart','Начать проверку','cta')+'</div>','profileMenu')
  const row=(t,n)=>'<div><span>'+esc(t)+'</span><b>'+esc(String(n))+'</b></div>'
  const group=(title,items)=>items?'<h3>'+title+'</h3>'+items:''
  const most=Object.entries(data.content).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([id,n])=>{
   const i=+id.slice(1)
   if(id[0]==='i')return goods[i]?row(goods[i][1],n):''
   return posts[i]&&authorDesk.visible(i)&&!isBlocked(posts[i][0])?row((isClip(i)?'Ролик':'Пост')+' №'+(i+1)+' · '+authors[posts[i][0]],n):''
  }).join('')
  const times=Object.keys(names).filter(k=>data.seconds[k]>=500).sort((a,b)=>data.seconds[b]-data.seconds[a]).map(k=>row(names[k],Math.round(data.seconds[k]/1000)+' с')).join('')
  const list=(values,labels)=>Object.keys(labels).filter(k=>values[k]).map(k=>row(labels[k],values[k])).join('')
  const reason=list(data.reasons,reasons)
  const html='<div class="pathStats">'+(data.exit?'<p>Последний выход без покупки · '+names[data.exit]+'</p>':'')+
    group('Действия',Object.keys(steps).map(k=>row(steps[k],data.counts[k]||0)).join(''))+
    group('Что смотрели',most)+group('Время на экранах',times)+group('Препятствия',list(data.friction,issues))+
    group('Отмечено покупателем',reason||'<p>Причина не указана.</p>')+
    (purchase.count()?btn('pathWhy','Указать причину','soft'):'')+
    '<p>Повторные действия учитываются. Время приблизительное. Паузы свыше минуты, свёрнутые вкладки и открытые панели исключены.</p>'+note+
    btn('pathClear','Остановить и очистить','soft')+'</div>'
  panel('Путь к покупке',html,'profileMenu')
 }
 function clear(){
  try{vault.tab.removeItem(key())}catch{}
  data=null
 }
 function handle(k,i){
  if(!k.startsWith('path'))return false
  sync()
  if(k==='pathStart'){data=fresh();idle=last=performance.now();flush();panel('Проверка началась','<p>Откройте ленту или каталог. Результат появится в меню профиля, в разделе «Путь к покупке».</p>'+btn('close','Готово','cta'))}
  else if(k==='pathClear'){clear();show()}
  else if(k==='pathWhy'&&data)panel('Что мешает оформить заказ?','<p>Ответ по желанию. Он останется в этой вкладке.</p>'+reasons.map((s,n)=>btn('pathReason:'+n,s,'soft')).join('')+btn('close','Пропустить','soft'))
  else if(k==='pathReason'&&data&&reasons[i]){inc(data.reasons,i);flush();if(route==='cart'){dismissPanel();socialNotice('Ответ сохранён в этой вкладке')}else show()}
  else show()
  return true
 }
 for(const type of ['pointerdown','keydown','wheel'])document.addEventListener(type,()=>{idle=performance.now()},{passive:true,capture:true})
 document.addEventListener('visibilitychange',()=>{last=performance.now();flush()})
 addEventListener('pagehide',flush)
 setInterval(()=>{if(data)tick()},1000)
 return {event,screen,handle,clear,enabled:()=>{sync();return !!data}}
})()

const shoppingPage=history.state
initMember()
vault.start()
viewed.prune()
restoreWatch()
authorDesk.load()
readShelf(false)
initShopping()
initSheets()
bindRoleShortcut()
collectionsUX.hold()
bindCreateShortcut()
restoreSocial()
recommendations.restore()
initMedia()
recommendations.start()
document.onkeydown=e=>{
 if(e.key==='Escape'&&!dlg.open&&e.target.closest?.('.goodsLayer.open')){
  e.preventDefault()
  e.target.closest('.goodsLayer').querySelector('.reveal').click()
  return
 }
 if(mode==='fig'){if(e.key==='Escape')figBack();return}if(e.key==='Escape')back();if(currentPlayer&&!dlg.open&&['ArrowDown','ArrowUp'].includes(e.key))act(e.key==='ArrowDown'?'next':'prev')}
function hash(){
 const jump=location.hash.match(/^#desk-(brand|author)$/)
 if(jump){
  history.replaceState(null,'',location.pathname+location.search+'#account')
  go('account',true)
  return workspace.action('workOpen:'+jump[1])
 }
 if(screening.incoming())return
 sharedShelf=null;if(readShelf())return
 if(shopPath.incoming())return
 const target=location.hash.match(/^#(video|post|item|author|brand):(.*)$/)
 if(target){
  const [,kind,value]=target,i=Number(value)
  const list=kind==='item'?goods:kind==='author'?authors:kind==='brand'?brands:posts
  if(!/^(0|[1-9][0-9]*)$/.test(value)||!list[i]||list===posts&&(authorDesk.local(i)||!authorDesk.visible(i))){
   go('feed',true)
   return panel('Ссылка недоступна','<p>Материал удалён или открывается только в профиле автора.</p>'+btn('close','В ленту','cta'))
  }
  if(kind==='item'){source=null;itemRef=null;pendingRef=null}
  return go(list===posts?(isClip(i)?'video:':'post:')+i:kind+':'+i)
 }
 if(location.hash==='#account:reposts'){history.replaceState(null,'',location.pathname+location.search+'#account');return go('account')}
 const join=location.hash.match(/^#join-(author|brand)$/)
 if(join){
  history.replaceState(null,'',location.pathname+location.search+'#account')
  go('account',true)
  return workspace.action('workApply:'+join[1])
 }
 if(['#switch','#switch-account'].includes(location.hash)&&!signedIn){const next=location.hash==='#switch'?'orders':'accountLogin';history.replaceState(null,'',location.pathname+'#account');go('account');return beginAccess(next)}if(location.hash==='#catalog')return go('catalog');if(location.hash==='#account')return go('account');if(/^#item:[0-9]+$/.test(location.hash)&&goods[+location.hash.slice(6)])return go(location.hash.slice(1));const link=location.hash.match(/^#(author|brand):([0-9]+)$/);if(link&&(link[1]==='author'?authors:brands)[+link[2]])return go(link[1]+':'+Number(link[2]));if(location.hash==='#order'&&!purchase.orders.length&&!purchase.count()){purchase.select(0,'L');purchase.add(0);purchase.add(1);writeShopping();go('cart');return}if(/^#(post|video):[0-9]+$/.test(location.hash)&&posts[Number(location.hash.split(':')[1])]){const id=Number(location.hash.split(':')[1]);go((isClip(id)?'video:':'post:')+id)}}
Promise.resolve({"heart": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path fill-rule=\"evenodd\" d=\"M11.3 6.3C7.8 2.1 2 4 2 9.1C2 13.5 7.2 18 10.6 20.4Q12 21.4 13.4 20.4C16.8 18 22 13.5 22 9.1C22 4 16.2 2.1 12.7 6.3Q12 7.1 11.3 6.3Z\"/></svg>", "comment": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path fill-rule=\"evenodd\" d=\"M12 3.5C6.3 3.5 2.4 6.7 2.4 11.3Q2.4 15.3 6 17.3Q6.6 17.7 5.8 20.1Q5.3 21.5 7.2 21Q9.7 20.4 11.4 19.1C17.8 19.1 21.6 16 21.6 11.3C21.6 6.7 17.7 3.5 12 3.5Z\"/><g><circle cx=\"8\" cy=\"11.3\" r=\"1.15\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"12\" cy=\"11.3\" r=\"1.15\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"16\" cy=\"11.3\" r=\"1.15\" fill=\"currentColor\" stroke=\"none\"/></g></svg>", "repost": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path fill-rule=\"evenodd\" d=\"M6.6 15C1 15 1 7 6.6 7H8Q13 7 18.1 3.7Q21 1.9 21 5.5V16.5Q21 20.1 18.1 18.3Q13 15 8 15Z M8 7V15M6 15L7.4 20Q8 22 10 21.3Q11.4 20.9 10.9 19L9.9 15.1\"/></svg>", "save": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M4.9 8Q4.9 3 10 3H14Q19.1 3 19.1 8V19.2C19.1 21.2 18.2 21.8 16.5 20.6L13.6 18.5Q12 17.4 10.4 18.5L7.4 20.6Q4.9 22.2 4.9 19.2Z\"/></g></svg>", "share": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M4.2 10.9Q1.4 9.1 5.1 8L18.2 3.6Q22.1 2.2 21 6.5L16.7 19.2Q15.5 23 13.5 19.8L11.2 15Q10.6 13.8 9.1 13.2Z M10.4 14L15.1 9.4\"/></g></svg>", "bag": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M4.2 10.9Q4.5 7.7 7.8 7.7H16.2Q19.5 7.7 19.8 11L20.4 16.1Q21 20.9 16.2 20.9H7.8Q3 20.9 3.6 16.1Z M8.1 9.1V6.6C8.1 1.4 15.9 1.4 15.9 6.6V9.1 M10.5 12.4V16.6H14.3\"/></g></svg>", "search": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17.7 10.2C17.7 20.3 2.7 20.4 2.7 10.2C2.7 .5 17.7 .1 17.7 10.2ZM15.6 15.4Q18.7 17.8 21.4 20.4\"/></svg>", "inbox": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M3 10Q3 4.6 8.4 4.6H15.6Q21 4.6 21 10V14Q21 19.5 15.6 19.5H8.4Q3 19.5 3 14Z M4.1 6.6L9.8 11.4Q12 13.3 14.2 11.4L19.9 6.6\"/></g></svg>", "house": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M3.2 12.4Q3.2 9.6 5.5 7.9L9.1 4.6C11.3 2.7 12.8 2.8 15 4.6L18.8 7.8Q21 9.6 21 12.5V15.9Q21 21 16.3 21H15V17.2C15 13.2 9 13.2 9 17.2V21H8Q3.2 21 3.2 16Z\"/></g></svg>", "content": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M3.4 10.7H18.7Q20.8 10.7 20.8 13V16.1Q20.8 21 15.9 21H8.2Q3.4 21 3.4 16.2Z M3.4 10.7L3.1 8.9Q2.7 6.4 5.4 5.9L16.5 3.8Q19.5 3.2 19.7 5.8Q20.1 7.8 17.7 8.2Z M7.4 5.6L10 9.5M13.2 4.5L15.9 8.4\"/><path fill=\"currentColor\" stroke=\"none\" d=\"M10 14.2Q10 12.9 11.3 13.6L14.5 15.3Q15.6 15.9 14.5 16.6L11.3 18.4Q10 19 10 17.7Z\"/></g></svg>", "cart": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M2.8 3.2Q5.7 3.1 6.1 6.4L7.2 12.3Q7.8 15.8 11.6 15.8H15.6Q18.6 15.8 19.7 12.6L21 8.9Q22 6.6 18.9 6.6H6.4\"/><circle cx=\"9.3\" cy=\"19.8\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/><circle cx=\"17.3\" cy=\"19.8\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/></g></svg>", "user": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M16.4 7.1C16.4 13.4 7.5 13.4 7.5 7.1C7.5 1.1 16.4 1.1 16.4 7.1ZM3.8 20C4.3 12 20.1 12.1 20.3 20Q12.5 22 3.8 20Z\"/></g></svg>", "brand": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M4.4 11.7V16Q4.4 20.7 9 20.7H15Q19.6 20.7 19.6 16V11.7M2.6 8.9L4.6 5Q5.4 3.4 7.8 3.4H16.2Q18.6 3.4 19.4 5L21.4 8.9C21.8 12.5 16.8 13.6 15.2 10.6C14 13.3 10 13.3 8.8 10.6C7.2 13.6 2.2 12.5 2.6 8.9Z\"/></g></svg>", "people": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M13 7.6C13 13.1 4.9 13.1 4.9 7.6S13 2.1 13 7.6ZM2.4 19.2C2.7 12.4 15.2 12.4 15.5 19.2Q9 21 2.4 19.2ZM16.6 4.6C20.6 5.6 20.4 10.5 16.6 11.5M18.3 14.9Q21.4 16 21.6 19\"/></g></svg>", "play": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M6.1 6Q6.1 1.6 10 4L18.8 9.4Q23 12 18.8 14.6L10 20Q6.1 22.4 6.1 18Z\"/></g></svg>", "filter": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M3.6 7.3H6M12 7.3H20.4M3.6 16.7H12M18 16.7H20.4M12 7.3a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 16.7a3 3 0 1 1-6 0 3 3 0 1 1 6 0\"/></g></svg>", "info": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M21.3 12A9.3 9.3 0 1 1 2.7 12 9.3 9.3 0 1 1 21.3 12ZM12 11.6V16.5\"/><circle cx=\"12\" cy=\"7.6\" r=\"1.25\" fill=\"currentColor\" stroke=\"none\"/></g></svg>", "more": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M12 5.3v.1M12 11.95v.1M12 18.6v.1\"/></g></svg>", "back": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15.1 4.5L9 10Q6.8 12 9 14L15.1 19.5\"/></svg>", "forward": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8.9 4.5L15 10Q17.2 12 15 14L8.9 19.5\"/></svg>", "down": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4.5 9L10 14Q12 15.9 14 14L19.5 9\"/></svg>", "close": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5.2 5.2L18.8 18.8M18.8 5.2L5.2 18.8\"/></svg>", "minus": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4.8 12H19.2\"/></svg>", "plus": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4.8 12H19.2M12 4.8V19.2\"/></svg>", "check": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3.6 12L8 16.9Q9.2 18.4 10.9 16.7L20.6 6.6\"/></svg>", "heart-on": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path fill-rule=\"evenodd\" d=\"M11.3 6.3C7.8 2.1 2 4 2 9.1C2 13.5 7.2 18 10.6 20.4Q12 21.4 13.4 20.4C16.8 18 22 13.5 22 9.1C22 4 16.2 2.1 12.7 6.3Q12 7.1 11.3 6.3Z\"/></svg>", "save-on": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M4.9 8Q4.9 3 10 3H14Q19.1 3 19.1 8V19.2C19.1 21.2 18.2 21.8 16.5 20.6L13.6 18.5Q12 17.4 10.4 18.5L7.4 20.6Q4.9 22.2 4.9 19.2Z\"/></g></svg>", "up": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4.5 15L10 10Q12 8.1 14 10L19.5 15\"/></svg>", "pin": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M20 10C20 14.4 15.3 19.1 13.1 21Q12 22 10.9 21C8.7 19.1 4 14.4 4 10C4 0 20 0 20 10ZM15 10A3 3 0 1 1 9 10A3 3 0 1 1 15 10Z\"/></g></svg>", "parcel": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M3.5 9Q3.5 6.8 5.6 5.9L10 3.8Q12 2.8 14 3.8L18.4 5.9Q20.5 6.8 20.5 9V15Q20.5 17.3 18.4 18.2L14 20.3Q12 21.4 10 20.3L5.6 18.2Q3.5 17.3 3.5 15Z M4 7.6L12 11.6 20 7.6M12 11.6V20.6M8 5L16 9.6\"/></g></svg>", "return": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 5L4.4 9.2Q2.4 11 4.4 12.8L9 17M3.6 11H13.3Q20.8 11 20.8 18.5\"/></svg>", "star": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"1.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><g><path d=\"M10.5 3.4Q12 .6 13.5 3.4L15.6 7.3 20.1 8Q23.1 8.5 21 10.9L17.8 14.2 18.5 18.8Q19 21.6 16.3 20.3L12 18.3 7.7 20.3Q5 21.6 5.5 18.8L6.2 14.2 3 10.9Q.9 8.5 3.9 8L8.4 7.3Z\"/></g></svg>"}).then(d=>{icons=d;icons.flag='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4c5-4 9 4 15 0v11c-6 4-10-4-15 0"/></svg>';icons.clock='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>';authorDesk.ready().then(()=>{main.querySelector('[data-boot]')?.remove();start(true);startJourney(shoppingPage)})})


;if(false && 'serviceWorker' in navigator){
 const sw=navigator.serviceWorker
 // Первый экран мог запросить картинки до установки обработчика fetch.
 if(!sw.controller){
  const assets=new URL('a/',document.baseURI).href
  const urls=new Set()
  const collect=()=>{
   for(const img of document.images){
    const url=img.currentSrc||img.src
    if(url.startsWith(assets)&&!url.includes('?')&&!url.includes('#'))urls.add(url)
   }
  }
  collect()
  sw.addEventListener('controllerchange',()=>{
   if(!sw.controller)return
   collect()
   sw.controller.postMessage({type:'firstImages',urls:[...urls]})
  },{once:true})
 }
 // Don't compete with the first stream for a cold visitor's bandwidth.
 const register=()=>sw.register('./loreco-sw.js',{updateViaCache:'none'}).then(reg=>{
  if(!reg)return
 const previous=sw.controller;let updated=false,checking=0
  sw.addEventListener('controllerchange',()=>{updated=!!previous})
  const check=()=>{
   if(document.hidden)return
   if(updated&&!dlg.open&&!document.querySelector('input:focus,textarea:focus,[contenteditable]:focus')){location.reload();return}
   if(Date.now()-checking>60000){checking=Date.now();reg.update().catch(()=>{})}
  }
  document.addEventListener('visibilitychange',check)
  window.addEventListener('pageshow',check)
 }).catch(()=>{})
 if(!sw.controller&&location.hash.startsWith('#video:')){
  const start=()=>{clearTimeout(deadline);document.removeEventListener('playing',start,true);register()}
  const deadline=setTimeout(start,20000)
  document.addEventListener('playing',start,true)
 }else register()
}

;// Local experiment, run after app initialization.
(()=>{
 let restore
 const sync=()=>{
  if(route!=='cart')return
  const rows=[...main.querySelectorAll('.purchaseRow.editing')]
  if(rows.length<2)return
  for(const row of rows){
   const key=row.querySelector('[data-a^="viewLine:"]')?.dataset.a.slice(9)
   const id=lineSources.get(key)?.id
   if(!Number.isInteger(id)||!linked(id,Number(key.split('-')[0]))||!posts[id]?.[3].includes(Number(key.split('-')[0]))||row.querySelector('[data-source]'))continue
   const a=posts[id][0],link=document.createElement('button')
   link.type='button';link.dataset.source=key;link.className='row'
   link.style.cssText='min-height:44px;gap:6px;text-align:left;font-size:13px;line-height:17px'
   link.innerHTML=img(faces[a],'ava')+'<span>'+authors[a]+' · '+(isClip(id)?'ролик':'пост')+'</span>'
   link.setAttribute('aria-label',link.innerText+' · '+goods[Number(key.split('-')[0])][1]+' '+key.split('-')[1])
   link.onclick=e=>{e.stopPropagation();restore=key;go(restoredSource(id).route)}
   row.querySelector('.stepper').after(link)
  }
  const old=main.querySelector('.origin')
  if(old&&main.querySelector('[data-source]'))old.style.display='none'
  if(restore){main.querySelector('[data-source="'+restore+'"]')?.focus({preventScroll:true});restore=null}
 }
 new MutationObserver(sync).observe(main,{childList:true,subtree:true})
 sync()
})()
