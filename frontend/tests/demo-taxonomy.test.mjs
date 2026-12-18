import test from 'node:test';import assert from 'node:assert/strict';import {createDemoEngine} from '../src/demo/engine.mjs';import {seedDemo} from '../src/demo/seed.mjs';
const engine=()=>createDemoEngine({getItem:()=>null,setItem(){}});
test('demo has exactly six main species and retains manual subcategories',()=>{const s=seedDemo();assert.deepEqual(s.categories.filter(c=>c.fixed_main).map(c=>c.name),['Ruminants','Companion Pets','Poultry','Pig','Horses','Exotic Birds']);assert.equal(s.products[0].category_id,'large-animal');assert.equal(s.categories.find(c=>c.id==='metabolic').parent_id,'large-animal');});
test('demo category policy, multi-assignment, clearing and safe deletion match API',async()=>{const e=engine(),call=(method,path,body)=>e.handle({method,path,body,token:'demo-admin'}),m=e.snapshot().categories.filter(c=>c.fixed_main),pig=m.find(c=>c.name==='Pig').id;
await assert.rejects(()=>call('POST','/admin/categories',{name:'Extra main'}),/main animal/);await assert.rejects(()=>call('DELETE','/admin/categories/'+pig),/protected/);
const sub=await call('POST','/admin/categories',{name:'Feed',parent_id:pig});const p=await call('POST','/admin/products',{name:'Multi species',category_ids:['large-animal',pig],subcategory_ids:['metabolic',sub.id],variants:[]});assert.deepEqual(p.category_ids,['large-animal',pig]);const clear=await call('PUT','/admin/products/'+p.id,{category_ids:[pig],subcategory_ids:[]});assert.deepEqual(clear.subcategory_ids,[]);assert.equal(clear.category_id,pig);await call('DELETE','/admin/products/'+p.id);assert.ok(!((await call('GET','/admin/products')).items.some(row=>row.id===p.id)));assert.ok(e.snapshot().products.find(row=>row.id===p.id).deleted_at);});

test('shared subcategory demo filtering uses exact main-subcategory pairs',async()=>{
 const e=engine(),call=(method,path,body,params)=>e.handle({method,path,body,params,token:'demo-admin'});
 const mains=e.snapshot().categories.filter(c=>c.fixed_main),r=mains.find(c=>c.name==='Ruminants'),p=mains.find(c=>c.name==='Poultry');
 const sub=await call('POST','/admin/categories',{name:'Shared feed',parent_ids:[r.id,p.id]});
 assert.deepEqual(sub.parent_ids,[r.id,p.id]);
 const product=await call('POST','/admin/products',{name:'Poultry only shared feed',category_ids:[r.id,p.id],category_pairs:[{category_id:p.id,subcategory_id:sub.id}],variants:[]});
 assert.deepEqual(product.subcategory_ids,[sub.id]);
 const list=async m=>(await call('GET','/products',{}, {category:m.slug,subcategory:sub.slug})).items.map(x=>x.id);
 assert.deepEqual(await list(r),[]);assert.deepEqual(await list(p),[product.id]);
 await assert.rejects(()=>call('PUT','/admin/categories/'+sub.id,{parent_ids:[r.id]}),/Remove product/);
});
