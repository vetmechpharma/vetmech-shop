import { categoryParentIds } from "./productCategories.mjs";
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
    ...main, children: ordered(visible.filter(c => !c.fixed_main && categoryParentIds(c).includes(main.id))),
  }));
}

export function categoryPortfolioPath(slug, mainSlug = "") {
  return slug ? `/categories/${encodeURIComponent(slug)}${mainSlug ? `?main=${encodeURIComponent(mainSlug)}` : ""}` : "/products";
}

export function resolvePortfolioCategory(selection, tree, mainSelection = "") {
  const invalid = { category: "", subcategory: "", name: "", valid: false };
  if (!selection) return mainSelection ? invalid : { category: "", subcategory: "", name: "", valid: true };
  const matches = (row, value) => row.slug === value || row.id === value;
  if (mainSelection) {
    const main = tree.find(row => matches(row, mainSelection));
    const child = main?.children.find(row => matches(row, selection));
    return child ? { category: main.slug, subcategory: child.slug, name: `${main.name} / ${child.name}`, valid: true } : invalid;
  }
  const main = tree.find(row => matches(row, selection));
  if (main) return { category: main.slug, subcategory: "", name: main.name, valid: true };
  const parents = tree.filter(row => row.children.some(child => matches(child, selection)));
  if (!parents.length) return invalid;
  const child = parents[0].children.find(row => matches(row, selection));
  // An old unqualified subcategory URL is a catalogue-wide page, not a random group.
  if (parents.length > 1) return { category: "", subcategory: child.slug, name: child.name, valid: true };
  return { category: parents[0].slug, subcategory: child.slug, name: `${parents[0].name} / ${child.name}`, valid: true };
}
