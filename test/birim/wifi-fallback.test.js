'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { baglam, yukle } = require('../yardimci/yukle');

test('paired devices exchange one-letter edits, drain pending writes on loss, and resume LAN', async () => {
  let online = true;
  const cloud = new Map();
  function device(lan) {
    const timers = [];
    const Store = {
      db: { students: { one: { name: 'Ada', updatedAt: 1 } } },
      local: { deviceId: 'test', sync: { enabled: true, config: { projectId: 'fixture' }, workspace: 'fixture', email: 'test@example.invalid' } },
      persist() {}, persistNow() {}, saveLocal() {}, emit() {}
    };
    const c = baglam({ Store, document: { hidden: false }, desktop: { lan }, setTimeout(fn) { timers.push(fn); } });
    yukle(c, ['js/temel/sync.js', 'js/temel/lan.js']);
    return { c, poll: timers[0] };
  }
  const host = device({});
  const third = device({});
  const sharedScope = third.c.Store.local.sync;
  third.c.Store.db.students = {};
  third.c.Birlestir = { setBase() {} };
  let receive;
  third.c.FB = {
    doc() {}, collection() { return 'students'; },
    onSnapshot(ref, fn) {
      if (ref === 'students') receive = fn;
      return () => {};
    }
  };
  third.c.Sync.attach();
  const client = device({ v: 2, state: async () => ({}), sync: async (_, __, body) =>
    online ? { ok: true, data: host.c.__ingLanIn(body) } : { ok: false, error: 'unreachable' } });
  const { c, poll } = client;
  c.localStorage.setItem('lan-live-peer', JSON.stringify({host:'test', pin:'123456'}));
  c.Store.db.students.one = {name:'Adb', updatedAt:2};
  await poll();
  assert.equal(host.c.Store.db.students.one.name, 'Adb');
  host.c.Store.db.students.one = {name:'Adc', updatedAt:3};
  await poll();
  assert.equal(c.Store.db.students.one.name, 'Adc');
  c.Sync.fs = {};
  c.Sync.unsubs = [() => {}];
  c.Sync.user = { email: c.Store.local.sync.email };
  c.FB = { doc: (_, ...p) => p.join('/'), writeBatch: () => ({
    set(path, record) { this.pending = {path, record}; },
    async commit() {
      assert.equal(c.Sync.user.email, sharedScope.email);
      assert.equal(c.Store.local.sync.workspace, sharedScope.workspace);
      const {path, record} = this.pending;
      cloud.set(path, record);
      receive({ metadata: {fromCache:false}, forEach(fn) {
        fn({id:path.split('/').pop(), data:() => record});
      } });
    }
  }) };
  c.Birlestir = {setBase() {}};
  c.Sync.markDirty('student:one');
  await c.Sync.push();
  assert.equal(cloud.size, 0);
  online = false;
  await poll();
  assert.ok(c.Sync.queue().includes('student:one'));
  await c.Sync.push();
  assert.equal(third.c.Store.db.students.one.name, 'Adc');
  assert.equal(c.Sync.queue().length, 0);
  online = true;
  await poll();
  assert.equal(c.Lan.peerActive(), true);
});
