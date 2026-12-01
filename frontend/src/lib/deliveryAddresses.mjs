export function deliveryAddresses(customer) {
  if (!customer) return [];
  const registered = typeof customer.address === "string"
    ? {line1:customer.address, district:customer.district || "", state:customer.state, pincode:customer.pincode}
    : customer.address;
  const seen = new Set(), result = [];
  for (const [address,label] of [[registered,"Registered address"],[customer.default_address,"Previously used address"],...(customer.addresses||[]).map(a=>[a,"Previously used address"])]) {
    if (!address?.line1 || !address.state || !/^\d{6}$/.test(address.pincode)) continue;
    const key=["line1","line2","line3","district","state","pincode"].map(k=>String(address[k]||"").trim().toLowerCase()).join("|");
    if (!seen.has(key)) { seen.add(key); result.push({address:{district:"",...address},label,key}); }
  }
  return result;
}
