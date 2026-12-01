import test from "node:test";
import assert from "node:assert/strict";
import {deliveryAddresses} from "../src/lib/deliveryAddresses.mjs";
test("registered address comes first even when the last delivery went elsewhere",()=>{
  const alternate={id:"a",line1:" Clinic Road ",district:"Tiruppur",state:"Tamil Nadu",pincode:"638501"};
  const profile={address:"Farm Road",district:"Erode",state:"Tamil Nadu",pincode:"638001",default_address:alternate,addresses:[{...alternate,id:"b",line1:"clinic road"},null]};
  assert.deepEqual(deliveryAddresses(profile).map(x=>x.label),["Registered address","Previously used address"]);
  assert.equal(deliveryAddresses(profile)[0].address.line1,"Farm Road");
  assert.equal(deliveryAddresses({...profile,address:""})[0].address.id,"a");
});
