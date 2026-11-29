// На сервере кабинета сессию и библиотеку выдаёт Django при открытии страницы.
const cloudElement=document.getElementById('cloudSession');
const cloud=cloudElement?JSON.parse(cloudElement.textContent):null;
cloudElement?.remove();
let pendingLibrary=null, writingLibrary=false, accountConflict=false;
function syncNotice(text,action){
 const box=$('#accountStatus');box.hidden=!text;box.replaceChildren(document.createTextNode(text||''));
 if(!action)return;
 const b=document.createElement('button');b.className='smallbtn';b.type='button';
 b.textContent=action==='retry'?'Повторить':'Скачать мои изменения';
 b.onclick=action==='retry'?flushLibrary:()=>download('Картотека.json','application/json',JSON.stringify({format:'NintendoSwitchCollection',version:1,entries:memory,hardware},null,2));
 box.append(' ',b)
}
async function flushLibrary(){
 if(!pendingLibrary||writingLibrary||accountConflict)return;
 writingLibrary=true;
 while(pendingLibrary){
  const body=pendingLibrary;pendingLibrary=null;
  try{
   const response=await fetch('/api/account/library/',{method:'PUT',headers:{'Content-Type':'application/json','X-CSRFToken':cloud.csrf},body:JSON.stringify({account:cloud.account,revision:cloud.revision,library:body}),signal:AbortSignal.timeout(30000)});
   if([401,403,409].includes(response.status)){
    accountConflict=true;syncNotice('Библиотека или сеанс изменились. Скачайте свои изменения и заново откройте кабинет.','export');break
   }
   if(!response.ok)throw Error();
   cloud.revision=(await response.json()).revision;
   if(!pendingLibrary){syncNotice('');const label=$('#entry .editorStatus');if(label?.textContent==='Сохраняется в кабинете…')label.textContent='Сохранено в кабинете.'}
  }catch{pendingLibrary=pendingLibrary||body;syncNotice('Не удалось сохранить библиотеку в кабинете. Изменения пока открыты в этой вкладке.','retry');break}
 }
 writingLibrary=false
}
function queueLibrary(entries){
 pendingLibrary={entries,hardware};if(!accountConflict)syncNotice('Сохраняется в кабинете…');flushLibrary()
}
if(!cloud&&$('#accountLink').hidden&&document.documentElement.dataset.hosting==='local'&&
   (location.protocol==='file:'||['localhost','127.0.0.1'].includes(location.hostname))){
 $('#accountLink').href='http://127.0.0.1:8770/account/';$('#accountLink').hidden=false
}
if(cloud){
 $('#accountLink').hidden=false;$('#accountLink').href='/account/';$('#accountLink').textContent=cloud.label;
 window.addEventListener('beforeunload',e=>{if(writingLibrary||pendingLibrary||accountConflict){e.preventDefault();e.returnValue=''}});
 window.addEventListener('focus',async()=>{
  try{
   const r=await fetch('/api/account/session/',{cache:'no-store'});
   if(r.ok&&(await r.json()).account!==cloud.account){pendingLibrary=null;accountConflict=false;writingLibrary=false;location.replace('/account/')}
  }catch{/* Следующее сохранение также проверяет владельца и версию. */}
 });
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
}
