const roomLifetime = 7 * 24 * 60 * 60 * 1000;

/** @param {Date} createdAt */
export function roomExpiresAt(createdAt) {
  return createdAt.getTime() + roomLifetime;
}
