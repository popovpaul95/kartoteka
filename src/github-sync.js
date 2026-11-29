// К GitHub обращается только публичная сборка. Гость и серверный кабинет работают независимо.
const githubSync=(()=>{
 const repoName='kartoteka-collection',filename='collection.json',maxBytes=20_000_000;
 const active=document.documentElement.dataset.hosting==='pages'&&!cloud;
 const panel=$('#githubSync'),form=$('#syncConnect'),actions=$('#syncActions'),input=$('#syncToken');
 let dbPromise,connectedId=null,tabLibrary,ready=false,localWrites=Promise.resolve(),timer,running=false,rerun=false,blockedUntil=0;
 let issues=[],choices=[],locked=false,replaceKey=false,channel;
 const empty=syncMerge.empty,equal=syncMerge.equal;
 const envelope=library=>({format:'NintendoSwitchCollection',version:1,...library});
 function checked(doc){
  if(!doc||!doc.hardware||typeof doc.hardware!=='object'||Array.isArray(doc.hardware))throw Error('Некорректный раздел техники');
  for(const [id,row] of Object.entries(doc.entries||{})){
   if(!/^[a-z0-9-]{1,240}$/.test(id)||id==='constructor'||!row||Object.keys(row).some(k=>!['card','stores','status','purchasePrice','purchaseDate','rating','note'].includes(k)))throw Error('Версия игровой записи не поддерживается')
  }
  for(const row of Object.values(doc.hardware))if(!row||Object.keys(row).some(k=>!['title','kind','note','photo','model','article'].includes(k)))throw Error('Версия записи техники не поддерживается');
  const {entries,unknown}=validate(doc);if(unknown.length)throw Error('В коллекции есть неизвестные карточки. Обновите страницу.');
  return {entries,hardware:validateHardware(doc.hardware)}
 }
 function snapshot(){return structuredClone(checked(envelope({entries:memory,hardware})))}
 function note(msg,attention=false){
  $('#syncStatus').textContent=msg;const bar=$('#githubNotice');bar.hidden=!attention||!connectedId;
  if(!bar.hidden){bar.replaceChildren(document.createTextNode(msg+' '));const link=document.createElement('a');link.href='#collection';link.textContent='Открыть синхронизацию';link.onclick=()=>{panel.open=true;setTimeout(()=>panel.scrollIntoView({block:'center'}),100)};bar.append(link)}
 }
 function updateControls(){
  form.hidden=!!connectedId&&!replaceKey;actions.hidden=!connectedId;
  for(const b of [$('#syncNow'),$('#syncForget'),$('#syncReplace'),form.querySelector('button')])b.disabled=locked
 }
 function show(v){panel.hidden=!active||v!=='collection'}
 function dirty(){return Array.from(document.querySelectorAll('#entry[data-sync-dirty],#hardwareEdit form[data-sync-dirty]')).some(f=>!f.closest('[hidden]'))}
 function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const r=indexedDB.open('kartoteka.private-sync.v1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('sync');
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('Браузер не открыл хранилище синхронизации'))
  }).catch(e=>{dbPromise=null;throw e});
  return dbPromise
 }
 async function state(change){
  const dbi=await db();return new Promise((resolve,reject)=>{
   const tx=dbi.transaction('sync',change?'readwrite':'readonly'),os=tx.objectStore('sync'),read=os.get('device');let value,why;
   read.onsuccess=()=>{
    try{value=read.result;
     if(change){const next=change(value);if(next===null){os.delete('device');value=undefined}else if(next!==undefined){os.put(next,'device');value=next}}
    }catch(e){why=e;tx.abort()}
   };
   tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(why||Error('Не удалось записать данные устройства'))
  })
 }
 function draw(library){
  tabLibrary=structuredClone(library);memory=structuredClone(library.entries);hardware=structuredClone(library.hardware);
  applyCards(memory);
  // Малые библиотеки доступны и в гостевом режиме. Полная подключённая коллекция хранится в IndexedDB.
  try{localStorage.setItem(storageKey,JSON.stringify({...envelope(library),seeded,appliedHardware:[...appliedHardware]}));storeError=false}catch{storeError=true}
  if(current&&byId.has(current))openDetail(byId.get(current));
  else if(!current)render()
 }
 function changed(){
  if(!connectedId||!ready)return;
  const before=tabLibrary||empty(),after=snapshot(),id=connectedId;tabLibrary=after;
  localWrites=localWrites.then(async()=>{
   await state(s=>{
    if(!s||s.repo.id!==id)throw Error('Подключение устройства изменилось');
    // Другая вкладка могла уже сохранить другие поля той же игры.
    s.local=syncMerge.merge(before,after,s.local,()=> 'local').library;return s
   });
   const hint=$('#entry .editorStatus');if(hint?.textContent==='Сохраняется на устройстве…')hint.textContent='Сохранено на устройстве. Изменения будут отправлены в GitHub.';
   channel?.postMessage('local');schedule(1000)
  }).catch(e=>{note('Не удалось сохранить изменения устройства. '+e.message,true)})
 }
 function schedule(ms=200){
  if(!connectedId)return;
  clearTimeout(timer);timer=setTimeout(()=>{run().catch(report)},ms)
 }
 function report(e){note(e.message||'Не удалось связаться с GitHub',true)}
 function binary64(bytes){
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary)
 }
 async function seal(token){
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(token));
  return {key,iv,data}
 }
 async function unseal(secret){
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:secret.iv},secret.key,secret.data);
  return new TextDecoder().decode(bytes)
 }
 async function request(token,path,options={}){
  let response;
  try{response=await fetch('https://api.github.com'+path,{...options,cache:'no-store',credentials:'omit',redirect:'error',
   referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000),headers:{Accept:'application/vnd.github+json',
    Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',...options.headers}})}
  catch{throw Error('GitHub недоступен. Изменения остаются на устройстве. Синхронизация повторится при подключении.')}
  if(response.status===429||response.status===403&&(response.headers.get('X-RateLimit-Remaining')==='0'||response.headers.has('Retry-After'))){
   blockedUntil=Math.max(Date.now()+1000,(Number(response.headers.get('X-RateLimit-Reset'))||0)*1000,Date.now()+(Number(response.headers.get('Retry-After'))||60)*1000);
   throw Error('GitHub временно ограничил запросы. Повтор после '+new Date(blockedUntil).toLocaleTimeString('ru')+'.')
  }
  return response
 }
 function httpError(status){
  if(status===401)return Error('GitHub отклонил ключ. Подключите новый ключ для этого устройства.');
  if(status===403||status===404)return Error('Проверьте доступ ключа к приватному репозиторию kartoteka-collection и право Contents → Read and write.');
  return Error('GitHub вернул ошибку '+status+'. Изменения остаются на устройстве.')
 }
 const repoPath=r=>'/repos/'+encodeURIComponent(r.owner)+'/'+repoName;
 async function verify(token,repo){
  const r=await request(token,repoPath(repo));if(!r.ok)throw httpError(r.status);
  const m=await r.json();
  if(m.private!==true||m.visibility!=='private'||m.fork||m.owner.id!==repo.ownerId||repo.id&&m.id!==repo.id)throw Error('Синхронизация доступна только с собственным закрытым репозиторием. Проверьте владельца и видимость.');
  if(repo.branch&&repo.branch!==m.default_branch)throw Error('Основная ветка изменилась. Проверьте репозиторий перед повторным подключением.');
  return {...repo,id:m.id,branch:m.default_branch}
 }
 function readFile(info){
  if(info.encoding!=='base64'||typeof info.content!=='string'||info.content.length>maxBytes*1.45)throw Error('Формат файла коллекции не поддерживается');
  const str=atob(info.content),bytes=Uint8Array.from(str,c=>c.charCodeAt(0));
  return checked(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)))
 }
 async function pull(token,s){
  const path=repoPath(s.repo),url=path+'/contents/'+filename+'?ref='+encodeURIComponent(s.repo.branch);
  const r=await request(token,url,{headers:s.etag&&s.sha?{'If-None-Match':s.etag}:{}});
  if(r.status===304&&s.sha)return {library:s.base,sha:s.sha,etag:s.etag};
  if(r.status===404&&!s.sha)return {library:empty(),sha:null,etag:null};
  if(!r.ok)throw httpError(r.status);
  const m=await r.json(),etag=r.headers.get('ETag');
  if(m.type!=='file'||!Number.isSafeInteger(m.size)||m.size>maxBytes||!/^[0-9a-f]{40}$/.test(m.sha))throw Error('В репозитории ожидается файл коллекции до 20 МБ');
  if(m.sha===s.sha)return {library:s.base,sha:s.sha,etag};
  let blob=m;
  if(m.encoding!=='base64'){
   const b=await request(token,path+'/git/blobs/'+m.sha);if(!b.ok)throw httpError(b.status);blob=await b.json()
  }
  return {library:readFile(blob),sha:m.sha,etag}
 }
 async function push(token,repo,library,sha){
  const bytes=new TextEncoder().encode(JSON.stringify(envelope(library)));
  if(bytes.length>maxBytes)throw Error('Коллекция превысила лимит синхронизации в 20 МБ.');
  await verify(token,repo);
  const r=await request(token,repoPath(repo)+'/contents/'+filename,{method:'PUT',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({message:'Обновить личную коллекцию',content:binary64(bytes),branch:repo.branch,...(sha?{sha}:{})})});
  if(r.status===409||r.status===422&&!sha)return null;
  if(!r.ok)throw httpError(r.status);
  const next=(await r.json()).content?.sha;if(!/^[0-9a-f]{40}$/.test(next))throw Error('Не удалось подтвердить запись GitHub.');
  return next
 }
 const fields={note:'Комментарий',status:'Статус',rating:'Личная оценка',purchasePrice:'Цена',purchaseDate:'Дата покупки',card:'Карточка',title:'Название',kind:'Тип',photo:'Фото',model:'Модель',article:'Описание'};
 function shortValue(v,field){
  if(v===undefined)return 'Удалено';if(v===null||v==='')return 'Не задано';
  if(field==='photo')return 'Фото экземпляра';
  if(field==='status')return statusNames[v]||v;
  if(typeof v==='object')return String(v.title||v.card?.[1]||v.note||v[1]||'Запись');
  return String(v)
 }
 function sameIssue(a,b){return a.section===b.section&&a.id===b.id&&a.field===b.field&&equal(a.left,b.left)&&equal(a.right,b.right)}
 function resolveIssue(c){return choices.find(x=>sameIssue(c,x))?.side}
 function showConflicts(list,local,remote){
  issues=list;const root=$('#syncConflicts');root.replaceChildren();
  if(!list.length)return;
  panel.open=true;note('Одни и те же данные изменились на двух устройствах. Выберите, что сохранить.',true);
  list.forEach((c,i)=>{
   const row=local[c.section][c.id]||remote[c.section][c.id],name=row.title||row.card?.[1]||byId.get(c.id)?.title||c.id;
   const box=document.createElement('fieldset');box.className='syncChoice';
   const title=document.createElement('legend');title.textContent=name+' · '+(fields[c.field]||'Запись целиком');box.append(title);
   for(const [side,label,val] of [['local','На устройстве',c.left],['remote','В GitHub',c.right]]){
    const l=document.createElement('label'),radio=document.createElement('input');radio.type='radio';radio.name='syncChoice'+i;radio.checked=resolveIssue(c)===side;
    radio.onchange=()=>{choices=choices.filter(x=>!sameIssue(c,x));choices.push({...c,side})};
    const text=shortValue(val,c.field);l.append(radio,document.createTextNode(label+' — '+text));
    if(c.field==='photo'&&val){const img=new Image(96,72);img.src=val;img.alt=label;img.style.objectFit='contain';l.append(img)}
    box.append(l)
   }root.append(box)
  });
  const btn=document.createElement('button');btn.className='smallbtn btnaccent';btn.textContent='Сохранить выбранные варианты';
  btn.onclick=()=>{if(issues.every(resolveIssue))schedule(0);else note('Выберите вариант для каждого расхождения.')};root.append(btn)
 }
 async function syncOnce(){
  const s=await state();if(!s||s.repo.id!==connectedId)return true;
  const token=await unseal(s.secret);await verify(token,s.repo);
  const remote=await pull(token,s);
  await localWrites;
  const now=await state();if(!now||now.repo.id!==s.repo.id)return true;
  if(dirty())return true;
  const merged=syncMerge.merge(s.base,now.local,remote.library,resolveIssue);
  if(merged.conflicts.length){showConflicts(merged.conflicts,now.local,remote.library);return true}
  let sha=remote.sha,etag=remote.etag;
  if(!equal(merged.library,remote.library)||!sha){
   sha=await push(token,s.repo,merged.library,sha);if(!sha)return false;etag=null
  }
  await localWrites;
  let applied=false,more=false;
  const shownAtCommit=tabLibrary;
  const next=await state(currentState=>{
   if(!currentState||currentState.repo.id!==s.repo.id||dirty())return;
   let local=merged.library;
   if(!equal(currentState.local,now.local)){
    const later=syncMerge.merge(now.local,currentState.local,merged.library);
    if(later.conflicts.length)return;
    local=later.library;more=!equal(local,merged.library)
   }
   applied=true;return {...currentState,base:merged.library,local,sha,etag,at:Date.now()}
  });
  if(!applied)return false;
  choices=[];showConflicts([],next.local,next.base);
  if(tabLibrary===shownAtCommit&&!dirty()&&!equal(next.local,tabLibrary))draw(next.local);
  channel?.postMessage('updated');
  note('Синхронизировано с '+next.repo.owner+' · '+new Date(next.at).toLocaleString('ru')+'.');
  return !more
 }
 async function run(){
  if(!ready||!connectedId||locked||Date.now()<blockedUntil)return;
  if(running){rerun=true;return}
  if(dirty()){note('Синхронизация продолжится после сохранения открытой формы.');return}
  running=true;
  try{
   await navigator.locks.request('kartoteka-github-sync',async()=>{
    if(dirty()||!connectedId)return;
    for(let i=0;i<3;i++)if(await syncOnce())return;
    note('Коллекция меняется на другом устройстве. Повторяем синхронизацию.');schedule(3000)
   })
  }finally{running=false;if(rerun){rerun=false;schedule(400)}}
 }
 async function connect(e){
  e.preventDefault();if(locked)return;
  const token=input.value.trim();if(!token.startsWith('github_pat_')){note('Нужен fine-grained personal access token GitHub.');return}
  locked=true;updateControls();note('Проверяем доступ к закрытому репозиторию…');
  try{
   await navigator.locks.request('kartoteka-github-sync',async()=>{
    const r=await request(token,'/user');if(!r.ok)throw httpError(r.status);const user=await r.json();
    const repo=await verify(token,{owner:user.login,ownerId:user.id});
    const marker=localStorage.getItem('kartoteka.sync.owner');
    if(marker&&marker!==String(repo.id))throw Error('В этом браузере уже есть библиотека другого аккаунта. Откройте Картотеку в отдельном профиле браузера.');
    const secret=await seal(token),local=snapshot();
    await state(s=>{
     if(s&&s.repo.id!==repo.id)throw Error('Устройство связано с другим аккаунтом.');
     return s?{...s,secret}:{repo,secret,base:empty(),local,sha:null,etag:null,at:null}
    });
    localStorage.setItem('kartoteka.sync.owner',String(repo.id));connectedId=repo.id;tabLibrary=local;input.value='';replaceKey=false;
    channel?.postMessage('connection');blockedUntil=0
   });
   schedule(0)
  }catch(err){report(err)}finally{locked=false;updateControls()}
 }
 async function forget(){
  if(locked)return;locked=true;updateControls();
  try{
   await navigator.locks.request('kartoteka-github-sync',async()=>{
    await localWrites;const s=await state();if(!s)return;
    try{localStorage.setItem(storageKey,JSON.stringify({...envelope(s.local),seeded,appliedHardware:[...appliedHardware]}))}
    catch{throw Error('В браузере мало места для отдельной локальной копии. Подключение сохранено.')}
    await state(()=>null);connectedId=null;if(!equal(tabLibrary,s.local)&&!dirty())draw(s.local);replaceKey=false;choices=[];showConflicts([],empty(),empty());input.value='';channel?.postMessage('connection');
    note('Устройство отключено. Локальные записи и закрытая копия на GitHub сохранены.')
   })
  }catch(e){report(e)}finally{locked=false;updateControls()}
 }
 async function refreshDevice(){
  await localWrites;const shown=tabLibrary,s=await state();connectedId=s?.repo.id||null;updateControls();
  if(s&&shown===tabLibrary&&!dirty()&&!equal(tabLibrary,s.local))draw(s.local);
  if(!s){choices=[];showConflicts([],empty(),empty());if(ready)note('Сейчас коллекция хранится в этом браузере.')}
 }
 async function start(){
  if(!active)return;
  if(!globalThis.indexedDB||!navigator.locks||!crypto.subtle){form.hidden=true;note('Для синхронизации откройте сайт в современном браузере с доступом к хранилищу.');return}
  try{
   await refreshDevice();ready=true;
   if(!connectedId)note('Сейчас коллекция хранится в этом браузере.');
   else {note('Проверяем изменения в GitHub…');schedule(0)}
   if('BroadcastChannel' in window){channel=new BroadcastChannel('kartoteka.private-sync');channel.onmessage=e=>{refreshDevice().then(()=>{if(e.data==='connection')schedule()}).catch(report)}}
   form.onsubmit=connect;$('#syncForget').onclick=forget;
   $('#syncNow').onclick=()=>schedule(0);
   $('#syncReplace').onclick=()=>{replaceKey=!replaceKey;updateControls();if(replaceKey)input.focus()};
   document.addEventListener('input',e=>{const f=e.target.closest('#entry,#hardwareEdit form');if(f)f.dataset.syncDirty='1'});
   document.addEventListener('submit',e=>{if(e.target.matches('#entry,#hardwareEdit form')){delete e.target.dataset.syncDirty;schedule()}});
   addEventListener('online',()=>schedule());addEventListener('focus',()=>schedule());
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
   setInterval(()=>{if(!document.hidden)schedule()},90000)
  }catch(e){report(e)}
 }
 return {start,show,changed,connected:()=>!!connectedId}
})();
