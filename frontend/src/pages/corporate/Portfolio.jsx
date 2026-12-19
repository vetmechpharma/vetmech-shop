import React, { useEffect, useState } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, ArrowLeft, ArrowRight, X } from "lucide-react";
import { api } from "@/lib/api";
import { portfolioProduct, speciesCategory } from "@/lib/portfolio.mjs";
import { categoryPortfolioPath, portfolioCategoryTree, resolvePortfolioCategory } from "@/lib/portfolioCategories.mjs";
import { siteUrl } from "@/lib/seo";
import SEO from "@/components/SEO";
import { PageHero, EmptyPortfolio, Partnership } from "@/components/corporate/Shared";
import { SPECIES } from "@/components/corporate/content";
import PortfolioCard from "@/components/corporate/PortfolioCard";

export default function Portfolio() {
  const { slug } = useParams(), [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const q = params.get("q") || "", categoryParam = slug || params.get("category") || "", species = params.get("species") || "", mainParam = params.get("main") || "";
  const [search, setSearch] = useState(q);
  useEffect(() => { setSearch(q); }, [q, categoryParam, species, mainParam]);
  const categories = useQuery({ queryKey: ["categories"], queryFn: async () => (await api.get("/categories")).data });
  const tree = portfolioCategoryTree(categories.data || []);
  const requested = Boolean(categoryParam || species || mainParam);
  const selection = categoryParam || (species ? speciesCategory(species, tree) : "");
  const resolved = resolvePortfolioCategory(selection, tree, mainParam);
  const { category, subcategory } = resolved;
  const missingCategory = requested && categories.isSuccess && (!selection || !resolved.valid);
  const name = resolved.name || (missingCategory ? "Category not found" : SPECIES.find(s => s.id === species)?.name);
  const filterKey = JSON.stringify([q, categoryParam, species, mainParam, category, subcategory]);
  const [pagination, setPagination] = useState({ key: "", page: 1 });
  useEffect(() => { setPagination({ key: filterKey, page: 1 }); }, [filterKey]);
  const page = pagination.key === filterKey ? pagination.page : 1;
  const setPage = value => setPagination({ key: filterKey, page: typeof value === "function" ? value(page) : value });
  const products = useQuery({ queryKey: ["corporate-portfolio", q, categoryParam, species, mainParam, category, subcategory, page, missingCategory],
    enabled: !requested || categories.isSuccess,
    queryFn: async () => {
      if (requested && (!categories.isSuccess || missingCategory)) return { items: [], total: 0, pages: 0 };
      const { data } = await api.get("/products", { params: { q: q || undefined, category: category || undefined, subcategory: subcategory || undefined, page, limit: 12 } });
      return { ...data, items: (data.items || []).map(portfolioProduct) };
    }
  });
  const submit = e => {
    e.preventDefault();
    const next = new URLSearchParams(params);
    if (search.trim()) next.set("q", search.trim()); else next.delete("q");
    setParams(next); setPage(1);
  };
  const selectCategory = value => {
    const [path, query = ""] = value.split("?");
    const next = new URLSearchParams(query);
    if (q) next.set("q", q);
    navigate(path + (next.size ? `?${next}` : ""));
    setPage(1);
  };
  const clear = () => { setSearch(""); navigate("/products"); setPage(1); };
  const selectedPath = categoryPortfolioPath(subcategory || category, subcategory ? category : "");
  const shared = subcategory && tree.filter(main=>main.children.some(child=>child.slug===subcategory)).length>1;
  const canonical = siteUrl(categoryPortfolioPath(subcategory || category));
  return <><SEO title={name ? `${name} | Product Portfolio` : "Our Product Portfolio"} description="Explore VETMECH veterinary products, compositions, pack sizes and product information." canonical={canonical} noindex={Boolean(missingCategory)}/>
    <PageHero eyebrow="OUR PORTFOLIO" title={name || <>Veterinary products</>} description="Search by product name or browse by animal group. Open a product to review its composition and pack sizes. For account pricing, current offers and ordering, visit the Partner Shop."/>
    <section className="corp-section corp-portfolio-page"><div className="corp-container"><div className="corp-portfolio-tools"><form onSubmit={submit}><Search size={20}/><input aria-label="Search product portfolio" placeholder="Search by product name or composition" value={search} onChange={e=>setSearch(e.target.value)} data-testid="portfolio-search"/><button type="submit" aria-label="Submit portfolio search"><ArrowRight size={19}/></button></form><label><span>Product category</span><select aria-label="Product category" value={selectedPath} onChange={e=>selectCategory(e.target.value)}><option value="/products">All categories</option>{shared&&!category&&<option value={categoryPortfolioPath(subcategory)}>{name} (all groups)</option>}{tree.map(main=><optgroup key={main.id} label={main.name}><option value={categoryPortfolioPath(main.slug)}>All {main.name}</option>{main.children.map(child=><option key={child.id} value={categoryPortfolioPath(child.slug, main.slug)}>{child.name}</option>)}</optgroup>)}</select></label></div>
    {(q || requested) && <div className="corp-active-filter"><span>{[name || (requested ? "Selected category" : ""), q ? `Search: ${q}` : ""].filter(Boolean).join(" · ")}</span><button onClick={clear}>Clear filters<X size={13}/></button></div>}
    <div className="corp-results-heading"><span>PRODUCT PORTFOLIO</span><p>{products.isPending ? "Loading products…" : `${products.data?.total || 0} ${products.data?.total === 1 ? "product" : "products"}`}</p></div>
    {products.isError || categories.isError ? <EmptyPortfolio error retry={()=>{categories.refetch();if (!requested || categories.isSuccess) products.refetch();}}/> : products.isPending ? <div className="corp-product-grid">{[0,1,2,3].map(i=><div key={i} className="corp-product-skeleton"/>)}</div> : products.data?.items?.length ? <div className="corp-product-grid">{products.data.items.map(product=><PortfolioCard key={product.id} product={product}/>)}</div> : <EmptyPortfolio/>}
    {products.data?.pages > 1 && <nav className="corp-pagination" aria-label="Portfolio pages"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)}><ArrowLeft size={17}/>Previous</button><span>{page} / {products.data.pages}</span><button disabled={page>=products.data.pages} onClick={()=>setPage(p=>p+1)}>Next<ArrowRight size={17}/></button></nav>}
    </div></section><Partnership/></>;
}
