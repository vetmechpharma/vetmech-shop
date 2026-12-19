import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import photo from "./editorial.webp.js";

const subjects = ["A veterinarian examining a dog","A pipette above glass vials","A quality specialist examining a bottle","A warehouse specialist checking stock"];
export function Photo({ scene=0 }) {
  return <figure className="vm-editorial"><div role="img" aria-label={subjects[scene]} style={{backgroundImage:"url("+photo+")",backgroundPosition:(scene%2?"99%":"1%")+" "+(scene>1?"99%":"1%")}}/><figcaption>Illustrative image</figcaption></figure>;
}

export function Feature({scene, label, title, children, to, action}) {
  return <section className="corp-container vm-feature">
    <Photo scene={scene}/>
    <div><p className="corp-eyebrow"><span/>{label}</p><h2>{title}</h2>
    {children}
    {to && <Link className="corp-text-link" to={to}>{action}<ArrowUpRight size={17}/></Link>}</div>
  </section>;
}
