// Шаблон автономного воркера. src/prepare_translation.py подставляет модель и движок.
function kartotekaTranslationWorker() {
 const packed = /* @PACKED@ */ {};
 /* @GLUE@ */
 async function unpack(name) {
  const encoded = packed[name];
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
 }
 async function initialize() {
  const [binary, weights, vocabulary] = await Promise.all(['wasm','model','vocab'].map(unpack));
  const engine=await new Promise((resolve,reject)=>{
   const module=loadBergamot({
    wasmBinary:binary, INITIAL_MEMORY:41943040, print:()=>{}, onAbort:reject,
    onRuntimeInitialized:()=>queueMicrotask(()=>resolve(module))
   })
  });
  function aligned(buffer, alignment) {
   const chunk = new engine.AlignedMemory(buffer.byteLength,alignment);
   chunk.getByteArrayView().set(new Uint8Array(buffer));
   return chunk;
  }
  const vocabs = new engine.AlignedMemoryList();
  vocabs.push_back(aligned(vocabulary,64));
  const config = [
   'beam-size: 1','normalize: 1.0','word-penalty: 0','cpu-threads: 0','gemm-precision: int8shiftAlphaAll',
   'alignment: soft','skip-cost: true','quiet: true','quiet-translation: true','max-length-break: 128',
   'mini-batch-words: 1024','workspace: 128','max-length-factor: 2.0'
  ].join('\n');
  // Полный словарь важен для склонений и игровой терминологии в русском тексте.
  const model = new engine.TranslationModel("en","ru",config,aligned(weights,256),null,vocabs,null);
  const service = new engine.BlockingService({cacheSize:0});
  return function translate(text) {
   const input = new engine.VectorString(), options = new engine.VectorResponseOptions();
   let responses, first;
   try {
    input.push_back(text); options.push_back({html:false,alignment:false,qualityScores:false});
    responses=service.translate(model,input,options);
    first=responses.get(0);
    return first.getTranslatedText();
   } finally { first?.delete(); responses?.delete(); input.delete(); options.delete(); }
  };
 }
 let engine;
 self.onmessage=async ({data:{id,text}})=>{
  try {
   if(!engine)engine=initialize();
   const translate=await engine;
   self.postMessage({id,ru:translate(text)});
  } catch(error) {self.postMessage({id,error:String(error)});}
 };
}
if(typeof document==='undefined')kartotekaTranslationWorker();
