// Joint limits in degrees. Each solver output is clamped to this table and the
// motion check measures the finished pose against the same table.
// CDC: Normal Joint Range of Motion Study, ages 20-44, lower of the two means.
// AAOS: clinical reference values for joints the CDC did not measure.
// Sources are listed in references/gait.md.
export const LIMITS = Object.freeze({
  hipFlexion: [-20, 130.4], // CDC flexion, AAOS extension (negative)
  hipAbduction: [-30, 45], // AAOS, adduction negative
  hipTwist: [-45, 45], // AAOS, internal and external rotation
  kneeFlexion: [0, 137.7], // CDC. Zero means a straight leg, never beyond it.
  ankle: [-54.6, 30], // CDC plantar flexion. Dorsiflexion under load reaches 26-27 (Fukuchi 2017).
  toeExtension: [-10, 70], // AAOS, first metatarsophalangeal joint
  shoulderFlexion: [-60, 168.8], // AAOS extension, CDC flexion
  shoulderAbduction: [-10, 90],
  elbowFlexion: [0, 144.6], // CDC
  wristFlexion: [-70, 80], // AAOS, extension negative
  wristDeviation: [-20, 30], // AAOS, radial negative and ulnar positive
  neckYaw: [-60, 60], // AAOS
  spineYaw: [-45, 45], // AAOS, thoracolumbar rotation
});
export const RAD = Math.PI / 180;

// Values close to a limit are eased into it. A hard clamp would stop the joint
// in one frame, which is the snap this table exists to prevent.
export function limit(name, degrees, soft = 4) {
  const [lo, hi] = LIMITS[name];
  if (degrees > hi - soft) return hi - soft * Math.exp((hi - soft - degrees) / soft);
  if (degrees < lo + soft && name !== 'kneeFlexion' && name !== 'elbowFlexion')
    return lo + soft * Math.exp((degrees - lo - soft) / soft);
  return Math.max(lo, degrees);
}
