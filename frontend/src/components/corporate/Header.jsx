import React, { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Menu, Search, ArrowUpRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { portfolioCategoryTree } from "@/lib/portfolioCategories.mjs";
import { DesktopProductCategoryMenu, MobileProductCategoryMenu } from "./ProductCategoryMenu";
import Brand from "./Brand";
import SearchModal from "@/components/public/SearchModal";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";

const NAV = [["About us", "/about"], ["Products", "/products"], ["Research", "/research"], ["Calculators", "/calculators"], ["News", "/news"], ["Contact", "/contact"]];
export default function Header() {
  const [menu, setMenu] = useState(false), [search, setSearch] = useState(false);
  const categories = useQuery({ queryKey: ["categories"], queryFn: async () => (await api.get("/categories")).data });
  const categoryProps = { tree: portfolioCategoryTree(categories.data || []), loading: categories.isPending, error: categories.isError, retry: categories.refetch };
  return <>
    <div className="corp-utility"><div className="corp-container"><span>VETMECH PHARMACEUTICALS PRIVATE LIMITED</span><nav aria-label="Company links"><Link to="/quality">Quality</Link><Link to="/infrastructure">Infrastructure</Link><Link to="/gallery">Gallery</Link><Link to="/careers">Careers</Link><Link to="/account">Partner account <ArrowUpRight size={14}/></Link></nav></div></div>
    <header className="corp-header"><div className="corp-container corp-header-inner"><Brand/>
      <nav className="corp-desktop-nav" aria-label="Main navigation">{NAV.map(([label, to]) => to === "/products" ? <DesktopProductCategoryMenu key={to} {...categoryProps}/> : <NavLink to={to} key={to}>{label}</NavLink>)}</nav>
      <div className="corp-header-actions"><button className="corp-icon-button" onClick={() => setSearch(true)} aria-label="Search our portfolio" data-testid="corporate-search"><Search size={20}/></button><Link to="/shop" className="corp-shop-link" data-testid="partner-shop-link">ORDER NOW <ArrowUpRight size={16}/></Link>
        <Sheet open={menu} onOpenChange={setMenu}><SheetTrigger asChild><button className="corp-icon-button corp-menu-button" aria-label="Open navigation"><Menu size={23}/></button></SheetTrigger><SheetContent className="corp-mobile-sheet"><SheetTitle className="sr-only">Main navigation</SheetTitle><Brand/><nav aria-label="Mobile navigation">{NAV.map(([label, to]) => to === "/products" ? <MobileProductCategoryMenu key={to} {...categoryProps} onNavigate={() => setMenu(false)}/> : <Link key={to} to={to} onClick={() => setMenu(false)}>{label}<ArrowUpRight size={19}/></Link>)}<Link to="/shop" className="corp-order-now" onClick={() => setMenu(false)}>ORDER NOW<ArrowUpRight size={19}/></Link></nav><p>The Science of Animal Health</p></SheetContent></Sheet>
      </div></div></header><SearchModal open={search} onOpenChange={setSearch}/>
  </>;
}
