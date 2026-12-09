package com.haru.agent

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.speech.RecognizerIntent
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
 * 바로 시스템 음성 입력(Google 음성 인식 화면)을 띄우고, 알아들은 명령을 접근성 서비스에 넘긴 뒤 닫힙니다.
 *
 * 녹음은 시스템 음성 입력 앱이 하므로 이 앱에는 마이크(RECORD_AUDIO) 권한이 필요 없습니다.
 */
class ListenActivity : Activity() {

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
        if (savedInstanceState == null) startListening()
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
        fitSystemBars(root, includeTop = false)
    }

    private fun startListening() {
        heard.text = ""
        title.text = "🎤 말씀하세요"
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "하루 비서에게 말씀하세요")
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_SPEECH)
        } catch (e: ActivityNotFoundException) {
            title.text = "음성 입력을 쓸 수 없어요"
            heard.text = "Google 앱(음성 입력)이 필요해요. 아래에 입력해도 돼요."
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_SPEECH) return
        val t = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        if (resultCode == RESULT_OK && !t.isNullOrBlank()) {
            heard.text = t
            submit(t)
        } else {
            title.text = "못 들었어요"
            heard.text = "‘다시 듣기’를 누르거나 입력하세요."
        }
    }

    private fun submit(text: String) {
        val command = text.trim()
        if (command.isEmpty() || submitted) return
        submitted = true
        val svc = AgentService.instance
        if (svc == null) {
            Toast.makeText(this, "접근성 서비스가 꺼져 있어요", Toast.LENGTH_LONG).show()
            openSettings()
            return
        }
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
        svc.runCommand(command)
    }

    companion object {
        private const val REQ_SPEECH = 1001
    }
}
