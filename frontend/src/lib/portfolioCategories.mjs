// A main animal group can have many subcategories; use the stored parent ID,
// never name matching, to keep similarly named subcategories separate.
export function portfolioCategoryTree(categories = []) {
  const visible = categories.filter(c => c.id && c.slug && c.active !== false && !c.legacy_main);
  const ordered = rows => [...rows].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const seen = new Set();
  return ordered(visible.filter(c => c.fixed_main && !c.parent_id)).filter(c => {
    if (seen.has(c.slug)) return false;
    seen.add(c.slug);
    return true;
  }).map(main => ({
    ...main, children: ordered(visible.filter(c => !c.fixed_main && c.parent_id === main.id)),
  }));
}

export function categoryPortfolioPath(slug) {
  return slug ? `/categories/${encodeURIComponent(slug)}` : "/products";
}

export function resolvePortfolioCategory(selection, tree) {
  if (!selection) return { category: "", subcategory: "", name: "", valid: true };
  const matches = row => row.slug === selection || row.id === selection;
  for (const main of tree) {
    if (matches(main)) return { category: main.slug, subcategory: "", name: main.name, valid: true };
    const child = main.children.find(matches);
    if (child) return { category: main.slug, subcategory: child.slug, name: `${main.name} / ${child.name}`, valid: true };
  }
  return { category: "", subcategory: "", name: "", valid: false };
}
