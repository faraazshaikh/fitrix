// Which parts of the app are there. Fitrix is three plain screens (Dec 2026), so the extras below are
// off for everybody, in code: a choice a profile stored earlier (S.modules, from the old Modules
// screen) would otherwise bring them back, and there is no screen left to switch anything on again.
// Off hides a part's cards, rows, pages and notifications and pauses what it would send. It never
// deletes anything: photos, videos, programmes and settings stay in the profile, the backup and the
// export, and S.modules still syncs as it is.
//
// One source of truth: every view asks isOn(S, id). Pure, no imports, so lib/ helpers can use it.
export const CUT = new Set(['strength', 'videos', 'watch', 'checkin', 'motivation', 'integrations', 'seasonal'])

/** Whether part `id` is there: effort, plates, body, health and coach are, the ones in CUT never. */
export const isOn = (S, id) => !CUT.has(id)
