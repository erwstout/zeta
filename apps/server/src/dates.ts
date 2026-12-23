import { addDays, localIsoDate } from "@zeta/shared";
import { AppError } from "./errors.ts";

/** Later than any day it can be now: a browser ahead of the server's clock may say "tomorrow", nothing later. */
export const isFuture = (date: string) => date > addDays(localIsoDate(), 1);

/** A day something was played, started or finished can't be in the future. */
export function checkDate(date: string) {
  if (isFuture(date)) throw new AppError("That date is in the future", 400);
}

/** A game can't be finished before it was started. */
export function checkStartFinish(startedOn: string | null, finishedOn: string | null) {
  if (startedOn && finishedOn && finishedOn < startedOn) throw new AppError("Finish date is before the start date", 400);
}
