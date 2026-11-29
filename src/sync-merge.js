// Общий предок хранится на каждом устройстве. Отсутствующий ключ означает удаление.
const syncMerge=(()=>{
 function equal(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]))
 }
 function empty(){return {entries:{},hardware:{}}}
 function merge(base,local,remote,resolve=()=>undefined){
  const result=empty(),conflicts=[];
  function pick(before,left,right,section,id,field){
   if(equal(left,right)||equal(before,right))return left;
   if(equal(before,left))return right;
   if(field==='stores'){
    return ['steam','epic'].filter(k=>(left||[]).includes(k)!==(before||[]).includes(k)?(left||[]).includes(k):(right||[]).includes(k))
   }
   const conflict={section,id,field,left,right};
   const side=resolve(conflict);
   if(side!=='local'&&side!=='remote')conflicts.push(conflict);
   return side==='remote'?right:left
  }
  for(const section of ['entries','hardware']){
   const a=base[section],b=local[section],c=remote[section];
   for(const id of new Set([...Object.keys(a),...Object.keys(b),...Object.keys(c)])){
    const before=a[id],left=b[id],right=c[id];let row;
    if(left&&right){
     row={};
     for(const key of new Set([...Object.keys(before||{}),...Object.keys(left),...Object.keys(right)])){
      const value=pick(before?.[key],left[key],right[key],section,id,key);
      if(value!==undefined)row[key]=value
     }
    }else row=pick(before,left,right,section,id,'');
    if(row!==undefined)result[section][id]=row
   }
  }
  return {library:result,conflicts}
 }
 return {empty,equal,merge}
})();
