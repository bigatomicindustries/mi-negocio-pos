import test from "node:test";
import assert from "node:assert/strict";
import { OperationLockError, requireNewOperationLock, runProtectedOperation } from "../lib/pos-operation-lock.ts";

const key = "pos:web-sale:v1:business:user:branch";
const purchaseKey = "pos-pending-purchase:v1:business:user";
function fakeLocks() {
  const held = new Set();
  return {
    async request(name, options, callback) {
      assert.deepEqual(options, { mode: "exclusive", ifAvailable: true });
      if (held.has(name)) return callback(null);
      held.add(name);
      try { return await callback({ name, mode: "exclusive" }); }
      finally { held.delete(name); }
    },
  };
}

test("new sales and purchases fail closed without Web Locks; a retry can run", async () => {
  let calls = 0;
  const run = async () => { calls++; };
  for (const scope of [key, purchaseKey]) {
    await assert.rejects(runProtectedOperation(undefined, scope, "new", run), OperationLockError);
    assert.throws(() => requireNewOperationLock(undefined), OperationLockError);
  }
  assert.equal(calls, 0);
  await runProtectedOperation(undefined, key, "retry", run);
  assert.equal(calls, 1);
});

test("concurrent operations in the same scope are rejected, never queued", async () => {
  const locks = fakeLocks();
  for (const scope of [key, purchaseKey]) {
    let release;
    let calls = 0;
    const first = runProtectedOperation(locks, scope, "new", async () => {
      calls++;
      await new Promise(resolve => { release = resolve; });
    });
    await assert.rejects(runProtectedOperation(locks, scope, "new", async () => { calls++; }), OperationLockError);
    await assert.rejects(runProtectedOperation(locks, scope, "retry", async () => { calls++; }), OperationLockError);
    release();
    await first;
    assert.equal(calls, 1);
    await runProtectedOperation(locks, scope, "new", async () => { calls++; });
    assert.equal(calls, 2);
  }
});

test("separate scopes remain independent and errors release the lock", async () => {
  const locks = fakeLocks();
  await assert.rejects(runProtectedOperation(locks, key, "new", async () => {
    await runProtectedOperation(locks, purchaseKey, "new", async () => {});
    throw new Error("network");
  }), /network/);
  await runProtectedOperation(locks, key, "retry", async () => {});
});

test("a rejected Web Locks request never falls back to an unlocked new operation", async () => {
  let called = false;
  const locks = { async request() { throw new Error("denied"); } };
  await assert.rejects(runProtectedOperation(locks, key, "new", async () => { called = true; }), /denied/);
  assert.equal(called, false);
});

 test("server-journal operations remain available without Web Locks",async()=>{
 let calls=0;
 requireNewOperationLock(undefined,true);
 await runProtectedOperation(undefined,"journal","new",async()=>{calls++;},true);
 assert.equal(calls,1);
});
