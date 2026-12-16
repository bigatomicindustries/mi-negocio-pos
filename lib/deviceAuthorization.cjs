function isAuthorizedMobileDevice(device, expectedId) {
  return Boolean(
    device &&
    typeof expectedId === "string" &&
    device.id === expectedId &&
    typeof device.business_id === "string" &&
    device.business_id.length > 0 &&
    device.status === "active" &&
    typeof device.linked_at === "string" &&
    device.linked_at.length > 0 &&
    device.revoked_at === null
  );
}

// La sesión temporal no debe prolongar el acceso tras una suspensión.
function isAuthorizedMobileSession(device, expectedId) {
  if (!isAuthorizedMobileDevice(device, expectedId)) return false;
  const { business, branch, registrar, business_id, branch_id, registered_by } = device;
  return (
    business?.active === true && business.id === business_id &&
    typeof branch_id === "string" && branch_id.length > 0 &&
    branch?.active === true && branch.id === branch_id && branch.business_id === business_id &&
    typeof registered_by === "string" && registered_by.length > 0 &&
    registrar?.active === true && registrar.id === registered_by && registrar.business_id === business_id
  );
}

module.exports = { isAuthorizedMobileDevice, isAuthorizedMobileSession };
