import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createCoreClient } from "../core/client";
import { createReads, type CoreCall, type Reads } from "../core/reads";
import { createMasterWrites, createPartnerWrites, createItemConversionWrites, createPaymentTermWrites, createUnitConversionWrites, type ItemConversionWrites, type MasterWrites, type PaymentTermWrites, type PartnerWrites, type UnitConversionWrites } from "../core/writes";
import { claimsOf } from "../core/token";
import { supabase } from "../supabase";

export interface Services {
  call: CoreCall;
  reads: Reads;
  unitConversionWrites: UnitConversionWrites;
  warehouseWrites: MasterWrites;
  locationWrites: MasterWrites;
  itemWrites: MasterWrites;
  itemGroupWrites: MasterWrites;
  itemCompanyWrites: MasterWrites;
  itemWarehouseWrites: MasterWrites;
  paymentTermWrites: PaymentTermWrites;
  itemConversionWrites: ItemConversionWrites;
  partnerWrites: PartnerWrites;
  /** Permissions in the token of the signed-in user (read from the token; the core decides on every call). */
  permissions: string[];
  userEmail: string;
}

const Ctx = createContext<Services | null>(null);
export const useServices = (): Services => {
  const s = useContext(Ctx);
  if (!s) throw new Error("No services: render inside ServicesProvider");
  return s;
};

/** Wires the core client to the signed-in user's token: the core audits the person, not the app. */
export function ServicesProvider({ userEmail, accessToken, children }: { userEmail: string; accessToken: string; children: ReactNode }) {
  const value = useMemo<Services>(() => {
    const call = createCoreClient({
      baseUrl: import.meta.env.VITE_CORE_API_URL ?? "/core",
      getToken: async () => {
        const { data } = await supabase.auth.getSession();
        if (!data.session) throw new Error("Not signed in");
        return data.session.access_token;
      },
    }) as CoreCall;
    return { call, reads: createReads(call), unitConversionWrites: createUnitConversionWrites(call), warehouseWrites: createMasterWrites(call, "warehouses"), locationWrites: createMasterWrites(call, "warehouse-locations"), itemWrites: createMasterWrites(call, "items"), itemGroupWrites: createMasterWrites(call, "item-groups"), itemCompanyWrites: createMasterWrites(call, "item-companies"), itemWarehouseWrites: createMasterWrites(call, "item-warehouses"), paymentTermWrites: createPaymentTermWrites(call), itemConversionWrites: createItemConversionWrites(call), partnerWrites: createPartnerWrites(call), permissions: claimsOf(accessToken).permissions, userEmail };
  }, [userEmail, accessToken]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
