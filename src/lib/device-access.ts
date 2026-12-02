export function canControlSecurity(isOwner: boolean, hasConnectedDevice: boolean): boolean {
  return isOwner && hasConnectedDevice;
}