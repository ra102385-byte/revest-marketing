export type Trip = {
  id: number; vehicleId: number; unit: string; driverName: string; destination: string;
  startedAt: string; startKm: number; endedAt: string | null; endKm: number | null; kmDriven: number | null;
  status: "open" | "closed";
};
export type HistoryTrip = Trip & { plate: string; model: string };
export type LastTrip = {
  driverName: string;
  destination: string;
  endedAt: string | null;
  endKm: number | null;
  kmDriven: number | null;
};
export type VehicleCoverPhoto = { kind: "base" | "inspection"; id: number };
export type Vehicle = {
  id: number; plate: string; model: string; unit: string; currentKm: number;
  hiddenInFleet?: boolean;
  status: "available" | "in_use"; activeTrip: Trip | null;
  lastTrip?: LastTrip | null;
  coverPhoto: VehicleCoverPhoto | null; photoCount: number;
};
export type Driver = { id: number; unit: string; name: string; active: boolean };
export type User = { id: number; name: string; role: "admin" | "editor" };
export type Action = { type: "checkout"; vehicle?: Vehicle } | { type: "checkin" | "edit"; trip: Trip };
