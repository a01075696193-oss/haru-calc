package com.haru.agent

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

/**
 * 앱 아이콘(또는 떠 있는 마이크 버튼)을 누르면 뜨는 반투명 듣기 창.
 * 바로 음성 인식을 시작하고, 알아들은 명령을 접근성 서비스에 넘긴 뒤 닫힙니다.
 */
class ListenActivity : Activity() {

    private var recognizer: SpeechRecognizer? = null
    private lateinit var title: TextView
    private lateinit var heard: TextView
    private lateinit var input: EditText
    private var submitted = false

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!Setup.ready(this)) {
            openSettings()
            return
        }
        buildUi()
        startListening()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        submitted = false
        if (::title.isInitialized) startListening()
    }

    private fun openSettings() {
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }

    private fun buildUi() {
        val root = FrameLayout(this)
        root.setOnClickListener { finish() } // 바깥을 누르면 닫기

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(18), dp(20), dp(18))
            background = GradientDrawable().apply {
                cornerRadii = FloatArray(8) { i -> if (i < 4) dp(22).toFloat() else 0f }
                setColor(Color.WHITE)
            }
            isClickable = true // 패널 안쪽 클릭은 닫히지 않게
        }

        val top = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        title = TextView(this).apply {
            text = "🎤 말씀하세요"
            textSize = 20f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(0xFF1A1A1A.toInt())
        }
        val gear = TextView(this).apply {
            text = "⚙"
            textSize = 24f
            setPadding(dp(12), 0, dp(4), 0)
            setOnClickListener { openSettings() }
        }
        top.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        top.addView(gear)

        heard = TextView(this).apply {
            textSize = 18f
            setTextColor(0xFF3D5AFE.toInt())
            setPadding(0, dp(12), 0, dp(12))
            minHeight = dp(48)
        }

        val row = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        input = EditText(this).apply {
            hint = "또는 여기에 입력"
            setSingleLine()
            imeOptions = EditorInfo.IME_ACTION_SEND
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_SEND) {
                    submit(text.toString()); true
                } else false
            }
            setOnFocusChangeListener { _, has -> if (has) recognizer?.cancel() }
        }
        val send = Button(this).apply {
            text = "보내기"
            setOnClickListener { submit(input.text.toString()) }
        }
        row.addView(input, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(send)

        val again = Button(this).apply {
            text = "다시 듣기"
            setOnClickListener { startListening() }
        }

        panel.addView(top)
        panel.addView(heard)
        panel.addView(row)
        panel.addView(again, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
        ))

        root.addView(panel, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM,
        ))
        setContentView(root)
    }

    private fun startListening() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            title.text = "음성 인식을 쓸 수 없어요"
            heard.text = "Google 앱(음성 인식)이 필요해요. 아래에 입력해도 돼요."
            return
        }
        recognizer?.destroy()
        val sr = SpeechRecognizer.createSpeechRecognizer(this)
        recognizer = sr
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                title.text = "🎤 듣는 중…"
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                title.text = "✋ 알아듣는 중…"
            }

            override fun onError(error: Int) {
                if (submitted) return
                title.text = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "못 들었어요"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "마이크 권한이 필요해요"
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "인터넷 연결을 확인하세요"
                    else -> "음성 인식 오류 ($error)"
                }
                heard.text = "‘다시 듣기’를 누르거나 입력하세요."
            }

            override fun onResults(results: Bundle?) {
                val t = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                if (t.isNullOrBlank()) {
                    title.text = "못 들었어요"
                    heard.text = "‘다시 듣기’를 누르거나 입력하세요."
                } else {
                    heard.text = t
                    submit(t)
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    ?.let { heard.text = it }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR")
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
        heard.text = ""
        title.text = "🎤 말씀하세요"
        sr.startListening(intent)
    }

    private fun submit(text: String) {
        val command = text.trim()
        if (command.isEmpty() || submitted) return
        submitted = true
        recognizer?.cancel()
        val svc = AgentService.instance
        if (svc == null) {
            Toast.makeText(this, "접근성 서비스가 꺼져 있어요", Toast.LENGTH_LONG).show()
            openSettings()
            return
        }
        finish()
        overridePendingTransition(0, 0)
        svc.runCommand(command)
    }

    override fun onDestroy() {
        recognizer?.destroy()
        recognizer = null
        super.onDestroy()
    }
}
