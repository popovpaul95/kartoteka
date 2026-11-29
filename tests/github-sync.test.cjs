const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../src/sync-merge.js'), 'utf8');
const sync = vm.runInNewContext(source + '\nsyncMerge');
const lib = (entries = {}, hardware = {}) => ({ entries, hardware });

test('Изменения с двух устройств объединяются по полям и стабильным id', () => {
  const original = lib({a: {status:'owned', note:'', stores:[]}}, {pad:{title:'A'}});
  const local = lib({a:{status:'playing',note:'',stores:['epic']}, b:{status:'wish'}}, {pad:{title:'A'}});
  const remote = lib({a:{status:'owned',note:'любимая игра',stores:['steam']}}, {pad:{title:'B'}});
  const merged = sync.merge(original, local, remote);
  assert.equal(merged.conflicts.length, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(merged.library)), lib({
    a:{status:'playing',note:'любимая игра',stores:['steam','epic']},b:{status:'wish'}},{pad:{title:'B'}}));
});
test('Удаление, конфликт комментария и выбор версии', () => {
  const old=lib({a:{note:'первая'},b:{status:'owned'}});
  const left=lib({a:{note:'вторая'}});
  const right=lib({a:{note:'третья'},b:{status:'done'}});
  const result=sync.merge(old,left,right);
  assert.equal(result.conflicts.length,2);
  const chosen=sync.merge(old,left,right,c=>c.id==='a'?'remote':'local');
  assert.equal(chosen.conflicts.length,0);
  assert.equal(chosen.library.entries.a.note,'третья');
  assert.equal(Object.hasOwn(chosen.library.entries,'b'),false);
  assert.equal(sync.equal(sync.merge(old,left,old).library,left),true);
});
test('Первоначальное подключение сохраняет обе коллекции, порядок ключей безразличен', () => {
  const a=lib({a:{status:'owned'}}), b=lib({b:{status:'wish'}});
  assert.equal(sync.merge(sync.empty(),a,b).conflicts.length,0);
  assert.equal(sync.equal(sync.merge(sync.empty(),a,b).library,lib({...b.entries,...a.entries})),true);
});
