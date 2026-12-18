import React, { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, ArrowUpRight } from "lucide-react";
import { categoryPortfolioPath } from "@/lib/portfolioCategories.mjs";

function CategoryStatus({ loading, error, retry }) {
  if (loading) return <p className="corp-category-status" role="status">Loading categories…</p>;
  if (error) return <button className="corp-category-status" type="button" onClick={retry}>Could not load categories. Retry</button>;
  return null;
}

export function DesktopProductCategoryMenu({ tree, loading, error, retry }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const root = useRef(null), trigger = useRef(null), firstDetail = useRef(null);
  const focusDetails = useRef(false);
  const panelId = useId();
  const active = tree.find(row => row.id === selected) || tree[0];
  const close = () => setOpen(false);

  useEffect(() => {
    if (focusDetails.current && open) {
      focusDetails.current = false;
      firstDetail.current?.focus();
    }
  }, [selected, open]);
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return <div className="corp-category-menu" ref={root}
    onPointerEnter={e => { if (e.pointerType === "mouse") setOpen(true); }}
    onPointerLeave={e => { if (e.pointerType === "mouse" && !root.current?.contains(document.activeElement)) close(); }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}
    onKeyDown={e => { if (e.key === "Escape" && open) { e.preventDefault(); trigger.current?.focus(); close(); } }}>
    <button className="corp-category-trigger" type="button" ref={trigger} aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen(true)}>Products <ChevronDown size={15}/></button>
    {open && <div className="corp-category-panel" id={panelId} aria-label="Product categories">
      <div className="corp-category-roots">
        <Link className="corp-category-all" to="/products" onClick={close}>All products <ArrowUpRight size={16}/></Link>
        <CategoryStatus loading={loading} error={error} retry={retry}/>
        {tree.map(main => <div key={main.id} className={`corp-category-root ${active?.id === main.id ? "is-selected" : ""}`}
          onPointerEnter={() => setSelected(main.id)} onFocus={() => setSelected(main.id)}>
          <Link to={categoryPortfolioPath(main.slug)} onClick={close}>{main.name}</Link>
          {main.children.length > 0 && <button type="button" aria-label={`Show ${main.name} subcategories`} onClick={() => {
            if (active?.id === main.id) firstDetail.current?.focus();
            else { focusDetails.current = true; setSelected(main.id); }
          }}><ChevronRight size={17}/></button>}
        </div>)}
      </div>
      {active && <div className="corp-category-children">
        <Link ref={firstDetail} className="corp-category-view-all" to={categoryPortfolioPath(active.slug)} onClick={close}>View all {active.name} <ArrowUpRight size={16}/></Link>
        {active.children.map(child => <Link key={child.id} to={categoryPortfolioPath(child.slug, active.slug)} onClick={close}>{child.name}<ChevronRight size={15}/></Link>)}
      </div>}
    </div>}
  </div>;
}

export function MobileProductCategoryMenu({ tree, loading, error, retry, onNavigate }) {
  const [expanded, setExpanded] = useState(false), [selected, setSelected] = useState("");
  const panelId = useId();
  return <div className="corp-mobile-categories">
    <button className="corp-mobile-categories-trigger" aria-expanded={expanded} aria-controls={panelId} type="button" onClick={() => setExpanded(v=>!v)}>Products <ChevronDown size={19}/></button>
    {expanded && <div id={panelId} className="corp-mobile-category-panel">
      <Link to="/products" onClick={onNavigate}>All products <ArrowUpRight size={16}/></Link>
      <CategoryStatus loading={loading} error={error} retry={retry}/>
      {tree.map(main => <div key={main.id} className="corp-mobile-category-group">
        <div className="corp-mobile-category-row">
          <Link to={categoryPortfolioPath(main.slug)} onClick={onNavigate}>{main.name}</Link>
          {main.children.length > 0 && <button type="button" aria-expanded={selected === main.id} aria-label={`Toggle ${main.name} subcategories`} onClick={() => setSelected(v=>v===main.id?"":main.id)}><ChevronDown size={19}/></button>}
        </div>
        {selected === main.id && <div className="corp-mobile-category-children">{main.children.map(child => <Link key={child.id} to={categoryPortfolioPath(child.slug, main.slug)} onClick={onNavigate}>{child.name}<ChevronRight size={15}/></Link>)}</div>}
      </div>)}
    </div>}
  </div>;
}
