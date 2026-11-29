// Оценка принадлежит конкретному изданию. Личная коллекция продолжает использовать прежние id.
let ratingSnapshot=JSON.parse($('#ratingData').textContent);
const bestDefaults={source:'community',platform:'',votes:5,order:'weighted',q:''};
let bestState={...bestDefaults},ratingsChecked=0,rankingsCache=null;
const rankNumber=new Intl.NumberFormat('ru-RU');
const rankScore=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2,minimumFractionDigits:2});


function readBestHash(hash){
 const params=new URLSearchParams(hash.split('?')[1]||'');
 const source=params.get('source')==='press'?'press':'community';
 const platform=params.get('platform')||'';
 const options=source==='press'?pressChoices():Object.keys(ratingSnapshot.platforms);
 const votes=Number(params.get('votes')),order=params.get('order');
 return {source,platform:options.includes(platform)?platform:'',
  votes:source==='community'&&[1,5,20].includes(votes)?votes:5,
  order:source==='community'&&['score','votes'].includes(order)?order:'weighted',q:params.get('q')||''}
}
function bestHash(state=bestState){
 const params=new URLSearchParams();
 for(const key of Object.keys(bestDefaults))if(state[key]!==bestDefaults[key])params.set(key,state[key]);
 return params.size?'best?'+params:'best'
}
function changeBest(changes){
 const next={...bestState,...changes};
 if(changes.source==='press'){
  if(!pressChoices().includes(next.platform))next.platform='';
  next.votes=5;next.order='weighted'
 }
 location.hash=bestHash(next)
}
function rankingData(){
 if(rankingsCache)return rankingsCache;
 const rows=[],byCard=new Map();
 for(const [platform,editions] of Object.entries(ratingSnapshot.platforms)){
  for(const [number,title,year,score,votes,cover] of editions){
   const id=editionId([number,title,platform]);
   const item={id,number,title,platform,year,score,votes,cover,key:normal(title),weighted:(score*votes+40)/(votes+10)};
   rows.push(item);
   if(!byCard.has(id))byCard.set(id,[]);
   byCard.get(id).push(item)
  }
 }
 rankingsCache={rows,byCard};return rankingsCache
}
function ratingSource(number){return 'https://gamesdb.launchbox-app.com/games/details/'+number}
function ratingFacts(id){
 const editions=rankingData().byCard.get(id)||[];
 if(!editions.length)return '';
 return '<div class="editionRatings">'+editions.map(r=>link('Игроки LaunchBox · '+platformName(r.platform)+' · '+rankScore.format(r.score)+' / 5 ('+rankNumber.format(r.votes)+' '+voteWord(r.votes)+')',ratingSource(r.number))).join('')+'</div>'
}
const voteForms=new Intl.PluralRules('ru');
function voteWord(n){return {one:'голос',few:'голоса',many:'голосов',other:'голоса'}[voteForms.select(n)]}
async function refreshRankings(){
 if(!/^https?:$/.test(location.protocol)||Date.now()-ratingsChecked<86400000)return;
 ratingsChecked=Date.now();
 try{
  const response=await fetch('assets/catalog/ratings.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)});
  if(!response.ok)return;
  const next=await response.json();
  if(next.version!==1||next.asOf<ratingSnapshot.asOf||!next.platforms||JSON.stringify(next)===JSON.stringify(ratingSnapshot))return;
  if(!Object.values(next.platforms).every(rows=>Array.isArray(rows)&&rows.every(r=>Array.isArray(r)&&r.length===6&&Number.isSafeInteger(r[0])&&typeof r[1]==='string'&&Number.isFinite(r[3])&&r[3]>=4&&r[3]<=5&&Number.isInteger(r[4])&&r[4]>0)))return;
  ratingSnapshot=next;rankingsCache=null;$('#bestPlatform').removeAttribute('data-source');
  if(view==='best'&&!current)render()
 }catch{/* Встроенные рейтинги доступны и без соединения. */}
}
function bestControls(){
 const state=bestState,press=state.source==='press',platform=$('#bestPlatform');
 if(platform.dataset.source!==state.source){
  const platforms=press?pressChoices():Object.keys(ratingSnapshot.platforms);
  const sorted=[...platforms].sort((a,b)=>platformName(a).localeCompare(platformName(b),'ru',{numeric:true}));
  platform.replaceChildren(new Option('Все консоли',''),...sorted.map(p=>new Option(exclusivePlatformLabel(p),p)));
  platform.dataset.source=state.source
 }
 platform.value=state.platform;$('#bestSource').value=state.source;
 $('#bestVotes').parentElement.hidden=press;$('#bestOrder').parentElement.hidden=press;
 $('#bestVotes').value=String(state.votes);$('#bestOrder').value=state.order;
 $('#bestRule').textContent=press?'От 80 из 100 по оценкам прессы. Платформенные оценки Metacritic. Оценка открывает обзоры выбранной версии.':
  'Издания с оценкой от 4 из 5. Данные сообщества LaunchBox на '+ruDate(ratingSnapshot.asOf)+'.';
 $('#rankMethod').hidden=press||state.order!=='weighted';
 refreshRankings()
}
$('#bestPlatform').onchange=e=>changeBest({platform:e.target.value});
$('#bestSource').onchange=e=>changeBest({source:e.target.value});
$('#bestVotes').onchange=e=>changeBest({votes:Number(e.target.value)});
$('#bestOrder').onchange=e=>changeBest({order:e.target.value});
function rankRow(r,position){
 const curated=switchPlatforms.has(r.platform)&&!r.id.startsWith('lb-')?cards.get(r.id)?.querySelector('img')?.getAttribute('src'):null;
 const art=localCovers[r.cover]||curated;
 const title='<a class="rankGame" href="#game/'+esc(r.id)+'">'+(art?'<img src="'+esc(art)+'" width="36" height="48" loading="lazy" alt="">':'')+'<span><strong>'+esc(r.title)+'</strong><small>'+esc([exclusivePlatformLabel(r.platform),r.year].filter(Boolean).join(' · '))+'</small></span></a>';
 return '<tr><td class="rankPlace">'+rankNumber.format(position)+'</td><td>'+title+'</td><td><a class="ratingValue" href="'+ratingSource(r.number)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc('Оценка '+r.title+' в LaunchBox для '+exclusivePlatformLabel(r.platform))+'">'+rankScore.format(r.score)+'</a></td><td>'+rankNumber.format(r.votes)+'</td></tr>'
}
function bestDirectory(){
 const state=bestState,query=normal(state.q),key=state.order==='score'?'score':state.order==='votes'?'votes':'weighted';
 const accept=directoryPredicate();
 const ranked=rankingData().rows.filter(r=>(!state.platform||r.platform===state.platform)&&r.votes>=state.votes&&accept(r.id,r.title,r.platform,r.number));
 ranked.sort((a,b)=>b[key]-a[key]||b.score-a.score||b.votes-a.votes||a.title.localeCompare(b.title,'ru')||a.number-b.number);
 const page=[];
 let count=0;
 for(const [index,item] of ranked.entries()){
  if(query&&!item.key.includes(query))continue;
  if(count<limit)page.push(rankRow(item,index+1));
  count++
 }
 $('#sectionTitle').textContent='Лучшие игры';$('#count').textContent=rankNumber.format(count);
 const root=$('#directory');
 root.innerHTML=count?'<table class="rankTable"><caption class="visuallyHidden">Рейтинг изданий по выбранным условиям</caption><thead><tr><th scope="col">Место</th><th scope="col">Игра</th><th scope="col">Оценка из 5</th><th scope="col">Голоса</th></tr></thead><tbody>'+page.join('')+'</tbody></table>':'';
 directoryEnd(count);
 if(!count)$('#empty').textContent=query?'По этому запросу игр в рейтинге нет. Попробуйте другое название или консоль.':state.votes>1?'Пока нет игр с таким числом голосов. Уменьшите порог или выберите другую консоль.':'Для этой консоли пока нет подтверждённых оценок от 4 из 5.'
}
