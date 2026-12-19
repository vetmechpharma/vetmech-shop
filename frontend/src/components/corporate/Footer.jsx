import { useCustomerAuthLinks } from "@/hooks/useCustomerAuthLinks";
import CompanyLinks from "@/components/CompanyLinks";
import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Mail, Phone } from "lucide-react";
import Brand from "./Brand";
import { useSettings } from "@/hooks/useSettings";
import { companyContact } from "./content";

export default function Footer() {
  const { accountLink } = useCustomerAuthLinks();
  const { data: company } = useSettings("company");
  const contact = companyContact(company);
  return <footer className="corp-footer"><div className="corp-container">
    <div className="corp-footer-top"><div><Brand light/><p>The Science of Animal Health.</p><p className="corp-footer-purpose">Veterinary products for livestock, poultry and companion animals.</p></div>
      <div><h3>Explore VETMECH</h3><Link to="/about">Our company</Link><Link to="/products">Our portfolio</Link><Link to="/research">Our approach</Link><Link to="/quality">Quality control</Link><Link to="/infrastructure">Infrastructure</Link><Link to="/careers">Careers</Link></div>
      <div><h3>Stay connected</h3><Link to="/calculators">Calculators</Link><Link to="/news">News & resources</Link><Link to="/gallery">Our gallery</Link><Link to="/contact">Contact us</Link><Link className="corp-order-now" to="/shop">ORDER NOW <ArrowUpRight size={13}/></Link><Link to={accountLink}>Partner account <ArrowUpRight size={13}/></Link></div>
      <div className="corp-footer-contact"><h3>Start a conversation</h3><CompanyLinks company={company} type="phones" icon={Phone}/><CompanyLinks company={company} type="emails" icon={Mail}/><p>{contact.address}</p>{Object.entries(company?.social || {}).filter(([,url]) => /^https?:\/\//.test(url)).map(([name,url]) => <a href={url} key={name} target="_blank" rel="noreferrer" className="corp-social-link">{name}<ArrowUpRight size={12}/></a>)}</div>
    </div><div className="corp-footer-bottom"><p>© {new Date().getFullYear()} {contact.name}</p><div><Link to="/privacy">Privacy policy</Link><Link to="/terms">Terms of use</Link><span>For veterinary use.</span></div></div>
    <div className="corp-footer-signature" aria-hidden="true">VETMECH<span>.</span></div>
  </div></footer>;
}
