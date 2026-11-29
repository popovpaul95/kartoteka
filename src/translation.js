// Перевод привязан к тексту источника: при его изменении старый результат не используется.
const russianCache=new Map(Object.entries(directory.russianDescriptions||{}));
const translating=new Map();
const workerCalls=new Map();
let translationDB,workerPromise,requestNumber=0,paragraphNumber=0;
function openTranslationDB(){
 if(cloud)return Promise.resolve(null);
 if(!translationDB)translationDB=new Promise((resolve,reject)=>{
  const req=indexedDB.open('kartoteka.en-ru.full.v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('texts');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 }).catch(()=>null);
 return translationDB
}
async function cachedTranslation(text){
 if(russianCache.has(text))return russianCache.get(text);
 const db=await openTranslationDB();if(!db)return null;
 try{return await new Promise((resolve,reject)=>{
  const req=db.transaction('texts').objectStore('texts').get(text);
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
 })}catch{return null}
}
async function rememberTranslation(text,ru){
 russianCache.set(text,ru);
 const db=await openTranslationDB();if(!db)return;
 try{
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('texts','readwrite');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   tx.objectStore('texts').put(ru,text)
  })
 }catch{/* В приватном окне перевод остаётся доступен в памяти вкладки. */}
}
const enginePath='assets/translation/en-ru-v1.js';
let translationPageClosing=false;
window.addEventListener('beforeunload',()=>{translationPageClosing=true});
window.addEventListener('pageshow',()=>{translationPageClosing=false});
async function createTranslationWorker(){
 if(translationPageClosing)throw Error('Страница закрыта');
 let worker,url,idleTimer,stopped=false;
 if(typeof kartotekaTranslationWorker==='function'||location.protocol==='file:'){
  if(typeof kartotekaTranslationWorker!=='function'){
   await new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=enginePath;
    script.onload=()=>{script.remove();resolve()};script.onerror=()=>{script.remove();reject(Error('Файл переводчика недоступен'))};document.head.append(script)
   })
  }
  if(translationPageClosing)throw Error('Страница закрыта');
  url=URL.createObjectURL(new Blob(['('+kartotekaTranslationWorker.toString()+')()'],{type:'text/javascript'}))
 }
 try{worker=new Worker(url||new URL(enginePath,document.baseURI))}catch(e){if(url)URL.revokeObjectURL(url);throw e}
 function leavePage(event){
  if(!event.persisted)stop(Error('Страница закрыта'))
 }
 function stop(error){
  if(stopped)return;stopped=true;clearTimeout(idleTimer);
  window.removeEventListener('beforeunload',leavePage);
  window.removeEventListener('pagehide',leavePage);
  worker.terminate();workerPromise=null;
  if(url)URL.revokeObjectURL(url);
  for(const call of workerCalls.values()){clearTimeout(call.timer);call.reject(error)}
  workerCalls.clear()
 }
 window.addEventListener('beforeunload',leavePage);
 window.addEventListener('pagehide',leavePage);
 worker.onerror=event=>{event.preventDefault();stop(Error(event.message||'Переводчик недоступен'))};
 worker.onmessage=({data})=>{
  const call=workerCalls.get(data.id);if(!call)return;
  if(data.error){stop(Error(data.error));return}
  if(url){URL.revokeObjectURL(url);url=null}
  clearTimeout(call.timer);workerCalls.delete(data.id);clearTimeout(idleTimer);
  if(!workerCalls.size)idleTimer=setTimeout(()=>{if(!workerCalls.size)stop(Error('Перевод завершён'))},90000);
  if(typeof data.ru==='string'&&data.ru.trim())call.resolve(data.ru.trim());
  else call.reject(Error('Переводчик вернул пустой ответ'))
 };
 return {worker,stop}
}
function translateToRussian(source){
 const text=source.trim();
 if(!text||alreadyRussian(text))return Promise.resolve(text);
 if(russianCache.has(text))return Promise.resolve(russianCache.get(text));
 if(!translating.has(text)){
  const job=(async()=>{
   const hit=await cachedTranslation(text);if(hit){russianCache.set(text,hit);return hit}
   if(!workerPromise)workerPromise=createTranslationWorker().catch(e=>{workerPromise=null;throw e});
   const {worker,stop}=await workerPromise;
   const ru=await new Promise((resolve,reject)=>{
    const id=++requestNumber,timer=setTimeout(()=>stop(Error('Истекло время ожидания перевода')),120000);
    workerCalls.set(id,{resolve,reject,timer});worker.postMessage({id,text})
   });
   await rememberTranslation(text,ru);return ru
  })().finally(()=>translating.delete(text));
  translating.set(text,job)
 }
 return translating.get(text)
}
function alreadyRussian(text){
 const cyrillic=(text.match(/[а-яё]/gi)||[]).length;
 return cyrillic>0&&cyrillic>=(text.match(/[a-z]/gi)||[]).length
}
function russianDescription(source){
 const text=source.trim();
 if(alreadyRussian(text))return '<p class="lead" lang="ru">'+esc(text)+'</p>';
 const id='translated-'+(++paragraphNumber);
 const hit=russianCache.get(text);
 async function fill(){
  const node=document.getElementById(id);if(!node)return;
  node.textContent='Переводим описание на русский…';
  try{
   const ru=await translateToRussian(text);if(node.isConnected){node.textContent=ru;node.dataset.translated='true'}
  }catch{
   if(!node.isConnected)return;
   node.textContent='Перевод временно недоступен. ';
   const retry=document.createElement('button');retry.type='button';retry.className='smallbtn';retry.textContent='Повторить перевод';retry.onclick=fill;node.append(retry)
  }
 }
 if(!hit)queueMicrotask(fill);
 return '<p class="lead translatedDescription" title="Перевод с английского" lang="ru" aria-live="polite" id="'+id+'"'+(hit?' data-translated="true"':'')+'>'+esc(hit||'Переводим описание на русский…')+'</p>'
}
function originalDescription(text,label){
 return '<details class="sourceDescription"><summary>Английский оригинал · '+esc(label)+'</summary><p lang="en">'+esc(text)+'</p></details>'
}
function englishArticle(article){return article&&new URL(article.url).hostname==='en.wikipedia.org'?article.text:null}
function gameTranslationSource(id,record){
 const row=record?.card;
 return row?.[11]||directory.editions[id]?.overview||sourceEdition(row?.[0])?.overview||englishArticle(row?.[12])
}
function deviceTranslationSource(id,h){
 const p=modelFor(id,h);
 return p?.overview||(p?.description&&!alreadyRussian(p.description)?p.description:null)||englishArticle(h.article)
}
function prepareRussian(text){
 if(text)translateToRussian(text).catch(()=>{}); // Карточка предложит повтор при открытии.
}
function collectionSources(entries,devices){
 const texts=new Set();
 for(const [id,e] of Object.entries(entries)){const source=gameTranslationSource(id,e);if(source)texts.add(source.trim())}
 for(const [id,h] of Object.entries(devices)){const source=deviceTranslationSource(id,h);if(source)texts.add(source.trim())}
 return texts
}
async function exportRussian(entries,devices){
 const texts=collectionSources(entries,devices);
 const values=await Promise.all(Array.from(texts,async text=>[text,await (translating.get(text)||cachedTranslation(text)).catch(()=>null)]));
 return values.filter(([,value])=>value)
}
function importRussian(pairs,entries,devices){
 if(!Array.isArray(pairs))return;
 const sources=collectionSources(entries,devices);
 for(const pair of pairs){
  if(!Array.isArray(pair)||pair.length!==2)continue;
  const [text,ru]=pair;
  if(sources.has(text)&&typeof ru==='string'&&ru.trim()&&ru.length<=32000&&!russianCache.has(text))rememberTranslation(text,ru)
 }
}

const genreNamesRu={
 "Action Adventure":"Приключенческий экшен",
 "Action RPG":"Экшен-RPG",
 "2D Platformer":"Двухмерный платформер",
 "3D Platformer":"Трёхмерный платформер",
 "FPS":"Шутер от первого лица",
 "Open-World Action":"Экшен в открытом мире",
 "Survival":"Выживание",
 "JRPG":"Японская ролевая игра",
 "Auto Racing":"Автогонки",
 "Auto Racing Sim":"Автосимулятор",
 "Third Person Shooter":"Шутер от третьего лица",
 "3D Beat-'Em-Up":"Трёхмерный рукопашный боевик",
 "2D Beat-'Em-Up":"Двухмерный рукопашный боевик",
 "Action Puzzle":"Экшен-головоломка",
 "Linear Action Adventure":"Линейный приключенческий экшен",
 "Turn-Based Tactics":"Пошаговая тактика",
 "3D Fighting":"Трёхмерный файтинг",
 "2D Fighting":"Двухмерный файтинг",
 "Metroidvania":"Метроидвания",
 "Rhythm":"Ритм-игра",
 "Point-and-Click":"Приключенческий квест",
 "Third-Person Adventure":"Приключение от третьего лица",
 "Top-Down Shoot-'Em-Up":"Аркадный шутер с видом сверху",
 "First-Person Adventure":"Приключение от первого лица",
 "Tactical FPS":"Тактический шутер от первого лица",
 "Soccer Sim":"Футбольный симулятор",
 "Western RPG":"Западная ролевая игра",
 "Basketball Sim":"Баскетбольный симулятор",
 "Football Sim":"Симулятор американского футбола",
 "RPG":"Ролевая игра",
 "Virtual Life":"Симулятор жизни",
 "Vertical Shoot-'Em-Up":"Вертикальный скролл-шутер",
 "Horizontal Shoot-'Em-Up":"Горизонтальный скролл-шутер",
 "Wrestling":"Реслинг",
 "Tycoon":"Экономический симулятор",
 "Vehicle Combat Sim":"Боевой симулятор техники",
 "Matching Puzzle":"Головоломка на совмещение",
 "Real-Time Strategy":"Стратегия в реальном времени",
 "Virtual Career":"Симулятор карьеры",
 "Baseball Sim":"Бейсбольный симулятор",
 "Trainer RPG":"Ролевая игра о тренировке существ",
 "Arcade Racing":"Аркадные гонки",
 "Aircraft Combat Sim":"Боевой авиасимулятор",
 "Tactical Third Person Shooter":"Тактический шутер от третьего лица",
 "Skating":"Катание на коньках и досках",
 "Board":"Настольная игра",
 "Card Battle":"Карточные бои",
 "Hockey Sim":"Хоккейный симулятор",
 "Dancing":"Танцевальная игра",
 "Turn-Based Strategy":"Пошаговая стратегия",
 "Arcade":"Аркада",
 "Light Gun":"Стрельба из светового пистолета",
 "Combat Sport":"Единоборства",
 "Future Racing":"Футуристические гонки",
 "Golf Sim":"Симулятор гольфа",
 "Defense":"Оборона",
 "Tennis":"Теннис",
 "Roguelike":"Рогалик",
 "Soccer":"Футбол",
 "Basketball":"Баскетбол",
 "Skiing":"Лыжный спорт",
 "Golf":"Гольф",
 "Simulation":"Симулятор",
 "Athletics":"Лёгкая атлетика",
 "Space Combat Sim":"Симулятор космических боёв",
 "Football":"Американский футбол",
 "Management":"Управление",
 "Hidden Object":"Поиск предметов",
 "Rail Shooter":"Рельсовый шутер",
 "Trivia":"Викторина",
 "Logic Puzzle":"Логическая головоломка",
 "Stacking Puzzle":"Головоломка на укладку",
 "Baseball":"Бейсбол",
 "Individual Sports":"Индивидуальный спорт",
 "Miscellaneous":"Прочие жанры",
 "Biking":"Велоспорт",
 "Gambling":"Азартные игры",
 "MMORPG":"Массовая многопользовательская ролевая игра",
 "Edutainment":"Обучающая игра",
 "Artillery":"Артиллерийская игра",
 "Real-Time Tactics":"Тактика в реальном времени",
 "Fishing":"Рыбалка",
 "Vehicle Sim":"Симулятор транспорта",
 "Exercise":"Фитнес",
 "Billiards":"Бильярд",
 "Command RTS":"Командная стратегия в реальном времени",
 "MOBA":"Многопользовательская боевая арена",
 "Application":"Приложение",
 "Surfing":"Сёрфинг",
 "Aircraft Sim":"Авиасимулятор",
 "Rugby":"Регби",
 "Virtual Pet":"Виртуальный питомец",
 "Hockey":"Хоккей",
 "Team Sports":"Командный спорт",
 "4X Strategy":"Глобальная стратегия",
 "Future Sport":"Футуристический спорт",
 "Hunting":"Охота",
 "Marine Combat Sim":"Симулятор морских боёв",
 "Space Sim":"Космический симулятор",
 "Volleyball":"Волейбол",
 "Horse Racing":"Скачки",
 "Cricket":"Крикет",
 "Soccer Management":"Футбольный менеджер",
 "Bowling":"Боулинг",
 "Text Adventure":"Текстовое приключение",
 "Racing Sim":"Гоночный симулятор",
 "Train Sim":"Железнодорожный симулятор",
 'Action':'Экшен','Adventure':'Приключения','Shooter':'Шутер','Platform':'Платформер','Puzzle':'Головоломка',
 'Role-Playing':'Ролевая игра','Strategy':'Стратегия','Sports':'Спорт','Racing':'Гонки','Education':'Обучение',
 'Fighting':'Файтинг','Board Game':'Настольная игра','Construction and Management Simulation':'Строительство и управление',
 'Visual Novel':'Визуальная новелла','Compilation':'Сборник','Casino':'Казино','Horror':'Ужасы','Pinball':'Пинбол',
 "Beat 'em Up":'Рукопашный боевик','Life Simulation':'Симулятор жизни','Music':'Музыкальная игра',
 'Flight Simulator':'Авиасимулятор','Quiz':'Викторина','Vehicle Simulation':'Симулятор транспорта','Sandbox':'Песочница',
 'Party':'Игра для компании','Stealth':'Стелс','MMO':'Массовая многопользовательская игра'
};
