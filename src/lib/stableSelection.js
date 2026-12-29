// Which service / barber does a stored booking refer to?
//
// Services and barbers are renamed in the admin dashboard, so a booking must be matched to them by the id it
// stored (service_id / barber_id), never by the displayed name. A name that happens to match another row, or a
// row that was renamed or deleted, must not silently turn into a different service or barber.

/**
 * @returns {{ serviceId: string, barberId: string, serviceMissing: boolean, barberMissing: boolean, startStep: 1|2|3 }}
 *  - serviceId / barberId are the stored ids when they still exist, otherwise '' (the customer has to choose);
 *  - startStep is the first wizard step that needs the customer (1 = service, 2 = barber, 3 = date & time).
 */
export function resolveStoredSelection(booking, services, team) {
  const svcId = booking && booking.serviceId != null ? String(booking.serviceId) : '';
  const barId = booking && booking.barberId != null ? String(booking.barberId) : '';
  const service = svcId ? (services || []).find((s) => String(s.id) === svcId) : undefined;
  // 'any' is never stored (create_pending_booking receives a real barber), but is accepted defensively.
  const barber = barId && barId !== 'any' ? (team || []).find((m) => String(m.id) === barId) : undefined;
  const serviceMissing = !service;
  const barberMissing = !barber;
  return {
    serviceId: service ? service.id : '',
    barberId: barber ? barber.id : '',
    serviceMissing,
    barberMissing,
    startStep: serviceMissing ? 1 : barberMissing ? 2 : 3,
  };
}
