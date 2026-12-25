package com.ceviri.sohbeti;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.nl.languageid.LanguageIdentification;
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.TranslateRemoteModel;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;

import com.k2fsa.sherpa.onnx.FeatureConfig;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizerResult;
import com.k2fsa.sherpa.onnx.OfflineStream;
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class MainActivity extends Activity {
    private static final String TAG = "CeviriSohbeti";
    private static final String START_URL = "https://appassets.androidplatform.net/assets/www/index.html";
    private static final int REQ_MIC = 7;
    private static final int SAMPLE_RATE = 16000;
    private static final String WHISPER_DIR = "whisper-small";

    private static final String[] OUR_CODES = {
            "tr", "en", "de", "fr", "es", "it", "pt", "ru", "ar", "fa", "el", "nl", "pl",
            "uk", "ro", "hu", "bg", "cs", "sv", "da", "fi", "no", "az", "sr", "hr", "he",
            "hi", "ur", "id", "ms", "vi", "th", "ja", "ko", "zh-CN", "zh-TW"
    };

    private static final Map<String, String> SPEECH_LOCALES = new HashMap<>();
    static {
        SPEECH_LOCALES.put("tr", "tr-TR");
        SPEECH_LOCALES.put("en", "en-US");
        SPEECH_LOCALES.put("de", "de-DE");
        SPEECH_LOCALES.put("fr", "fr-FR");
        SPEECH_LOCALES.put("es", "es-ES");
        SPEECH_LOCALES.put("it", "it-IT");
        SPEECH_LOCALES.put("pt", "pt-PT");
        SPEECH_LOCALES.put("ru", "ru-RU");
        SPEECH_LOCALES.put("ar", "ar-SA");
        SPEECH_LOCALES.put("fa", "fa-IR");
        SPEECH_LOCALES.put("el", "el-GR");
        SPEECH_LOCALES.put("nl", "nl-NL");
        SPEECH_LOCALES.put("pl", "pl-PL");
        SPEECH_LOCALES.put("uk", "uk-UA");
        SPEECH_LOCALES.put("ro", "ro-RO");
        SPEECH_LOCALES.put("hu", "hu-HU");
        SPEECH_LOCALES.put("bg", "bg-BG");
        SPEECH_LOCALES.put("cs", "cs-CZ");
        SPEECH_LOCALES.put("sv", "sv-SE");
        SPEECH_LOCALES.put("da", "da-DK");
        SPEECH_LOCALES.put("fi", "fi-FI");
        SPEECH_LOCALES.put("no", "nb-NO");
        SPEECH_LOCALES.put("az", "az-AZ");
        SPEECH_LOCALES.put("sr", "sr-RS");
        SPEECH_LOCALES.put("hr", "hr-HR");
        SPEECH_LOCALES.put("he", "he-IL");
        SPEECH_LOCALES.put("hi", "hi-IN");
        SPEECH_LOCALES.put("ur", "ur-PK");
        SPEECH_LOCALES.put("id", "id-ID");
        SPEECH_LOCALES.put("ms", "ms-MY");
        SPEECH_LOCALES.put("vi", "vi-VN");
        SPEECH_LOCALES.put("th", "th-TH");
        SPEECH_LOCALES.put("ja", "ja-JP");
        SPEECH_LOCALES.put("ko", "ko-KR");
        SPEECH_LOCALES.put("zh-CN", "zh-CN");
        SPEECH_LOCALES.put("zh-TW", "zh-TW");
    }

    private WebView webView;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private boolean ttsFailed = false;
    private final List<Runnable> ttsQueue = new ArrayList<>();

    private OfflineRecognizer whisper;
    private final Object whisperLock = new Object();

    private AudioRecord audioRecord;
    private volatile boolean recording = false;
    private volatile int speechSession = 0;
    private String pendingSpeechSide = null;
    private String pendingSpeechLang = null;

    private static String mlTag(String code) {
        if ("zh-CN".equals(code) || "zh-TW".equals(code)) return "zh";
        return code;
    }

    private static boolean isSupportedCode(String code) {
        String ml = TranslateLanguage.fromLanguageTag(mlTag(code));
        return ml != null && !ml.isEmpty();
    }

    private static String ourCodeFromMl(String detected) {
        if (detected == null) return null;
        if ("zh".equals(detected)) return "zh-CN";
        return detected;
    }

    private static String whisperLangCode(String lang) {
        if (lang == null || lang.isEmpty() || "auto".equals(lang)) return "";
        if ("zh-CN".equals(lang) || "zh-TW".equals(lang)) return "zh";
        return lang;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new Bridge(), "AndroidNative");

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage msg) {
                Log.d(TAG, msg.message() + " @" + msg.lineNumber());
                return true;
            }
        });

        initTts();
        new Thread(this::ensureWhisper, "whisper-preload").start();
        webView.loadUrl(START_URL);
        prefetchTranslationModels();
    }

    private void sendToJs(final String js) {
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    /* ---------- Çeviri (ML Kit, cihaz üstü) ---------- */

    private void doTranslate(final String id, final String text, final String sl, final String tl) {
        final String targetTag = mlTag(tl);
        final String target = TranslateLanguage.fromLanguageTag(targetTag);
        if (target == null || target.isEmpty()) {
            sendTranslateError(id, "UNSUPPORTED_TARGET");
            return;
        }

        if (sl != null && !"auto".equals(sl)) {
            final String srcTag = mlTag(sl);
            if (srcTag.equals(targetTag)) {
                sendTranslateOk(id, text, null);
                return;
            }
            runTranslation(id, text, srcTag, target, null);
            return;
        }

        LanguageIdentification.getClient(
                        new LanguageIdentificationOptions.Builder().setConfidenceThreshold(0.4f).build())
                .identifyLanguage(text)
                .addOnSuccessListener(lang -> {
                    if (lang == null || "und".equals(lang)) {
                        sendTranslateError(id, "DETECT_FAILED");
                        return;
                    }
                    String detectedOur = ourCodeFromMl(lang);
                    String srcTag = mlTag(lang);
                    if (srcTag.equals(targetTag)) {
                        sendTranslateOk(id, text, detectedOur);
                        return;
                    }
                    runTranslation(id, text, srcTag, target, detectedOur);
                })
                .addOnFailureListener(e -> sendTranslateError(id, "DETECT_FAILED"));
    }

    private void runTranslation(final String id, final String text, final String srcTag,
                                final String target, final String detectedOur) {
        final String source = TranslateLanguage.fromLanguageTag(srcTag);
        if (source == null || source.isEmpty()) {
            sendTranslateError(id, "UNSUPPORTED_SOURCE");
            return;
        }
        TranslatorOptions options = new TranslatorOptions.Builder()
                .setSourceLanguage(source)
                .setTargetLanguage(target)
                .build();
        final Translator translator = Translation.getClient(options);
        translator.downloadModelIfNeeded(new DownloadConditions.Builder().build())
                .addOnSuccessListener(v -> translator.translate(text)
                        .addOnSuccessListener(out -> {
                            translator.close();
                            sendTranslateOk(id, out, detectedOur);
                        })
                        .addOnFailureListener(e -> {
                            translator.close();
                            sendTranslateError(id, "TRANSLATE_FAILED:" + e.getMessage());
                        }))
                .addOnFailureListener(e -> {
                    translator.close();
                    Log.w(TAG, "model indirilemedi", e);
                    sendTranslateError(id, "MODEL_MISSING:" + e.getMessage());
                });
    }

    private void sendTranslateOk(String id, String text, String detected) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("ok", true);
            o.put("text", text == null ? "" : text);
            o.put("detected", detected == null ? JSONObject.NULL : detected);
            sendToJs("window.__nativeTranslate && window.__nativeTranslate(" + o.toString() + ")");
        } catch (Exception e) {
            Log.w(TAG, "translate ok", e);
        }
    }

    private void sendTranslateError(String id, String error) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("ok", false);
            o.put("error", error);
            sendToJs("window.__nativeTranslate && window.__nativeTranslate(" + o.toString() + ")");
        } catch (Exception e) {
            Log.w(TAG, "translate error", e);
        }
    }

    private boolean isOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            NetworkInfo ni = cm.getActiveNetworkInfo();
            return ni != null && ni.isConnected();
        } catch (Exception e) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private void prefetchTranslationModels() {
        if (!isOnline()) return;
        final RemoteModelManager manager = RemoteModelManager.getInstance();
        manager.getDownloadedModels(TranslateRemoteModel.class)
                .addOnSuccessListener(models -> {
                    Set<String> have = new HashSet<>();
                    for (TranslateRemoteModel m : models) have.add(m.getLanguage());
                    Set<String> missingSet = new LinkedHashSet<>();
                    for (String code : OUR_CODES) {
                        if (!isSupportedCode(code)) continue;
                        String tag = TranslateLanguage.fromLanguageTag(mlTag(code));
                        if (!have.contains(tag)) missingSet.add(tag);
                    }
                    downloadNext(manager, new ArrayList<>(missingSet), 0);
                })
                .addOnFailureListener(e -> Log.d(TAG, "model listesi alınamadı"));
    }

    private void downloadNext(final RemoteModelManager manager, final List<String> list, final int index) {
        if (index >= list.size() || !isOnline()) return;
        TranslateRemoteModel model = new TranslateRemoteModel.Builder(list.get(index)).build();
        manager.download(model, new DownloadConditions.Builder().build())
                .addOnCompleteListener(task -> downloadNext(manager, list, index + 1));
    }

    /* ---------- Sesli okuma (Android TTS) ---------- */

    private void initTts() {
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                ttsReady = true;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        /* boş */
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        sendTtsEvent(utteranceId, "done");
                    }

                    @Override
                    public void onError(String utteranceId) {
                        sendTtsEvent(utteranceId, "error");
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        sendTtsEvent(utteranceId, "error", "TTS_" + errorCode);
                    }
                });
            } else {
                ttsFailed = true;
            }
            List<Runnable> queued = new ArrayList<>(ttsQueue);
            ttsQueue.clear();
            for (Runnable r : queued) r.run();
        });
    }

    private void sendTtsEvent(String id, String type) {
        sendTtsEvent(id, type, null);
    }

    private void sendTtsEvent(String id, String type, String code) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("type", type);
            if (code != null) o.put("code", code);
            sendToJs("window.__nativeTts && window.__nativeTts(" + o.toString() + ")");
        } catch (Exception e) {
            Log.w(TAG, "tts event", e);
        }
    }

    private boolean applyTtsVoice(String lang) {
        String tag = SPEECH_LOCALES.get(lang == null ? "" : lang);
        if (tag == null || tag.isEmpty()) tag = lang == null ? "" : lang;
        if (tag.isEmpty()) tag = "tr-TR";
        Locale wanted = Locale.forLanguageTag(tag);
        String wantLang = wanted.getLanguage().toLowerCase(Locale.ROOT);
        String wantCountry = wanted.getCountry().toLowerCase(Locale.ROOT);

        try {
            Set<Voice> voices = tts.getVoices();
            if (voices != null && !voices.isEmpty()) {
                Voice bestLocalExact = null;
                Voice bestAnyExact = null;
                Voice bestLocal = null;
                Voice bestAny = null;
                for (Voice v : voices) {
                    Locale vl = v.getLocale();
                    if (vl == null) continue;
                    if (!vl.getLanguage().equalsIgnoreCase(wantLang)) continue;
                    boolean exact = !wantCountry.isEmpty() && vl.getCountry().equalsIgnoreCase(wantCountry);
                    boolean local = !v.isNetworkConnectionRequired();
                    if (exact && local) {
                        bestLocalExact = v;
                        break;
                    }
                    if (exact && bestAnyExact == null) bestAnyExact = v;
                    if (local && bestLocal == null) bestLocal = v;
                    if (bestAny == null) bestAny = v;
                }
                Voice pick = bestLocalExact != null ? bestLocalExact
                        : (bestAnyExact != null ? bestAnyExact
                        : (bestLocal != null ? bestLocal : bestAny));
                if (pick != null) {
                    try {
                        if (tts.setVoice(pick) == TextToSpeech.SUCCESS) return true;
                    } catch (Exception e) {
                        Log.w(TAG, "setVoice", e);
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "voices", e);
        }

        int r = tts.setLanguage(wanted);
        if (r >= TextToSpeech.LANG_AVAILABLE) return true;
        if (!wantCountry.isEmpty()) {
            int r2 = tts.setLanguage(new Locale(wantLang));
            if (r2 >= TextToSpeech.LANG_AVAILABLE) return true;
        }
        return false;
    }

    private void doSpeak(final String id, final String text, final String lang) {
        runOnUiThread(() -> {
            if (!ttsReady) {
                if (ttsFailed) {
                    sendTtsEvent(id, "error", "NO_ENGINE");
                } else {
                    ttsQueue.add(() -> doSpeak(id, text, lang));
                }
                return;
            }
            if (!applyTtsVoice(lang)) {
                sendTtsEvent(id, "error", "NO_VOICE");
                return;
            }
            int res = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
            if (res != TextToSpeech.SUCCESS) sendTtsEvent(id, "error", "SPEAK_FAILED");
        });
    }

    private void doStopSpeak() {
        runOnUiThread(() -> {
            if (ttsReady) {
                try {
                    tts.stop();
                } catch (Exception e) {
                    /* yoksay */
                }
            }
        });
    }

    /* ---------- Konuşmayı yazıya çevirme (Whisper, cihaz üstü) ---------- */

    private boolean ensureWhisper() {
        synchronized (whisperLock) {
            if (whisper != null) return true;
            try {
                FeatureConfig feat = new FeatureConfig();
                feat.setSampleRate(SAMPLE_RATE);
                feat.setFeatureDim(80);

                OfflineWhisperModelConfig wc = new OfflineWhisperModelConfig();
                wc.setEncoder(WHISPER_DIR + "/small-encoder.int8.onnx");
                wc.setDecoder(WHISPER_DIR + "/small-decoder.int8.onnx");
                wc.setLanguage("en");
                wc.setTask("transcribe");

                OfflineModelConfig mc = new OfflineModelConfig();
                mc.setWhisper(wc);
                mc.setTokens(WHISPER_DIR + "/small-tokens.txt");
                mc.setModelType("whisper");
                int cpus = Runtime.getRuntime().availableProcessors();
                mc.setNumThreads(Math.max(2, Math.min(4, cpus)));
                mc.setProvider("cpu");
                mc.setDebug(false);

                OfflineRecognizerConfig rc = new OfflineRecognizerConfig();
                rc.setFeatConfig(feat);
                rc.setModelConfig(mc);
                rc.setDecodingMethod("greedy_search");

                whisper = new OfflineRecognizer(getAssets(), rc);
                Log.d(TAG, "whisper hazır");
                return true;
            } catch (Throwable t) {
                Log.e(TAG, "whisper yüklenemedi", t);
                whisper = null;
                return false;
            }
        }
    }

    private String transcribeChunk(float[] samples, String langCode) {
        OfflineStream stream = null;
        try {
            stream = whisper.createStream();
            stream.setOption("language", langCode == null ? "" : langCode);
            stream.acceptWaveform(samples, SAMPLE_RATE);
            whisper.decode(stream);
            OfflineRecognizerResult r = whisper.getResult(stream);
            if (r == null || r.getText() == null) return "";
            return r.getText().trim();
        } catch (Throwable t) {
            Log.w(TAG, "whisper decode", t);
            return "";
        } finally {
            if (stream != null) {
                try {
                    stream.release();
                } catch (Exception e) {
                    /* yoksay */
                }
            }
        }
    }

    private static double rms(short[] data, int n) {
        long sum = 0;
        for (int i = 0; i < n; i++) {
            int v = data[i];
            sum += (long) v * v;
        }
        return n > 0 ? Math.sqrt((double) sum / n) : 0;
    }

    private static double rmsOf(float[] data) {
        double sum = 0;
        for (int i = 0; i < data.length; i++) {
            sum += (double) data[i] * data[i];
        }
        return data.length > 0 ? Math.sqrt(sum / data.length) : 0;
    }

    private void startSpeechInternal(String side, String lang) {
        stopSpeechInternal();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingSpeechSide = side;
            pendingSpeechLang = lang;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        beginRecording(side, lang);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MIC) return;
        String side = pendingSpeechSide;
        String lang = pendingSpeechLang;
        pendingSpeechSide = null;
        pendingSpeechLang = null;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            if (side != null) beginRecording(side, lang);
        } else if (side != null) {
            sendSpeechEvent(side, "error", null);
        }
    }

    private void beginRecording(final String side, final String lang) {
        final int mySession = ++speechSession;
        try {
            int minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            int bufSize = Math.max(minBuf * 2, SAMPLE_RATE);
            AudioRecord rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufSize);
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                rec.release();
                rec = new AudioRecord(MediaRecorder.AudioSource.MIC,
                        SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bufSize);
            }
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                rec.release();
                sendSpeechEvent(side, "error", null);
                return;
            }
            final AudioRecord recorder = rec;
            audioRecord = rec;
            recording = true;
            recorder.startRecording();

            final String langCode = whisperLangCode(lang);
            Thread t = new Thread(() -> recordLoop(recorder, side, langCode, mySession), "whisper-rec");
            t.start();
        } catch (Exception e) {
            Log.w(TAG, "kayıt başlatılamadı", e);
            recording = false;
            sendSpeechEvent(side, "error", null);
        }
    }

    private void recordLoop(AudioRecord rec, String side, String langCode, int mySession) {
        List<short[]> chunks = new ArrayList<>();
        int totalSamples = 0;
        int silenceRun = 0;
        boolean speechStarted = false;
        int elapsedChunks = 0;
        final int chunkSize = SAMPLE_RATE / 10;
        short[] buffer = new short[chunkSize];

        try {
            while (recording && speechSession == mySession) {
                int n = rec.read(buffer, 0, buffer.length);
                if (n <= 0) {
                    if (n < 0) break;
                    continue;
                }
                short[] copy = new short[n];
                System.arraycopy(buffer, 0, copy, 0, n);
                chunks.add(copy);
                totalSamples += n;
                elapsedChunks++;
                double level = rms(copy, n);
                if (level > 450) {
                    speechStarted = true;
                    silenceRun = 0;
                } else if (speechStarted) {
                    silenceRun++;
                }
                if (speechStarted && silenceRun >= 13) break;
                if (!speechStarted && elapsedChunks >= 70) break;
                if (totalSamples >= SAMPLE_RATE * 30) break;
            }
        } catch (Exception e) {
            Log.w(TAG, "kayıt döngüsü", e);
        }

        try {
            rec.stop();
        } catch (Exception e) {
            /* yoksay */
        }
        try {
            rec.release();
        } catch (Exception e) {
            /* yoksay */
        }
        if (audioRecord == rec) audioRecord = null;

        recording = false;
        if (speechSession != mySession) return;

        if (!speechStarted || totalSamples < SAMPLE_RATE / 4) {
            sendSpeechEvent(side, "error", null);
            return;
        }

        float[] samples = new float[totalSamples];
        int off = 0;
        for (short[] c : chunks) {
            for (int i = 0; i < c.length; i++) samples[off + i] = c[i] / 32768.0f;
            off += c.length;
        }

        if (!ensureWhisper()) {
            if (speechSession == mySession) sendSpeechEvent(side, "error", null);
            return;
        }

        final int maxChunk = SAMPLE_RATE * 14;
        StringBuilder sb = new StringBuilder();
        synchronized (whisperLock) {
            for (int start = 0; start < samples.length; start += maxChunk) {
                int len = Math.min(maxChunk, samples.length - start);
                if (len < SAMPLE_RATE / 4) break;
                float[] part = new float[len];
                System.arraycopy(samples, start, part, 0, len);
                if (rmsOf(part) < 0.0015) continue;
                String text = transcribeChunk(part, langCode);
                if (text != null && !text.isEmpty()) {
                    if (sb.length() > 0) sb.append(' ');
                    sb.append(text);
                }
            }
        }

        if (speechSession != mySession) return;
        String out = sb.toString().trim();
        if (out.isEmpty()) sendSpeechEvent(side, "error", null);
        else sendSpeechEvent(side, "final", out);
    }

    private void stopSpeechInternal() {
        recording = false;
        speechSession++;
    }

    private void sendSpeechEvent(String side, String type, String text) {
        try {
            JSONObject o = new JSONObject();
            o.put("side", side);
            o.put("type", type);
            if (text != null) o.put("text", text);
            sendToJs("window.__nativeSpeech && window.__nativeSpeech(" + o.toString() + ")");
        } catch (Exception e) {
            Log.w(TAG, "speech event", e);
        }
    }

    @Override
    protected void onDestroy() {
        stopSpeechInternal();
        pendingSpeechSide = null;
        pendingSpeechLang = null;
        synchronized (whisperLock) {
            if (whisper != null) {
                try {
                    whisper.release();
                } catch (Exception e) {
                    /* yoksay */
                }
                whisper = null;
            }
        }
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception e) {
                /* yoksay */
            }
        }
        if (webView != null) {
            try {
                webView.destroy();
            } catch (Exception e) {
                /* yoksay */
            }
        }
        super.onDestroy();
    }

    /* ---------- Sayfa köprüsü ---------- */

    private class Bridge {
        @JavascriptInterface
        public String supportedLanguages() {
            StringBuilder sb = new StringBuilder();
            for (String code : OUR_CODES) {
                if (!isSupportedCode(code)) continue;
                if (sb.length() > 0) sb.append(',');
                sb.append(code);
            }
            return sb.toString();
        }

        @JavascriptInterface
        public void translate(final String id, final String text, final String sl, final String tl) {
            runOnUiThread(() -> doTranslate(id, text, sl, tl));
        }

        @JavascriptInterface
        public void speak(final String id, final String text, final String lang) {
            doSpeak(id, text, lang);
        }

        @JavascriptInterface
        public void stopSpeak() {
            doStopSpeak();
        }

        @JavascriptInterface
        public void startSpeech(final String side, final String lang) {
            runOnUiThread(() -> startSpeechInternal(side, lang));
        }

        @JavascriptInterface
        public void stopSpeech() {
            runOnUiThread(MainActivity.this::stopSpeechInternal);
        }

        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(() -> {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Mesaj", text));
                } catch (Exception e) {
                    Log.w(TAG, "copy", e);
                }
            });
        }

        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(send, "Paylaş"));
                } catch (Exception e) {
                    Log.w(TAG, "share", e);
                }
            });
        }
    }
}
