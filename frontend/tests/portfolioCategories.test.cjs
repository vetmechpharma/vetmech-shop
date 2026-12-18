const test = require("node:test");
const assert = require("node:assert/strict");

const categories = [
  { id:"rum",slug:"ruminants",name:"Ruminants",fixed_main:true,order:1,active:true },
  { id:"poul",slug:"poultry",name:"Poultry",fixed_main:true,order:2,active:true },
  { id:"rum-ab",slug:"ruminant-antibiotic",name:"Antibiotics",parent_id:"rum",active:true,order:2 },
  { id:"poul-ab",slug:"poultry-antibiotic",name:"Antibiotics",parent_id:"poul",active:true },
  { id:"rum-feed",slug:"ruminant-feed",name:"Feed supplement",parent_id:"rum",active:true,order:1 },
  { id:"inactive",slug:"hidden",name:"Inactive",parent_id:"rum",active:false },
  { id:"orphan",slug:"orphan",name:"Orphan",parent_id:"missing",active:true },
  { id:"old",slug:"old",name:"Legacy",legacy_main:true,active:true },
];

test("category menu uses active assigned main groups and ordered children; identical labels stay distinct", async () => {
  const { portfolioCategoryTree } = await import("../src/lib/portfolioCategories.mjs");
  const tree = portfolioCategoryTree(categories);
  assert.deepEqual(tree.map(x=>x.name), ["Ruminants", "Poultry"]);
  assert.deepEqual(tree[0].children.map(x=>x.id), ["rum-feed", "rum-ab"]);
  assert.deepEqual(tree[1].children.map(x=>x.id), ["poul-ab"]);
  assert.equal(portfolioCategoryTree([...categories, categories[0]]).length, 2);
});

test("a subcategory selects BOTH its main group and unique subcategory, never other groups", async () => {
  const { portfolioCategoryTree, resolvePortfolioCategory, categoryPortfolioPath } = await import("../src/lib/portfolioCategories.mjs");
  const tree = portfolioCategoryTree(categories);
  assert.deepEqual(resolvePortfolioCategory("poultry-antibiotic", tree), {category:"poultry",subcategory:"poultry-antibiotic",name:"Poultry / Antibiotics",valid:true});
  assert.deepEqual(resolvePortfolioCategory("ruminant-antibiotic", tree), {category:"ruminants",subcategory:"ruminant-antibiotic",name:"Ruminants / Antibiotics",valid:true});
  assert.deepEqual(resolvePortfolioCategory("ruminants", tree), {category:"ruminants",subcategory:"",name:"Ruminants",valid:true});
  assert.equal(categoryPortfolioPath("poultry-antibiotic"), "/categories/poultry-antibiotic");
  assert.equal(categoryPortfolioPath(""), "/products");
});

test("unknown, inactive, orphaned and legacy category selections are invalid", async () => {
  const { portfolioCategoryTree, resolvePortfolioCategory } = await import("../src/lib/portfolioCategories.mjs");
  const tree = portfolioCategoryTree(categories);
  for (const slug of ["missing","hidden","orphan","old"]) assert.equal(resolvePortfolioCategory(slug,tree).valid,false);
  assert.deepEqual(resolvePortfolioCategory("",tree),{category:"",subcategory:"",name:"",valid:true});
});

test("one shared subcategory appears beneath both main groups and keeps each link qualified", async () => {
  const { portfolioCategoryTree, resolvePortfolioCategory, categoryPortfolioPath } = await import("../src/lib/portfolioCategories.mjs");
  const shared = {id:"shared",slug:"feed",name:"Feed",active:true,parent_id:"rum",parent_ids:["rum","poul"]};
  const tree = portfolioCategoryTree([...categories,shared]);
  assert.ok(tree.every(main=>main.children.some(x=>x.id==="shared")));
  assert.equal(categoryPortfolioPath("feed","poultry"),"/categories/feed?main=poultry");
  assert.deepEqual(resolvePortfolioCategory("feed",tree,"poultry"),{category:"poultry",subcategory:"feed",name:"Poultry / Feed",valid:true});
  assert.deepEqual(resolvePortfolioCategory("feed",tree,"ruminants"),{category:"ruminants",subcategory:"feed",name:"Ruminants / Feed",valid:true});
  assert.deepEqual(resolvePortfolioCategory("feed",tree),{category:"",subcategory:"feed",name:"Feed",valid:true});
  assert.equal(resolvePortfolioCategory("feed",tree,"wrong").valid,false);
});
test("product selection is pair-specific; adding a parent never auto-selects it", async () => {
  const { productSelection, toggleProductCategory } = await import("../src/lib/productCategories.mjs");
  const shared = {id:"shared",slug:"feed",name:"Feed",active:true,parent_id:"rum",parent_ids:["rum","poul"]};
  const cats = [...categories,shared];
  const legacy={category_ids:["rum","poul"],subcategory_ids:["shared"]};
  let row=productSelection(legacy,cats);
  assert.deepEqual(row.category_pairs,[{category_id:"rum",subcategory_id:"shared"}]);
  row=toggleProductCategory(row,cats,"shared",true,"poul");
  assert.deepEqual(row.category_pairs,[{category_id:"rum",subcategory_id:"shared"},{category_id:"poul",subcategory_id:"shared"}]);
  row=toggleProductCategory(row,cats,"rum");
  assert.deepEqual(row.category_pairs,[{category_id:"poul",subcategory_id:"shared"}]);
  row=toggleProductCategory(row,cats,"rum");
  assert.deepEqual(row.category_pairs,[{category_id:"poul",subcategory_id:"shared"}]);
  row=toggleProductCategory(row,cats,"shared",true,"poul");
  assert.deepEqual(row.subcategory_ids,[]);
});
