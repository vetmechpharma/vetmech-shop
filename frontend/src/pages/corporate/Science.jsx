import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { api } from "@/lib/api";
import { portfolioText } from "@/lib/portfolio.mjs";
import SEO from "@/components/SEO";
import { PageHero, Partnership } from "@/components/corporate/Shared";

import { Feature } from "@/components/corporate/Editorial";

const topics = {
  research: {
    title:"Research & development", label:"Formulation", scene:1,
    intro:"A product name is only the starting point. The active ingredient, strength and dosage form tell a veterinarian what is inside a pack.",
    heading:"What makes a formulation practical?",
    paragraphs:[
      "A cattle practitioner working on a farm and a veterinarian examining a pet in a clinic face different questions. Which species is the product intended for? How is its strength expressed? What sizes are available?",
      "These questions guide the information we present in the portfolio. Where available, the product profile brings the generic name, composition, dosage form and pack options together so a professional can check them against the label."
    ],
    cards:[
      ["Composition","An ingredient may appear in several formulations. When comparing products, look at the complete list of ingredients and the quantity stated for each one."],
      ["Strength and pack size","The volume of a bottle describes how much it contains. The strength describes the amount of an ingredient in a stated unit. Keep these two details separate when comparing packs."],
      ["Feedback from practice","We welcome questions about product information and packaging. Share the species, product name and pack size, along with the detail you found difficult to identify."]
    ], next:"Explore formulations", to:"/products"
  },
  quality: {
    title:"Quality control", label:"Product support", scene:2,
    intro:"A readable label and a batch number connect a product in your hands to a specific manufacturing record. Here is how to raise a quality enquiry with VETMECH.",
    heading:"From a pack to a batch",
    paragraphs:[
      "Two packs can carry the same brand name and come from different batches. If you have a concern about a seal, label or the contents of a pack, keep the original packaging and record the batch number and expiry date.",
      "When you contact us, tell us what you noticed and when you first noticed it. Include the product name, strength, pack size and where you purchased it. Keep photographs of the affected pack available for follow-up."
    ],
    cards:[
      ["Product identity","Compare the name, strength and pack size on the outer carton with the immediate container. Mention any difference in your enquiry."],
      ["Packaging condition","Describe any visible leakage, damaged seal or missing information. Note how many units are affected and whether they share a batch number."],
      ["Purchase details","An invoice or order number helps identify the supply route. If you purchased through a dealer, include the dealer’s name and district so the team can follow up."]
    ],next:"Raise a quality enquiry",to:"/contact"
  },
  infrastructure: {
    title:"Infrastructure & distribution", label:"Partner operations", scene:3,
    intro:"VETMECH connects product information, partner ordering and dispatch records so a customer can follow an order from pack selection to delivery.",
    heading:"How an order moves through VETMECH",
    paragraphs:[
      "The public catalogue lets a practice or dealer identify the right product and pack. In the Partner Shop, registered customers can review their account pricing and available schemes before placing an order.",
      "The cart separates paid units from free units and shows the total quantity for dispatch. Once dispatch details are recorded, use the order reference to follow up with our team about the shipment."
    ],
    cards:[
      ["Choose the pack","Select the product and pack size, then check the quantity against the offer shown in your cart. Quick Order is useful when you already know the products you need."],
      ["Confirm delivery","Check the recipient’s mobile number, district, state and PIN code before placing an order. Include a complete street address and a useful local landmark."],
      ["Check the consignment","When the shipment arrives, compare the packs received with the dispatch record. For a shortage or damaged carton, keep the transport reference and invoice number handy."]
    ],next:"Visit Partner Shop",to:"/shop"
  }
};
export default function CorporateScience({kind="research"}) {
  const {data:page}=useQuery({queryKey:["page",kind],queryFn:async()=>(await api.get("/pages/"+kind)).data});
  const t=topics[kind], body=portfolioText(page?.content);
  return <><SEO title={t.title+" | VETMECH"} description={t.intro}/>
    <PageHero eyebrow={t.label} title={t.title} description={t.intro}/>
    <Feature scene={t.scene} label={t.label} title={t.heading} to={t.to} action={t.next}>
      {t.paragraphs.map(p=><p key={p}>{p}</p>)}
    </Feature>
    <section className="corp-container vm-topic">
      <div className="corp-value-grid">{t.cards.map(([name,text],i)=><article key={name}><span>0{i+1}</span><h3>{name}</h3><p>{text}</p></article>)}</div>
      {body&&!body.startsWith("This is editable sample website content.")&&<div className="corp-cms-copy"><p>{body}</p></div>}
      <div className="corp-approach-links">{Object.entries(topics).filter(([id])=>id!==kind).map(([id,item])=><Link key={id} to={"/"+id}>{item.title}<ArrowUpRight size={20}/></Link>)}<Link to="/contact">Contact our team<ArrowUpRight size={20}/></Link></div>
    </section><Partnership/></>;
}
