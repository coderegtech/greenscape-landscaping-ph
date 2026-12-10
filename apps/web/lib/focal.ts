/** CSS object-position for a photo's chosen focal point (0–1 from the top left). */
export const focal = (m?: object) => {
  const { focalX, focalY } = (m ?? {}) as { focalX?: number; focalY?: number };
  return focalX === undefined && focalY === undefined ? undefined : `${(focalX ?? 0.5) * 100}% ${(focalY ?? 0.5) * 100}%`;
};
