import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../src/pages/corporate/petMath.mjs';
test('dose is per administration and concentration is mg/mL',()=>{
  assert.deepEqual(calculate('dose-calculator',{kg:2.5,mgKg:2,mgMl:25}).map(r=>r[1]),[5,.2]);
});
test('maintenance and deficit are calculated over their respective time intervals',()=>{
  assert.deepEqual(calculate('fluid-calculator',{kg:6,species:'cat'}).map(r=>r[1]),[240,10]);
  assert.deepEqual(calculate('advanced-fluid-calculator',{kg:10,species:'dog',percent:6,hours:12,losses:5}).map(r=>r[1]),[600,25,600,50,5,80,960]);
});
test('missing measurements, invalid units of time and division by zero suppress results',()=>{
  for(const extra of [{losses:undefined},{hours:0},{percent:-1},{species:'cow'}])
    assert.equal(calculate('advanced-fluid-calculator',{kg:10,species:'dog',percent:0,hours:12,losses:0,...extra}),null);
  assert.equal(calculate('dose-calculator',{kg:4,mgKg:2,mgMl:0}),null);
});
