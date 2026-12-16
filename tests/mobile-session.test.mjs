import test from "node:test";
import assert from "node:assert/strict";
import authorization from "../lib/deviceAuthorization.cjs";

const { isAuthorizedMobileSession: allowed } = authorization;
const device = {
  id: "d", status: "active", business_id: "b", branch_id: "s", registered_by: "u",
  linked_at: "2026-12-01T00:00:00Z", revoked_at: null,
  business: { id: "b", active: true },
  branch: { id: "s", business_id: "b", active: true },
  registrar: { id: "u", business_id: "b", active: true },
};

test("la sesión exige un dispositivo vinculado y vigente", () => {
  assert.equal(allowed(device,"d"),true);
  assert.equal(allowed(device,"otro"),false);
  for (const change of [{linked_at:null},{revoked_at:"2026-12-02"},{status:"revoked"}])
    assert.equal(allowed({...device,...change},"d"),false);
});

for (const key of ["business","branch","registrar"]) {
  test("rechaza ausencia, suspensión o sustitución de " + key, () => {
    for (const record of [null,{...device[key],active:false},{...device[key],id:"otro"}])
      assert.equal(allowed({...device,[key]:record},"d"),false);
    if (key !== "business")
      assert.equal(allowed({...device,[key]:{...device[key],business_id:"otro"}},"d"),false);
  });
}
