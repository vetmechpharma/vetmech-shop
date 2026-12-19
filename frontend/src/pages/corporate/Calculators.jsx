import React, { useState } from "react";
import { Link } from "react-router-dom";
import SEO from "@/components/SEO";
import calculatorSeo from "@/lib/calculatorSeo.json";
import { siteUrl } from "@/lib/seo";
import { calculate } from "./petMath.mjs";

export const petTools = {
  "dose-calculator": ["Dose Calculator", "Convert a prescribed dose in mg/kg to milligrams and millilitres per dose."],
  "fluid-calculator": ["Maintenance Fluid Calculator", "Estimate daily and hourly maintenance fluid for an adult dog or cat."],
  "advanced-fluid-calculator": ["Advanced Fluid Calculator", "Combine maintenance, dehydration deficit and measured ongoing losses over a correction window."]
};
const root = "/calculators";
const aaha = "https://www.aaha.org/resources/2024-aaha-fluid-therapy-guidelines-for-dogs-and-cats/section-3-fluids-for-replacement-and-maintenance/";
const control = "mt-1 w-full rounded-md border border-slate-400 bg-white p-2 text-base";
const shell = "corp-container py-12";
const panel = "rounded-xl border border-slate-200 p-5";
const link = "font-bold text-red-700 underline";
const formatter = new Intl.NumberFormat("en-IN", {maximumSignificantDigits:6});
export default function Calculators({tool}) {
  const [values,set] = useState({});
  const update = (key,value) => set(prev => ({...prev,[key]:value}));
  const path = tool ? root + "/pet/" + tool : root;
  const metadata = <SEO {...calculatorSeo[path]} canonical={siteUrl(path)}/>;
  if (!tool) return <div className={shell}>{metadata}
    <h1 className="text-4xl font-bold">Veterinary Calculators</h1><p className="vm-explain">Choose a tool for the calculation you need. The dose calculator uses a dose already selected by a veterinarian. The fluid tools separate routine maintenance from a more detailed estimate that includes fluid deficits and losses.</p><section className="my-8"><h2 className="mb-4 text-2xl font-bold">Pet Calculators</h2>
    <div className="grid gap-4 md:grid-cols-3">{Object.entries(petTools).map(([id,[title,desc]]) => <Link key={id} className={panel+" hover:border-red-700"} to={root+"/pet/"+id}><h3 className={link}>{title} →</h3><p className="mt-2">{desc}</p></Link>)}</div></section>
    <section className={panel}><h2 className="text-2xl font-bold">Ruminant Calculators</h2><p>Coming later: large animal calculators.</p></section></div>;
  const [title,desc] = petTools[tool], dose = tool === "dose-calculator", advanced = tool === "advanced-fluid-calculator";
  const numeric = Object.fromEntries(Object.entries(values).filter(([k,v])=>k!=="species" && v!=="").map(([k,v])=>[k,Number(v)]));
  const result = calculate(tool,{...numeric,species:values.species});
  const field = (id,label,min,max) => <label className="block font-semibold">{label}<input className={control} type="number" step="any" min={min} max={max} value={values[id]??""} onChange={e=>update(id,e.target.value)}/></label>;
  return <div className={shell}>{metadata}<Link to={root} className={link}>← All calculators</Link>
    <h1 className="my-4 text-3xl font-bold">{title}</h1><p>{desc}</p><p className="vm-explain">Check the patient’s recorded weight and the units beside every field before reviewing the estimate. If an entry changes, verify the updated result before recording it in the clinical notes.</p>
    <div className="my-6 grid items-start gap-5 md:grid-cols-2"><div className={panel+" grid gap-4"}>
      {!dose && <label className="font-semibold">Adult species<select className={control} value={values.species||""} onChange={e=>update("species",e.target.value)}><option value="">Select species</option><option value="dog">Dog</option><option value="cat">Cat</option></select></label>}
      {field("kg","Body weight (kg)",0)}
      {dose && <>{field("mgKg","Prescribed dose per administration (mg/kg)",0)}{field("mgMl","Liquid concentration on label (mg/mL)",0)}</>}
      {advanced && <>{field("percent","Estimated dehydration (0–12%)",0,12)}{field("hours","Correction window (12–24 hours)",12,24)}{field("losses","Measured ongoing losses (mL/h; enter 0 if none)",0)}</>}
      <button type="button" className={link+" justify-self-start"} onClick={()=>set({})}>Clear inputs</button></div>
    <section className={panel+" bg-slate-50"} aria-live="polite"><h2 className="text-xl font-bold">Calculated estimate</h2>{result ? <dl>{result.map(([label,val,unit])=><div key={label} className="mt-3"><dt>{label}</dt><dd className="text-lg font-bold">{formatter.format(val)} {unit}</dd></div>)}</dl> : <p className="mt-3">Complete all fields using the units shown. Weight, dose and concentration must be greater than zero.</p>}</section></div>
    {dose ? <p>For veterinarians. Use the prescribed mg/kg per dose, not the daily total. Confirm the drug, species, concentration and measurable volume before administration. This tool does not select a drug or check dose limits.</p> :
    <p>For veterinarians assessing stable adult dogs and cats. Maintenance estimate: dog 60 or cat 40 mL/kg/day. {advanced && "Deficit (mL) = kg × dehydration (%) × 10. Reassess before continuing beyond the correction window. "}Account for other fluid intake and reassess hydration and losses. Not for shock resuscitation; cardiac or renal disease requires an individualized plan. <a className={link} href={aaha}>AAHA fluid therapy guidelines</a>.</p>}
  </div>;
}
