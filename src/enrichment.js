// Запасной источник для покупок, которых ещё нет в локальном справочнике.
function validArticle(a){
 if(!a||typeof a!=='object'||typeof a.text!=='string'||!a.text||a.text.length>2200||typeof a.title!=='string'||a.title.length>350)return false;
 try{
  const page=new URL(a.url);
  if(!['ru.wikipedia.org','en.wikipedia.org'].includes(page.hostname)||page.protocol!=='https:'||!page.pathname.startsWith('/wiki/'))return false;
  if(a.image){const im=new URL(a.image);if(!['upload.wikimedia.org','thumb.wikimedia.org'].includes(im.hostname)||im.protocol!=='https:')return false}
  return true
 }catch{return false}
}
function articleInfo(a){
 const english=englishArticle(a);
 const description=english?russianDescription(english)+originalDescription(english,'Википедия'):'<p class="lead" lang="ru">'+esc(a.text)+'</p>';
 return description+link('Википедия · '+a.title,a.url)
}
let wikiServer=document.documentElement.dataset.hosting==='pages'?false:undefined;
const webPortal=()=>/^https?:$/.test(location.protocol);
function wikiPhoto(article){
 if(!article?.image)return null;
 return webPortal()&&wikiServer!==false&&article.mirror?'./api/wiki-image?'+new URLSearchParams({url:article.image}):article.image
}
// После переноса резервной копии на статический хостинг доступен исходный URL.
document.addEventListener('error',e=>{
 const im=e.target;
 if(im.tagName!=='IMG'||!im.getAttribute('src')?.startsWith('./api/wiki-image?'))return;
 const url=new URL(im.src).searchParams.get('url');
 if(!url||!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(url))return;
 e.stopImmediatePropagation();im.src=url
},true);
async function findArticle(title,device){
 for(const lang of ['ru','en']){
  const titles=device?title:[title,title+(lang==='ru'?' (игра)':' (video game)')].join('|');
  const query=new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',redirects:'1',prop:'extracts|pageimages|info|pageprops',inprop:'url',exintro:'1',explaintext:'1',exchars:'950',pithumbsize:'540',pilicense:'any',titles});
  try{
   let response,fromServer=false;
   if(webPortal()&&wikiServer!==false){
    try{
     response=await fetch('./api/wiki?'+new URLSearchParams({lang,titles}),{signal:AbortSignal.timeout(9500)});
     if(response.status===404||response.ok&&!response.headers.get('content-type')?.includes('application/json'))wikiServer=false;
     fromServer=response.ok&&wikiServer!==false;if(fromServer)wikiServer=true
    }catch{}
   }
   if(!fromServer)response=await fetch('https://'+lang+'.wikipedia.org/w/api.php?'+query,{signal:AbortSignal.timeout(6500)});
   if(!response.ok)continue;
   const pages=(await response.json()).query?.pages||[];
   for(const page of pages){
    if(page.missing||page.pageprops?.disambiguation!==undefined||!page.extract)continue;
    const evidence=page.extract.slice(0,550);
    if(!(device?/консол|портативн|приставк|контроллер|гарнитур|console|handheld|controller|headset/i:/видеоигр|компьютерная игра|приключенческая игра|ролевая игра|video game|platform game|arcade game/i).test(evidence))continue;
    const a={title:page.title,text:page.extract.slice(0,2100),url:page.canonicalurl||page.fullurl,image:page.thumbnail?.source||null};
    if(validArticle(a)){
     if(a.image){const image=new URL(a.image);image.search='';a.image=image.href;a.mirror=fromServer}
     return a
    }
   }
  }catch{/* Можно повторить запрос из карточки после восстановления сети. */}
 }
 return null
}
function needsArticle(id){
 const row=personal.get(id);
 return !!row&&!row[12]&&!directory.editions[id]&&(!row[11]||!row[6])
}
const activeLookups=new Set();
async function enrichUnknown(id,device){
 if(activeLookups.has(id))return;
 const h=device?hardware[id]:memory[id]?.card,title=device?h?.title:h?.[1];
 if(!title)return;
 activeLookups.add(id);
 const status=()=>document.querySelector('[data-lookup-state="'+id+'"]');if(status())status().textContent='Поиск статьи…';
 try{
  const a=await findArticle(title,device);
  if(!a){if(status())status().textContent='Подходящую статью получить не удалось.';return}
  prepareRussian(englishArticle(a));
  if(device){
   const now=hardware[id];if(!now||now.title!==title)return;
   hardware={...hardware,[id]:{...now,article:a}};save(memory);keepOwnedMedia(id);
   if(view==='hardware'&&document.querySelector('#hardwareEdit[open] .editor input')?.value===title){
    const section=$('#hardwareEdit .hardwareSpecs');section.innerHTML=articleInfo(a);
    const pictures=$('#hardwareEdit .hardwarePictures');pictures.innerHTML=hardwarePictures(id,hardware[id]);zoomFigures(pictures)
   }else if(view==='hardware'&&!$('#hardwareEdit')?.open)render()
  }else{
   const now=memory[id];if(!now||now.card?.[1]!==title)return;
   const row=[...now.card.slice(0,7),...now.card.slice(7,10)];
   while(row.length<10)row.push(null);row.push(now.card[10]||[],now.card[11]||null,a);
   installCard(id,row);save({...memory,[id]:{...now,card:row}});keepOwnedMedia(id);
   if(current===id){
    const target=$('#detail .editionBlurb');if(target)target.outerHTML=editionDescription(byId.get(id),row);
    const cover=$('#detail .detailcover img');if(cover&&!row[6]&&a.image){cover.src=wikiPhoto(a);lightSet[0]={src:cover.src,label:a.title};const caption=$('#detail .quiet');if(caption)caption.textContent='Иллюстрация из Википедии'}
   }
  }
 }finally{activeLookups.delete(id)}
}
function lookupControl(id){
 return '<p><button type="button" class="smallbtn" data-fetch-article="'+id+'">Найти описание и фото</button> <span role="status" data-lookup-state="'+id+'">'+(activeLookups.has(id)?'Поиск статьи…':'')+'</span></p>'
}
document.addEventListener('click',e=>{const btn=e.target.closest('[data-fetch-article]');if(btn){const id=btn.dataset.fetchArticle;enrichUnknown(id,id.startsWith('hw-'))}});
let mediaWorker;
function keepOwnedMedia(id){
 if(cloud||!/^https?:$/.test(location.protocol)||!('serviceWorker' in navigator))return;
 const row=personal.get(id),article=row?.[12]||hardware[id]?.article;
 const files=row?[row[6],...(row[10]||[])].filter(f=>validImageFile(f)&&!localCovers[f]):[];
 const urls=files.map(f=>'https://images.launchbox-app.com/'+f);
 const cover=row&&!row[6]?mcImage(sourceEdition(row[0])):null;
 if(cover?.startsWith('https://'))urls.push(cover);
 if(article?.image)urls.push(new URL(wikiPhoto(article),location.href).href);
 if(!urls.length)return;
 if(!mediaWorker)mediaWorker=navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).catch(()=>{mediaWorker=null});
 mediaWorker.then(reg=>reg?.active?.postMessage({type:'cache-owned',urls}))
}
