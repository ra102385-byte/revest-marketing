export type Trip = {
  id: number; vehicleId: number; unit: string; driverName: string; destination: string;
  startedAt: string; startKm: number; endedAt: string | null; endKm: number | null; kmDriven: number | null;
  status: "open" | "closed";
};
export type HistoryTrip = Trip & { plate: string; model: string };
export type Vehicle = { id: number; plate: string; model: string; unit: string; currentKm: number; status: "available" | "in_use"; activeTrip: Trip | null };
export type Driver = { id: number; unit: string; name: string; active: boolean };
export type User = { id: number; name: string; role: "admin" | "editor" };
export type Action = { type: "checkout"; vehicle?: Vehicle } | { type: "checkin" | "edit"; trip: Trip };
