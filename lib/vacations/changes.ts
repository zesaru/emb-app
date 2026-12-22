import { z } from "zod";
import { vacationDate, vacationToday } from "@/lib/vacations/dates";
import type { Database } from "@/types/database.type";

export type Proposal = Database["public"]["Functions"]["pending_vacation_changes"]["Returns"][number];
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => vacationDate(value) === value);
const target = z.object({ id: z.string().uuid(), revision: z.number().int().nonnegative() });
export const changeSchema = z.union([
  target.extend({
    operation: z.enum(["edit", "propose"]),
    start: date, finish: date, days: z.number().int().min(1).max(30),
  }).refine(value => value.start >= vacationToday() && value.finish >= value.start),
  target.extend({ operation: z.enum(["withdraw", "accept", "reject"]) }),
]);
export type Change = z.infer<typeof changeSchema>;
export const messages = {
  edit: "Fechas actualizadas",
  propose: "Cambio de fechas solicitado",
  accept: "Cambio de fechas aprobado",
  reject: "Cambio de fechas rechazado",
  withdraw: "Propuesta retirada",
};
