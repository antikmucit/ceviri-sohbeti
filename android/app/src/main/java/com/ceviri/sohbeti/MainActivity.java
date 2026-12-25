package com.ceviri.sohbeti;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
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

    private SpeechRecognizer recognizer;
    private boolean speechActive = false;
    private String speechSide = null;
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
            List<Voice> voices = tts.getVoices();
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

    /* ---------- Konuşmayı yazıya çevirme (Android SpeechRecognizer) ---------- */

    private String speechTagFor(String lang) {
        if (lang == null || lang.isEmpty()) return Locale.getDefault().toLanguageTag();
        String tag = SPEECH_LOCALES.get(lang);
        return tag == null || tag.isEmpty() ? lang : tag;
    }

    private void startSpeechInternal(String side, String lang) {
        if (speechActive || recognizer != null) stopSpeechInternal();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingSpeechSide = side;
            pendingSpeechLang = lang;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        beginRecognition(side, lang);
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
            if (side != null) beginRecognition(side, lang);
        } else if (side != null) {
            sendSpeechEvent(side, "error", null);
        }
    }

    private void beginRecognition(final String side, final String lang) {
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    /* boş */
                }

                @Override
                public void onBeginningOfSpeech() {
                    /* boş */
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    /* boş */
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                    /* boş */
                }

                @Override
                public void onEndOfSpeech() {
                    /* boş */
                }

                @Override
                public void onError(int error) {
                    sendSpeechEvent(side, "error", null);
                    cleanupSpeech();
                }

                @Override
                public void onResults(Bundle results) {
                    sendSpeechEvent(side, "final", firstResult(results));
                    cleanupSpeech();
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    sendSpeechEvent(side, "partial", firstResult(partialResults));
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                    /* boş */
                }
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, speechTagFor(lang));
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            recognizer.startListening(intent);
            speechActive = true;
            speechSide = side;
        } catch (Exception e) {
            Log.w(TAG, "speech start", e);
            sendSpeechEvent(side, "error", null);
            cleanupSpeech();
        }
    }

    private static String firstResult(Bundle bundle) {
        if (bundle == null) return "";
        ArrayList<String> list = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list == null || list.isEmpty()) return "";
        return list.get(0) == null ? "" : list.get(0);
    }

    private void stopSpeechInternal() {
        if (recognizer != null) {
            try {
                recognizer.cancel();
            } catch (Exception e) {
                /* yoksay */
            }
        }
        cleanupSpeech();
    }

    private void cleanupSpeech() {
        speechActive = false;
        speechSide = null;
        if (recognizer != null) {
            try {
                recognizer.destroy();
            } catch (Exception e) {
                /* yoksay */
            }
            recognizer = null;
        }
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
        cleanupSpeech();
        if (pendingSpeechSide != null) {
            pendingSpeechSide = null;
            pendingSpeechLang = null;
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
