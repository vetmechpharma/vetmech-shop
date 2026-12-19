import React from "react";
import { SpeciesIcon } from "./Shared";

const animals = [
  [/cattle|ruminant|buffalo/i,"cattle","Cattle, buffalo, sheep and goats"],
  [/companion|dog|pet/i,"companion","Dogs and cats"],
  [/poultry|chicken/i,"poultry","Poultry and flock care"],
  [/swine|pig/i,"pig","Swine health"],
  [/horse|equine/i,"horse","Equine care"],
  [/bird|avian/i,"birds","Pet and exotic birds"],
];
export function Animal({group}) {
  const match = animals.find(([pattern])=>pattern.test(group.name));
  return <>{match && <SpeciesIcon species={match[1]} width="46" height="46"/>}<span>{group.name}<small>{match?.[2] || "Explore products"}</small></span></>;
}
