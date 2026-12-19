import test from "node:test";
import assert from "node:assert/strict";
import {pickBestOffer,computeUpsellFE} from "../src/lib/slabOffers.mjs";
test("Product pricing honors the configured slab and next threshold",()=>{
  const offers=[{buy:6,free:2},{buy:20,free:10},{buy:60,free:40},{type:"special_price",min:110,special_price:65}];
  for(let q=1;q<=180;q++){
    const s=pickBestOffer(offers,q,120);
    const free=q<6||q>=110?0:q<20?Math.floor(q/3):q<60?Math.floor(q/2):Math.floor(q*2/3);
    assert.equal(s?.free||0,free);
    assert.equal(s?.unit??120,q>=110?65:120);
    assert.equal(computeUpsellFE(offers,q,free,120,s?.eff??120)?.target,[6,20,60,110].find(n=>n>q));
  }
});
