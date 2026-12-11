export function bookingTotal(
  count: unknown,
  available: number,
  pricePaise: number,
  starts: Date,
  now: Date,
) {
  if (starts <= now) throw new Error("Event has started");
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
    throw new Error("Choose a positive whole number of tickets");
  if (count > available) throw new Error("Insufficient seats");
  return count * pricePaise;
}
export function canCancel(
  booking: { userId: string; status: string },
  userId: string,
  starts: Date,
  now: Date,
) {
  return (
    booking.userId === userId && booking.status === "confirmed" && starts > now
  );
}
