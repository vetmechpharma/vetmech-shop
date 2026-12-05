// Units in the parameter names are also the units displayed in the form.
export function calculate(tool, {kg, species, mgKg, mgMl, percent, hours, losses}) {
  const valid = (n, low, high = Infinity) => Number.isFinite(n) && n >= low && n <= high;
  if (!(valid(kg, 0) && kg > 0)) return null;
  let rows;
  if (tool === "dose-calculator") {
    if (!(mgKg > 0 && mgMl > 0 && Number.isFinite(mgKg) && Number.isFinite(mgMl))) return null;
    const mg = kg * mgKg;
    rows = [["Amount per dose", mg, "mg"], ["Volume per dose", mg / mgMl, "mL"]];
  } else {
    if (!["dog","cat"].includes(species)) return null;
    const daily = kg * (species === "dog" ? 60 : 40);
    rows = [["Daily maintenance", daily, "mL/day"], ["Hourly maintenance", daily / 24, "mL/h"]];
    if (tool === "advanced-fluid-calculator") {
      if (!valid(percent, 0, 12) || !valid(hours, 12, 24) || !valid(losses, 0)) return null;
      const deficit = kg * percent * 10;
      const hourly = daily / 24 + deficit / hours + losses;
      rows.push(["Fluid deficit", deficit, "mL"], ["Deficit replacement component", deficit / hours, "mL/h"], ["Ongoing loss component", losses, "mL/h"], ["Combined rate during correction", hourly, "mL/h"], ["Total during correction window", hourly * hours, "mL"]);
    } else if (tool !== "fluid-calculator") return null;
  }
  return rows.every(([,v]) => Number.isFinite(v)) ? rows : null;
}
