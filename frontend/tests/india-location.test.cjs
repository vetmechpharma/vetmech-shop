const test = require("node:test");
const assert = require("node:assert/strict");
const master = require("../src/lib/indiaDistricts.json");

test("district reference covers 36 states and UTs, including Tamil Nadu", () => {
  assert.equal(Object.keys(master).length, 36);
  assert.equal(master["Tamil Nadu"].length, 38);
  assert.ok(master["Tamil Nadu"].includes("Tiruppur"));
  assert.ok(master["Tamil Nadu"].includes("Coimbatore"));
  assert.ok(master.Kerala.includes("Palakkad"));
  for (const values of Object.values(master)) {
    assert.ok(values.length > 0);
    assert.equal(new Set(values).size, values.length);
  }
});

test("district choices depend on state and preserve an existing custom district", async () => {
  const { districtsForState, locationOptions } = await import("../src/lib/indiaLocation.mjs");
  assert.ok(districtsForState(master, " tamil nadu ").includes("Tiruppur"));
  assert.ok(!districtsForState(master, "Kerala").includes("Tiruppur"));
  assert.ok(districtsForState(master, "Tamil Nadu", "Custom district").includes("Custom district"));
  assert.deepEqual(districtsForState(master, ""), []);
  assert.deepEqual(locationOptions(["Tamil Nadu"], "TAMIL NADU"), ["TAMIL NADU"]);
});
