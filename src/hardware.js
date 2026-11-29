let hardware={};
const hardwareArt=JSON.parse($('#hardwareArt').textContent);
const hardwareCorrections=JSON.parse($('#hardwareCorrections').textContent);
const hardwareTypes=['Консоль','Аксессуар','VR','Устройство'];
function validateHardware(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Некорректный раздел техники');
 const result={};
 for(const [id,h] of Object.entries(input)){
  if(!/^hw-[a-z0-9-]{1,64}$/.test(id)||!h||typeof h.title!=='string'||!h.title.trim()||h.title.length>300||!hardwareTypes.includes(h.kind))throw Error('Некорректная запись техники');
  if(typeof h.note!=='string'||h.note.length>16000||h.photo&&!(typeof h.photo==='string'&&h.photo.length<=300000&&/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(h.photo)))throw Error('Некорректные данные техники');
  const skip=hardwareCorrections.ignore?.[id];
  if(skip&&Object.entries(skip).every(([field,value])=>h[field]===value))continue;
  if(h.article&&!validArticle(h.article))throw Error('Некорректная статья устройства');
  const names=hardwareCorrections.rename?.[id];
  const renamed=names&&h.title===names[0];
  const title=renamed?names[1]:h.title;
  const kind=renamed&&h.kind==='Устройство'?'Консоль':h.kind;
  const model=renamed&&names[2]?id:h.model;
  result[id]={title,kind,note:h.note,photo:h.photo||null,...(h.article?{article:h.article}:{}),...(typeof model==='string'&&/^(lbp-\d+|hw-[a-z0-9-]+)$/.test(model)?{model}:{})}
 }
 return result
}
function hardwareCard(id,h){
 const art=hardwareArt[id], model=modelFor(id,h);
 const image=art?.image||h.photo||wikiPhoto(h.article)||(model&&modelImage(model));
 const kind=art?.kind||(h.photo?'Фото экземпляра':h.article?.image?'Иллюстрация из Википедии':image?'Изображение модели':'');
 const photo=image?'<button type="button" class="hardwareCard zoomPhoto" data-hw-photo="'+id+'" aria-label="Увеличить фото '+esc(h.title)+'"><img loading="lazy" alt="'+esc(kind+' · '+h.title)+'" src="'+esc(image)+'"></button>':'';
 return '<article class="card">'+photo+'<button class="hardwareCard" data-hw="'+id+'"><h2 class="cardTitle">'+esc(h.title)+'</h2><div class="mini">'+esc([h.kind,kind].filter(Boolean).join(' · '))+'</div></button><p>'+esc(h.note)+'</p></article>'
}
function hardwarePictures(id,h){
 const model=modelFor(id,h);
 const art=hardwareArt[id]||(h.article?.image?{kind:'Иллюстрация из Википедии',source:h.article.url,image:wikiPhoto(h.article)}:null)||(model&&modelImage(model)?{kind:'Изображение модели',source:model.imagePage||model.source,image:modelImage(model)}:null), parts=[];
 if(art){
  const source=art.source.startsWith('https://')?'<a href="'+esc(art.source)+'" target="_blank" rel="noopener">Источник ↗</a>':esc(art.source);
  parts.push('<figure><img src="'+esc(art.image)+'" alt="'+esc(art.kind+' · '+h.title)+'"><figcaption>'+esc(art.kind)+' · '+source+'</figcaption></figure>')
 }
 if(h.photo&&(!art||art.source.startsWith('https://'))){
  parts.push('<figure><img src="'+esc(h.photo)+'" alt="'+esc('Фото экземпляра · '+h.title)+'"><figcaption>Фото экземпляра</figcaption></figure>')
 }
 return parts.join('')
}
function matchesHardware(id,h,query){
 if(normal(h.title+' '+h.kind).includes(query))return true;
 const p=modelFor(id,h);
 if(p?.japanTitle&&/(ll|xl)$/.test(query)&&query.endsWith('ll')!==japaneseLargeModel(id,h))return false;
 return p?.aliases?.some(alias=>normal(alias).includes(query))
}
function hardwareView(){
 refreshModels();
 const root=$('#equipment'),q=normal($('#search').value);
 const items=Object.entries(hardware).filter(([id,h])=>matchesHardware(id,h,q)).sort((a,b)=>a[1].title.localeCompare(b[1].title,'ru'));
 $('#count').textContent=items.length;
 root.innerHTML='<details id="hardwareEdit" class="panel"><summary>Добавить технику</summary><div class="hardwarePictures"></div><div class="hardwareSpecs"></div><form class="editor"><label>Название<input name="title" list="hardwareModels" autocomplete="off" required maxlength="300"></label><datalist id="hardwareModels">'+hardwareModelTitles().map(title=>'<option value="'+esc(title)+'"></option>').join('')+'</datalist><label>Тип<select name="kind">'+hardwareTypes.map(t=>'<option>'+t+'</option>').join('')+'</select></label><label class="wide">Комментарий<textarea name="note" maxlength="16000"></textarea></label><button class="smallbtn btnaccent">Сохранить</button><button type="button" id="removeHardware" class="smallbtn" hidden>Удалить запись</button></form></details><div class="grid">'+items.map(([id,h])=>hardwareCard(id,h)).join('')+'</div>';
 const edit=$('#hardwareEdit'),form=edit.querySelector('form');let currentId=null;
 root.querySelectorAll('[data-hw-photo]').forEach(b=>b.onclick=()=>{const im=b.querySelector('img');lightSet=[{src:im.currentSrc||im.src,label:im.alt}];openLight(0)});
 const specs=edit.querySelector('.hardwareSpecs');
 form.elements.title.oninput=()=>{if(currentId)return;const p=exactModel(form.elements.title.value);specs.innerHTML=p?modelInfo(p):'';if(p)form.elements.kind.value=p.kind||'Консоль'};
 root.querySelectorAll('[data-hw]').forEach(b=>b.onclick=()=>{
  currentId=b.dataset.hw;const h=hardware[currentId];edit.open=true;$('#removeHardware').hidden=false;edit.querySelector('summary').textContent='Изменить запись';
  edit.querySelector('.hardwarePictures').innerHTML=hardwarePictures(currentId,h);zoomFigures(edit.querySelector('.hardwarePictures'));const p=modelFor(currentId,h);specs.innerHTML=p?modelInfo(p):h.article?articleInfo(h.article):'<p>'+esc(h.title+' · '+h.kind)+'</p>'+lookupControl(currentId);
  for(const k of ['title','kind','note'])form.elements[k].value=h[k];
  form.elements.title.focus();
 });
 edit.ontoggle=()=>{if(!edit.open){currentId=null;specs.replaceChildren();edit.querySelector('.hardwarePictures').replaceChildren();$('#removeHardware').hidden=true;form.reset();edit.querySelector('summary').textContent='Добавить технику'}};
 $('#removeHardware').onclick=()=>{
  if(!currentId||!confirm('Удалить запись «'+hardware[currentId].title+'»?'))return;
  const next={...hardware};delete next[currentId];hardware=next;save(memory);hardwareView()
 };
 form.onsubmit=e=>{
  e.preventDefault();const data=Object.fromEntries(new FormData(form));data.title=data.title.trim();if(!data.title)return;
  const p=currentId?modelFor(currentId,hardware[currentId]):exactModel(data.title);
  const id=currentId||'hw-'+crypto.randomUUID();
  hardware={...hardware,[id]:{...hardware[id],...data,photo:hardware[id]?.photo||null,...(p?{model:p.id}:{})}};save(memory);prepareRussian(deviceTranslationSource(id,hardware[id]));hardwareView();if(!storeError)toast('Техника сохранена');if(!p&&!hardware[id].article)enrichUnknown(id,true)
 }
}
