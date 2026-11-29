// Указатель содержит только сведения для витрины. Полная карточка открывается по прежнему id.
let exclusiveIndex=JSON.parse($('#exclusiveData').textContent);
let exclusivePlatform='',exclusiveRefresh=0;
const switchPlatforms=new Map([['Nintendo Switch','Switch'],['Nintendo Switch 2','Switch 2']]);
let nativeSelections=nativeExclusiveIds(exclusiveIndex);
function nativeExclusiveIds(index){
 return new Map(Array.from(switchPlatforms.keys(),p=>[p,new Set(index.curated[p].filter(id=>byId.has(id)))]))
}
const featuredPlatforms=['Nintendo Switch','Nintendo Switch 2','Sony Playstation 5','Sony Playstation 4','Sony Playstation 3','Sony Playstation 2','Microsoft Xbox 360','Microsoft Xbox','Sega Dreamcast','Nintendo GameCube','Nintendo 3DS'];
const systemProfiles=new Map(directory.platforms.map(p=>[p.title,p]));
const exclusivePlatformLabel=p=>switchPlatforms.has(p)?p:platformName(p);
const exclusiveSlug=p=>p.toLowerCase().replaceAll('+','-plus').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const exclusiveHash=p=>'exclusives'+(p?'/'+exclusiveSlug(p):'');
function exclusiveCount(p){return nativeSelections.get(p)?.size??exclusiveIndex.lists[p]?.games.length??0}
const gamePlurals=new Intl.PluralRules('ru');
function gameCountLabel(n){
 const forms={one:'игра',few:'игры',many:'игр',other:'игры'};
 return n+' '+forms[gamePlurals.select(n)]
}
async function refreshExclusives(){
 if(!/^https?:$/.test(location.protocol)||Date.now()-exclusiveRefresh<86400000)return;
 exclusiveRefresh=Date.now();
 try{
  const res=await fetch('assets/catalog/exclusives.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)});
  if(!res.ok)return;
  const next=await res.json();
  if(next.version!==1||next.updated===exclusiveIndex.updated||!Array.isArray(next.platforms)||!next.lists||!next.curated||![...switchPlatforms.keys()].every(p=>Array.isArray(next.curated[p])))return;
  exclusiveIndex=next;nativeSelections=nativeExclusiveIds(next);$('#exclusivePlatform').dataset.ready='';
  if(view==='exclusives'&&!current)render()
 }catch{/* Встроенный в HTML список доступен без подключения. */}
}
function exclusiveControls(){
 refreshExclusives();
 const select=$('#exclusivePlatform');
 if(!select.dataset.ready){
  select.replaceChildren(new Option('Выберите платформу',''));
  const devices=document.createElement('optgroup'),others=document.createElement('optgroup');
  devices.label='Консоли и портативные системы';others.label='Компьютеры и другие платформы';
  const sorted=[...exclusiveIndex.platforms].sort((a,b)=>exclusivePlatformLabel(a).localeCompare(exclusivePlatformLabel(b),'ru'));
  for(const p of sorted)(systemProfiles.has(p)?devices:others).append(new Option(exclusivePlatformLabel(p)+' · '+exclusiveCount(p),p));
  select.append(devices,others);select.dataset.ready='1';
  select.onchange=()=>{location.hash=exclusiveHash(select.value)}
 }
 select.value=exclusivePlatform;
 const wiki=exclusiveIndex.lists[exclusivePlatform]?.category;
 const info=$('#exclusiveSource');info.replaceChildren();
 if(switchPlatforms.has(exclusivePlatform)){
  const family=document.createElement('a');family.href='#catalog';family.textContent='Вся подборка Switch и Switch 2';info.append(family)
 }else if(wiki){
  const a=document.createElement('a');a.href='https://en.wikipedia.org/wiki/'+encodeURIComponent('Category:'+wiki.replaceAll(' ','_'));a.target='_blank';a.rel='noopener noreferrer';a.textContent='Источник списка ↗';info.append(a)
 }
}
function platformPreview(p){
 const profile=systemProfiles.get(p);
 if(!profile)return null;
 if(!profile.image||/logo/i.test(profile.imageSource||'')){
  const model=Array.from(models.values()).find(m=>m.personalModel&&normal(m.title)===normal(p)&&modelImage(m));
  if(model)return modelImage(model)
 }
 return modelImage(profile)
}
function exclusiveDirectory(){
 const root=$('#directory'),input=$('#search').value.trim();
 $('#sectionTitle').textContent=exclusivePlatform?'Эксклюзивы · '+exclusivePlatformLabel(exclusivePlatform):'Эксклюзивы';
 
 $('#count').hidden=!exclusivePlatform;
 if(!exclusivePlatform){
  const platformQuery=normal(input.toLowerCase().replace(/^плейст[еэ]йш[еэ]?н/,'playstation').replace(/^пс(?=\s*\d|$)/,'ps'));
  const platforms=platformQuery
   ?exclusiveIndex.platforms.filter(p=>[p,exclusivePlatformLabel(p),...(systemProfiles.get(p)?.aliases||[])].some(s=>normal(s).includes(platformQuery)))
   :[...new Set([...featuredPlatforms,...exclusiveIndex.platforms])].filter(p=>exclusiveCount(p)>0);
  const grid=document.createElement('div');grid.className='grid platformPicks';
  for(const p of platforms.slice(0,limit)){
   const a=document.createElement('a');a.className='card hardwareCard';a.href='#'+exclusiveHash(p);
   const src=platformPreview(p);
   const n=exclusiveCount(p);
   a.innerHTML=(src?'<img loading="lazy" alt="" src="'+esc(src)+'">':'')+'<h2 class="cardTitle">'+esc(exclusivePlatformLabel(p))+'</h2><div class="mini">'+(n?gameCountLabel(n):'Пока нет подтверждённых игр')+'</div>';
   grid.append(a)
  }
  root.replaceChildren(grid);directoryEnd(platforms.length);$('#empty').textContent='Платформа с таким названием не найдена.';return
 }

}
function exclusivitySource(id){
 const row=personal.get(id),group=row&&exclusiveIndex.lists[row[2]];
 const item=group?.games.find(r=>r[0]===row[0]);
 return item?link('Источник эксклюзивности','https://en.wikipedia.org/?curid='+item[4]):''
}
