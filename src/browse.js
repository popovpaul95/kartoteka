// Магазин принадлежит записи об издании для ПК. Одна игра может быть в обеих библиотеках.
const pcStores={steam:'Steam',epic:'Epic Games Store'};
const epicGames={423823:'alan-wake-2',168124:'control',167721:'hades',29478:'rocket-league',14517:'cyberpunk-2077',143976:'fortnite',192481:'death-stranding'};
const isWindows=p=>['Windows','Steam','Epic Games Store'].includes(p);
const storeKey=p=>Object.keys(pcStores).find(k=>pcStores[k]===p);
function storesFor(row,id){
 const stores=new Set(memory[id]?.stores||[]);
 if(editionSnapshot.steam?.[row[0]]||row[2]==='Steam')stores.add('steam');
 if(epicGames[row[0]]||row[2]==='Epic Games Store')stores.add('epic');
 return stores
}
function storeEditor(g){
 if(!isWindows(g.platform))return '';
 const checked=memory[g.id]?.stores||[];
 return '<fieldset class="wide storeChecks"><legend>Мои магазины ПК</legend>'+Object.entries(pcStores).map(([k,name])=>'<label><input type="checkbox" name="stores" value="'+k+'" '+(checked.includes(k)?'checked':'')+'> '+name+'</label>').join('')+'</fieldset>'
}
function storeLinks(row){
 const a=editionSnapshot.steam?.[row[0]],b=epicGames[row[0]];
 return (a?link('Steam','https://store.steampowered.com/app/'+a+'/'):'')+(b?link('Epic Games Store','https://store.epicgames.com/p/'+b):'')
}
const catalogNative=new Map(editorialGames.map(g=>[g.id,g]));
function browseProfile(row){
 const [number,title,platform,year]=row,id=editionId(row);
 const licensed=catalogNative.get(id),ext=editionProfile(number,title,platform,year);
 if(licensed){
  const exact=licensed.scorePlatform===platform;
  return {...ext,...licensed,number,platform:platformName(platform),critic:exact?licensed.critic??ext.critic:ext.critic,
   user:exact&&known(licensed.user)?licensed.user:known(ext.stars)?ext.stars*2:null}
 }
 return {...ext,id,genres:ext.genres.length?ext.genres:genreList(row[5]),players:ext.players||row[8],
  ageLabel:ext.ageLabel||row[9],user:known(ext.stars)?ext.stars*2:null}
}
function browseScore(row){
 const m=sourceEdition(row[0]),native=catalogNative.get(editionId(row));
 const critic=m?.score??(native?.scorePlatform===row[2]?native.critic:null);
 const stars=rawFacts(row[0])[6];
 return (known(critic)?'<span class="score" title="Metacritic · критики">MC '+critic+'</span>':'')+
  (known(stars)?'<span class="playerScore" title="Игроки LaunchBox">'+rankScore.format(stars)+' / 5</span>':
   native?.scorePlatform===row[2]&&known(native.user)?'<span class="playerScore" title="Игроки Metacritic">'+esc(native.user)+' / 10</span>':'')
}
function browseTools(){
 const f=filterValues(),active=Object.entries(f).filter(([,v])=>v);
 chips();$('#chips [data-quick=physical]').textContent='На носителе';$('#chips [data-quick=coop]').textContent='Совместная игра';
 $('#filterCount').textContent=active.length||'';
 const bar=$('#applied');bar.hidden=!active.length&&!quick;
 if(!bar.hidden){bar.innerHTML='<span>'+esc([...active.map(([k])=>$('#f-'+k).selectedOptions[0]?.text),...(quick?[$('#chips .on').textContent]:[])].join(' · '))+'</span><button>Сбросить</button>';
  bar.querySelector('button').onclick=()=>{clearFilters();if(view==='allgames')saveGameFilters();render()}}
 return active.length||quick?f:null
}
let mixedGenresSource=null,mixedGenres=[];
function allGenreOptions(){
 if(mixedGenresSource!==editionSnapshot){
  const genres=new Set(filters.genre[1].map(([v])=>v));
  const raw=new Set(Object.values(editionSnapshot.facts).map(r=>r[4]));
  for(const value of raw)for(const name of genreList(value))genres.add(name);
  for(const [,m] of pressList)for(const name of m.genres||[])genres.add(genreNamesRu[name]||name);
  mixedGenres=[...genres].sort((a,b)=>a.localeCompare(b,'ru'));mixedGenresSource=editionSnapshot
 }
 return mixedGenres.map(n=>[n,n])
}
function browseGames(list,q){
 const platform=catalogPlatform,store=storeKey(platform),filter=browseTools();
 let items=list.filter(({row,key})=>(!q||key.includes(q))&&(!platform||row[2]===platform||store&&storesFor(row,editionId(row)).has(store)));
 const sort=$('#sort').value;
 if(filter||!['featured','name'].includes(sort)){
  let profiles=items.map(({row})=>({...browseProfile(row),row}));
  if(filter)profiles=profiles.filter(g=>matches(g,filter,true));
  return sortGames(profiles,sort).map(g=>g.row)
 }
 if(sort==='name')items.sort((a,b)=>a.row[1].localeCompare(b.row[1],'ru'));
 else if(q)items.sort((a,b)=>Number(b.key===q)-Number(a.key===q)||Number(b.key.startsWith(q))-Number(a.key.startsWith(q)));
 else items.sort((a,b)=>Number(!!sourceEdition(b.row[0])?.score)-Number(!!sourceEdition(a.row[0])?.score));
 return items.map(e=>e.row)
}
function directoryPredicate(){
 const f=filterValues();
 if(!quick&&!Object.values(f).some(Boolean))return ()=>true;
 return (id,title,platform,number)=>{
  const g=catalogNative.get(id);
  return matches(g||browseProfile([number??(id.startsWith('lb-')?Number(id.slice(3)):id),title,platform,null]),f,true)
 }
}
function collectionProfile(g){
 const row=personal.get(g.id);return row?{...g,...browseProfile(row)}:g
}
