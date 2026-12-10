const key = value => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();

export function locationOptions(values, current = "") {
  const choices = new Map();
  for (const value of values) if (key(value)) choices.set(key(value), value);
  // Preserve the exact spelling of an existing record until the user changes it.
  if (key(current)) choices.set(key(current), current);
  return [...choices.values()].sort((a, b) => a.localeCompare(b));
}

export function districtsForState(master, state, currentDistrict = "") {
  const match = Object.keys(master).find(value => key(value) === key(state));
  return locationOptions(match ? master[match] : [], currentDistrict);
}
