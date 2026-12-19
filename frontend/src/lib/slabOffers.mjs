function minimum(s) {
  return ["special_price","case_price"].includes(s.type)
    ? Number(s.min || s.buy || 1) : Math.max(Number(s.buy || 0), Number(s.min || 0));
}

export function pickBestOffer(schemes, qty, baseRate) {
  let best = null;
  for (const s of schemes || []) {
    const threshold = minimum(s);
    if (qty < threshold || (Number(s.max) > 0 && qty > Number(s.max))) continue;
    const direct = ["special_price","case_price"].includes(s.type);
    let candidate;
    if (direct) {
      if (s.special_price == null) continue;
      const price = Number(s.special_price);
      candidate = {id:s.id,kind:"price",label:s.name || threshold+" @ ₹"+price,free:0,unit:price,eff:price};
    } else {
      const buy = Number(s.buy), bonus = Number(s.free);
      if (!(buy>0 && bonus>0) || baseRate == null) continue;
      const free = Math.floor(qty * bonus / buy);
      candidate = {id:s.id,kind:"free",label:buy+"+"+bonus,free,unit:baseRate,eff:baseRate*qty/(qty+free),buy,freePer:bonus};
    }
    if (!best || (direct && !best.direct) ||
        (direct === best.direct && (threshold > best.threshold ||
          (threshold === best.threshold && (direct ? candidate.eff < best.eff : candidate.free > best.free))))) {
      best = {...candidate,threshold,direct};
    }
  }
  return best;
}

export function computeUpsellFE(schemes,qty,currentFree,baseRate,currentNet) {
  const targets = [...new Set((schemes || []).map(minimum))].sort((a,b)=>a-b);
  for (const target of targets) {
    if (target <= qty) continue;
    const offer = pickBestOffer(schemes,target,baseRate);
    if (!offer || (currentNet != null && Math.round(offer.eff*100)>=Math.round(currentNet*100))) continue;
    if (!offer.direct && offer.free <= currentFree) continue;
    return {...offer,target,add:target-qty};
  }
  return null;
}
