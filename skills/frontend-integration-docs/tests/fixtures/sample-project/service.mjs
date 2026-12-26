// Isolated demonstration fixture for independent Skill authoring validation.
// No database, network or production resources are involved.
export function reserve(current, request) {
  if (request.version !== current.version) {
    return { status: 409, body: { code: 'VERSION_CONFLICT' } };
  }
  if (request.quantity > current.available) {
    return { status: 409, body: { code: 'INSUFFICIENT_STOCK' } };
  }
  return {
    status: 201,
    body: { reservationId: 'fixture-reservation' },
    next: { ...current, available: current.available - request.quantity, version: current.version + 1 }
  };
}
