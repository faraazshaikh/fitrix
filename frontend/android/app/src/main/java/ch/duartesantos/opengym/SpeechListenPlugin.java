package ch.duartesantos.opengym;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;

/**
 * Speech to text for "Talk to Coach" (frontend/src/lib/listen.js): one utterance, then its words.
 * The phone's own recogniser does the listening (Google's, on most phones), the way a keyboard's
 * mic does; nothing is recorded or kept here. The microphone is asked for only when the person
 * first taps the mic (Capacitor's requestPermissions, alias "microphone").
 *
 *   const L = registerPlugin('SpeechListen')
 *   await L.requestPermissions()          // { microphone: 'granted' | 'denied' | 'prompt' }
 *   const { text } = await L.listen({ lang: 'en-GB' })
 */
@CapacitorPlugin(
    name = "SpeechListen",
    permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class SpeechListenPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer rec;

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) { call.reject("microphone not allowed", "permission"); return; }
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { call.reject("no speech recogniser on this phone", "unavailable"); return; }
        final String lang = call.getString("lang", "en-GB");
        main.post(() -> {
            stopRec();
            rec = SpeechRecognizer.createSpeechRecognizer(getContext());
            rec.setRecognitionListener(new RecognitionListener() {
                private boolean done = false;
                private void finish(String text, String error) {
                    if (done) return;
                    done = true;
                    stopRec();
                    if (error != null) { call.reject(error, "speech"); return; }
                    JSObject r = new JSObject();
                    r.put("text", text == null ? "" : text);
                    call.resolve(r);
                }
                @Override public void onResults(Bundle b) {
                    ArrayList<String> m = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    finish(m == null || m.isEmpty() ? "" : m.get(0), null);
                }
                @Override public void onError(int code) {
                    // Silence and "no match" are an empty answer, not a failure.
                    if (code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) finish("", null);
                    else if (code == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) finish(null, "microphone not allowed");
                    else if (code == SpeechRecognizer.ERROR_NETWORK || code == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) finish(null, "no connection for speech");
                    else finish(null, "could not hear that");
                }
                @Override public void onReadyForSpeech(Bundle b) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float v) {}
                @Override public void onBufferReceived(byte[] b) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle b) {}
                @Override public void onEvent(int t, Bundle b) {}
            });
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            rec.startListening(i);
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> { if (rec != null) rec.stopListening(); call.resolve(); });
    }

    private void stopRec() {
        if (rec != null) { try { rec.destroy(); } catch (Exception ignored) { } rec = null; }
    }

    @Override
    protected void handleOnDestroy() { main.post(this::stopRec); }
}
