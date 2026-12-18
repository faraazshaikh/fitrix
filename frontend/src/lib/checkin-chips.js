// A number the person said in a Coach check-in ("I was 79.6 this morning", "waist 34"), saved only
// after they tap it, through the same helpers the weigh-in sheet and the measurements screen use.
// The value is read in the profile's own units (kg or lb, cm or in), whatever unit the model
// wrote beside it: the chip shows that unit, so what they confirm is what is saved.
import { addWeighIn, timeOf } from './weigh-ins.js'
import { emptyMeasurement, fromMeasurementDisplay, lengthKey, normalizeMeasurementsState } from './measurements.js'

export const CHIP_KINDS = ['weight', 'waist', 'chest', 'hips', 'neck']

export const chipUnit = (S, kind) => (kind === 'weight' ? (S?.unit === 'lb' ? 'lb' : 'kg') : (lengthKey(S) === 'kg' ? 'cm' : 'in'))
export const chipLabel = (S, c) => `${c.kind === 'weight' ? "Today's weight" : c.kind[0].toUpperCase() + c.kind.slice(1)} ${c.value} ${chipUnit(S, c.kind)}`

/** Writes one chip into the state `s` (inside the store's update). False if it was not valid. */
export function saveChip(s, chip, day, now = Date.now()) {
  if (!chip || !CHIP_KINDS.includes(chip.kind) || !(Number(chip.value) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return false
  const v = Math.round(Number(chip.value) * 10) / 10
  if (chip.kind === 'weight') return !!addWeighIn(s, { d: day, at: timeOf(now), w: v })
  if (!Array.isArray(s.measurements)) s.measurements = []
  let entry = s.measurements.find(e => e && e.d === day)
  if (!entry) { entry = emptyMeasurement(day, (s.customMeasurements || [])); s.measurements.push(entry) }
  entry[chip.kind] = fromMeasurementDisplay(v, lengthKey(s))
  entry.t = now
  normalizeMeasurementsState(s)
  return true
}
