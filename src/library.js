// Строка справочника: DatabaseID, название, платформа, год, издатель, жанры, обложка.
const platformName = p => ({'Nintendo Switch':'Switch','Nintendo Switch 2':'Switch 2','Sony PSP':'PSP'}[p] || p.replace(/^Sony Playstation/i,'PlayStation').replace(/^Microsoft Xbox/,'Xbox'));
const personal = new Map();
const initialData=JSON.parse($('#initialCollection').textContent);
const initialEntries=initialData.entries||{};
const localCovers = JSON.parse($('#libraryCovers').textContent);
const collectionArt=JSON.parse($('#collectionArt').textContent);
function editionArt(title,platform){
 const words=title.slice(0,180).split(/\s+/),lines=[''];
 for(const word of words){
  const last=lines.length-1;
  if(lines[last]&&lines[last].length+word.length>24)lines.push('');
  lines[lines.length-1]+=(lines[lines.length-1]?' ':'')+word;
 }
 const captions=lines.slice(0,6).map((t,i)=>'<text x="20" y="'+(65+i*24)+'">'+esc(t)+'</text>').join('');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><image href="'+localCovers.series+'" width="400" height="600"/><g fill="white" font-family="sans-serif"><text x="20" y="26" font-size="13">'+esc(platform)+'</text><g font-size="21" font-weight="bold">'+captions+'</g><text x="20" y="580" font-size="12">АВТОРСКАЯ ОБЛОЖКА</text></g></svg>';
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
}
let seeded = false;
function validImageFile(s){return typeof s==='string'&&/^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(s)}
function validateCard(id,row){
 if(!Array.isArray(row)||![7,11,12,13].includes(row.length) || typeof row[1]!=='string' || !row[1].trim() || typeof row[2]!=='string'||!row[2].trim())throw Error('Некорректная карточка');
 if(!row.slice(1,10).every(v=>v===null || typeof v==='string'&&v.length<=1024))throw Error('Некорректные поля карточки');
 if(row[0]===null?!/^user-[a-z0-9-]{1,64}$/.test(id):!(Number.isSafeInteger(row[0])&&id==='lb-'+row[0]||typeof row[0]==='string'&&/^mc-\d+-\d+$/.test(row[0])&&id===row[0]))throw Error('Некорректный идентификатор карточки');
 if(row[6]&&!/^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(row[6]))throw Error('Некорректная обложка');
 if(row.length>=11&&(!Array.isArray(row[10])||row[10].length>3||!row[10].every(validImageFile)))throw Error('Некорректная галерея');
 if(row.length>=12&&row[11]!==null&&(typeof row[11]!=='string'||row[11].length>5000))throw Error('Некорректное описание');
 if(row.length===13&&!validArticle(row[12]))throw Error('Некорректный источник описания');
 return row
}
function installCard(id,row){
 if(id.startsWith('mc-')&&typeof row[0]==='number')row=[id,...row.slice(1)];
 const previous=byId.get(id);
 if(previous){
  if(!personal.has(id)||JSON.stringify(personal.get(id))===JSON.stringify(row))return;
  games.splice(games.indexOf(previous),1);
 }
 const [number,title,platform,year,publisher,genres,filename]=row;
 const g={id,title,platform:platformName(platform),year,publisher,genres:(genres||'').split(';').map(s=>s.trim()).filter(Boolean).map(name=>genreNamesRu[name]||name),screens:[],mediaTypes:[],reviewSearch:{},coverKind:'box',source:typeof number==='number'?ratingSource(number):sourceEdition(number)?mcLink(sourceEdition(number)):null};
 const el=document.createElement('article');el.className='card';el.dataset.id=id;
 el.innerHTML='<a class="cardlink" href="#game/'+id+'"><span class="coverframe"><span class="noart"><b>'+esc(title)+'</b></span></span><h3>'+esc(title)+'</h3><div class="mini">'+esc([g.platform,year].filter(Boolean).join(' · '))+'</div></a><button class="savecard">'+icon('bookmark')+'</button><span class="cardstate"></span>';
 el.querySelector('.coverframe').insertAdjacentHTML('beforeend',browseScore(row));
 const art=collectionArt[id];
 const screenshot=row[10]?.[0];
 const wikiImage=wikiPhoto(row[12]);
 g.artFile=art?.file||filename;
 g.artDescription=art?.kind||(filename?'Обложка издания':wikiImage?'Иллюстрация из Википедии':screenshot?'Игровой кадр':'Авторская обложка');
 g.artSource=art?.source||(filename?g.source:wikiImage?row[12].url:screenshot?g.source:null);
 {
  const img=new Image();img.loading='lazy';img.alt=g.artDescription+' · '+title;
  const fallback=()=>{g.artDescription='Авторская обложка';img.alt=g.artDescription+' · '+title;img.src=editionArt(title,g.platform)};
  img.onerror=()=>{img.onerror=null;fallback()};
  if(localCovers[g.artFile])img.src=localCovers[g.artFile];
  else if(mcImage(sourceEdition(number))&&!filename){img.src=mcImage(sourceEdition(number));g.artDescription='Иллюстрация Metacritic';img.alt=g.artDescription+' · '+title;g.artSource=mcLink(sourceEdition(number))}
  else if(filename)img.src='https://images.launchbox-app.com/'+filename;
  else if(wikiImage)img.src=wikiImage;
  else if(screenshot)img.src=localCovers[screenshot]||'https://images.launchbox-app.com/'+screenshot;
  else fallback();
  el.querySelector('.noart').hidden=true;el.querySelector('.coverframe').append(img)
 }
 cards.set(id,el);personal.set(id,row);byId.set(id,g);games.push(g)
}
function applyCards(entries){for(const [id,r] of Object.entries(entries))if(r.card)installCard(id,r.card)}
let libraryPromise,libraryLoadedAt=0;
function loadLibrary(){
 if(libraryPromise && libraryLoadedAt && Date.now()-libraryLoadedAt>=86400000){libraryPromise=null;libraryLoadedAt=0}
 if(!libraryPromise)libraryPromise=(async()=>{
  let rows;
  if(/^https?:$/.test(location.protocol)){
   try{
    const response=await fetch('src/library.json.gz',{cache:'no-cache',signal:AbortSignal.timeout(60000)});
    if(response.ok){
     const file=await response.blob();
     const magic=new Uint8Array(await file.slice(0,2).arrayBuffer());
     const stream=magic[0]===31&&magic[1]===139?file.stream().pipeThrough(new DecompressionStream('gzip')):file.stream();
     const updated=await new Response(stream).json();
     if(Array.isArray(updated)&&updated.length&&Array.isArray(updated[0])&&updated[0].length===12)rows=updated
    }
   }catch{/* Автономный файл содержит резервный снимок. */}
  }
  if(!rows){
   if(document.documentElement.dataset.hosting==='pages')throw Error('Не удалось загрузить справочник игр');
   const data=$('#libraryData');
   if(!data.textContent){
    await new Promise((resolve,reject)=>{
     const script=document.createElement('script');script.src='src/library-file.js';
     script.onload=()=>{script.remove();resolve()};script.onerror=()=>{script.remove();reject(Error('Снимок справочника недоступен'))};document.head.append(script)
    })
   }
   const encoded=data.textContent;
   const compressed=Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
   const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
   rows=await new Response(stream).json();
  }
  for(const [key,m] of pressList)if(!m.lb)rows.push(mcRow(key,m));
  const nativeTitles=new Set(rows.filter(row=>switchPlatforms.has(row[2])).map(row=>normal(row[1])+'|'+row[2]));
  for(const game of editorialGames){
   const platforms=game.platform==='Обе'?['Nintendo Switch','Nintendo Switch 2']:['Nintendo '+game.platform];
   for(const platform of platforms){
    if(!switchPlatforms.has(platform)||nativeTitles.has(normal(game.title)+'|'+platform))continue;
    rows.push([game.id,game.title,platform,String(game.year||''),game.publisher||null,game.genres.join(';'),null])
   }
  }
  const platforms=Array.from(new Set(rows.map(row=>platformName(row[2])))).sort();
  const select=$('#lookupPlatform'),selected=select.value;
  select.replaceChildren(new Option('Все платформы',''));
  for(const p of [...Object.values(pcStores),...platforms])select.add(new Option(p,p));
  select.value=selected;libraryLoadedAt=Date.now();
  return rows.map(row=>({row,key:normal(row[1])}))
 })().catch(err=>{libraryPromise=null;throw err});
 return libraryPromise
}
const upgradedEditions=new Set();
async function upgradeSavedEdition(id){
 const row=memory[id]?.card;
 if(!row?.[0]||row.length>=12||directory.editions[id]||upgradedEditions.has(id))return;
 upgradedEditions.add(id);
 try{
  const list=await loadLibrary();
  const fresh=list.find(entry=>entry.row[0]===row[0])?.row;
  const record=memory[id];if(!fresh||record?.card!==row)return;
  const merged=fresh.map((field,i)=>i===10&&row[10]?.length===0?field:row[i]??field);
  installCard(id,merged);save({...memory,[id]:{...record,card:merged}});
  if(current===id){
   // Leave the active purchase form and any pending edits intact.
   const intro=$('#detail .editionBlurb');
   if(intro)intro.outerHTML=editionDescription(byId.get(id),merged)
  }
 }catch{upgradedEditions.delete(id)}
}
let generation=0,lookupTimer;
function lookup(){
 const revision=++generation;clearTimeout(lookupTimer);
 const input=$('#search').value.trim(),q=normal(input),box=$('#lookup');
 box.hidden=q.length<2||!['catalog','collection'].includes(view);
 $('#manualTitle').value=input;$('#libraryMatches').replaceChildren();
 if(box.hidden)return;
 $('#lookupStatus').textContent='Поиск изданий…';
 lookupTimer=setTimeout(async()=>{
  try{
   const list=await loadLibrary();if(revision!==generation)return;
   const wanted=$('#lookupPlatform').value;
   const hits=[];
   const add=(id,title,platform,year,row,key)=>{
    if((storeKey(wanted)?!isWindows(platform):wanted&&platform!==wanted)||!key.includes(q))return;
    hits.push({id,title,platform,year,row,rank:key===q?0:key.startsWith(q)?1:2})
   };
   for(const g of games)add(g.id,g.title,g.platform,g.year,null,normal(g.title));
   const seen=new Set(hits.map(h=>normal(h.title)+'|'+h.platform));
   for(const {row,key} of list){
    if(!key.includes(q))continue;
    const p=platformName(row[2]),id=editionId(row);
    if(byId.has(id)||seen.has(key+'|'+p)||p.startsWith('Switch')&&seen.has(key+'|Обе'))continue;
    add(id,row[1],p,row[3],row,key)
   }
   hits.sort((a,b)=>a.rank-b.rank||a.title.length-b.title.length||a.platform.localeCompare(b.platform));
   const area=$('#libraryMatches');
   $('#lookupStatus').textContent=hits.length?'Найдено изданий: '+hits.length+(hits.length>30?' · показаны первые 30':''):'Совпадений нет. Можно создать карточку вручную.';
   for(const h of hits.slice(0,30)){
    const b=document.createElement('button');b.className='smallbtn';b.type='button';
    b.textContent=[h.title,plat(h.platform),h.year,owned(memory[h.id]?.status)?'В коллекции':'Добавить'].filter(Boolean).join(' · ');
    b.onclick=()=>addPurchase(h.id,h.row,storeKey(wanted));area.append(b)
   }
  }catch(e){if(revision===generation)$('#lookupStatus').textContent='Справочник недоступен. Можно создать карточку вручную.'}
 },150)
}
function addPurchase(id,row,store){
 if(row)installCard(id,row);
 const old=memory[id]||{};
 if(!owned(old.status)||store&&!old.stores?.includes(store))save({...memory,[id]:{...old,status:owned(old.status)?old.status:'owned',...(store?{stores:[...new Set([...(old.stores||[]),store])]}:{}),...(personal.has(id)?{card:personal.get(id)}:{})}});
 prepareRussian(gameTranslationSource(id,memory[id]));keepOwnedMedia(id);location.hash='game/'+id+'/record';if(needsArticle(id))enrichUnknown(id,false)
}
async function manualPurchase(event){
 event.preventDefault();
 const title=$('#manualTitle').value.trim(),choice=$('#manualPlatform').value.trim(),store=storeKey(choice),platform=store?'Windows':choice;if(!title||!platform)return;
 const g=games.find(g=>normal(g.title)===normal(title)&&normal(g.platform)===normal(platform));
 if(g)return addPurchase(g.id,null,store);
 try{
  const rows=await loadLibrary();const match=rows.find(e=>e.key===normal(title)&&[e.row[2],platformName(e.row[2])].some(p=>normal(p)===normal(platform)));
  if(match)return addPurchase(editionId(match.row),byId.has(editionId(match.row))?null:match.row,store)
 }catch{/* Пользователь может внести запись без справочника. */}
 const id='user-'+crypto.randomUUID();addPurchase(id,[null,title,platform,null,null,null,null],store)
}
