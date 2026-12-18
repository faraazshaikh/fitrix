package ch.duartesantos.opengym;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.contract.ActivityResultContract;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.HealthConnectFeatures;
import androidx.health.connect.client.PermissionController;
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord;
import androidx.health.connect.client.records.DistanceRecord;
import androidx.health.connect.client.records.OxygenSaturationRecord;
import androidx.health.connect.client.records.ExerciseSessionRecord;
import androidx.health.connect.client.records.HeartRateRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.RestingHeartRateRecord;
import androidx.health.connect.client.records.SleepSessionRecord;
import androidx.health.connect.client.records.StepsRecord;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.records.metadata.Metadata;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.Mass;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.jvm.JvmClassMappingKt;
import kotlinx.coroutines.BuildersKt;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Writes finished workouts and weigh-ins to Health Connect (#200), the phone's own store for
 * health data, so other apps can read them. Write-only and off until the user turns it on in
 * Settings: no permission is asked for before that. What to write is worked out in JS
 * (lib/health-connect.js); this side only turns those plain objects into records.
 *
 * Every record carries openGym's own id as its clientRecordId, so writing it again replaces it,
 * and "remove" finds exactly the records openGym wrote. The version is the time of the write:
 * Health Connect keeps a rewritten record only when its version is higher than the stored one.
 *
 * The client's API is Kotlin suspend functions. They are called from a worker thread through
 * runBlocking, which keeps the Android project Java-only.
 *
 * The client library needs Android 8 (API 26) and Health Connect itself Android 9 (API 28); the
 * app supports Android 6, so every entry point checks the version before a Health Connect class
 * is touched, and answers "unsupported" below 9.
 *
 * Usage from JS (lib/health-sync.js):
 *   const HC = registerPlugin('HealthConnect');
 *   await HC.status();              // { status: 'available' | 'update' | 'missing' | 'unsupported', granted }
 *   await HC.requestPermissions();  // { granted }
 *   await HC.write({ sessions: [...], weights: [...] });
 *   await HC.remove({ sessions: [ids], weights: [ids] });
 *   await HC.openSettings();        // Health Connect's data screen, or its store page
 *
 * Reading back (v1.4.3), each only after the user turned it on and granted that one permission:
 *   await HC.requestPermissions({ read: ['heartRate'], write: [] });  // { granted, read: { heartRate, weight } }
 *   await HC.readHeartRate({ from, to });   // { samples: [[ms, bpm]], origins: [package] }
 *   await HC.readWeights({ since });        // { records: [{ t, kg, id, origin, clientId }] }
 *   await HC.readDaily({ since });          // { origins, steps, sleep, rhr, hr, cal } (steps, sleep, resting heart rate, heart rate, active calories)
 * Foreground only: no READ_HEALTH_DATA_IN_BACKGROUND. Without READ_HEALTH_DATA_HISTORY Health
 * Connect gives 30 days back from the first grant, plenty for the workout just done; weigh-ins
 * ask for it too (read: ['weight', 'history']) where Health Connect has the feature, which
 * status() says as `history`, so a scale's older weigh-ins come along (idea from #801).
 */
@CapacitorPlugin(name = "HealthConnect")
public class HealthConnectPlugin extends Plugin {

    private static final String PROVIDER = "com.google.android.apps.healthdata";
    // The literal permission names, as declared in AndroidManifest.xml.
    private static final String WRITE_EXERCISE = "android.permission.health.WRITE_EXERCISE";
    private static final String WRITE_WEIGHT = "android.permission.health.WRITE_WEIGHT";
    private static final String READ_HEART_RATE = "android.permission.health.READ_HEART_RATE";
    private static final String READ_WEIGHT = "android.permission.health.READ_WEIGHT";
    private static final String READ_STEPS = "android.permission.health.READ_STEPS";
    private static final String READ_SLEEP = "android.permission.health.READ_SLEEP";
    private static final String READ_RESTING_HR = "android.permission.health.READ_RESTING_HEART_RATE";
    private static final String READ_ACTIVE_CAL = "android.permission.health.READ_ACTIVE_CALORIES_BURNED";
    private static final String READ_HISTORY = "android.permission.health.READ_HEALTH_DATA_HISTORY";
    private static final String READ_DISTANCE = "android.permission.health.READ_DISTANCE";
    private static final String READ_EXERCISE = "android.permission.health.READ_EXERCISE";
    private static final String READ_OXYGEN = "android.permission.health.READ_OXYGEN_SATURATION";
    // What readDaily can do, told to JS by status() so a newer web bundle on an older app keeps to
    // what that app has: 2 = an `until` for reading in windows, a `truncated` list, and the
    // distance, workouts and oxygen arrays (v1.9.0). No key at all = the v1.8.0 read.
    private static final int DAILY_VERSION = 2;
    // Records per page when reading, and pages at most: a few hours of heart rate fit easily.
    private static final int PAGE = 1000;
    private static final int MAX_PAGES = 50;
    // Health Connect takes at most this many records in one insert.
    private static final int CHUNK = 500;

    // One at a time, in order: a remove queued behind a write must not overtake it.
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private static boolean supported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P;
    }

    private static Set<String> permissions() {
        Set<String> p = new HashSet<>();
        p.add(WRITE_EXERCISE);
        p.add(WRITE_WEIGHT);
        return p;
    }

    private String sdkStatus() {
        if (!supported()) return "unsupported";
        int s = HealthConnectClient.Companion.getSdkStatus(getContext(), PROVIDER);
        if (s == HealthConnectClient.SDK_AVAILABLE) return "available";
        if (s == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return "update";
        // Android 13 and lower need the Health Connect app; 14 and up have it built in, so
        // "missing" there means the phone has no Health Connect at all (some Android Go builds).
        return Build.VERSION.SDK_INT >= 34 ? "unsupported" : "missing";
    }

    private HealthConnectClient client() {
        return HealthConnectClient.Companion.getOrCreate(getContext(), PROVIDER);
    }

    // Whether this Health Connect knows the history permission at all (newer provider versions
    // only). Asked before it is requested: an unknown permission is not offered in the dialog.
    private boolean historyAvailable() {
        try {
            return client().getFeatures().getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_HISTORY)
                    == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE;
        } catch (Exception e) {
            return false;
        }
    }

    @SuppressWarnings("unchecked")
    private Set<String> granted() throws InterruptedException {
        PermissionController pc = client().getPermissionController();
        return (Set<String>) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) -> pc.getGrantedPermissions(cont));
    }

    @PluginMethod
    public void status(PluginCall call) {
        String status = sdkStatus();
        if (!"available".equals(status)) {
            JSObject r = new JSObject();
            r.put("status", status);
            r.put("granted", false);
            call.resolve(r);
            return;
        }
        worker.execute(() -> {
            try {
                JSObject r = new JSObject();
                r.put("status", status);
                Set<String> got = granted();
                r.put("granted", got.containsAll(permissions()));
                r.put("read", readState(got));
                r.put("history", historyAvailable());
                r.put("daily", DAILY_VERSION);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        Set<String> asked;
        try {
            asked = asked(call);
        } catch (JSONException e) {
            call.reject(e.getMessage(), "failed");
            return;
        }
        if (!historyAvailable()) asked.remove(READ_HISTORY);
        ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
        Intent intent = contract.createIntent(getContext(), asked);
        startActivityForResult(call, intent, "permissionsResult");
    }

    @ActivityCallback
    private void permissionsResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        ActivityResultContract<Set<String>, Set<String>> contract = PermissionController.createRequestPermissionResultContract(PROVIDER);
        Set<String> got = contract.parseResult(result.getResultCode(), result.getData());
        // The dialog answers only for this time; ask Health Connect what stands now, since the
        // user may also have granted one of the two and not the other.
        worker.execute(() -> {
            try {
                Set<String> now = new HashSet<>(granted());
                if (got != null) now.addAll(got);
                JSObject r = new JSObject();
                r.put("granted", now.containsAll(permissions()));
                r.put("read", readState(now));
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        JSArray sessions = call.getArray("sessions", new JSArray());
        JSArray weights = call.getArray("weights", new JSArray());
        worker.execute(() -> {
            try {
                long version = System.currentTimeMillis();
                List<Record> records = new ArrayList<>();
                for (int i = 0; i < sessions.length(); i++) records.add(session(sessions.getJSONObject(i), version));
                for (int i = 0; i < weights.length(); i++) records.add(weight(weights.getJSONObject(i), version));
                for (int from = 0; from < records.size(); from += CHUNK) {
                    List<Record> part = records.subList(from, Math.min(records.size(), from + CHUNK));
                    BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) -> client().insertRecords(part, cont));
                }
                call.resolve();
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        JSArray sessions = call.getArray("sessions", new JSArray());
        JSArray weights = call.getArray("weights", new JSArray());
        worker.execute(() -> {
            try {
                delete(ExerciseSessionRecord.class, ids(sessions));
                delete(WeightRecord.class, ids(weights));
                call.resolve();
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    @PluginMethod
    public void readHeartRate(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        Long from = millis(call, "from"), to = millis(call, "to");
        if (from == null || to == null || to <= from) {
            call.reject("from and to are needed", "failed");
            return;
        }
        worker.execute(() -> {
            try {
                List<HeartRateRecord> recs = read(HeartRateRecord.class,
                        TimeRangeFilter.between(Instant.ofEpochMilli(from), Instant.ofEpochMilli(to)));
                JSArray samples = new JSArray();
                for (long[] s : HealthRead.samples(recs, from, to)) samples.put(new JSArray().put(s[0]).put(s[1]));
                Set<String> origins = new HashSet<>();
                for (HeartRateRecord r : recs) origins.add(r.getMetadata().getDataOrigin().getPackageName());
                JSObject out = new JSObject();
                out.put("samples", samples);
                out.put("origins", new JSArray(origins));
                call.resolve(out);
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    @PluginMethod
    public void readWeights(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        Long since = millis(call, "since");
        if (since == null) {
            call.reject("since is needed", "failed");
            return;
        }
        worker.execute(() -> {
            try {
                List<WeightRecord> recs = read(WeightRecord.class, TimeRangeFilter.after(Instant.ofEpochMilli(since)));
                JSArray records = new JSArray();
                for (HealthRead.Weight w : HealthRead.weights(recs)) {
                    JSObject o = new JSObject();
                    o.put("t", w.t);
                    o.put("kg", w.kg);
                    o.put("id", w.id);
                    o.put("origin", w.origin);
                    o.put("clientId", w.clientId);
                    records.put(o);
                }
                JSObject out = new JSObject();
                out.put("records", records);
                call.resolve(out);
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    /**
     * The daily numbers since `since` (ms), as plain arrays; JS decides what a day is and which
     * app's numbers count (lib/health-daily.js). Steps as [start, end, count, origin], sleep
     * sessions as { s, e, o, st: [[start, end, stage]] }, resting heart rate as [time, bpm,
     * origin]; `origin` is a place in `origins`. Each needs its own permission: one that was not
     * granted is left out, so a partial grant still reads the rest.
     */
    @PluginMethod
    public void readDaily(PluginCall call) {
        if (!"available".equals(sdkStatus())) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        Long since = millis(call, "since");
        if (since == null) {
            call.reject("since is needed", "failed");
            return;
        }
        // Optional end of the window (v1.9.0): JS reads a long history in short windows, so no
        // one call meets the page or sample limit and loses the newest days.
        Long until = millis(call, "until");
        if (until != null && until <= since) {
            call.reject("until must be after since", "failed");
            return;
        }
        worker.execute(() -> {
            try {
                Set<String> got = granted();
                TimeRangeFilter range = until == null
                        ? TimeRangeFilter.after(Instant.ofEpochMilli(since))
                        : TimeRangeFilter.between(Instant.ofEpochMilli(since), Instant.ofEpochMilli(until));
                List<String> origins = new ArrayList<>();
                List<String> cut = new ArrayList<>();
                JSArray steps = new JSArray(), sleep = new JSArray(), rhr = new JSArray(), hr = new JSArray(), cal = new JSArray();
                JSArray dist = new JSArray(), ex = new JSArray(), spo2 = new JSArray();
                if (got.contains(READ_STEPS)) {
                    for (StepsRecord r : read(StepsRecord.class, range, cut, "steps")) {
                        steps.put(new JSArray().put(r.getStartTime().toEpochMilli()).put(r.getEndTime().toEpochMilli())
                                .put(r.getCount()).put(HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName())));
                    }
                }
                // Active calories burned, as [start, end, kcal, origin] (lib/health-daily.js sums a day).
                if (got.contains(READ_ACTIVE_CAL)) {
                    for (ActiveCaloriesBurnedRecord r : read(ActiveCaloriesBurnedRecord.class, range, cut, "cal")) {
                        cal.put(new JSArray().put(r.getStartTime().toEpochMilli()).put(r.getEndTime().toEpochMilli())
                                .put(r.getEnergy().getKilocalories()).put(HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName())));
                    }
                }
                if (got.contains(READ_SLEEP)) {
                    for (SleepSessionRecord r : read(SleepSessionRecord.class, range, cut, "sleep")) {
                        JSObject o = new JSObject();
                        o.put("s", r.getStartTime().toEpochMilli());
                        o.put("e", r.getEndTime().toEpochMilli());
                        o.put("o", HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName()));
                        JSArray stages = new JSArray();
                        for (SleepSessionRecord.Stage st : r.getStages()) {
                            stages.put(new JSArray().put(st.getStartTime().toEpochMilli()).put(st.getEndTime().toEpochMilli()).put(st.getStage()));
                        }
                        o.put("st", stages);
                        sleep.put(o);
                    }
                }
                if (got.contains(READ_RESTING_HR)) {
                    for (RestingHeartRateRecord r : read(RestingHeartRateRecord.class, range, cut, "rhr")) {
                        rhr.put(new JSArray().put(r.getTime().toEpochMilli()).put(r.getBeatsPerMinute())
                                .put(HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName())));
                    }
                }
                // The heart rate readings of the days, for a resting value where no app saves one
                // (lib/health-daily.js estimates it): [time, bpm, origin], plausible values only.
                if (got.contains(READ_HEART_RATE)) {
                    int count = 0;
                    for (HeartRateRecord r : read(HeartRateRecord.class, range, cut, "hr")) {
                        int origin = HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName());
                        for (HeartRateRecord.Sample s : r.getSamples()) {
                            long bpm = s.getBeatsPerMinute();
                            if (bpm < HealthRead.BPM_MIN || bpm > HealthRead.BPM_MAX) continue;
                            hr.put(new JSArray().put(s.getTime().toEpochMilli()).put(bpm).put(origin));
                            if (++count >= HealthRead.MAX_SAMPLES) break;
                        }
                        if (count >= HealthRead.MAX_SAMPLES) break;
                    }
                    if (count >= HealthRead.MAX_SAMPLES && !cut.contains("hr")) cut.add("hr");
                }
                // Distance as [start, end, metres, origin] (lib/health-daily.js: one app's total a day).
                if (got.contains(READ_DISTANCE)) {
                    for (DistanceRecord r : read(DistanceRecord.class, range, cut, "dist")) {
                        dist.put(new JSArray().put(r.getStartTime().toEpochMilli()).put(r.getEndTime().toEpochMilli())
                                .put(r.getDistance().getMeters()).put(HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName())));
                    }
                }
                // Workouts other apps recorded, as [start, end, type, origin]. Fitrix's own (it writes
                // its workouts there) are told apart in JS by their origin and left out.
                if (got.contains(READ_EXERCISE)) {
                    for (ExerciseSessionRecord r : read(ExerciseSessionRecord.class, range, cut, "ex")) {
                        ex.put(new JSArray().put(r.getStartTime().toEpochMilli()).put(r.getEndTime().toEpochMilli())
                                .put(r.getExerciseType()).put(HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName())));
                    }
                }
                // Blood oxygen as [time, percent, origin].
                if (got.contains(READ_OXYGEN)) {
                    for (OxygenSaturationRecord r : read(OxygenSaturationRecord.class, range, cut, "spo2")) {
                        spo2.put(new JSArray().put(r.getTime().toEpochMilli()).put(r.getPercentage().getValue())
                                .put(HealthRead.originIndex(origins, r.getMetadata().getDataOrigin().getPackageName())));
                    }
                }
                JSObject out = new JSObject();
                out.put("origins", new JSArray(origins));
                out.put("hr", hr);
                out.put("steps", steps);
                out.put("sleep", sleep);
                out.put("rhr", rhr);
                out.put("cal", cal);
                out.put("dist", dist);
                out.put("ex", ex);
                out.put("spo2", spo2);
                // The types that met a limit, so JS knows this window is not complete.
                out.put("truncated", new JSArray(cut));
                call.resolve(out);
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "permission");
            } catch (Exception e) {
                call.reject(e.getMessage(), "failed");
            }
        });
    }

    // As below, noting `name` in `cut` when the pages ran out before the records did.
    private <T extends Record> List<T> read(Class<T> type, TimeRangeFilter range, List<String> cut, String name) throws InterruptedException {
        boolean[] more = new boolean[1];
        List<T> out = read(type, range, more);
        if (more[0]) cut.add(name);
        return out;
    }

    private <T extends Record> List<T> read(Class<T> type, TimeRangeFilter range) throws InterruptedException {
        return read(type, range, new boolean[1]);
    }

    // Every page of one record type in the window, oldest first; more[0] when some were left.
    @SuppressWarnings("unchecked")
    private <T extends Record> List<T> read(Class<T> type, TimeRangeFilter range, boolean[] more) throws InterruptedException {
        List<T> out = new ArrayList<>();
        String token = null;
        for (int page = 0; page < MAX_PAGES; page++) {
            ReadRecordsRequest<T> req = new ReadRecordsRequest<>(JvmClassMappingKt.getKotlinClass(type), range,
                    Collections.emptySet(), true, PAGE, token);
            ReadRecordsResponse<T> res = (ReadRecordsResponse<T>) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE,
                    (scope, cont) -> client().readRecords(req, cont));
            out.addAll(res.getRecords());
            token = res.getPageToken();
            if (token == null || token.isEmpty()) break;
        }
        more[0] = token != null && !token.isEmpty();
        return out;
    }

    // What was asked for: { read: ['heartRate', 'weight'], write: ['exercise', 'weight'] }, each
    // optional. Without either, the two write permissions, as before v1.4.3.
    private static Set<String> asked(PluginCall call) throws JSONException {
        JSArray read = call.getArray("read", null), write = call.getArray("write", null);
        if (read == null && write == null) return permissions();
        Set<String> out = new HashSet<>();
        if (read != null) for (int i = 0; i < read.length(); i++) {
            String p = HealthRead.readPermission(read.getString(i));
            if (p != null) out.add(p);
        }
        if (write != null) for (int i = 0; i < write.length(); i++) {
            String p = HealthRead.writePermission(write.getString(i));
            if (p != null) out.add(p);
        }
        return out;
    }

    // A time from JS: a number that may arrive as an Integer, Long or Double (getLong takes only Long).
    private static Long millis(PluginCall call, String name) {
        Object v = call.getData().opt(name);
        return v instanceof Number ? ((Number) v).longValue() : null;
    }

    private static JSObject readState(Set<String> granted) {
        JSObject r = new JSObject();
        r.put("heartRate", granted.contains(READ_HEART_RATE));
        r.put("weight", granted.contains(READ_WEIGHT));
        r.put("steps", granted.contains(READ_STEPS));
        r.put("sleep", granted.contains(READ_SLEEP));
        r.put("restingHeartRate", granted.contains(READ_RESTING_HR));
        r.put("calories", granted.contains(READ_ACTIVE_CAL));
        r.put("history", granted.contains(READ_HISTORY));
        r.put("distance", granted.contains(READ_DISTANCE));
        r.put("workouts", granted.contains(READ_EXERCISE));
        r.put("oxygen", granted.contains(READ_OXYGEN));
        return r;
    }

    // Health Connect's own screen for the data apps wrote, where the user can look at and delete
    // what openGym wrote. Without Health Connect (Android 13 and lower), its store page instead.
    @PluginMethod
    public void openSettings(PluginCall call) {
        String status = sdkStatus();
        if ("unsupported".equals(status)) {
            call.reject("Health Connect is not available", "unavailable");
            return;
        }
        try {
            Intent intent = "available".equals(status)
                    ? HealthConnectClient.Companion.getHealthConnectManageDataIntent(getContext(), PROVIDER)
                    : new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + PROVIDER + "&url=healthconnect%3A%2F%2Fonboarding"));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage(), "failed");
        }
    }

    private void delete(Class<? extends Record> type, List<String> clientIds) throws InterruptedException {
        for (int from = 0; from < clientIds.size(); from += CHUNK) {
            List<String> part = clientIds.subList(from, Math.min(clientIds.size(), from + CHUNK));
            BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, cont) ->
                    client().deleteRecords(JvmClassMappingKt.getKotlinClass(type), Collections.emptyList(), part, cont));
        }
    }

    private static List<String> ids(JSArray array) throws JSONException {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < array.length(); i++) out.add(array.getString(i));
        return out;
    }

    // The offset in force at that moment where the phone is now: what Health Connect shows the
    // session's local time with.
    private static ZoneOffset offsetAt(Instant at) {
        return ZoneId.systemDefault().getRules().getOffset(at);
    }

    private static ExerciseSessionRecord session(JSONObject s, long version) throws JSONException {
        Instant start = Instant.ofEpochMilli(s.getLong("start"));
        Instant end = Instant.ofEpochMilli(s.getLong("end"));
        String title = s.optString("title", "");
        String notes = s.optString("notes", "");
        return new ExerciseSessionRecord(
                start, offsetAt(start), end, offsetAt(end),
                Metadata.manualEntry(s.getString("id"), version),
                exerciseType(s.optString("type")),
                title.isEmpty() ? null : title,
                notes.isEmpty() ? null : notes);
    }

    private static WeightRecord weight(JSONObject w, long version) throws JSONException {
        Instant time = Instant.ofEpochMilli(w.getLong("time"));
        return new WeightRecord(time, offsetAt(time), Mass.kilograms(w.getDouble("kg")),
                Metadata.manualEntry(w.getString("id"), version));
    }

    // The names lib/health-connect.js uses (SESSION_TYPES); anything else is "other".
    private static int exerciseType(String name) {
        switch (name) {
            case "strength_training": return ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING;
            case "walking": return ExerciseSessionRecord.EXERCISE_TYPE_WALKING;
            case "running": return ExerciseSessionRecord.EXERCISE_TYPE_RUNNING;
            case "biking_stationary": return ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY;
            case "elliptical": return ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL;
            case "stair_climbing_machine": return ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE;
            case "biking": return ExerciseSessionRecord.EXERCISE_TYPE_BIKING;
            case "rowing": return ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE;
            case "hiit": return ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING;
            case "yoga": return ExerciseSessionRecord.EXERCISE_TYPE_YOGA;
            case "flexibility": return ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING;
            // Health Connect has no jump rope and no mixed cardio: those are "other", as before.
            default: return ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT;
        }
    }
}
