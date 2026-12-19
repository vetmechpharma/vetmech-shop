import { Animal } from "@/components/corporate/Animals";
import { Photo } from "@/components/corporate/Editorial";
import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ArrowRight, ArrowLeft, Search, Pause, Play, Calculator, Microscope, Building2, ClipboardCheck } from "lucide-react";
import { api, mediaUrl } from "@/lib/api";
import { useSettings } from "@/hooks/useSettings";
import SEO from "@/components/SEO";
import { organizationLd, websiteLd } from "@/lib/seo";
import { portfolioProduct } from "@/lib/portfolio.mjs";
import PortfolioCard from "@/components/corporate/PortfolioCard";
import { categoryPortfolioPath, portfolioCategoryTree } from "@/lib/portfolioCategories.mjs";
import { corporateContent } from "@/components/corporate/content";
import { Eyebrow, ActionLink, TextLink, Partnership, EmptyPortfolio } from "@/components/corporate/Shared";


export default function CorporateHome() {
  const { data: homepage } = useSettings("homepage"), { data: company } = useSettings("company");
  const content = corporateContent(homepage);
  const featuredIds = homepage?.featured_product_ids || [];
  const { data: products, isPending, isError, refetch } = useQuery({ queryKey: ["corporate-featured",featuredIds.join(",")], queryFn: async () => {
    if(featuredIds.length) { const selected=(await api.get("/products/by-ids",{params:{ids:featuredIds.join(",")}})).data; if(selected?.length)return selected.slice(0,4).map(portfolioProduct); }
    const { data } = await api.get("/products", { params: { limit: 4 } });
    return (data.items || []).map(portfolioProduct);
  }});
  const navigate = useNavigate();
  const categories = useQuery({queryKey:["categories"], queryFn:async()=> (await api.get("/categories")).data});
  const groups = portfolioCategoryTree(categories.data || []);
  const news = useQuery({queryKey:["news-list"],queryFn:async()=> (await api.get("/news",{params:{limit:24}})).data});
  const [index, setIndex] = React.useState(0);
  const [paused, setPaused] = React.useState(()=>window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [hover, setHover] = React.useState(false);
  React.useEffect(()=>{
    if(paused || hover) return;
    const timer = setInterval(()=>setIndex(i=>1-i),9000);
    return ()=>clearInterval(timer);
  },[paused,hover]);
  const slide = index ? { ...content.science, eyebrow:"Research & development", to:"/research", action:"Our approach" } :
    { ...content.hero, to:"/products", action:"Explore products" };
  const lines = slide.title.split("\n");
  function switchSlide(){setPaused(true);setIndex(1-index);}
  return <>
    <SEO title="VETMECH | The Science of Animal Health" description="Explore VETMECH veterinary medicines, animal health products and resources for veterinary professionals." ogImage={content.hero.image} jsonLd={[organizationLd(company),websiteLd()]}/>
    <section className="vm-cover" aria-label="VETMECH highlights" aria-roledescription="carousel" data-testid="corporate-hero" onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)} onFocus={e=>{if(e.target.matches(":focus-visible"))setPaused(true);}}>
      <div className="vm-photo"><img key={index} src={mediaUrl(slide.image)} fetchPriority="high" alt=""/></div>
      <div className="corp-container"><div className="vm-caption">
        <Eyebrow>{slide.eyebrow}</Eyebrow>
        <h1>{lines.slice(0,-1).join("\n")}{lines.length>1 && <br/>}<em>{lines.at(-1)}</em></h1>
        <p className="vm-brief">{slide.text}</p>
        <div className="vm-actions"><ActionLink to={slide.to}>{slide.action}</ActionLink><Link to="/about">About us <ArrowRight size={17}/></Link></div>
        <div className="vm-controls">
          <button aria-label="Previous slide" onClick={switchSlide}><ArrowLeft size={17}/></button>
          <span>0{index+1}</span><i style={{"--step":index}}/><span>02</span>
          <button aria-label="Next slide" onClick={switchSlide}><ArrowRight size={17}/></button>
          <button aria-label={paused?"Play slides":"Pause slides"} onClick={()=>setPaused(!paused)}>{paused?<Play size={14}/>:<Pause size={14}/>}</button>
        </div>
      </div></div>
    </section>
    <section className="vm-finder"><div className="corp-container">
      <div><h2>Find a product</h2>
      <form role="search" onSubmit={e=>{e.preventDefault();navigate("/products?q="+encodeURIComponent(e.currentTarget.elements.term.value.trim()));}}>
        <Search size={21}/><input aria-label="Search products" name="term" placeholder="Search by product name" required/><button aria-label="Search portfolio"><ArrowRight/></button>
      </form></div>
      <nav aria-label="Animal categories">{groups.map(g=><Link key={g.id} to={categoryPortfolioPath(g.slug)}><Animal group={g}/><ArrowUpRight size={16}/></Link>)}
      {!groups.length && <Link to="/products">Browse all products <ArrowUpRight size={16}/></Link>}</nav>
    </div></section>
    <section className="corp-section corp-container"><div className="corp-section-heading"><div><Eyebrow>Product portfolio</Eyebrow><h2>Featured products</h2></div><TextLink to="/products">View all products</TextLink></div>
      {isPending?<div className="corp-product-grid">{[1,2,3,4].map(i=><div key={i} className="corp-product-skeleton"/>)}</div>:isError||!products?.length?<EmptyPortfolio error={isError} retry={refetch}/>:<div className="corp-product-grid">{products.map(product=><PortfolioCard key={product.id} product={product}/>)}</div>}
    </section>
    <section className="vm-story"><Photo scene={0}/><div><Eyebrow>{content.intro.eyebrow}</Eyebrow><h2>{content.intro.title}</h2><p className="vm-brief">{content.intro.text}</p><p className="vm-brief">A veterinary practice may need the composition of a particular pack. A distributor may need to check availability across several packs. Our public catalogue and Partner Shop give each a direct way to find those details.</p><TextLink to="/about">Our company</TextLink></div></section>
    <section className="corp-section corp-container"><Eyebrow>Explore VETMECH</Eyebrow><h2>Science and practice</h2><p className="vm-explain">Follow a product from formulation to distribution, explore the information on its label or open our veterinary calculators for use in the clinic.</p>
      <div className="vm-resources">{[[Microscope,"Research","/research"],[ClipboardCheck,"Quality control","/quality"],[Building2,"Infrastructure","/infrastructure"],[Calculator,"Vet calculators","/calculators"]].map(([Icon,label,to])=><Link key={to} to={to}><Icon size={32} strokeWidth={1.5}/>{label}<ArrowUpRight size={18}/></Link>)}</div>
      {!!news.data?.items?.length && <div className="vm-updates"><TextLink to="/news">Latest news</TextLink>{news.data.items.slice(0,3).map(n=><Link key={n.id} to={"/news/"+n.slug}>{n.title}<ArrowUpRight size={18}/></Link>)}</div>}
    </section>
    <section className="corp-partner-note"><div className="corp-container"><div><Eyebrow>For registered partners</Eyebrow><h2>Partner Shop</h2><p>Check your prices, place an order and track dispatch.</p></div><ActionLink to="/shop" outline>Order now</ActionLink></div></section>
    <Partnership/>
  </>;
}
