import React, { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { INDIAN_STATES } from "@/lib/constants";
import districts from "@/lib/indiaDistricts.json";
import { locationOptions, districtsForState } from "@/lib/indiaLocation.mjs";

const OTHER = "__manual_district__";
const style = "mt-1 h-10 w-full rounded-md border border-input bg-white px-3 text-sm disabled:opacity-50";

export default function StateDistrictFields({ state = "", district = "", onChange, idPrefix = "customer" }) {
  const [manual, setManual] = useState(false);
  useEffect(() => { if (!state) setManual(false); }, [state]);
  const states = locationOptions(INDIAN_STATES, state);
  const options = districtsForState(districts, state, district);
  return <>
    <div>
      <Label htmlFor={idPrefix + "-state"}>State</Label>
      <select id={idPrefix + "-state"} data-testid={idPrefix + "-state"} className={style} value={state || ""}
        onChange={e => { setManual(false); onChange(e.target.value, ""); }}>
        <option value="">Select state</option>
        {states.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </div>
    <div>
      <Label htmlFor={idPrefix + "-district"}>District</Label>
      <select id={idPrefix + "-district"} data-testid={idPrefix + "-district"} className={style} value={manual ? OTHER : district || ""}
        disabled={!state && !district} onChange={e => {
          if (e.target.value === OTHER) { setManual(true); onChange(state, ""); }
          else { setManual(false); onChange(state, e.target.value); }
        }}>
        <option value="">{state ? "Select district" : "Select state first"}</option>
        {options.map(value => <option key={value} value={value}>{value}</option>)}
        <option value={OTHER}>Other / enter district manually</option>
      </select>
      {manual && <Input className="mt-2" aria-label="Enter district manually" placeholder="Enter district name"
        value={district || ""} onChange={e => onChange(state, e.target.value)} />}
    </div>
  </>;
}
