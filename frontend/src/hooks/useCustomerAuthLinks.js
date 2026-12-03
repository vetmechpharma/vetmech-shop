import { useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { customerAuthPath } from "@/lib/customerAuth.mjs";

export function useCustomerAuthLinks() {
  const location = useLocation();
  const { customer } = useAuth();
  return {
    accountLink: customer ? "/account" : customerAuthPath(location),
    registerLink: customerAuthPath(location, "/register"),
  };
}
