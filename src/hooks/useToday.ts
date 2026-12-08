"use client";

import { useEffect, useState } from "react";
import { localDay } from "@/lib/due";

/**
 * The viewer's local day ("YYYY-MM-DD"). Empty on the server and the first
 * client render (the server runs in UTC, the browser maybe not – this avoids
 * hydration mismatches), then refreshed every minute so a page left open
 * overnight moves on to the next day.
 */
export function useToday(): string {
  const [today, setToday] = useState("");
  useEffect(() => {
    const tick = () => setToday(localDay());
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  return today;
}
