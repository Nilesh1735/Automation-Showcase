/**
 * Pausing new orders. The restaurant (tables and counters) and hotel rooms pause apart, so room service can keep
 * going while the restaurant is closed, or the other way round. Safe in the browser.
 */
export type PauseSettings = { accepting_orders: boolean; accepting_room_orders: boolean };

/** Whether guests at this place may order now. */
export function ordersOpen(settings: PauseSettings, room: boolean) {
  return room ? settings.accepting_room_orders : settings.accepting_orders;
}

/** The line on the kitchen board while something is paused, or "" when nothing is. */
export function pauseNotice(open: { restaurant: boolean; rooms: boolean }, hasRooms: boolean, canResume: boolean) {
  const ask = canResume ? "" : " Ask a manager to resume them.";
  const restaurant = !open.restaurant;
  const rooms = hasRooms && !open.rooms;
  if (restaurant && rooms)
    return `Restaurant and room orders are paused. Guests can see the menu but can't order.${ask}`;
  if (restaurant)
    return hasRooms
      ? `Restaurant orders are paused, for tables and counters. Room orders still come in.${ask}`
      : `New orders are paused. Guests can see the menu but can't place orders.${ask}`;
  if (rooms) return `Room orders are paused. Restaurant orders still come in.${ask}`;
  return "";
}
