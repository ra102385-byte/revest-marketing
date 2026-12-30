import { createContext, useContext } from "react";
import type { AppUser } from "./api";
import type { InspectionDaysBySection } from "./lib";

type AuthCtx = {
  user: AppUser;
  isAdmin: boolean;
  logout: () => void;
  inspectionDays: InspectionDaysBySection;
  setInspectionDays: (next: InspectionDaysBySection) => void;
};
export const AuthContext = createContext<AuthCtx | null>(null);

/** Usuário logado (só use dentro das telas protegidas). `isAdmin` = perfil administrador. */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth fora do AuthContext");
  return ctx;
}
