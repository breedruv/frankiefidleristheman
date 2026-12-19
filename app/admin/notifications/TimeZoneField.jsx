"use client";

import { useEffect, useRef } from "react";

// Defaults to the time zone of the device the member is using, until they save their own choice.
export default function TimeZoneField({ saved, zones }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!saved && ref.current) {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) ref.current.value = detected;
    }
  }, [saved]);
  return (
    <>
      <input ref={ref} name="time_zone" list="notification-zones" defaultValue={saved || "America/New_York"} autoComplete="off" required />
      <datalist id="notification-zones">{zones.map((zone) => <option key={zone} value={zone} />)}</datalist>
    </>
  );
}
