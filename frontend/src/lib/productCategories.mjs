export const assignedIds=(row,plural,singular)=>Array.from(new Set([...(row[plural]||[]),...(row[singular]?[row[singular]]:[])]));
export function categoryParentIds(row) {
  return [...new Set((row.parent_ids?.length ? row.parent_ids : [row.parent_id]).filter(id => id && id !== "none"))];
}
export function productSelection(row,categories){
  const mains=assignedIds(row,'category_ids','category_id').filter(id=>categories.some(c=>c.id===id&&c.fixed_main));
  const rawPairs=Array.isArray(row.category_pairs)?row.category_pairs:assignedIds(row,'subcategory_ids','subcategory_id').map(id=>({subcategory_id:id,category_id:categories.find(c=>c.id===id)?.parent_id}));
  const seen=new Set(),pairs=rawPairs.filter(p=>{
    const sub=categories.find(c=>c.id===p.subcategory_id&&!c.fixed_main&&!c.legacy_main);
    const key=JSON.stringify([p.category_id,p.subcategory_id]);
    if(!sub||!mains.includes(p.category_id)||!categoryParentIds(sub).includes(p.category_id)||seen.has(key))return false;
    seen.add(key);return true;
  });
  const subs=[...new Set(pairs.map(p=>p.subcategory_id))];
  return {...row,category_ids:mains,category_id:mains[0]||null,subcategory_ids:subs,subcategory_id:subs[0]||null,category_pairs:pairs};
}
export function toggleProductCategory(row,categories,id,sub=false,mainId){
  const value=productSelection(row,categories);
  if(!sub){
    const selected=new Set(value.category_ids);
    selected.has(id)?selected.delete(id):selected.add(id);
    return productSelection({...value,category_ids:[...selected],category_id:null},categories);
  }
  const cat=categories.find(c=>c.id===id);
  const eligible=cat?categoryParentIds(cat).filter(main=>value.category_ids.includes(main)):[];
  const main=mainId||(eligible.length===1?eligible[0]:null);
  if(!eligible.includes(main))return value;
  const matches=p=>p.category_id===main&&p.subcategory_id===id;
  const pairs=value.category_pairs.some(matches)?value.category_pairs.filter(p=>!matches(p)):[...value.category_pairs,{category_id:main,subcategory_id:id}];
  return productSelection({...value,category_pairs:pairs},categories);
}
