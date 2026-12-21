/** Column lists shared by server reads and the kitchen screen's browser refetch. */
export const settingsColumns =
  "restaurant_name, tagline, address, brand_color, accepting_orders, accepting_room_orders, pay_at_counter, pay_online, tax_percent, tax_label, welcome_offer_enabled, welcome_offer, welcome_discount_percent, logo_url, pay_upi, upi_id, upi_name, gstin, pay_at_checkout, invoice_prefix, review_url, room_rate_paise, room_tax_percent, venue_lat, venue_lng, venue_radius_m, venue_areas";
/** Without the drawn ordering areas, for a database that doesn't have it yet. */
export const settingsColumnsBeforeArea = settingsColumns.replace(", venue_areas", "");
/** Without the venue location, for a database that doesn't have it yet. */
export const settingsColumnsBeforeVenue = settingsColumnsBeforeArea.replace(
  ", venue_lat, venue_lng, venue_radius_m",
  ""
);
/** Without the room pause and the venue location, for a database that has neither yet. */
export const settingsColumnsBeforeRoomPause = settingsColumnsBeforeVenue.replace("accepting_room_orders, ", "");
export const orderColumns =
  "id, number, table_label, pickup, room, source, guest_id, guest_name, note, offer_text, status, payment_method, payment_status, subtotal_paise, discount_paise, tax_paise, tax_percent, total_paise, paid_via, invoice_id, created_at, order_items(id, name, veg, unit_price_paise, quantity, choices)";
