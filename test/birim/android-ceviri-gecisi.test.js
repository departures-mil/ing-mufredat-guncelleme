'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const localModel = require('../../masaustu/yerel-ceviri');

function app({ online = false, permit = true, paired = true, remote = false } = {}) {
  const calls = [];
  const values = new Map([
    ['lan-live-peer', JSON.stringify({host:'10.0.0.2', pin:'123456'})],
    ['lan-translation', permit ? '1' : '0'],
    ['ingmufredat_ai_ayar_v1', JSON.stringify({allowOnlineTranslation: online, provider:'custom', url:'https://api.blackrock.build/v1',model:'DeepSeek-V4.1-Flash-1214-UNCENSORED'})]
  ]);
  const ctx = vm.createContext({
    UI: {PAGES:{}, toast() {}}, navigator:{onLine:true}, AbortController,
    localStorage:{getItem:k => values.get(k)}, setTimeout() {}, clearTimeout() {}, setInterval() {}, addEventListener() {},
    AndroidBridge:{lanStart() {}, async lanSync(id, host, pin, raw) {
      const req = JSON.parse(raw);
      calls.push(req.app);
      let data;
      if (req.app === 'ingmufredat-translation') data = await localModel(req, async () => Response.json({model:'qwen3.5-9b',choices:[{message:{content:'Merhaba'}}]}));
      ctx.__ingLanSonuc(id, JSON.stringify({ok:paired, data:JSON.stringify(data || {revision:'1'})}));
    }},
    async fetch(url, opt) {
      const model = JSON.parse(opt.body).model;
      calls.push(model);
      if (remote && model.startsWith('Qwen-4')) return Response.json({choices:[{message:{content:'Merhaba'}}]});
      throw Error('unavailable');
    },
    FCYZ:{ready:async()=>true,translate:async()=>{calls.push('device');return {text:'Merhaba'};}}
  });
  ctx.window = ctx;
  for (const file of ['arayuz/danisman','temel/lan','temel/ceviri']) vm.runInContext(fs.readFileSync('kaynak/js/'+file+'.js','utf8'),ctx);
  return {run:()=>ctx.translateText('Hello sample','en','tr'), calls};
}
const deepseek = 'DeepSeek-V4.1-Flash-1214-UNCENSORED', qwen = 'Qwen-4-35B-A3B-Abliterated';
for (const [name, options, expected] of [
  ['online Qwen', {online:true, remote:true}, [deepseek,qwen]],
  ['online failure', {online:true}, [deepseek,qwen,'ingmufredat-revision','ingmufredat-translation']],
  ['offline selection', {}, ['ingmufredat-revision','ingmufredat-translation']],
  ['permission denied', {permit:false}, ['device']],
  ['pairing denied', {paired:false}, ['ingmufredat-revision','device']]
]) test(name, async () => {
  const a = app(options);
  assert.equal(await a.run(), 'Merhaba');
  assert.deepEqual(a.calls, expected);
});
